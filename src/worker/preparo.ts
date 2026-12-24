/**
 * Projeto de IA criado pelo agente, sem o Modo DM:
 *
 * 1. `criarPreparo` reserva o código e devolve um endereço de envio que serve uma vez.
 * 2. O agente envia a imagem (`receberImagem`).
 * 3. `prepararGrid` abre a página `preparar.html` com um token curto, no navegador remoto. A página busca a
 *    imagem, acha (ou refina) o grid, envia os trechos e conclui; `concluir` grava o mapa vazio e o projeto.
 *
 * Os tokens valem só para um preparo e nunca dão acesso ao resto da conta.
 */
import type { CampanhaResumo, Usuario } from '../shared/api';
import { TAMANHO_MAX_IMAGEM } from '../shared/limites';
import {
  ARQUIVO_DA_REGUA,
  LADO_MAXIMO_DO_PROJETO,
  type OrigemDoGrid,
  type PedidoDeGrid,
  type ResultadoDoPreparo,
  type TarefaDePreparo,
} from '../shared/preparo';
import { PX_POR_QUADRADO_MINIMO, novoId } from '../motor/mapa';
import { mapaDeProjeto, plantaVazia } from '../motor/projeto';
import type { Alinhamento, Mapa } from '../motor/tipos';
import { exigirPapel } from './campanhas';
import { guardarArquivoDoProjeto, novoCodigo, prefixoDoProjeto } from './agente';
import { TOKEN_VALIDO, sha256, sha256Bytes, tokenAleatorio } from './cripto';
import { sqlEvento } from './eventos';
import { ErroHttp, json, lerJson } from './http';
import { chaveDe, tipoPelosBytes } from './mapas';
import { abrirNoNavegadorRemoto } from './navegador';

const VALIDADE_DO_ENVIO = 30 * 60 * 1000;
const VALIDADE_DA_PAGINA = 15 * 60 * 1000;
/** Preparo sem imagem mais velho que isto é apagado quando a pessoa cria outro. */
const ABANDONADO = 24 * 60 * 60 * 1000;

export interface Preparo {
  codigo: string;
  usuario_id: string;
  campanha_id: string;
  mapa_id: string;
  nome: string;
  estado: 'sem_imagem' | 'com_imagem' | 'sem_grid' | 'pronto';
  imagem_key: string | null;
  pedido_json: string | null;
  resultado_json: string | null;
}

const CAMPOS =
  'codigo, usuario_id, campanha_id, mapa_id, nome, estado, imagem_key, pedido_json, resultado_json';

/* ---------- lado do agente ---------- */

/** Campanhas em que a pessoa pode criar mapas. */
export async function campanhasDoMestre(env: Env, usuario: Usuario): Promise<CampanhaResumo[]> {
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.nome, m.papel FROM membros m JOIN campanhas c ON c.id = m.campanha_id
      WHERE m.usuario_id = ? AND m.papel IN ('dono', 'mestre') ORDER BY c.nome`,
  )
    .bind(usuario.id)
    .all<CampanhaResumo>();
  return results;
}

/** Reserva o projeto e devolve o código e o endereço de envio da imagem. */
export async function criarPreparo(
  env: Env,
  usuario: Usuario,
  campanhaId: string,
  nome: string,
): Promise<{ codigo: string; envio: string }> {
  await exigirPapel(env, campanhaId, usuario, ['dono', 'mestre']);
  const agora = Date.now();
  await env.DB.prepare(
    "DELETE FROM preparos WHERE usuario_id = ? AND estado = 'sem_imagem' AND criado_em < ?",
  )
    .bind(usuario.id, agora - ABANDONADO)
    .run();
  const token = tokenAleatorio();
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    const codigo = novoCodigo();
    const r = await env.DB.prepare(
      `INSERT INTO preparos (codigo, usuario_id, campanha_id, mapa_id, nome, envio_hash, envio_expira, criado_em)
       SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM projetos_ia WHERE codigo = ?)
       ON CONFLICT (codigo) DO NOTHING`,
    )
      .bind(
        codigo,
        usuario.id,
        campanhaId,
        novoId(),
        nome,
        await sha256(token),
        agora + VALIDADE_DO_ENVIO,
        agora,
        codigo,
      )
      .run();
    if (r.meta.changes) return { codigo, envio: `${env.APP_URL}/api/envio/${token}` };
  }
  throw new ErroHttp(500, 'Não foi possível gerar o código do projeto.');
}

/** Preparo da pessoa pelo código, ou `null`. Quem perdeu o papel na campanha não o vê mais. */
export async function lerPreparo(
  env: Env,
  usuario: Usuario,
  codigo: string,
): Promise<Preparo | null> {
  return env.DB.prepare(
    `SELECT ${CAMPOS} FROM preparos WHERE codigo = ? AND usuario_id = ?
        AND EXISTS (SELECT 1 FROM membros m WHERE m.campanha_id = preparos.campanha_id
                     AND m.usuario_id = preparos.usuario_id AND m.papel IN ('dono', 'mestre'))`,
  )
    .bind(codigo.trim().toUpperCase(), usuario.id)
    .first<Preparo>();
}

/**
 * Manda preparar a imagem. Devolve `null` quando a página terminou (o resultado está no preparo), ou o link
 * para abri-la à mão quando o navegador remoto não pôde.
 */
export async function prepararGrid(
  env: Env,
  p: Preparo,
  pedido: PedidoDeGrid | null,
): Promise<string | null> {
  const token = tokenAleatorio();
  await env.DB.prepare(
    `UPDATE preparos SET pagina_hash = ?, pagina_expira = ?, pedido_json = ?, resultado_json = NULL
      WHERE codigo = ?`,
  )
    .bind(
      await sha256(token),
      Date.now() + VALIDADE_DA_PAGINA,
      pedido && JSON.stringify(pedido),
      p.codigo,
    )
    .run();
  // O token vai depois do #: não chega ao servidor nem aos registros de acesso.
  const url = `${env.APP_URL}/preparar.html#${token}`;
  try {
    if (await abrirNoNavegadorRemoto(env, url)) return null;
  } catch (e) {
    console.error('Navegador remoto:', e);
    // A página pode ter terminado antes de a conexão cair.
    const r = await env.DB.prepare('SELECT resultado_json AS r FROM preparos WHERE codigo = ?')
      .bind(p.codigo)
      .first<{ r: string | null }>();
    if (r?.r) return null;
  }
  return url;
}

/* ---------- envio da imagem ---------- */

/** PUT ou POST /api/envio/:token, com a imagem no corpo. Autorizado só pelo token, que serve uma vez. */
export async function receberImagem(env: Env, req: Request, token: string): Promise<Response> {
  if (req.method !== 'PUT' && req.method !== 'POST')
    throw new ErroHttp(405, 'Envie a imagem com PUT.');
  const p = TOKEN_VALIDO.test(token)
    ? await env.DB.prepare(
        `SELECT ${CAMPOS} FROM preparos WHERE envio_hash = ? AND envio_expira > ?`,
      )
        .bind(await sha256(token), Date.now())
        .first<Preparo>()
    : null;
  if (!p)
    throw new ErroHttp(404, 'Endereço de envio inválido ou vencido. Chame criar_projeto de novo.');
  if (Number(req.headers.get('Content-Length') ?? '0') > TAMANHO_MAX_IMAGEM)
    throw new ErroHttp(413, 'Imagem grande demais (máximo 20 MB).');
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.byteLength > TAMANHO_MAX_IMAGEM)
    throw new ErroHttp(413, 'Imagem grande demais (máximo 20 MB).');
  const tipo = tipoPelosBytes(bytes);
  if (!tipo) throw new ErroHttp(415, 'Envie PNG, JPEG ou WebP, com os bytes do arquivo no corpo.');
  const chave = chaveDe(p.campanha_id, p.mapa_id, 'imagem', await sha256Bytes(bytes));
  await env.ARQUIVOS.put(chave, bytes, { httpMetadata: { contentType: tipo } });
  await env.DB.prepare(
    `UPDATE preparos SET imagem_key = ?, estado = 'com_imagem', envio_hash = NULL, envio_expira = NULL
      WHERE codigo = ?`,
  )
    .bind(chave, p.codigo)
    .run();
  return json(
    { ok: true, projeto: p.codigo, proximo: `Chame definir_grid com projeto = ${p.codigo}.` },
    201,
  );
}

/* ---------- lado da página ---------- */

const TOKEN_DA_PAGINA = /^Bearer ([A-Za-z0-9_-]{43})$/;

async function preparoDaPagina(env: Env, req: Request): Promise<Preparo> {
  const token = TOKEN_DA_PAGINA.exec(req.headers.get('Authorization') ?? '')?.[1];
  const p = token
    ? await env.DB.prepare(
        `SELECT ${CAMPOS} FROM preparos WHERE pagina_hash = ? AND pagina_expira > ?`,
      )
        .bind(await sha256(token), Date.now())
        .first<Preparo>()
    : null;
  if (!p) throw new ErroHttp(401, 'Link de preparo inválido ou vencido.');
  return p;
}

const numero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function lerResultado(r: Partial<Record<string, unknown>>): ResultadoDoPreparo {
  if (r['tipo'] === 'erro')
    return { tipo: 'erro', mensagem: String(r['mensagem'] ?? '').slice(0, 300) };
  const larguraPx = r['larguraPx'];
  const alturaPx = r['alturaPx'];
  if (!numero(larguraPx) || !numero(alturaPx) || larguraPx < 1 || alturaPx < 1)
    throw new ErroHttp(400, 'Tamanho da imagem inválido.');
  if (r['tipo'] === 'sem_grid') return { tipo: 'sem_grid', larguraPx, alturaPx };
  const al = r['alinhamento'] as Partial<Alinhamento> | undefined;
  if (
    r['tipo'] !== 'pronto' ||
    !al ||
    !numero(al.pxPorQuadrado) ||
    !numero(al.origemX) ||
    !numero(al.origemY) ||
    al.pxPorQuadrado < PX_POR_QUADRADO_MINIMO
  )
    throw new ErroHttp(400, 'Resultado inválido.');
  const origens: readonly OrigemDoGrid[] = ['achado', 'marca', 'marca_sem_refino', 'exato'];
  const origem = origens.find((o) => o === r['origem']);
  if (!origem) throw new ErroHttp(400, 'Resultado inválido.');
  return {
    tipo: 'pronto',
    larguraPx,
    alturaPx,
    alinhamento: { pxPorQuadrado: al.pxPorQuadrado, origemX: al.origemX, origemY: al.origemY },
    origem,
    confianca: numero(r['confianca']) ? r['confianca'] : null,
  };
}

/** Grava o resultado da página. Com o grid pronto, cria o mapa vazio e o projeto (ou refaz, se vazio). */
async function concluir(env: Env, req: Request, p: Preparo): Promise<Response> {
  const r = lerResultado(await lerJson<Record<string, unknown>>(req));
  const encerrar = (estado: Preparo['estado']): D1PreparedStatement =>
    env.DB.prepare(
      `UPDATE preparos SET estado = ?, resultado_json = ?, pagina_hash = NULL, pagina_expira = NULL
        WHERE codigo = ?`,
    ).bind(estado, JSON.stringify(r), p.codigo);
  if (r.tipo !== 'pronto') {
    // Um mapa que já existe continua valendo se a nova tentativa não deu certo.
    await encerrar(
      p.estado === 'pronto' ? 'pronto' : r.tipo === 'erro' ? p.estado : 'sem_grid',
    ).run();
    return json({ ok: true });
  }
  if (!p.imagem_key) throw new ErroHttp(400, 'O projeto ainda não tem imagem.');
  const mapa: Mapa = {
    ...mapaDeProjeto(p.nome, {
      chave: novoId(),
      larguraPx: r.larguraPx,
      alturaPx: r.alturaPx,
      alinhamento: r.alinhamento,
    }),
    id: p.mapa_id,
  };
  mapa.projeto = { ...mapa.projeto!, codigo: p.codigo };
  if (Math.max(mapa.largura, mapa.altura) > LADO_MAXIMO_DO_PROJETO)
    throw new ErroHttp(
      400,
      `O mapa teria ${mapa.largura} × ${mapa.altura} quadrados: o grid parece errado.`,
    );
  if (!(await env.ARQUIVOS.head(prefixoDoProjeto(p.campanha_id, p.mapa_id) + 'manifesto.json')))
    throw new ErroHttp(400, 'Envie os trechos antes.');
  const agora = Date.now();
  const atual = await env.DB.prepare('SELECT versao, estado_json FROM mapas WHERE id = ?')
    .bind(p.mapa_id)
    .first<{ versao: number; estado_json: string }>();
  if (atual) {
    if (!plantaVazia(JSON.parse(atual.estado_json) as Mapa))
      throw new ErroHttp(409, 'O mapa já foi montado: o grid não pode mais mudar.');
    const u = await env.DB.prepare(
      `UPDATE mapas SET largura = ?, altura = ?, estado_json = ?, nevoa_key = NULL, memoria_key = NULL,
              versao = versao + 1, atualizado_em = ?
        WHERE id = ? AND versao = ?`,
    )
      .bind(mapa.largura, mapa.altura, JSON.stringify(mapa), agora, p.mapa_id, atual.versao)
      .run();
    if (!u.meta.changes) throw new ErroHttp(409, 'O mapa mudou enquanto o grid era refeito.');
    await encerrar('pronto').run();
    return json({ ok: true });
  }
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO mapas (id, campanha_id, nome, ordem, largura, altura, versao, estado_json, imagem_key,
                          nevoa_key, memoria_key, atualizado_em)
       VALUES (?, ?, ?, 0, ?, ?, 1, ?, ?, NULL, NULL, ?)`,
    ).bind(
      p.mapa_id,
      p.campanha_id,
      p.nome,
      mapa.largura,
      mapa.altura,
      JSON.stringify(mapa),
      p.imagem_key,
      agora,
    ),
    env.DB.prepare(
      'INSERT INTO projetos_ia (codigo, campanha_id, mapa_id, criado_por, criado_em) VALUES (?, ?, ?, ?, ?)',
    ).bind(p.codigo, p.campanha_id, p.mapa_id, p.usuario_id, agora),
    sqlEvento(env, {
      campanhaId: p.campanha_id,
      usuarioId: p.usuario_id,
      tipo: 'projeto_ia_criado',
      detalhe: { mapaId: p.mapa_id, codigo: p.codigo, pelo: 'agente' },
    }),
    encerrar('pronto'),
  ]);
  return json({ ok: true }, 201);
}

const ARQUIVO = /^\/api\/preparo\/arquivos\/([\w.-]+)$/;

/** Rotas /api/preparo*, usadas só pela página, com o token curto dela. */
export async function atenderPagina(env: Env, req: Request, caminho: string): Promise<Response> {
  const p = await preparoDaPagina(env, req);
  if (caminho === '/api/preparo' && req.method === 'GET')
    return json({
      nome: p.nome,
      pedido: p.pedido_json ? (JSON.parse(p.pedido_json) as PedidoDeGrid) : null,
    } satisfies TarefaDePreparo);
  if (caminho === '/api/preparo/imagem' && req.method === 'GET') {
    const obj = p.imagem_key ? await env.ARQUIVOS.get(p.imagem_key) : null;
    if (!obj) throw new ErroHttp(404, 'O projeto ainda não tem imagem.');
    return new Response(obj.body, {
      headers: {
        'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
  if (caminho === '/api/preparo/concluir' && req.method === 'POST') return concluir(env, req, p);
  const nome = ARQUIVO.exec(caminho)?.[1];
  if (nome && req.method === 'PUT')
    return guardarArquivoDoProjeto(env, req, p.campanha_id, p.mapa_id, nome);
  throw new ErroHttp(404, 'Não encontrado.');
}

/** Prévia com régua em pixels, enviada quando o grid não foi achado. */
export async function lerRegua(env: Env, p: Preparo): Promise<Uint8Array | null> {
  const obj = await env.ARQUIVOS.get(prefixoDoProjeto(p.campanha_id, p.mapa_id) + ARQUIVO_DA_REGUA);
  return obj ? new Uint8Array(await obj.arrayBuffer()) : null;
}
