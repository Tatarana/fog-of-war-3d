/** Fotos das miniaturas (etapa 5): guardadas na campanha pelo hash; só dono e mestre. */
import { SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { api, BASE, entrar, semear } from './ajuda';

beforeEach(semear);

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

const enviar = (cookie: string, corpo: Uint8Array, tipo = 'image/png') =>
  SELF.fetch(`${BASE}/api/campanhas/c1/fotos`, {
    method: 'PUT',
    headers: { Cookie: cookie, Origin: BASE, 'Content-Type': tipo },
    body: corpo,
  });

describe('fotos das miniaturas', () => {
  it('o mestre guarda e baixa pelo hash', async () => {
    const mestre = await entrar('mestre@dev.local');
    const r = await enviar(mestre, PNG);
    expect(r.status).toBe(201);
    const { hash } = (await r.json()) as { hash: string };
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    const b = await api(`/api/campanhas/c1/fotos/${hash}`, { cookie: mestre });
    expect(b.status).toBe(200);
    expect(b.headers.get('Content-Type')).toBe('image/png');
    expect([...new Uint8Array(await b.arrayBuffer())]).toEqual([...PNG]);
  });

  it('recusa o que não é PNG ou WebP, quem é jogador e hash inválido', async () => {
    const mestre = await entrar('mestre@dev.local');
    expect((await enviar(mestre, new Uint8Array([1, 2, 3]))).status).toBe(415);
    expect((await enviar(mestre, new Uint8Array([0xff, 0xd8, 0xff, 0]))).status).toBe(415);
    const jogador = await entrar('jogador@dev.local');
    expect((await enviar(jogador, PNG)).status).toBe(403);
    expect((await api('/api/campanhas/c1/fotos/xyz', { cookie: mestre })).status).toBe(404);
    expect(
      (await api(`/api/campanhas/c1/fotos/${'0'.repeat(64)}`, { cookie: mestre })).status,
    ).toBe(404);
  });
});
