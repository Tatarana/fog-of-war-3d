/**
 * Página de preparo de um projeto criado pelo agente (MCP). Roda no navegador remoto da Cloudflare, sem
 * ninguém olhando, ou no navegador do mestre se ele abrir o link. Busca a imagem, acha o grid (ou usa o que o
 * agente pediu), gera os mesmos arquivos do Modo DM e avisa o Worker. Não usa WebGL, que o navegador remoto
 * não tem.
 */
import { tamanhoDoProjeto, type Alinhamento } from '../motor';
import { carregarImagem } from '../dm/imagem';
import { detectarGridNoCanvas, refinarGridNoCanvas } from '../dm/leitura';
import { gerarArquivosDoProjeto } from '../dm/projeto-ia';
import {
  ARQUIVO_DA_REGUA,
  CONFIANCA_DO_REFINO,
  LADO_MAXIMO_DO_PROJETO,
  type PedidoDeGrid,
  type ResultadoDoPreparo,
  type TarefaDePreparo,
} from '../shared/preparo';
import { desenharRegua } from './regua';

/** Maior lado do canvas lido; imagens maiores são reduzidas só para achar o grid. */
const LADO_DE_LEITURA = 8192;
const ENVIOS_AO_MESMO_TEMPO = 6;

const passo = (texto: string): void => {
  document.getElementById('passo')!.textContent = texto;
};

const token = location.hash.slice(1);
// Tira o token da barra de endereço e do histórico.
history.replaceState(null, '', location.pathname);

async function api(caminho: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const r = await fetch(`/api/preparo${caminho}`, { ...init, headers });
  if (r.ok) return r;
  const corpo = (await r.json().catch(() => null)) as { erro?: string } | null;
  throw new Error(corpo?.erro ?? `Erro ${r.status}.`);
}

const concluir = (r: ResultadoDoPreparo): Promise<Response> =>
  api('/concluir', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(r),
  });

const enviar = (nome: string, dados: Blob): Promise<Response> =>
  api(`/arquivos/${nome}`, { method: 'PUT', body: dados });

type GridEscolhido = Pick<
  Extract<ResultadoDoPreparo, { tipo: 'pronto' }>,
  'alinhamento' | 'origem' | 'confianca'
>;

/** Grid pedido pelo agente ou achado na imagem; `null` se não achou. */
function escolherGrid(
  canvas: HTMLCanvasElement,
  larguraPx: number,
  pedido: PedidoDeGrid | null,
): GridEscolhido | null {
  if (!pedido) {
    const a = detectarGridNoCanvas(canvas, larguraPx);
    return a?.confiavel
      ? { alinhamento: a.alinhamento, origem: 'achado', confianca: a.confianca }
      : null;
  }
  if (pedido.tipo === 'exato')
    return { alinhamento: pedido.alinhamento, origem: 'exato', confianca: null };
  const { de, ate, quadrados } = pedido;
  const chute: Alinhamento = {
    pxPorQuadrado: Math.max(Math.abs(ate[0] - de[0]), Math.abs(ate[1] - de[1])) / quadrados,
    origemX: Math.min(de[0], ate[0]),
    origemY: Math.min(de[1], ate[1]),
  };
  const fino = refinarGridNoCanvas(canvas, larguraPx, chute);
  if (fino && fino.confianca >= CONFIANCA_DO_REFINO)
    return { alinhamento: fino.alinhamento, origem: 'marca', confianca: fino.confianca };
  // A origem fica no primeiro quadrado da imagem, na mesma fase do canto marcado.
  const l = chute.pxPorQuadrado;
  return {
    alinhamento: { pxPorQuadrado: l, origemX: chute.origemX % l, origemY: chute.origemY % l },
    origem: 'marca_sem_refino',
    confianca: fino?.confianca ?? null,
  };
}

async function preparar(): Promise<string> {
  const tarefa = (await (await api('')).json()) as TarefaDePreparo;
  document.getElementById('nome')!.textContent = tarefa.nome;
  passo('Lendo a imagem…');
  const original = await (await api('/imagem')).blob();
  const { canvas, larguraPx, alturaPx } = await carregarImagem(original, LADO_DE_LEITURA);
  const grid = escolherGrid(canvas, larguraPx, tarefa.pedido);
  if (!grid) {
    await enviar(ARQUIVO_DA_REGUA, await desenharRegua(canvas, larguraPx, alturaPx));
    await concluir({ tipo: 'sem_grid', larguraPx, alturaPx });
    return 'O grid não foi achado. O agente vai marcá-lo.';
  }
  const { largura, altura } = tamanhoDoProjeto({
    chave: '',
    larguraPx,
    alturaPx,
    alinhamento: grid.alinhamento,
  });
  if (Math.max(largura, altura) > LADO_MAXIMO_DO_PROJETO)
    throw new Error(
      `O mapa teria ${largura} × ${altura} quadrados (máximo ${LADO_MAXIMO_DO_PROJETO}): o grid parece errado.`,
    );
  const fonte = await createImageBitmap(original);
  const { arquivos } = await gerarArquivosDoProjeto(
    fonte,
    grid.alinhamento,
    largura,
    altura,
    (feitos, total) => passo(`Preparando os trechos… ${feitos} de ${total}`),
  );
  fonte.close();
  // A régua serve de apoio se o agente precisar corrigir o grid.
  arquivos.set(ARQUIVO_DA_REGUA, await desenharRegua(canvas, larguraPx, alturaPx));
  const fila = [...arquivos];
  let enviados = 0;
  await Promise.all(
    Array.from({ length: ENVIOS_AO_MESMO_TEMPO }, async () => {
      for (let item = fila.pop(); item; item = fila.pop()) {
        await enviar(...item);
        passo(`Enviando os trechos… ${++enviados} de ${arquivos.size}`);
      }
    }),
  );
  await concluir({ tipo: 'pronto', larguraPx, alturaPx, ...grid });
  return 'Pronto. Pode fechar esta página e voltar ao agente.';
}

try {
  if (!token) throw new Error('Este link está incompleto. Peça outro ao agente.');
  passo(await preparar());
} catch (e) {
  const mensagem = e instanceof Error ? e.message : String(e);
  passo(`Não deu certo: ${mensagem}`);
  await concluir({ tipo: 'erro', mensagem }).catch(() => undefined);
}
document.body.dataset.fim = '1';
