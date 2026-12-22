/**
 * Cliente da API do Worker (parte 1e). Os cookies de sessão vão sozinhos (mesma origem).
 */
import type { CampanhaResumo, RespostaEu, UsuarioDev } from '../shared/api';
import type { CampanhaDoFow } from '../shared/fow';
import type { TokenDoAgente } from '../shared/projeto-ia';
import type {
  ArquivoDoMapa,
  ConflitoMapa,
  MapaCompleto,
  MapaResumo,
  PedidoGravarMapa,
  RespostaGravarMapa,
} from '../shared/mapas';

/** Erro da API, com o status HTTP. Status 0 = sem conexão. */
export class ErroNuvem extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
    readonly corpo: unknown = null,
  ) {
    super(mensagem);
    this.name = 'ErroNuvem';
  }

  get semConexao(): boolean {
    return this.status === 0;
  }
}

async function pedir(caminho: string, init: RequestInit = {}): Promise<Response> {
  let r: Response;
  try {
    r = await fetch(caminho, { credentials: 'same-origin', ...init });
  } catch {
    throw new ErroNuvem(0, 'Sem conexão com o servidor.');
  }
  if (!r.ok) {
    let corpo: unknown = null;
    try {
      corpo = await r.json();
    } catch {
      /* sem corpo */
    }
    const msg = (corpo as { erro?: string } | null)?.erro ?? `Erro ${r.status}.`;
    throw new ErroNuvem(r.status, msg, corpo);
  }
  return r;
}

const jsonDe = async <T>(r: Promise<Response>): Promise<T> => (await r).json() as Promise<T>;

const enviarJson = (metodo: string, corpo: unknown): RequestInit => ({
  method: metodo,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(corpo),
});

export const nuvem = {
  /** `null` se não houver sessão. */
  async eu(): Promise<RespostaEu | null> {
    try {
      return await jsonDe<RespostaEu>(pedir('/api/eu'));
    } catch (e) {
      if (e instanceof ErroNuvem && e.status === 401) return null;
      throw e;
    }
  },
  provedores: (): Promise<{ google: boolean }> => jsonDe(pedir('/api/auth/provedores')),
  /** Usuários do login de teste; vazio fora do ambiente local. */
  async usuariosDev(): Promise<UsuarioDev[]> {
    try {
      return await jsonDe<UsuarioDev[]>(pedir('/api/auth/dev'));
    } catch {
      return [];
    }
  },
  entrarDev: (email: string): Promise<unknown> =>
    jsonDe(pedir('/api/auth/dev/entrar', enviarJson('POST', { email }))),
  sair: (): Promise<unknown> => jsonDe(pedir('/api/sair', { method: 'POST' })),
  criarCampanha: (nome: string): Promise<CampanhaResumo> =>
    jsonDe(pedir('/api/campanhas', enviarJson('POST', { nome }))),
  mapas: (c: string): Promise<MapaResumo[]> => jsonDe(pedir(`/api/campanhas/${c}/mapas`)),
  mapa: (c: string, m: string): Promise<MapaCompleto> =>
    jsonDe(pedir(`/api/campanhas/${c}/mapas/${m}`)),
  async apagarMapa(c: string, m: string): Promise<void> {
    await pedir(`/api/campanhas/${c}/mapas/${m}`, { method: 'DELETE' });
  },
  /** Envia um arquivo e devolve a chave no R2 (o servidor deduplica pelo conteúdo). */
  async enviarArquivo(c: string, m: string, tipo: ArquivoDoMapa, dados: Blob): Promise<string> {
    const r = await jsonDe<{ chave: string }>(
      pedir(`/api/campanhas/${c}/mapas/${m}/arquivos/${tipo}`, {
        method: 'PUT',
        headers: { 'Content-Type': dados.type || 'application/octet-stream' },
        body: dados,
      }),
    );
    return r.chave;
  },
  async baixarArquivo(c: string, m: string, tipo: ArquivoDoMapa): Promise<Blob | null> {
    try {
      return await (await pedir(`/api/campanhas/${c}/mapas/${m}/arquivos/${tipo}`)).blob();
    } catch (e) {
      if (e instanceof ErroNuvem && e.status === 404) return null;
      throw e;
    }
  },
  /** Grava o mapa. Conflito (409) vira `ErroNuvem` com a versão atual em `corpo`. */
  gravarMapa: (c: string, m: string, p: PedidoGravarMapa): Promise<RespostaGravarMapa> =>
    jsonDe(pedir(`/api/campanhas/${c}/mapas/${m}`, enviarJson('PUT', p))),
  /** Guarda a foto recortada de uma miniatura na campanha; devolve o hash (etapa 5). */
  async enviarFoto(c: string, foto: Blob): Promise<string> {
    const r = await jsonDe<{ hash: string }>(
      pedir(`/api/campanhas/${c}/fotos`, {
        method: 'PUT',
        headers: { 'Content-Type': foto.type || 'application/octet-stream' },
        body: foto,
      }),
    );
    return r.hash;
  },
  async baixarFoto(c: string, hash: string): Promise<Blob | null> {
    try {
      return await (await pedir(`/api/campanhas/${c}/fotos/${hash}`)).blob();
    } catch (e) {
      if (e instanceof ErroNuvem && e.status === 404) return null;
      throw e;
    }
  },
  /** Notebooks de jogador pareados com a campanha (etapa 4). */
  telas: (c: string): Promise<{ telas: TelaPareada[] }> =>
    jsonDe(pedir(`/api/campanhas/${c}/telas`)),
  parearTela: (c: string, codigo: string, nome: string): Promise<TelaPareada> =>
    jsonDe(pedir(`/api/campanhas/${c}/telas`, enviarJson('POST', { codigo, nome }))),
  async desconectarTela(c: string, tela: string): Promise<void> {
    await pedir(`/api/campanhas/${c}/telas/${tela}`, { method: 'DELETE' });
  },
  /* ---------- projeto de IA (etapa 6) ---------- */
  async enviarArquivoDoProjeto(c: string, m: string, nome: string, dados: Blob): Promise<void> {
    await pedir(`/api/campanhas/${c}/mapas/${m}/projeto/arquivos/${nome}`, {
      method: 'PUT',
      headers: { 'Content-Type': dados.type || 'application/octet-stream' },
      body: dados,
    });
  },
  registrarProjeto: (c: string, m: string): Promise<{ codigo: string }> =>
    jsonDe(pedir(`/api/campanhas/${c}/mapas/${m}/projeto`, { method: 'POST' })),
  versaoDoMapa: (c: string, m: string): Promise<{ versao: number }> =>
    jsonDe(pedir(`/api/campanhas/${c}/mapas/${m}/versao`)),
  tokensDoAgente: (): Promise<TokenDoAgente[]> => jsonDe(pedir('/api/agente/tokens')),
  criarTokenDoAgente: (nome: string): Promise<TokenDoAgente & { token: string }> =>
    jsonDe(pedir('/api/agente/tokens', enviarJson('POST', { nome }))),
  async revogarTokenDoAgente(id: string): Promise<void> {
    await pedir(`/api/agente/tokens/${id}`, { method: 'DELETE' });
  },
  /** Importar direto do fog-of-war (cloud): campanhas e mapas da pessoa lá. */
  campanhasDoFow: (): Promise<CampanhaDoFow[]> => jsonDe(pedir('/api/fow/campanhas')),
  /** Um mapa do fog-of-war em `.nevoa`, trazido pelo servidor. */
  async mapaDoFow(c: string, m: string): Promise<Blob> {
    return (await pedir(`/api/fow/campanhas/${c}/mapas/${m}`)).blob();
  },
};

export interface TelaPareada {
  id: string;
  nome: string;
  criadoEm?: number;
  ultimoAcesso?: number | null;
}

export const versaoDoConflito = (e: ErroNuvem): number =>
  (e.corpo as ConflitoMapa | null)?.versaoAtual ?? 0;
