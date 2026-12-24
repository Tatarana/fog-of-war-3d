/** Prova técnica (temporária): mede o preparo da imagem de exemplo no navegador remoto da Cloudflare. */
import {
  acharColunasNaImagem,
  classificarPiso,
  exemplosAutomaticos,
  tamanhoDoProjeto,
} from '../src/motor';
import { desenharMapaDeExemplo } from '../src/dm/exemplo';
import { celulasDoMapa, detectarGridNoCanvas } from '../src/dm/leitura';
import { gerarArquivosDoProjeto } from '../src/dm/projeto-ia';

async function medir(): Promise<unknown> {
  const t: Record<string, number> = {};
  let a = performance.now();
  const marca = (n: string): void => {
    const b = performance.now();
    t[n] = Math.round(b - a);
    a = b;
  };
  const canvas = desenharMapaDeExemplo();
  marca('desenhar');
  const grid = detectarGridNoCanvas(canvas, canvas.width);
  marca('grid');
  if (!grid) throw new Error('sem grid');
  const piso = {
    chave: '',
    larguraPx: canvas.width,
    alturaPx: canvas.height,
    alinhamento: grid.alinhamento,
  };
  const tam = tamanhoDoProjeto(piso);
  const r = await gerarArquivosDoProjeto(canvas, grid.alinhamento, tam.largura, tam.altura);
  marca('trechos');
  const c = celulasDoMapa(canvas, piso);
  const ex = c && exemplosAutomaticos(c);
  if (c && ex) {
    const m = classificarPiso(c, ex);
    marca('piso');
    if (c.brilho) acharColunasNaImagem(c.brilho, m, c.colunas, c.linhas);
    marca('colunas');
  }
  return {
    navegador: navigator.userAgent,
    nucleos: navigator.hardwareConcurrency,
    webgl: !!document.createElement('canvas').getContext('webgl2'),
    tam,
    grid: grid.alinhamento,
    arquivos: r.arquivos.size,
    t,
  };
}
(window as unknown as { medir: typeof medir }).medir = medir;
