/**
 * Campanhas. Portado do `fog-of-war-cloud`; membros e convites entram na etapa 4.
 *
 * - Quem não é membro de nenhuma campanha não vê nada: o login autentica, o D1 autoriza.
 * - E-mails em `ADMIN_EMAILS` podem criar campanhas e viram donos delas.
 */
import type { CampanhaResumo, Papel, RespostaEu, Usuario } from '../shared/api';
import { sqlEvento } from './eventos';
import { ErroHttp, json, lerJson } from './http';

export const ID_VALIDO = /^[\w-]{1,64}$/;

/** `ADMIN_EMAILS`: lista separada por vírgula, sem diferenciar maiúsculas. */
export const ehAdmin = (env: Pick<Env, 'ADMIN_EMAILS'>, email: string): boolean =>
  (env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(email.trim().toLowerCase());

/** Papel do usuário na campanha, ou `null` se não for membro. */
export async function papelNaCampanha(
  env: Env,
  campanhaId: string,
  usuarioId: string,
): Promise<Papel | null> {
  const m = await env.DB.prepare(
    'SELECT papel FROM membros WHERE campanha_id = ? AND usuario_id = ?',
  )
    .bind(campanhaId, usuarioId)
    .first<{ papel: Papel }>();
  return m?.papel ?? null;
}

/**
 * Exige um dos papéis. Não-membro recebe 404 (não revela que a campanha existe); membro sem o papel, 403.
 */
export async function exigirPapel(
  env: Env,
  campanhaId: string,
  usuario: Usuario,
  aceitos: readonly Papel[],
): Promise<Papel> {
  if (!ID_VALIDO.test(campanhaId)) throw new ErroHttp(404, 'Campanha não encontrada.');
  const papel = await papelNaCampanha(env, campanhaId, usuario.id);
  if (!papel) throw new ErroHttp(404, 'Campanha não encontrada.');
  if (!aceitos.includes(papel)) throw new ErroHttp(403, 'Sem permissão nesta campanha.');
  return papel;
}

/** GET /api/eu */
export async function eu(env: Env, usuario: Usuario): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.nome, m.papel FROM membros m JOIN campanhas c ON c.id = m.campanha_id
      WHERE m.usuario_id = ? ORDER BY c.nome`,
  )
    .bind(usuario.id)
    .all<CampanhaResumo>();
  return json({
    usuario,
    campanhas: results,
    podeCriarCampanha: ehAdmin(env, usuario.email),
  } satisfies RespostaEu);
}

const nomeValido = (n: unknown): string => {
  if (typeof n !== 'string' || !n.trim()) throw new ErroHttp(400, 'Informe o nome.');
  const nome = n.trim();
  if (nome.length > 80) throw new ErroHttp(400, 'Nome longo demais (máximo 80 caracteres).');
  return nome;
};

/** POST /api/campanhas { nome } */
export async function criarCampanha(env: Env, req: Request, usuario: Usuario): Promise<Response> {
  if (!ehAdmin(env, usuario.email)) throw new ErroHttp(403, 'Só administradores criam campanhas.');
  const { nome } = await lerJson<{ nome: string }>(req);
  const n = nomeValido(nome);
  const id = crypto.randomUUID();
  const agora = Date.now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO campanhas (id, nome, criado_em) VALUES (?, ?, ?)').bind(
      id,
      n,
      agora,
    ),
    env.DB.prepare(
      "INSERT INTO membros (campanha_id, usuario_id, papel, criado_em) VALUES (?, ?, 'dono', ?)",
    ).bind(id, usuario.id, agora),
    sqlEvento(env, { campanhaId: id, usuarioId: usuario.id, tipo: 'campanha_criada' }),
  ]);
  return json({ id, nome: n, papel: 'dono' } satisfies CampanhaResumo, 201);
}

/** GET /api/campanhas/:id */
export async function verCampanha(env: Env, id: string, usuario: Usuario): Promise<Response> {
  const papel = await exigirPapel(env, id, usuario, ['dono', 'mestre', 'jogador']);
  const c = await env.DB.prepare('SELECT id, nome FROM campanhas WHERE id = ?')
    .bind(id)
    .first<{ id: string; nome: string }>();
  if (!c) throw new ErroHttp(404, 'Campanha não encontrada.');
  return json({ id: c.id, nome: c.nome, papel } satisfies CampanhaResumo);
}
