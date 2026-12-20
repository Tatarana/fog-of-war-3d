/**
 * Notebooks de jogador (etapa 4): pareamento por código e entrada na sala ao vivo. Portado do
 * `fog-of-war-cloud` (`worker/telas.ts` e `ao-vivo.ts`), sem o link aberto e sem as imagens pela API: aqui
 * as imagens já vão dentro das mensagens da sala.
 *
 * Pareamento:
 * 1. O notebook gera um token aleatório (só dele), envia o token e recebe um código de 6 dígitos (10 min).
 *    O banco guarda só o hash do token.
 * 2. O mestre digita o código e dá um nome ao notebook: ele passa a existir, preso à campanha.
 * 3. O notebook usa o token para saber se já foi pareado e para entrar na sala.
 *
 * O token nunca vai na URL: nas requisições HTTP vai em `Authorization: Bearer`, e no WebSocket no
 * subprotocolo (`Sec-WebSocket-Protocol: fog3d, <token>`), que o navegador envia como header.
 */
import type { Usuario } from '../shared/api';
import { SUBPROTOCOLO_TELA } from '../shared/ao-vivo';
import { exigirPapel, ID_VALIDO } from './campanhas';
import { TOKEN_VALIDO, sha256 } from './cripto';
import { sqlEvento } from './eventos';
import { ErroHttp, erro, json, lerJson } from './http';
import { HEADER_PAPEL, HEADER_PROTOCOLO, HEADER_TELA, HEADER_USUARIO } from './mesa';

export const VALIDADE_CODIGO = 10 * 60 * 1000;

/* ---------- identificação pelo token ---------- */

export type Identidade =
  | { tipo: 'tela'; telaId: string; nome: string; campanhaId: string; campanhaNome: string }
  | { tipo: 'pendente' };

/** Token da tela em `Authorization: Bearer` ou no subprotocolo do WebSocket. */
export function tokenDaRequisicao(req: Request): string | null {
  const auth = req.headers.get('Authorization');
  if (auth?.startsWith('Bearer ')) {
    const t = auth.slice(7).trim();
    return TOKEN_VALIDO.test(t) ? t : null;
  }
  const protocolos = (req.headers.get('Sec-WebSocket-Protocol') ?? '')
    .split(',')
    .map((p) => p.trim());
  if (protocolos[0] !== SUBPROTOCOLO_TELA) return null;
  const t = protocolos[1] ?? '';
  return TOKEN_VALIDO.test(t) ? t : null;
}

export async function identificar(env: Env, token: string): Promise<Identidade | null> {
  const hash = await sha256(token);
  const tela = await env.DB.prepare(
    `SELECT t.id, t.nome, t.campanha_id, c.nome AS campanha_nome
       FROM telas t JOIN campanhas c ON c.id = t.campanha_id
      WHERE t.token_hash = ? AND t.revogada = 0`,
  )
    .bind(hash)
    .first<{ id: string; nome: string; campanha_id: string; campanha_nome: string }>();
  if (tela)
    return {
      tipo: 'tela',
      telaId: tela.id,
      nome: tela.nome,
      campanhaId: tela.campanha_id,
      campanhaNome: tela.campanha_nome,
    };
  const pendente = await env.DB.prepare(
    'SELECT 1 AS ok FROM pareamentos WHERE token_hash = ? AND expira_em > ?',
  )
    .bind(hash, Date.now())
    .first();
  return pendente ? { tipo: 'pendente' } : null;
}

/* ---------- lado do notebook ---------- */

/** Código de 6 dígitos, sem viés. */
function novoCodigo(): string {
  const n = new Uint32Array(1);
  do crypto.getRandomValues(n);
  while (n[0]! >= 4_294_000_000); // múltiplo de 1.000.000 abaixo de 2^32
  return String(n[0]! % 1_000_000).padStart(6, '0');
}

/** POST /api/telas/pareamentos { token } → { codigo, expiraEm } */
export async function iniciarPareamento(env: Env, req: Request): Promise<Response> {
  const { token } = await lerJson<{ token: string }>(req);
  if (typeof token !== 'string' || !TOKEN_VALIDO.test(token))
    throw new ErroHttp(400, 'Token inválido.');
  const hash = await sha256(token);
  const agora = Date.now();
  // Limpa códigos vencidos e um pedido anterior deste mesmo notebook.
  await env.DB.prepare('DELETE FROM pareamentos WHERE expira_em <= ? OR token_hash = ?')
    .bind(agora, hash)
    .run();
  const jaUsado = await env.DB.prepare('SELECT 1 AS ok FROM telas WHERE token_hash = ?')
    .bind(hash)
    .first();
  if (jaUsado) throw new ErroHttp(409, 'Este notebook já está pareado.');
  const expiraEm = agora + VALIDADE_CODIGO;
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const codigo = novoCodigo();
    const r = await env.DB.prepare(
      'INSERT OR IGNORE INTO pareamentos (codigo, token_hash, criado_em, expira_em) VALUES (?, ?, ?, ?)',
    )
      .bind(codigo, hash, agora, expiraEm)
      .run();
    if (r.meta.changes) return json({ codigo, expiraEm }, 201);
  }
  throw new ErroHttp(503, 'Muitos notebooks pareando agora. Tente de novo.');
}

/** GET /api/telas/eu: 200 = pareado, 202 = aguardando o mestre, 401 = desconhecido ou desconectado. */
export async function estadoDaTela(env: Env, req: Request): Promise<Response> {
  const token = tokenDaRequisicao(req);
  const id = token ? await identificar(env, token) : null;
  if (!id) return erro(401, 'Notebook não autorizado.');
  if (id.tipo === 'pendente') return json({ pendente: true }, 202);
  await env.DB.prepare('UPDATE telas SET ultimo_acesso = ? WHERE id = ?')
    .bind(Date.now(), id.telaId)
    .run();
  return json({
    campanha: { id: id.campanhaId, nome: id.campanhaNome },
    tela: { id: id.telaId, nome: id.nome },
  });
}

/** GET /api/telas/ao-vivo (WebSocket, token no subprotocolo) */
export async function conectarTela(env: Env, req: Request): Promise<Response> {
  if (req.headers.get('Upgrade') !== 'websocket') return erro(426, 'Esperado WebSocket.');
  const origem = req.headers.get('Origin');
  if (origem && origem !== new URL(req.url).origin) return erro(403, 'Origem não permitida.');
  const token = tokenDaRequisicao(req);
  const id = token ? await identificar(env, token) : null;
  if (!id || id.tipo !== 'tela') return erro(401, 'Notebook não autorizado.');
  const encaminhado = new Request(req);
  encaminhado.headers.set(HEADER_PAPEL, 'tela');
  encaminhado.headers.set(HEADER_TELA, id.telaId);
  encaminhado.headers.set(HEADER_PROTOCOLO, SUBPROTOCOLO_TELA);
  return env.MESA.getByName(id.campanhaId).fetch(encaminhado);
}

/* ---------- lado do mestre ---------- */

/** GET /api/campanhas/:id/ao-vivo (WebSocket do mestre, pela sessão) */
export async function conectarMestre(
  env: Env,
  req: Request,
  id: string,
  usuario: Usuario,
): Promise<Response> {
  if (req.headers.get('Upgrade') !== 'websocket') return erro(426, 'Esperado WebSocket.');
  // Contra sequestro de WebSocket por outro site: a conexão precisa vir da própria origem.
  if (req.headers.get('Origin') !== new URL(req.url).origin)
    return erro(403, 'Origem não permitida.');
  await exigirPapel(env, id, usuario, ['dono', 'mestre']);
  const encaminhado = new Request(req);
  encaminhado.headers.set(HEADER_PAPEL, 'mestre');
  encaminhado.headers.set(HEADER_USUARIO, usuario.id);
  return env.MESA.getByName(id).fetch(encaminhado);
}

interface LinhaTela {
  id: string;
  nome: string;
  criadoEm: number;
  ultimoAcesso: number | null;
}

/** GET /api/campanhas/:id/telas (dono e mestre) */
export async function listarTelas(env: Env, id: string, usuario: Usuario): Promise<Response> {
  await exigirPapel(env, id, usuario, ['dono', 'mestre']);
  const telas = await env.DB.prepare(
    `SELECT id, nome, criado_em AS criadoEm, ultimo_acesso AS ultimoAcesso
       FROM telas WHERE campanha_id = ? AND revogada = 0 ORDER BY nome`,
  )
    .bind(id)
    .all<LinhaTela>();
  return json({ telas: telas.results });
}

/** POST /api/campanhas/:id/telas { codigo, nome }: confirma o pareamento. */
export async function confirmarTela(
  env: Env,
  req: Request,
  id: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, id, usuario, ['dono', 'mestre']);
  const { codigo, nome } = await lerJson<{ codigo: string; nome: string }>(req);
  const c = typeof codigo === 'string' ? codigo.replace(/\D/g, '') : '';
  if (c.length !== 6) throw new ErroHttp(400, 'O código tem 6 dígitos.');
  const n = typeof nome === 'string' ? nome.trim() : '';
  if (!n || n.length > 40) throw new ErroHttp(400, 'Dê um nome ao notebook (até 40 caracteres).');
  const p = await env.DB.prepare(
    'SELECT token_hash FROM pareamentos WHERE codigo = ? AND expira_em > ?',
  )
    .bind(c, Date.now())
    .first<{ token_hash: string }>();
  if (!p)
    throw new ErroHttp(404, 'Código não encontrado ou expirado. Confira o número no notebook.');
  // Apagar primeiro garante que o mesmo código não vire dois notebooks.
  const apagado = await env.DB.prepare(
    'DELETE FROM pareamentos WHERE codigo = ? AND token_hash = ?',
  )
    .bind(c, p.token_hash)
    .run();
  if (!apagado.meta.changes) throw new ErroHttp(404, 'Código não encontrado ou expirado.');
  const telaId = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO telas (id, campanha_id, nome, token_hash, criado_por, criado_em) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(telaId, id, n, p.token_hash, usuario.id, Date.now()),
    sqlEvento(env, {
      campanhaId: id,
      usuarioId: usuario.id,
      tipo: 'tela_pareada',
      detalhe: { telaId, nome: n },
    }),
  ]);
  return json({ id: telaId, nome: n }, 201);
}

/** DELETE /api/campanhas/:id/telas/:tela: desconecta o notebook na hora e esquece o pareamento. */
export async function revogarTela(
  env: Env,
  id: string,
  telaId: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, id, usuario, ['dono', 'mestre']);
  if (!ID_VALIDO.test(telaId)) throw new ErroHttp(404, 'Notebook não encontrado.');
  const r = await env.DB.prepare(
    'UPDATE telas SET revogada = 1 WHERE id = ? AND campanha_id = ? AND revogada = 0',
  )
    .bind(telaId, id)
    .run();
  if (!r.meta.changes) throw new ErroHttp(404, 'Notebook não encontrado.');
  await sqlEvento(env, {
    campanhaId: id,
    usuarioId: usuario.id,
    tipo: 'tela_revogada',
    detalhe: { telaId },
  }).run();
  await env.MESA.getByName(id).desconectarTela(telaId);
  return new Response(null, { status: 204 });
}
