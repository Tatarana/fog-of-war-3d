/**
 * Agente de IA (etapa 6): tokens pessoais, projetos de IA e a gravação das edições do agente.
 *
 * - O mestre cria um token no Modo DM e o põe no cliente de IA. O banco guarda só o hash; o agente age como o
 *   usuário dono do token, e só nos projetos de IA das campanhas onde ele é dono ou mestre.
 * - O projeto nasce no Modo DM: o mapa é gravado (piso vazio), os trechos da imagem são enviados e o projeto é
 *   registrado com um código curto, que o mestre passa ao agente.
 * - O agente edita o mapa no D1 com o mesmo controle de versão do Modo DM; o Modo DM vê a versão nova e recarrega.
 */
import type { Usuario } from '../shared/api';
import {
  ALFABETO_DO_CODIGO,
  ARQUIVO_DO_PROJETO,
  CODIGO_DO_PROJETO,
  PREFIXO_TOKEN_AGENTE,
  TAMANHO_MAX_ARQUIVO_DO_PROJETO,
  type ManifestoDoProjeto,
  type TokenDoAgente,
} from '../shared/projeto-ia';
import type { Mapa } from '../motor/tipos';
import { exigirPapel, ID_VALIDO } from './campanhas';
import { TOKEN_VALIDO, sha256, tokenAleatorio } from './cripto';
import { sqlEvento } from './eventos';
import { ErroHttp, json, lerJson } from './http';

const MAX_TOKENS = 20;
/** Snapshot antes de uma edição do agente, no máximo um a cada 10 minutos por mapa. */
const INTERVALO_SNAPSHOT_AGENTE = 10 * 60 * 1000;

export const prefixoDoProjeto = (c: string, m: string): string =>
  `campanhas/${c}/mapas/${m}/projeto/`;

/* ---------- tokens ---------- */

/** GET /api/agente/tokens */
export async function listarTokens(env: Env, usuario: Usuario): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT id, nome, criado_em AS criadoEm, ultimo_uso AS ultimoUso
       FROM tokens_agente WHERE usuario_id = ? AND revogado = 0 ORDER BY criado_em DESC`,
  )
    .bind(usuario.id)
    .all<TokenDoAgente>();
  return json(results);
}

/** POST /api/agente/tokens {nome}: devolve o token uma única vez. */
export async function criarToken(env: Env, req: Request, usuario: Usuario): Promise<Response> {
  const { nome } = await lerJson<{ nome: string }>(req);
  const n = typeof nome === 'string' && nome.trim() ? nome.trim().slice(0, 60) : 'Agente de IA';
  const conta = await env.DB.prepare(
    'SELECT count(*) AS n FROM tokens_agente WHERE usuario_id = ? AND revogado = 0',
  )
    .bind(usuario.id)
    .first<{ n: number }>();
  if ((conta?.n ?? 0) >= MAX_TOKENS)
    throw new ErroHttp(409, `No máximo ${MAX_TOKENS} tokens ativos. Revogue um antes.`);
  const segredo = tokenAleatorio();
  const token = `${PREFIXO_TOKEN_AGENTE}${segredo}`;
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO tokens_agente (id, usuario_id, nome, token_hash, criado_em) VALUES (?, ?, ?, ?, ?)`,
    ).bind(id, usuario.id, n, await sha256(segredo), Date.now()),
    sqlEvento(env, {
      campanhaId: null,
      usuarioId: usuario.id,
      tipo: 'token_agente_criado',
      detalhe: { id },
    }),
  ]);
  return json({ id, nome: n, token }, 201);
}

/** DELETE /api/agente/tokens/:id */
export async function revogarToken(env: Env, id: string, usuario: Usuario): Promise<Response> {
  const r = await env.DB.prepare(
    'UPDATE tokens_agente SET revogado = 1 WHERE id = ? AND usuario_id = ? AND revogado = 0',
  )
    .bind(id, usuario.id)
    .run();
  if (!r.meta.changes) throw new ErroHttp(404, 'Token não encontrado.');
  return new Response(null, { status: 204 });
}

/** Usuário do token em `Authorization: Bearer fog3d_…`, ou `null`. */
export async function usuarioDoToken(env: Env, req: Request): Promise<Usuario | null> {
  const auth = req.headers.get('Authorization') ?? '';
  if (!auth.startsWith(`Bearer ${PREFIXO_TOKEN_AGENTE}`)) return null;
  const segredo = auth.slice(7 + PREFIXO_TOKEN_AGENTE.length).trim();
  if (!TOKEN_VALIDO.test(segredo)) return null;
  const hash = await sha256(segredo);
  const u = await env.DB.prepare(
    `SELECT u.id, u.email, u.nome, u.avatar_url, t.id AS token_id, t.ultimo_uso
       FROM tokens_agente t JOIN usuarios u ON u.id = t.usuario_id
      WHERE t.token_hash = ? AND t.revogado = 0 AND u.ativo = 1`,
  )
    .bind(hash)
    .first<{
      id: string;
      email: string;
      nome: string;
      avatar_url: string | null;
      token_id: string;
      ultimo_uso: number | null;
    }>();
  if (!u) return null;
  const agora = Date.now();
  // Último uso com resolução de um minuto, para não gravar a cada chamada.
  if (!u.ultimo_uso || agora - u.ultimo_uso > 60_000)
    await env.DB.prepare('UPDATE tokens_agente SET ultimo_uso = ? WHERE id = ?')
      .bind(agora, u.token_id)
      .run();
  return { id: u.id, email: u.email, nome: u.nome, avatarUrl: u.avatar_url };
}

/* ---------- projeto (lado do Modo DM) ---------- */

async function exigirMapaDaCampanha(env: Env, c: string, m: string): Promise<void> {
  if (!ID_VALIDO.test(m)) throw new ErroHttp(404, 'Mapa não encontrado.');
  const l = await env.DB.prepare('SELECT 1 AS ok FROM mapas WHERE id = ? AND campanha_id = ?')
    .bind(m, c)
    .first();
  if (!l) throw new ErroHttp(404, 'Mapa não encontrado.');
}

/** PUT /api/campanhas/:id/mapas/:mapa/projeto/arquivos/:nome */
export async function enviarArquivoDoProjeto(
  env: Env,
  req: Request,
  c: string,
  m: string,
  nome: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  await exigirMapaDaCampanha(env, c, m);
  return guardarArquivoDoProjeto(env, req, c, m, nome);
}

/** Confere e guarda um arquivo do projeto. Quem chama já autorizou. */
export async function guardarArquivoDoProjeto(
  env: Env,
  req: Request,
  c: string,
  m: string,
  nome: string,
): Promise<Response> {
  if (!ARQUIVO_DO_PROJETO.test(nome)) throw new ErroHttp(404, 'Arquivo inválido.');
  if (Number(req.headers.get('Content-Length') ?? '0') > TAMANHO_MAX_ARQUIVO_DO_PROJETO)
    throw new ErroHttp(413, 'Arquivo grande demais.');
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.byteLength > TAMANHO_MAX_ARQUIVO_DO_PROJETO)
    throw new ErroHttp(413, 'Arquivo grande demais.');
  const tipo = nome.endsWith('.json')
    ? 'application/json'
    : nome.endsWith('.jpg')
      ? 'image/jpeg'
      : 'application/octet-stream';
  if (tipo === 'image/jpeg' && !(bytes[0] === 0xff && bytes[1] === 0xd8))
    throw new ErroHttp(415, 'Envie JPEG.');
  if (tipo === 'application/json') {
    try {
      JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new ErroHttp(400, 'JSON inválido.');
    }
  }
  await env.ARQUIVOS.put(prefixoDoProjeto(c, m) + nome, bytes, {
    httpMetadata: { contentType: tipo },
  });
  return json({ ok: true }, 201);
}

export function novoCodigo(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => ALFABETO_DO_CODIGO[b % ALFABETO_DO_CODIGO.length]).join('');
}

/** POST /api/campanhas/:id/mapas/:mapa/projeto: registra o projeto (depois dos arquivos) e devolve o código. */
export async function registrarProjeto(
  env: Env,
  c: string,
  m: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  await exigirMapaDaCampanha(env, c, m);
  const ja = await env.DB.prepare('SELECT codigo FROM projetos_ia WHERE mapa_id = ?')
    .bind(m)
    .first<{ codigo: string }>();
  if (ja) return json({ codigo: ja.codigo });
  if (!(await env.ARQUIVOS.head(prefixoDoProjeto(c, m) + 'manifesto.json')))
    throw new ErroHttp(400, 'Envie os arquivos do projeto antes.');
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const codigo = novoCodigo();
    try {
      await env.DB.batch([
        env.DB.prepare(
          'INSERT INTO projetos_ia (codigo, campanha_id, mapa_id, criado_por, criado_em) VALUES (?, ?, ?, ?, ?)',
        ).bind(codigo, c, m, usuario.id, Date.now()),
        sqlEvento(env, {
          campanhaId: c,
          usuarioId: usuario.id,
          tipo: 'projeto_ia_criado',
          detalhe: { mapaId: m, codigo },
        }),
      ]);
      return json({ codigo }, 201);
    } catch (e) {
      if (!String(e).includes('UNIQUE')) throw e;
    }
  }
  throw new ErroHttp(500, 'Não foi possível gerar o código do projeto.');
}

/** GET /api/campanhas/:id/mapas/:mapa/versao: para o Modo DM ver se o agente mudou o mapa. */
export async function versaoDoMapa(
  env: Env,
  c: string,
  m: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  if (!ID_VALIDO.test(m)) throw new ErroHttp(404, 'Mapa não encontrado.');
  const l = await env.DB.prepare('SELECT versao FROM mapas WHERE id = ? AND campanha_id = ?')
    .bind(m, c)
    .first<{ versao: number }>();
  if (!l) throw new ErroHttp(404, 'Mapa não encontrado.');
  return json({ versao: l.versao });
}

/* ---------- projeto (lado do agente) ---------- */

export interface ProjetoAberto {
  codigo: string;
  campanhaId: string;
  campanhaNome: string;
  mapaId: string;
  versao: number;
  mapa: Mapa;
}

export interface ProjetoResumo {
  codigo: string;
  nome: string;
  campanha: string;
  largura: number;
  altura: number;
  atualizadoEm: number;
}

/** Projetos de IA que o usuário pode editar (dono ou mestre da campanha). */
export async function projetosDoUsuario(env: Env, usuario: Usuario): Promise<ProjetoResumo[]> {
  const { results } = await env.DB.prepare(
    `SELECT p.codigo, m.nome, c.nome AS campanha, m.largura, m.altura, m.atualizado_em AS atualizadoEm
       FROM projetos_ia p
       JOIN mapas m ON m.id = p.mapa_id
       JOIN campanhas c ON c.id = p.campanha_id
       JOIN membros mb ON mb.campanha_id = p.campanha_id AND mb.usuario_id = ?
      WHERE mb.papel IN ('dono', 'mestre')
      ORDER BY m.atualizado_em DESC`,
  )
    .bind(usuario.id)
    .all<ProjetoResumo>();
  return results;
}

export class ProjetoNaoEncontrado extends Error {}

/** Acha o projeto pelo código, ou pelo nome do mapa (sem diferenciar maiúsculas). */
export async function abrirProjeto(
  env: Env,
  usuario: Usuario,
  referencia: string,
): Promise<ProjetoAberto> {
  const r = referencia.trim();
  const projetos = await projetosDoUsuario(env, usuario);
  let codigo: string | undefined;
  const maiusculo = r.toUpperCase();
  if (CODIGO_DO_PROJETO.test(maiusculo) && projetos.some((p) => p.codigo === maiusculo))
    codigo = maiusculo;
  else {
    const n = r.toLowerCase();
    const iguais = projetos.filter((p) => p.nome.toLowerCase() === n);
    const parecidos = iguais.length
      ? iguais
      : projetos.filter((p) => p.nome.toLowerCase().includes(n));
    if (parecidos.length === 1) codigo = parecidos[0]!.codigo;
    else if (parecidos.length > 1)
      throw new ProjetoNaoEncontrado(
        `Mais de um projeto combina com “${r}”: ${parecidos.map((p) => `${p.codigo} (“${p.nome}”, ${p.campanha})`).join('; ')}. Pergunte ao usuário qual é e use o código.`,
      );
  }
  if (!codigo)
    throw new ProjetoNaoEncontrado(
      `Nenhum projeto de IA “${r}” para este usuário. ${projetos.length ? `Projetos: ${projetos.map((p) => `${p.codigo} (“${p.nome}”)`).join('; ')}.` : 'Ele precisa criar um no Fog 3D: “Novo projeto para agente de IA”.'}`,
    );
  const l = await env.DB.prepare(
    `SELECT p.codigo, p.campanha_id, c.nome AS campanha_nome, m.id AS mapa_id, m.versao, m.estado_json
       FROM projetos_ia p JOIN mapas m ON m.id = p.mapa_id JOIN campanhas c ON c.id = p.campanha_id
      WHERE p.codigo = ?`,
  )
    .bind(codigo)
    .first<{
      codigo: string;
      campanha_id: string;
      campanha_nome: string;
      mapa_id: string;
      versao: number;
      estado_json: string;
    }>();
  if (!l) throw new ProjetoNaoEncontrado(`O projeto ${codigo} não existe mais.`);
  return {
    codigo: l.codigo,
    campanhaId: l.campanha_id,
    campanhaNome: l.campanha_nome,
    mapaId: l.mapa_id,
    versao: l.versao,
    mapa: JSON.parse(l.estado_json) as Mapa,
  };
}

export async function lerManifesto(env: Env, p: ProjetoAberto): Promise<ManifestoDoProjeto> {
  const obj = await env.ARQUIVOS.get(prefixoDoProjeto(p.campanhaId, p.mapaId) + 'manifesto.json');
  if (!obj) throw new ProjetoNaoEncontrado('Os arquivos do projeto não foram encontrados.');
  return (await obj.json()) as ManifestoDoProjeto;
}

export async function lerArquivoDoProjeto(
  env: Env,
  p: ProjetoAberto,
  nome: string,
): Promise<Uint8Array | null> {
  const obj = await env.ARQUIVOS.get(prefixoDoProjeto(p.campanhaId, p.mapaId) + nome);
  return obj ? new Uint8Array(await obj.arrayBuffer()) : null;
}

export class MapaMudou extends Error {}

/** Grava o mapa editado pelo agente, se ninguém tiver gravado desde a leitura. */
export async function gravarDoAgente(
  env: Env,
  p: ProjetoAberto,
  novo: Mapa,
  usuario: Usuario,
): Promise<number> {
  const agora = Date.now();
  const atual = await env.DB.prepare(
    'SELECT versao, estado_json, nevoa_key, memoria_key FROM mapas WHERE id = ?',
  )
    .bind(p.mapaId)
    .first<{
      versao: number;
      estado_json: string;
      nevoa_key: string | null;
      memoria_key: string | null;
    }>();
  if (!atual || atual.versao !== p.versao) throw new MapaMudou();
  const ultimo = await env.DB.prepare(
    'SELECT max(criado_em) AS em FROM snapshots WHERE mapa_id = ?',
  )
    .bind(p.mapaId)
    .first<{ em: number | null }>();
  const instrucoes: D1PreparedStatement[] = [];
  if (!ultimo?.em || agora - ultimo.em >= INTERVALO_SNAPSHOT_AGENTE)
    instrucoes.push(
      env.DB.prepare(
        `INSERT INTO snapshots (id, mapa_id, versao, estado_json, nevoa_key, memoria_key, motivo, criado_em)
         VALUES (?, ?, ?, ?, ?, ?, 'agente', ?)`,
      ).bind(
        crypto.randomUUID(),
        p.mapaId,
        atual.versao,
        atual.estado_json,
        atual.nevoa_key,
        atual.memoria_key,
        agora,
      ),
    );
  instrucoes.push(
    env.DB.prepare(
      `UPDATE mapas SET versao = versao + 1, estado_json = ?, atualizado_em = ? WHERE id = ? AND versao = ?`,
    ).bind(JSON.stringify(novo), agora, p.mapaId, p.versao),
  );
  instrucoes.push(
    sqlEvento(env, {
      campanhaId: p.campanhaId,
      usuarioId: usuario.id,
      tipo: 'mapa_editado_pelo_agente',
      detalhe: { mapaId: p.mapaId },
    }),
  );
  const r = await env.DB.batch(instrucoes);
  if (!r.at(-2)?.meta.changes) throw new MapaMudou();
  return p.versao + 1;
}
