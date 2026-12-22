/**
 * Salvamento automático (parte 1e): cada alteração vai primeiro para a cópia local e, pouco depois, para a
 * nuvem. Sem conexão, fica pendente e é reenviada quando a conexão volta. Se outro aparelho gravou antes, a
 * gravação para e o mestre decide (controle de versão do servidor, portado do `fog-of-war-cloud`).
 */
import type { Mapa } from '../motor/tipos';
import type { ArquivoDoMapa } from '../shared/mapas';
import { chaveDoRegistro, gravarRegistro, type RegistroLocal } from './armazenamento';
import { ErroNuvem, nuvem, versaoDoConflito } from './nuvem';

export type EstadoSalvamento = 'salvo' | 'salvando' | 'pendente' | 'conflito' | 'erro';

/** O que precisa ser salvo agora. */
export interface Fotografia {
  mapa: Mapa;
  imagem: Blob | null;
  nevoa: Blob | null;
  memoria: Blob | null;
}

/** Espera depois da última alteração antes de salvar. */
const ESPERA_MS = 1500;
/** Sem conexão, tenta de novo a cada 30 s (e logo que o navegador avisa que voltou). */
const NOVA_TENTATIVA_MS = 30_000;

async function resumo(b: Blob): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', await b.arrayBuffer());
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export class Salvamento {
  private campanhaId: string | null = null;
  /** Mapa que está sendo salvo: uma fotografia de outro mapa nunca é gravada no lugar dele. */
  private mapaId: string | null = null;
  private versao = 0;
  private agendado: number | null = null;
  private tentativa: number | null = null;
  private emAndamento: Promise<void> | null = null;
  /** Último conteúdo enviado de cada arquivo (resumo → chave no R2), para não reenviar o mesmo. */
  private enviados: Partial<Record<ArquivoDoMapa, { resumo: string; chave: string }>> = {};
  private _estado: EstadoSalvamento = 'salvo';

  aoMudarEstado: ((e: EstadoSalvamento, detalhe: string) => void) | null = null;

  constructor(private readonly fotografar: () => Promise<Fotografia | null>) {
    window.addEventListener('online', () => this.agendar(0));
  }

  get estado(): EstadoSalvamento {
    return this._estado;
  }

  /** Nada esperando para salvar nem sendo enviado: dá para trocar o mapa pela versão da nuvem. */
  get ocioso(): boolean {
    return this._estado === 'salvo' && this.agendado === null && this.emAndamento === null;
  }

  /** Mapa que está sendo salvo agora. */
  get mapaAtual(): string | null {
    return this.mapaId;
  }

  get versaoNaNuvem(): number {
    return this.versao;
  }

  private mudar(e: EstadoSalvamento, detalhe: string): void {
    this._estado = e;
    this.aoMudarEstado?.(e, detalhe);
  }

  /** Passa a salvar este mapa, a partir da versão da nuvem indicada (0 = mapa novo). */
  iniciar(campanhaId: string, mapaId: string, versao: number, pendente: boolean): void {
    this.parar();
    this.campanhaId = campanhaId;
    this.mapaId = mapaId;
    this.versao = versao;
    this.enviados = {};
    if (pendente) {
      this.mudar('pendente', 'Há alterações deste aparelho a enviar.');
      this.agendar(0);
    } else this.mudar('salvo', 'Salvo na nuvem.');
  }

  parar(): void {
    if (this.agendado !== null) clearTimeout(this.agendado);
    if (this.tentativa !== null) clearTimeout(this.tentativa);
    this.agendado = null;
    this.tentativa = null;
    this.campanhaId = null;
    this.mapaId = null;
  }

  /** Avisa que algo mudou. */
  agendar(espera = ESPERA_MS): void {
    if (!this.campanhaId || this._estado === 'conflito') return;
    if (this.agendado !== null) clearTimeout(this.agendado);
    this.agendado = window.setTimeout(() => {
      this.agendado = null;
      void this.salvar();
    }, espera);
  }

  /**
   * Salva agora (por exemplo, antes de trocar de mapa). Se já houver um envio em andamento, espera ele
   * terminar e salva de novo o estado atual: o que mudou durante aquele envio também vai. Só volta quando
   * tudo o que foi feito até a chamada estiver salvo (ou guardado neste aparelho, sem conexão).
   */
  async salvar(): Promise<void> {
    if (this.agendado !== null) {
      clearTimeout(this.agendado);
      this.agendado = null;
    }
    while (this.emAndamento) await this.emAndamento.catch(() => undefined);
    const envio = this.executar();
    this.emAndamento = envio;
    try {
      await envio;
    } finally {
      if (this.emAndamento === envio) this.emAndamento = null;
    }
  }

  /** Conflito: grava a versão deste aparelho por cima da que está na nuvem. */
  async sobrescrever(versaoAtual: number): Promise<void> {
    this.versao = versaoAtual;
    this.mudar('pendente', 'Enviando a versão deste aparelho…');
    await this.salvar();
  }

  private async executar(): Promise<void> {
    const c = this.campanhaId;
    if (!c) return;
    const f = await this.fotografar();
    if (!f || f.mapa.id !== this.mapaId || this.campanhaId !== c) return;
    const registro: RegistroLocal = {
      chave: chaveDoRegistro(c, f.mapa.id),
      campanhaId: c,
      mapa: f.mapa,
      versao: this.versao,
      imagem: f.imagem,
      nevoa: f.nevoa,
      memoria: f.memoria,
      pendente: true,
      atualizadoEm: Date.now(),
    };
    // Primeiro, a cópia local: se a conexão cair agora, nada se perde.
    try {
      await gravarRegistro(registro);
    } catch {
      /* sem armazenamento local: segue só com a nuvem */
    }
    this.mudar('salvando', 'Salvando…');
    try {
      const chave = async (tipo: ArquivoDoMapa, b: Blob | null): Promise<string | null> => {
        if (!b) return null;
        const r = await resumo(b);
        const ja = this.enviados[tipo];
        if (ja?.resumo === r) return ja.chave;
        const k = await nuvem.enviarArquivo(c, f.mapa.id, tipo, b);
        this.enviados[tipo] = { resumo: r, chave: k };
        return k;
      };
      const [imagemKey, nevoaKey, memoriaKey] = await Promise.all([
        chave('imagem', f.imagem),
        chave('nevoa', f.nevoa),
        chave('memoria', f.memoria),
      ]);
      const r = await nuvem.gravarMapa(c, f.mapa.id, {
        ordem: 0,
        mapa: f.mapa,
        imagemKey,
        nevoaKey,
        memoriaKey,
        versaoBase: this.versao,
      });
      if (this.campanhaId !== c) return;
      this.versao = r.versao;
      await gravarRegistro({ ...registro, versao: r.versao, pendente: false }).catch(
        () => undefined,
      );
      this.mudar('salvo', 'Salvo na nuvem.');
    } catch (e) {
      if (!(e instanceof ErroNuvem)) throw e;
      if (e.semConexao) {
        this.mudar('pendente', 'Sem conexão: salvo neste aparelho. Envio quando a conexão voltar.');
        if (this.tentativa !== null) clearTimeout(this.tentativa);
        this.tentativa = window.setTimeout(() => this.agendar(0), NOVA_TENTATIVA_MS);
      } else if (e.status === 409) {
        this.mudar(
          'conflito',
          `Este mapa foi alterado em outro aparelho (versão ${versaoDoConflito(e)} na nuvem).`,
        );
        this.conflito = versaoDoConflito(e);
      } else this.mudar('erro', `Não foi possível salvar: ${e.message}`);
    }
  }

  /** Versão da nuvem no último conflito (para o mestre escolher sobrescrever). */
  conflito = 0;
}
