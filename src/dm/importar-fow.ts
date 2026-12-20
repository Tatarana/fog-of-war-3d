/**
 * "Abrir em 3D" no fog-of-war cloud: o cloud abre esta página com `?de=fow` e entrega o mapa pelo navegador
 * (`postMessage`), sem passar por nenhum servidor.
 *
 * 1. Esta página avisa a aba que a abriu que está pronta (`fow3d:pronto`).
 * 2. O cloud responde com o arquivo `.nevoa` do mapa (`fow3d:mapa`), endereçado só a esta origem.
 * 3. Esta página só aceita a mensagem da aba que a abriu e se ela vier do endereço do cloud.
 *
 * O arquivo recebido fica guardado neste aparelho até ser importado: o login com o Google recarrega a página
 * e corta a ligação com a aba do cloud, então o mapa é recebido antes do login.
 */

/** Endereços do fog-of-war cloud de onde um mapa pode vir. */
export const ORIGENS_DO_FOW: readonly string[] = import.meta.env.DEV
  ? ['http://localhost:5173', 'http://127.0.0.1:5173']
  : ['https://fog-of-war.fog-of-war.workers.dev'];

export const PARAMETRO_DO_LINK = 'de';
export const VALOR_DO_LINK = 'fow';
const ESPERA_MS = 20_000;

interface MensagemDoMapa {
  tipo: 'fow3d:mapa';
  arquivo: ArrayBuffer;
}

const ehMensagemDoMapa = (d: unknown): d is MensagemDoMapa =>
  !!d &&
  typeof d === 'object' &&
  (d as { tipo?: unknown }).tipo === 'fow3d:mapa' &&
  (d as { arquivo?: unknown }).arquivo instanceof ArrayBuffer;

// ---------- Guarda do arquivo recebido ----------

const BANCO = 'fog-of-war-3d-importacao';
const LOJA = 'pendente';
const CHAVE = 'fow';

function abrirBanco(): Promise<IDBDatabase> {
  return new Promise((ok, falha) => {
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(LOJA);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => falha(r.error ?? new Error('IndexedDB indisponível.'));
  });
}

async function operar<T>(
  modo: IDBTransactionMode,
  fazer: (l: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await abrirBanco();
  try {
    return await new Promise((ok, falha) => {
      const t = db.transaction(LOJA, modo);
      const r = fazer(t.objectStore(LOJA));
      t.oncomplete = () => ok(r.result);
      t.onerror = () => falha(t.error ?? new Error('Falha no armazenamento local.'));
    });
  } finally {
    db.close();
  }
}

export const guardarPendente = async (arquivo: Blob): Promise<void> => {
  await operar('readwrite', (l) => l.put(arquivo, CHAVE));
};

export const lerPendente = (): Promise<Blob | null> =>
  operar('readonly', (l) => l.get(CHAVE) as IDBRequest<Blob | undefined>)
    .then((b) => b ?? null)
    .catch(() => null);

export const apagarPendente = async (): Promise<void> => {
  await operar('readwrite', (l) => l.delete(CHAVE)).catch(() => undefined);
};

// ---------- Receber pelo link ----------

/** A página foi aberta pelo botão "Abrir em 3D" do cloud? */
export const abertaPeloLink = (): boolean =>
  new URLSearchParams(location.search).get(PARAMETRO_DO_LINK) === VALOR_DO_LINK;

/** Tira o `?de=fow` do endereço, para recarregar a página não pedir o mapa de novo. */
function limparEndereco(): void {
  const url = new URL(location.href);
  url.searchParams.delete(PARAMETRO_DO_LINK);
  history.replaceState(null, '', url.pathname + url.search + url.hash);
}

/**
 * Recebe o mapa da aba do cloud e o guarda neste aparelho. Devolve o arquivo, ou `null` se não veio
 * (página não aberta pelo link, aba do cloud fechada, tempo esgotado).
 */
export async function receberDoFow(): Promise<Blob | null> {
  if (!abertaPeloLink()) return null;
  limparEndereco();
  const quem = window.opener as Window | null;
  if (!quem) return null;
  const arquivo = await new Promise<Blob | null>((ok) => {
    const fim = (b: Blob | null): void => {
      window.removeEventListener('message', aoReceber);
      clearTimeout(relogio);
      ok(b);
    };
    const aoReceber = (e: MessageEvent): void => {
      if (e.source !== quem || !ORIGENS_DO_FOW.includes(e.origin)) return;
      if (!ehMensagemDoMapa(e.data)) return;
      fim(new Blob([e.data.arquivo]));
    };
    const relogio = window.setTimeout(() => fim(null), ESPERA_MS);
    window.addEventListener('message', aoReceber);
    // O aviso não leva dado nenhum; a origem de quem abriu ainda é desconhecida, por isso cada endereço
    // permitido recebe o aviso (o navegador só entrega ao que for o da aba).
    for (const origem of ORIGENS_DO_FOW) quem.postMessage({ tipo: 'fow3d:pronto' }, origem);
  });
  if (arquivo) await guardarPendente(arquivo).catch(() => undefined);
  return arquivo;
}
