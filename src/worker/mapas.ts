/**
 * Mapas na nuvem (parte 1e). Portado do `fog-of-war-cloud` (docs/arquitetura-cloud.md §4 de lá), com o mapa
 * no formato novo e a imagem opcional (mapa criado do zero).
 *
 * - D1 (`mapas`) é a fonte da verdade do estado (paredes, tokens, criaturas, pins…), com controle otimista:
 *   cada gravação informa a versão em que se baseou; se outro aparelho gravou antes, a resposta é 409.
 * - R2 guarda imagem, névoa e memória, cada uma numa chave nova identificada pelo hash do conteúdo:
 *   `campanhas/{c}/mapas/{m}/{imagem|nevoa|memoria}/{sha256}`.
 * - Antes de sobrescrever, guarda a versão anterior em `snapshots` (no máximo uma por hora, por mapa).
 * - Só dono e mestre leem e gravam mapas (jogadores e telas recebem só frames filtrados).
 */
import type { Usuario } from '../shared/api';
import type {
  ArquivoDoMapa,
  MapaCompleto,
  MapaResumo,
  PedidoGravarMapa,
  RespostaGravarMapa,
} from '../shared/mapas';
import { TAMANHO_MAX_CAMADA, TAMANHO_MAX_ESTADO, TAMANHO_MAX_IMAGEM } from '../shared/limites';
import { VERSAO_FORMATO } from '../motor/tipos';
import { exigirPapel, ID_VALIDO } from './campanhas';
import { sha256Bytes } from './cripto';
import { sqlEvento } from './eventos';
import { ErroHttp, erro, json } from './http';

const ARQUIVOS: readonly ArquivoDoMapa[] = ['imagem', 'nevoa', 'memoria'];
const INTERVALO_SNAPSHOT = 60 * 60 * 1000;
const CORPO_MAX_MAPA = TAMANHO_MAX_ESTADO + 16 * 1024;

const prefixo = (c: string, m: string): string => `campanhas/${c}/mapas/${m}/`;
export const chaveDe = (c: string, m: string, tipo: ArquivoDoMapa, hash: string): string =>
  `${prefixo(c, m)}${tipo}/${hash}`;
const CHAVE = /^campanhas\/[\w-]{1,64}\/mapas\/[\w-]{1,64}\/(imagem|nevoa|memoria)\/[0-9a-f]{64}$/;

/** Tipo real da imagem pelos primeiros bytes (não confia no Content-Type). */
export function tipoPelosBytes(b: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  const ini = (...v: number[]): boolean => v.every((x, i) => b[i] === x);
  if (ini(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (ini(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (
    ini(0x52, 0x49, 0x46, 0x46) &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42 &&
    b[11] === 0x50
  )
    return 'image/webp';
  return null;
}

const exigirIdMapa = (m: string): void => {
  if (!ID_VALIDO.test(m)) throw new ErroHttp(404, 'Mapa não encontrado.');
};

interface LinhaMapa {
  id: string;
  nome: string;
  ordem: number;
  largura: number;
  altura: number;
  versao: number;
  estado_json: string;
  imagem_key: string | null;
  nevoa_key: string | null;
  memoria_key: string | null;
  atualizado_em: number;
}

/** GET /api/campanhas/:id/mapas */
export async function listarMapas(env: Env, c: string, usuario: Usuario): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  const { results } = await env.DB.prepare(
    `SELECT id, nome, ordem, largura, altura, versao, atualizado_em AS atualizadoEm
       FROM mapas WHERE campanha_id = ? ORDER BY ordem, nome`,
  )
    .bind(c)
    .all<MapaResumo>();
  return json(results);
}

async function linha(env: Env, c: string, m: string): Promise<LinhaMapa | null> {
  return env.DB.prepare('SELECT * FROM mapas WHERE id = ? AND campanha_id = ?')
    .bind(m, c)
    .first<LinhaMapa>();
}

const completo = (l: LinhaMapa): MapaCompleto => ({
  id: l.id,
  nome: l.nome,
  ordem: l.ordem,
  largura: l.largura,
  altura: l.altura,
  versao: l.versao,
  atualizadoEm: l.atualizado_em,
  mapa: JSON.parse(l.estado_json) as MapaCompleto['mapa'],
  imagemKey: l.imagem_key,
  nevoaKey: l.nevoa_key,
  memoriaKey: l.memoria_key,
});

/** GET /api/campanhas/:id/mapas/:mapa */
export async function verMapa(env: Env, c: string, m: string, usuario: Usuario): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  exigirIdMapa(m);
  const l = await linha(env, c, m);
  if (!l) throw new ErroHttp(404, 'Mapa não encontrado.');
  return json(completo(l));
}

/**
 * PUT /api/campanhas/:id/mapas/:mapa/arquivos/:tipo: envia imagem, névoa ou memória.
 * O id do mapa vem do editor (UUID), então o envio pode acontecer antes de o mapa existir no D1.
 */
export async function enviarArquivo(
  env: Env,
  req: Request,
  c: string,
  m: string,
  tipo: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  exigirIdMapa(m);
  if (!ARQUIVOS.includes(tipo as ArquivoDoMapa))
    throw new ErroHttp(404, 'Tipo de arquivo inválido.');
  const t = tipo as ArquivoDoMapa;
  // Um id de mapa de outra campanha não pode receber arquivos por esta.
  const dono = await env.DB.prepare('SELECT campanha_id FROM mapas WHERE id = ?')
    .bind(m)
    .first<{ campanha_id: string }>();
  if (dono && dono.campanha_id !== c) throw new ErroHttp(404, 'Mapa não encontrado.');

  const limite = t === 'imagem' ? TAMANHO_MAX_IMAGEM : TAMANHO_MAX_CAMADA;
  if (Number(req.headers.get('Content-Length') ?? '0') > limite)
    throw new ErroHttp(413, 'Arquivo grande demais.');
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.byteLength > limite) throw new ErroHttp(413, 'Arquivo grande demais.');
  const tipoReal = tipoPelosBytes(bytes);
  if (!tipoReal || (t !== 'imagem' && tipoReal !== 'image/png'))
    throw new ErroHttp(
      415,
      t === 'imagem' ? 'Envie PNG, JPEG ou WebP.' : 'Névoa e memória são PNG.',
    );
  const chave = chaveDe(c, m, t, await sha256Bytes(bytes));
  if (!(await env.ARQUIVOS.head(chave)))
    await env.ARQUIVOS.put(chave, bytes, { httpMetadata: { contentType: tipoReal } });
  return json({ chave }, 201);
}

/** GET /api/campanhas/:id/mapas/:mapa/arquivos/:tipo: o arquivo atual do mapa. */
export async function baixarArquivo(
  env: Env,
  c: string,
  m: string,
  tipo: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  exigirIdMapa(m);
  if (!ARQUIVOS.includes(tipo as ArquivoDoMapa))
    throw new ErroHttp(404, 'Tipo de arquivo inválido.');
  const l = await linha(env, c, m);
  const chave = l
    ? { imagem: l.imagem_key, nevoa: l.nevoa_key, memoria: l.memoria_key }[tipo as ArquivoDoMapa]
    : null;
  if (!chave) return erro(404, 'Arquivo não encontrado.');
  const obj = await env.ARQUIVOS.get(chave);
  if (!obj) return erro(404, 'Arquivo não encontrado.');
  return new Response(obj.body, {
    headers: {
      'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
      // A chave muda a cada conteúdo novo, mas a URL é a mesma: o navegador não deve guardar.
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/** Confere o formato do mapa (`motor/tipos.ts`). */
function validarMapa(e: unknown, id: string): void {
  if (!e || typeof e !== 'object' || Array.isArray(e)) throw new ErroHttp(400, 'Mapa inválido.');
  const s = e as Record<string, unknown>;
  if (s['formato'] !== VERSAO_FORMATO) throw new ErroHttp(400, 'Formato de mapa desconhecido.');
  if (s['id'] !== id) throw new ErroHttp(400, 'O id do mapa não confere com o endereço.');
  for (const lista of ['paredes', 'portas', 'pecas', 'luzes', 'miniaturas', 'notas'])
    if (!Array.isArray(s[lista])) throw new ErroHttp(400, 'Mapa inválido.');
  if (s['piso'] !== null && (typeof s['piso'] !== 'object' || Array.isArray(s['piso'])))
    throw new ErroHttp(400, 'Mapa inválido.');
}

const inteiroPositivo = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= 100_000;

/**
 * PUT /api/campanhas/:id/mapas/:mapa: cria (versaoBase 0) ou atualiza (versaoBase = versão lida).
 * Responde 409 com a versão atual se outro aparelho gravou antes.
 */
export async function gravarMapa(
  env: Env,
  req: Request,
  c: string,
  m: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  exigirIdMapa(m);
  const texto = await req.text();
  if (texto.length > CORPO_MAX_MAPA) throw new ErroHttp(413, 'Mapa grande demais.');
  let p: Partial<PedidoGravarMapa>;
  try {
    p = JSON.parse(texto) as Partial<PedidoGravarMapa>;
  } catch {
    throw new ErroHttp(400, 'JSON inválido.');
  }
  validarMapa(p.mapa, m);
  const mapa = p.mapa as NonNullable<typeof p.mapa>;
  const nome = typeof mapa.nome === 'string' ? mapa.nome.trim().slice(0, 80) : '';
  if (!nome) throw new ErroHttp(400, 'Informe o nome do mapa.');
  if (!inteiroPositivo(mapa.largura) || !inteiroPositivo(mapa.altura))
    throw new ErroHttp(400, 'Dimensões inválidas.');
  const ordem = typeof p.ordem === 'number' && Number.isInteger(p.ordem) ? p.ordem : 0;
  if (typeof p.versaoBase !== 'number' || !Number.isInteger(p.versaoBase) || p.versaoBase < 0)
    throw new ErroHttp(400, 'Informe versaoBase.');
  const estadoJson = JSON.stringify({ ...mapa, nome });
  if (estadoJson.length > TAMANHO_MAX_ESTADO)
    throw new ErroHttp(413, 'Estado do mapa grande demais.');

  const atual = await env.DB.prepare('SELECT * FROM mapas WHERE id = ?')
    .bind(m)
    .first<LinhaMapa & { campanha_id: string }>();
  if (atual && atual.campanha_id !== c) throw new ErroHttp(404, 'Mapa não encontrado.');

  // As chaves precisam ser deste mapa, do tipo certo, e existir no R2 (só confere as que mudaram).
  const chaves = {
    imagem: p.imagemKey ?? null,
    nevoa: p.nevoaKey ?? null,
    memoria: p.memoriaKey ?? null,
  };
  if (mapa.piso && chaves.imagem === null) throw new ErroHttp(400, 'Envie a imagem do mapa antes.');
  for (const t of ARQUIVOS) {
    const k = chaves[t];
    if (k === null) continue;
    if (typeof k !== 'string' || !CHAVE.test(k) || !k.startsWith(`${prefixo(c, m)}${t}/`))
      throw new ErroHttp(400, `Chave de ${t} inválida.`);
    const antes = atual
      ? { imagem: atual.imagem_key, nevoa: atual.nevoa_key, memoria: atual.memoria_key }[t]
      : null;
    if (k !== antes && !(await env.ARQUIVOS.head(k)))
      throw new ErroHttp(400, `Arquivo de ${t} não enviado.`);
  }

  const agora = Date.now();
  if (!atual) {
    if (p.versaoBase !== 0)
      return json({ erro: 'O mapa não existe mais na nuvem.', versaoAtual: 0 }, 409);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO mapas (id, campanha_id, nome, ordem, largura, altura, versao, estado_json, imagem_key,
                            nevoa_key, memoria_key, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
      ).bind(
        m,
        c,
        nome,
        ordem,
        mapa.largura,
        mapa.altura,
        estadoJson,
        chaves.imagem,
        chaves.nevoa,
        chaves.memoria,
        agora,
      ),
      sqlEvento(env, {
        campanhaId: c,
        usuarioId: usuario.id,
        tipo: 'mapa_criado',
        detalhe: { mapaId: m },
      }),
    ]);
    return json({ versao: 1, atualizadoEm: agora } satisfies RespostaGravarMapa, 201);
  }

  if (atual.versao !== p.versaoBase)
    return json(
      { erro: 'Este mapa foi alterado em outro aparelho.', versaoAtual: atual.versao },
      409,
    );

  const ultimo = await env.DB.prepare(
    'SELECT max(criado_em) AS em FROM snapshots WHERE mapa_id = ?',
  )
    .bind(m)
    .first<{ em: number | null }>();
  const instrucoes: D1PreparedStatement[] = [];
  if (!ultimo?.em || agora - ultimo.em >= INTERVALO_SNAPSHOT)
    instrucoes.push(
      env.DB.prepare(
        `INSERT INTO snapshots (id, mapa_id, versao, estado_json, nevoa_key, memoria_key, motivo, criado_em)
         VALUES (?, ?, ?, ?, ?, ?, 'automatico', ?)`,
      ).bind(
        crypto.randomUUID(),
        m,
        atual.versao,
        atual.estado_json,
        atual.nevoa_key,
        atual.memoria_key,
        agora,
      ),
    );
  instrucoes.push(
    env.DB.prepare(
      `UPDATE mapas SET nome = ?, ordem = ?, largura = ?, altura = ?, versao = versao + 1, estado_json = ?,
              imagem_key = ?, nevoa_key = ?, memoria_key = ?, atualizado_em = ?
        WHERE id = ? AND campanha_id = ? AND versao = ?`,
    ).bind(
      nome,
      ordem,
      mapa.largura,
      mapa.altura,
      estadoJson,
      chaves.imagem,
      chaves.nevoa,
      chaves.memoria,
      agora,
      m,
      c,
      p.versaoBase,
    ),
  );
  const resultados = await env.DB.batch(instrucoes);
  // Outro aparelho pode ter gravado entre a leitura e o UPDATE: o WHERE versao = ? garante.
  if (!resultados.at(-1)?.meta.changes) {
    const v = await env.DB.prepare('SELECT versao FROM mapas WHERE id = ?')
      .bind(m)
      .first<{ versao: number }>();
    return json(
      { erro: 'Este mapa foi alterado em outro aparelho.', versaoAtual: v?.versao ?? 0 },
      409,
    );
  }
  return json({ versao: p.versaoBase + 1, atualizadoEm: agora } satisfies RespostaGravarMapa);
}

/** DELETE /api/campanhas/:id/mapas/:mapa: apaga o mapa, os snapshots e os arquivos no R2. */
export async function apagarMapa(
  env: Env,
  c: string,
  m: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  exigirIdMapa(m);
  const [r] = await env.DB.batch([
    env.DB.prepare('DELETE FROM mapas WHERE id = ? AND campanha_id = ?').bind(m, c),
  ]);
  if (!r?.meta.changes) throw new ErroHttp(404, 'Mapa não encontrado.');
  await env.DB.batch([
    sqlEvento(env, {
      campanhaId: c,
      usuarioId: usuario.id,
      tipo: 'mapa_apagado',
      detalhe: { mapaId: m },
    }),
  ]);
  let cursor: string | undefined;
  do {
    const lista = await env.ARQUIVOS.list({ prefix: prefixo(c, m), ...(cursor ? { cursor } : {}) });
    if (lista.objects.length) await env.ARQUIVOS.delete(lista.objects.map((o) => o.key));
    cursor = lista.truncated ? lista.cursor : undefined;
  } while (cursor);
  return new Response(null, { status: 204 });
}
