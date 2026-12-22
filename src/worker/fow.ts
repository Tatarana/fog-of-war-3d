/**
 * Importar direto do fog-of-war (cloud): o mestre escolhe um mapa da conta dele no cloud e o 3D o traz,
 * sem baixar nem subir arquivo.
 *
 * O Worker do cloud expõe a porta interna `Importacao` (WorkerEntrypoint), que só um Worker da mesma conta
 * com service binding consegue chamar; aqui ela é o binding `FOW`. Cada sistema continua com o seu banco:
 * o 3D só lê o mapa no momento do import.
 *
 * A pessoa é reconhecida pela identidade do login (provedor + sub), a mesma nos dois sistemas porque o
 * cliente OAuth do Google é o mesmo. Identidades de teste (`dev`) só vão no ambiente local, onde o binding
 * aponta para o cloud local; o cloud de produção as recusa de qualquer forma.
 */
import type { Usuario } from '../shared/api';
import type { CampanhaDoFow } from '../shared/fow';
import { ambienteDeDesenvolvimento } from './dev';
import { ErroHttp, json } from './http';

interface IdentidadeExterna {
  provedor: string;
  sub: string;
}

/** O que a porta `Importacao` do cloud oferece (fog-of-war-cloud, src/worker/importacao.ts). */
interface PortaDoFow {
  campanhas(quem: IdentidadeExterna): Promise<CampanhaDoFow[]>;
  nevoa(
    quem: IdentidadeExterna,
    campanhaId: string,
    mapaId: string,
  ): Promise<ReadableStream<Uint8Array> | null>;
}

const ID_VALIDO = /^[\w-]{1,64}$/;
const FORA_DO_AR = 'O fog-of-war não respondeu. Tente de novo em instantes.';

function porta(env: Env): PortaDoFow {
  if (!env.FOW) throw new ErroHttp(503, FORA_DO_AR);
  return env.FOW as unknown as PortaDoFow;
}

/** As identidades de login de quem pede, a do Google primeiro. */
async function identidades(env: Env, usuario: Usuario, url: URL): Promise<IdentidadeExterna[]> {
  const { results } = await env.DB.prepare(
    `SELECT provedor, sub FROM identidades WHERE usuario_id = ?
      ORDER BY CASE provedor WHEN 'google' THEN 0 ELSE 1 END`,
  )
    .bind(usuario.id)
    .all<IdentidadeExterna>();
  const dev = ambienteDeDesenvolvimento(env, url);
  return results.filter((i) => i.provedor !== 'dev' || dev);
}

const chamar = async <T>(f: () => Promise<T>): Promise<T> => {
  try {
    return await f();
  } catch (e) {
    if (e instanceof ErroHttp) throw e;
    console.error('fog-of-war:', e);
    throw new ErroHttp(503, FORA_DO_AR);
  }
};

/** GET /api/fow/campanhas: campanhas em que a pessoa é dona ou mestre no fog-of-war, com os mapas. */
export async function campanhasDoFow(env: Env, usuario: Usuario, url: URL): Promise<Response> {
  const fow = porta(env);
  for (const quem of await identidades(env, usuario, url)) {
    const lista = await chamar(() => fow.campanhas(quem));
    if (lista.length) return json(lista);
  }
  return json([]);
}

/** GET /api/fow/campanhas/:c/mapas/:m: o mapa em `.nevoa`, direto do fog-of-war. */
export async function mapaDoFow(
  env: Env,
  usuario: Usuario,
  url: URL,
  c: string,
  m: string,
): Promise<Response> {
  if (!ID_VALIDO.test(c) || !ID_VALIDO.test(m)) throw new ErroHttp(404, 'Mapa não encontrado.');
  const fow = porta(env);
  for (const quem of await identidades(env, usuario, url)) {
    const fluxo = await chamar(() => fow.nevoa(quem, c, m));
    if (fluxo)
      return new Response(fluxo, {
        headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' },
      });
  }
  throw new ErroHttp(404, 'Mapa não encontrado no fog-of-war.');
}
