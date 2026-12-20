/**
 * Fotos das miniaturas (etapa 5): a foto já recortada no navegador do mestre (PNG ou WebP, com
 * transparência), guardada no R2 da campanha e identificada pelo hash do conteúdo:
 * `campanhas/{c}/fotos/{sha256}`. Uma foto serve a qualquer mapa da campanha.
 *
 * Só dono e mestre enviam e baixam. A TV e os notebooks recebem a foto pelo Modo DM, junto com a cena, e só
 * das miniaturas que estão à vista.
 */
import type { Usuario } from '../shared/api';
import { HASH_DE_FOTO, TAMANHO_MAX_FOTO } from '../shared/limites';
import { exigirPapel } from './campanhas';
import { sha256Bytes } from './cripto';
import { ErroHttp, erro, json } from './http';
import { tipoPelosBytes } from './mapas';

const chave = (c: string, hash: string): string => `campanhas/${c}/fotos/${hash}`;

/** PUT /api/campanhas/:id/fotos → { hash } */
export async function enviarFoto(
  env: Env,
  req: Request,
  c: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  if (Number(req.headers.get('Content-Length') ?? '0') > TAMANHO_MAX_FOTO)
    throw new ErroHttp(413, 'Foto grande demais (máximo 2 MB).');
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.byteLength > TAMANHO_MAX_FOTO)
    throw new ErroHttp(413, 'Foto grande demais (máximo 2 MB).');
  const tipo = tipoPelosBytes(bytes);
  if (tipo !== 'image/png' && tipo !== 'image/webp')
    throw new ErroHttp(415, 'A foto recortada vai em PNG ou WebP.');
  const hash = await sha256Bytes(bytes);
  const k = chave(c, hash);
  if (!(await env.ARQUIVOS.head(k)))
    await env.ARQUIVOS.put(k, bytes, { httpMetadata: { contentType: tipo } });
  return json({ hash }, 201);
}

/** GET /api/campanhas/:id/fotos/:hash */
export async function baixarFoto(
  env: Env,
  c: string,
  hash: string,
  usuario: Usuario,
): Promise<Response> {
  await exigirPapel(env, c, usuario, ['dono', 'mestre']);
  if (!HASH_DE_FOTO.test(hash)) return erro(404, 'Foto não encontrada.');
  const obj = await env.ARQUIVOS.get(chave(c, hash));
  if (!obj) return erro(404, 'Foto não encontrada.');
  return new Response(obj.body, {
    headers: {
      'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
      // Endereçada pelo conteúdo: nunca muda. "private": só o navegador guarda.
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
