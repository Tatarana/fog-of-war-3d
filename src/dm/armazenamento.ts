/**
 * Cópia local dos mapas (IndexedDB), para a sessão continuar sem internet e nada se perder se a conexão cair
 * (decisão 12). A nuvem é a referência; aqui fica a última versão de cada mapa aberto neste aparelho, com uma
 * marca de "pendente" enquanto não chegou à nuvem.
 */
import type { Mapa } from '../motor/tipos';
import type { RespostaEu } from '../shared/api';

export interface RegistroLocal {
  /** `${campanhaId}/${mapaId}` */
  chave: string;
  campanhaId: string;
  mapa: Mapa;
  /** Versão da nuvem em que esta cópia se baseia (0 = ainda não existe na nuvem). */
  versao: number;
  imagem: Blob | null;
  nevoa: Blob | null;
  memoria: Blob | null;
  /** Há alterações que ainda não chegaram à nuvem. */
  pendente: boolean;
  atualizadoEm: number;
}

const BANCO = 'fog-of-war-3d';
const LOJA = 'mapas';
const CHAVE_EU = 'fog-of-war-3d/eu';

export const chaveDoRegistro = (campanhaId: string, mapaId: string): string =>
  `${campanhaId}/${mapaId}`;

let aberto: Promise<IDBDatabase> | null = null;

function abrir(): Promise<IDBDatabase> {
  aberto ??= new Promise((ok, falha) => {
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => {
      const loja = r.result.createObjectStore(LOJA, { keyPath: 'chave' });
      loja.createIndex('campanha', 'campanhaId');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => falha(r.error ?? new Error('IndexedDB indisponível.'));
  });
  return aberto;
}

async function operacao<T>(
  modo: IDBTransactionMode,
  fazer: (loja: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await abrir();
  return new Promise((ok, falha) => {
    const t = db.transaction(LOJA, modo);
    const r = fazer(t.objectStore(LOJA));
    t.oncomplete = () => ok(r.result);
    t.onerror = () => falha(t.error ?? new Error('Falha no armazenamento local.'));
  });
}

export const lerRegistro = (chave: string): Promise<RegistroLocal | undefined> =>
  operacao('readonly', (l) => l.get(chave) as IDBRequest<RegistroLocal | undefined>);

export const gravarRegistro = async (r: RegistroLocal): Promise<void> => {
  await operacao('readwrite', (l) => l.put(r));
};

export const apagarRegistro = async (chave: string): Promise<void> => {
  await operacao('readwrite', (l) => l.delete(chave));
};

export const registrosDaCampanha = (campanhaId: string): Promise<RegistroLocal[]> =>
  operacao(
    'readonly',
    (l) => l.index('campanha').getAll(campanhaId) as IDBRequest<RegistroLocal[]>,
  );

/** Última resposta de /api/eu, para mostrar campanhas e mapas sem internet. */
export function guardarEu(eu: RespostaEu | null): void {
  try {
    if (eu) localStorage.setItem(CHAVE_EU, JSON.stringify(eu));
    else localStorage.removeItem(CHAVE_EU);
  } catch {
    /* armazenamento cheio ou bloqueado: segue sem */
  }
}

export function euGuardado(): RespostaEu | null {
  try {
    const v = localStorage.getItem(CHAVE_EU);
    return v ? (JSON.parse(v) as RespostaEu) : null;
  } catch {
    return null;
  }
}
