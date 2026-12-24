/**
 * Navegador remoto da Cloudflare (Browser Run): abre a página de preparo, que lê a imagem no lugar do Worker
 * (o Worker não decodifica JPEG e tem pouca CPU por pedido). Só existe em produção; no ambiente local, ou se a
 * cota acabar, quem chama oferece o link da página.
 */

/** Espera máxima pela página. */
const ESPERA_MS = 90_000;

/** Abre `url`, espera a página dizer que terminou e fecha. Devolve `false` se não houver navegador remoto. */
export async function abrirNoNavegadorRemoto(env: Env, url: string): Promise<boolean> {
  if (!env.NAVEGADOR) return false;
  // Importado só aqui: a biblioteca é grande e as outras rotas não precisam dela.
  const { default: puppeteer } = await import('@cloudflare/puppeteer');
  const navegador = await puppeteer.launch(env.NAVEGADOR);
  try {
    const pagina = await navegador.newPage();
    await pagina.goto(url);
    await pagina.waitForFunction('!!document.body.dataset.fim', { timeout: ESPERA_MS });
    return true;
  } finally {
    await navegador.close();
  }
}
