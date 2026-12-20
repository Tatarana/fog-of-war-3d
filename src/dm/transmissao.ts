/**
 * Transmissão do Modo DM para a visão player (parte 1d). Monta a cena filtrada, os recortes de imagem e a
 * câmera, e manda pelo canal entre janelas do mesmo PC e, na etapa 4, pela sala ao vivo até os notebooks.
 * Nada sai sem passar pelo filtro (`motor/filtro.ts`).
 */
import { filtrarParaJogadores, novoSal, type Mapa, type Miniatura } from '../motor';
import {
  CANAL_LOCAL,
  VERSAO_PROTOCOLO,
  type CameraJogadores,
  type MensagemDaTela,
  type MensagemDoMestre,
} from '../shared/protocolo';
import type { SalaAoVivo } from './ao-vivo';
import type { ModoCorte } from './corte';
import type { Nevoa } from './nevoa';

/** O que a transmissão lê do resto do Modo DM. */
export interface FonteDaTransmissao {
  mapa(): Mapa | null;
  nevoa: Nevoa;
  piso(): HTMLCanvasElement | null;
  escondida(t: Miniatura): boolean;
  corte(): ModoCorte;
  /** Quantas luzes fazem sombra. */
  sombras(): number;
  /** A foto de uma miniatura, pelo hash (etapa 5). */
  foto(hash: string): Promise<Blob | null>;
  /** Câmera que a TV deve usar agora, conforme o modo escolhido pelo mestre. */
  camera(): CameraJogadores | null;
}

/** Intervalo mínimo entre dois envios de imagem, em milissegundos. */
const INTERVALO_IMAGENS_MS = 250;

export class Transmissao {
  private readonly canal = new BroadcastChannel(CANAL_LOCAL);
  private readonly sal = novoSal();
  private seq = 0;
  private ultimaImagem = 0;
  private imagensAgendadas: number | null = null;
  private enviandoImagens = false;
  private imagensPendentes = false;
  private telas = 0;
  /** Fotos já mandadas às telas abertas: cada uma vai uma vez (de novo quando uma tela entra). */
  private readonly fotosEnviadas = new Set<string>();

  /** Sala ao vivo dos notebooks de jogador, se houver. */
  rede: SalaAoVivo | null = null;

  /** Chamado quando uma TV abre ou fecha, com o número de telas abertas. */
  aoMudarTelas: ((n: number) => void) | null = null;

  constructor(private readonly fonte: FonteDaTransmissao) {
    this.canal.onmessage = (e: MessageEvent<MensagemDaTela>) => {
      if (e.data?.tipo === 'ola') {
        this.telas++;
        this.aoMudarTelas?.(this.telas);
        this.enviarTudo();
      } else if (e.data?.tipo === 'tchau') {
        this.telas = Math.max(0, this.telas - 1);
        this.aoMudarTelas?.(this.telas);
      }
    };
    window.addEventListener('pagehide', () => this.fim());
  }

  get telasAbertas(): number {
    return this.telas;
  }

  private enviar(m: MensagemDoMestre): void {
    this.canal.postMessage(m);
    this.rede?.enviar(m);
  }

  /** Cena, imagens e câmera, de uma vez (quando uma TV ou um notebook acaba de entrar). */
  enviarTudo(): void {
    this.fotosEnviadas.clear();
    this.enviarCena();
    this.agendarImagens(true);
    this.enviarCamera(false);
  }

  /** Manda a cena filtrada e agenda os recortes. Chamar a cada mudança do mapa ou da névoa. */
  atualizar(): void {
    this.enviarCena();
    this.agendarImagens();
  }

  enviarCena(): void {
    const mapa = this.fonte.mapa();
    if (!mapa) return;
    const a = this.fonte.nevoa.amostras();
    const cena = filtrarParaJogadores({
      mapa,
      descoberto: (x, y) => a.cobertura(x, y) < 128,
      escondida: (t) => this.fonte.escondida(t),
      escuridaoAtiva: this.fonte.nevoa.uniforms.uEscuridaoAtiva.value > 0,
      corte: this.fonte.corte(),
      sal: this.sal,
    });
    cena.sombras = this.fonte.sombras();
    this.enviar({ tipo: 'cena', versao: VERSAO_PROTOCOLO, seq: ++this.seq, cena });
    const novas = [...new Set(cena.miniaturas.flatMap((t) => (t.foto ? [t.foto] : [])))].filter(
      (h) => !this.fotosEnviadas.has(h),
    );
    if (novas.length) void this.enviarFotos(novas);
  }

  /** Até a foto chegar, a tela mostra um peão no lugar. */
  private async enviarFotos(hashes: string[]): Promise<void> {
    for (const h of hashes) this.fotosEnviadas.add(h);
    const fotos = (
      await Promise.all(
        hashes.map(async (hash) => {
          const foto = await this.fonte.foto(hash).catch(() => null);
          if (!foto) this.fotosEnviadas.delete(hash);
          return foto ? { hash, foto } : null;
        }),
      )
    ).filter((f): f is { hash: string; foto: Blob } => !!f);
    if (fotos.length) this.enviar({ tipo: 'fotos', versao: VERSAO_PROTOCOLO, fotos });
  }

  enviarCamera(animar: boolean): void {
    const camera = this.fonte.camera();
    if (camera) this.enviar({ tipo: 'camera', versao: VERSAO_PROTOCOLO, camera, animar });
  }

  fim(): void {
    this.enviar({ tipo: 'fim', versao: VERSAO_PROTOCOLO });
  }

  /** Recortar e codificar a imagem custa; sai no máximo a cada 250 ms, e nunca dois ao mesmo tempo. */
  private agendarImagens(agora = false): void {
    if (this.enviandoImagens) {
      this.imagensPendentes = true;
      return;
    }
    if (this.imagensAgendadas !== null) return;
    const espera = agora ? 0 : Math.max(0, INTERVALO_IMAGENS_MS - (Date.now() - this.ultimaImagem));
    this.imagensAgendadas = window.setTimeout(() => {
      this.imagensAgendadas = null;
      void this.enviarImagens();
    }, espera);
  }

  private async enviarImagens(): Promise<void> {
    const mapa = this.fonte.mapa();
    if (!mapa) return;
    this.enviandoImagens = true;
    this.ultimaImagem = Date.now();
    try {
      const imagens = await this.fonte.nevoa.recortesParaJogadores(mapa, this.fonte.piso());
      this.enviar({ tipo: 'imagens', versao: VERSAO_PROTOCOLO, seq: this.seq, imagens });
    } finally {
      this.enviandoImagens = false;
      if (this.imagensPendentes) {
        this.imagensPendentes = false;
        this.agendarImagens();
      }
    }
  }
}
