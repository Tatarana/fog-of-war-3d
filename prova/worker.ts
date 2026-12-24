/** Prova técnica (temporária): o Worker abre o navegador remoto e devolve as medidas da página. */
import puppeteer from '@cloudflare/puppeteer';

interface EnvProva {
  NAVEGADOR: Parameters<typeof puppeteer.launch>[0];
  CHAVE: string;
}

export default {
  async fetch(req: Request, env: EnvProva): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname !== '/medir' || req.headers.get('X-Chave') !== env.CHAVE)
      return new Response(null, { status: 404 });
    const t0 = Date.now();
    try {
      const b = await puppeteer.launch(env.NAVEGADOR);
      const abriu = Date.now() - t0;
      try {
        const p = await b.newPage();
        await p.goto(url.origin + '/');
        await p.waitForFunction('typeof window.medir === "function"');
        const pagina = Date.now() - t0;
        const medidas = await p.evaluate('window.medir()');
        return Response.json({ ok: true, abriu, pagina, total: Date.now() - t0, medidas });
      } finally {
        await b.close();
      }
    } catch (e) {
      return Response.json({ ok: false, ms: Date.now() - t0, erro: String(e) }, { status: 500 });
    }
  },
};
