/**
 * Worker do fog-of-war-3d: login, sessões, campanhas e mapas na nuvem (parte 1e) e a sala ao vivo com os
 * notebooks de jogador (etapa 4). Portado do `fog-of-war-cloud`.
 */
import type { Usuario } from '../shared/api';
import {
  criarToken,
  enviarArquivoDoProjeto,
  listarTokens,
  registrarProjeto,
  revogarToken,
  usuarioDoToken,
  versaoDoMapa,
} from './agente';
import { FERRAMENTAS, INFO_DO_SERVIDOR } from './agente-ferramentas';
import { criarCampanha, eu, verCampanha } from './campanhas';
import { responderMcp } from './mcp/protocolo';
import { entrarDev, listarUsuariosDev } from './dev';
import { baixarFoto, enviarFoto } from './fotos';
import { campanhasDoFow, mapaDoFow } from './fow';
import { googleConfigurado, iniciarGoogle, retornoGoogle } from './google';
import { ErroHttp, encontrarRota, erro, json, origemPermitida, rota, type Rota } from './http';
import {
  apagarMapa,
  baixarArquivo,
  enviarArquivo,
  gravarMapa,
  listarMapas,
  verMapa,
} from './mapas';
import { atenderPagina, receberImagem } from './preparo';
import { cookieApagado, revogarSessao, revogarTodas, sessaoAtual } from './sessoes';
import {
  conectarMestre,
  conectarTela,
  confirmarTela,
  estadoDaTela,
  iniciarPareamento,
  listarTelas,
  revogarTela,
} from './telas';

export { Mesa } from './mesa';

interface Contexto {
  req: Request;
  env: Env;
  url: URL;
  /** Usuário logado; rotas autenticadas só rodam com ele presente. */
  usuario: Usuario;
}

/** Confere se o banco e o armazenamento respondem. */
async function saude(env: Env): Promise<Response> {
  const [d1, r2] = await Promise.all([
    env.DB.prepare('SELECT count(*) AS campanhas FROM campanhas').first<{ campanhas: number }>(),
    env.ARQUIVOS.list({ limit: 1 }),
  ]);
  return json({
    ok: true,
    d1: { campanhas: d1?.campanhas ?? 0 },
    r2: { temArquivos: r2.objects.length > 0 },
  });
}

/** Rotas que exigem login. */
const AUTENTICADAS: Rota<Contexto>[] = [
  rota('GET', '/api/eu', ({ env, usuario }) => eu(env, usuario)),
  rota('POST', '/api/sair', async ({ env, req }) => {
    await revogarSessao(env, req);
    return json({ ok: true }, 200, { 'Set-Cookie': cookieApagado() });
  }),
  rota('POST', '/api/sair-de-todos', async ({ env, usuario }) => {
    await revogarTodas(env, usuario.id);
    return json({ ok: true }, 200, { 'Set-Cookie': cookieApagado() });
  }),
  rota('POST', '/api/campanhas', ({ env, req, usuario }) => criarCampanha(env, req, usuario)),
  rota('GET', '/api/campanhas/:id', ({ env, usuario }, p) => verCampanha(env, p['id']!, usuario)),
  rota('GET', '/api/campanhas/:id/mapas', ({ env, usuario }, p) =>
    listarMapas(env, p['id']!, usuario),
  ),
  rota('GET', '/api/campanhas/:id/mapas/:mapa', ({ env, usuario }, p) =>
    verMapa(env, p['id']!, p['mapa']!, usuario),
  ),
  rota('PUT', '/api/campanhas/:id/mapas/:mapa', ({ env, req, usuario }, p) =>
    gravarMapa(env, req, p['id']!, p['mapa']!, usuario),
  ),
  rota('DELETE', '/api/campanhas/:id/mapas/:mapa', ({ env, usuario }, p) =>
    apagarMapa(env, p['id']!, p['mapa']!, usuario),
  ),
  rota('PUT', '/api/campanhas/:id/mapas/:mapa/arquivos/:tipo', ({ env, req, usuario }, p) =>
    enviarArquivo(env, req, p['id']!, p['mapa']!, p['tipo']!, usuario),
  ),
  rota('GET', '/api/campanhas/:id/mapas/:mapa/arquivos/:tipo', ({ env, usuario }, p) =>
    baixarArquivo(env, p['id']!, p['mapa']!, p['tipo']!, usuario),
  ),
  rota('PUT', '/api/campanhas/:id/fotos', ({ env, req, usuario }, p) =>
    enviarFoto(env, req, p['id']!, usuario),
  ),
  rota('GET', '/api/campanhas/:id/fotos/:hash', ({ env, usuario }, p) =>
    baixarFoto(env, p['id']!, p['hash']!, usuario),
  ),
  rota('PUT', '/api/campanhas/:id/mapas/:mapa/projeto/arquivos/:nome', ({ env, req, usuario }, p) =>
    enviarArquivoDoProjeto(env, req, p['id']!, p['mapa']!, p['nome']!, usuario),
  ),
  rota('POST', '/api/campanhas/:id/mapas/:mapa/projeto', ({ env, usuario }, p) =>
    registrarProjeto(env, p['id']!, p['mapa']!, usuario),
  ),
  rota('GET', '/api/campanhas/:id/mapas/:mapa/versao', ({ env, usuario }, p) =>
    versaoDoMapa(env, p['id']!, p['mapa']!, usuario),
  ),
  rota('GET', '/api/fow/campanhas', ({ env, usuario, url }) => campanhasDoFow(env, usuario, url)),
  rota('GET', '/api/fow/campanhas/:id/mapas/:mapa', ({ env, usuario, url }, p) =>
    mapaDoFow(env, usuario, url, p['id']!, p['mapa']!),
  ),
  rota('GET', '/api/agente/tokens', ({ env, usuario }) => listarTokens(env, usuario)),
  rota('POST', '/api/agente/tokens', ({ env, req, usuario }) => criarToken(env, req, usuario)),
  rota('DELETE', '/api/agente/tokens/:token', ({ env, usuario }, p) =>
    revogarToken(env, p['token']!, usuario),
  ),
  rota('GET', '/api/campanhas/:id/ao-vivo', ({ env, req, usuario }, p) =>
    conectarMestre(env, req, p['id']!, usuario),
  ),
  rota('GET', '/api/campanhas/:id/telas', ({ env, usuario }, p) =>
    listarTelas(env, p['id']!, usuario),
  ),
  rota('POST', '/api/campanhas/:id/telas', ({ env, req, usuario }, p) =>
    confirmarTela(env, req, p['id']!, usuario),
  ),
  rota('DELETE', '/api/campanhas/:id/telas/:tela', ({ env, usuario }, p) =>
    revogarTela(env, p['id']!, p['tela']!, usuario),
  ),
];

async function atenderMcp(req: Request, env: Env): Promise<Response> {
  const usuario = await usuarioDoToken(env, req);
  if (!usuario)
    return json(
      {
        erro: 'Token do agente ausente ou inválido. Crie um no Fog 3D (painel “Agente de IA”) e envie em Authorization: Bearer.',
      },
      401,
      { 'WWW-Authenticate': 'Bearer realm="fog-of-war-3d"' },
    );
  return responderMcp(req, FERRAMENTAS, { env, usuario }, INFO_DO_SERVIDOR);
}

async function atender(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const { pathname } = url;

  // Agente de IA (etapa 6): MCP com token pessoal, sem cookie. O MCP confere a origem por conta própria.
  if (pathname === '/mcp') return atenderMcp(req, env);

  // Projeto criado pelo agente: tokens próprios e curtos, sem cookie; por isso não dependem da origem.
  const envio = /^\/api\/envio\/([\w-]+)$/.exec(pathname);
  if (envio) return receberImagem(env, req, envio[1]!);
  if (pathname === '/api/preparo' || pathname.startsWith('/api/preparo/'))
    return atenderPagina(env, req, pathname);

  if (!origemPermitida(req)) return erro(403, 'Origem não permitida.');

  if (pathname === '/api/saude' && req.method === 'GET') return saude(env);
  if (pathname === '/api/auth/dev' && req.method === 'GET') return listarUsuariosDev(env, url);
  if (pathname === '/api/auth/provedores' && req.method === 'GET')
    return json({ google: googleConfigurado(env) });
  if (pathname === '/api/auth/google' && req.method === 'GET') return iniciarGoogle(env, url);
  if (pathname === '/api/auth/google/callback' && req.method === 'GET')
    return retornoGoogle(env, req, url);
  if (pathname === '/api/auth/dev/entrar' && req.method === 'POST') return entrarDev(env, req, url);
  // Notebooks de jogador: entram pelo token da tela, sem login.
  if (pathname === '/api/telas/pareamentos' && req.method === 'POST')
    return iniciarPareamento(env, req);
  if (pathname === '/api/telas/eu' && req.method === 'GET') return estadoDaTela(env, req);
  if (pathname === '/api/telas/ao-vivo' && req.method === 'GET') return conectarTela(env, req);

  const achada = encontrarRota(AUTENTICADAS, req.method, url);
  if (achada === 'metodo') return erro(405, 'Método não permitido.');
  if (!achada) return erro(404, 'Não encontrado.');

  const sessao = await sessaoAtual(env, req);
  if (!sessao) return erro(401, 'Faça login.');
  const resposta = await achada.rota.executar(
    { req, env, url, usuario: sessao.usuario },
    achada.params,
  );
  if (sessao.renovarCookie && !resposta.headers.has('Set-Cookie')) {
    const r = new Response(resposta.body, resposta);
    r.headers.append('Set-Cookie', sessao.renovarCookie);
    return r;
  }
  return resposta;
}

export default {
  async fetch(req, env): Promise<Response> {
    try {
      return await atender(req, env);
    } catch (e) {
      if (e instanceof ErroHttp) return erro(e.status, e.message);
      console.error(e);
      return erro(500, 'Erro interno.');
    }
  },
} satisfies ExportedHandler<Env>;
