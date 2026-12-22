import { beforeEach, describe, expect, it } from 'vitest';
import type { CampanhaDoFow } from '../../src/shared/fow';
import { api, entrar, semear } from './ajuda';

beforeEach(semear);

describe('importar direto do fog-of-war', () => {
  it('exige login', async () => {
    expect((await api('/api/fow/campanhas')).status).toBe(401);
  });

  it('lista as campanhas da pessoa no fog-of-war', async () => {
    const cookie = await entrar('dono@dev.local');
    const r = await api('/api/fow/campanhas', { cookie });
    expect(r.status).toBe(200);
    const lista = (await r.json()) as CampanhaDoFow[];
    expect(lista.map((c) => c.nome)).toEqual(['Cripta do cloud']);
    expect(lista[0]!.mapas[0]!.nome).toBe('Salão');
  });

  it('quem não tem nada no fog-of-war recebe lista vazia', async () => {
    const cookie = await entrar('mestre@dev.local');
    expect(await (await api('/api/fow/campanhas', { cookie })).json()).toEqual([]);
  });

  it('traz o mapa em .nevoa, só para quem tem acesso', async () => {
    const dona = await entrar('dono@dev.local');
    const r = await api('/api/fow/campanhas/c-fow/mapas/m-fow', { cookie: dona });
    expect(r.status).toBe(200);
    expect(r.headers.get('Content-Type')).toBe('application/octet-stream');
    expect(new TextDecoder().decode(await r.arrayBuffer())).toBe('NDG1-falso');

    const mestre = await entrar('mestre@dev.local');
    expect((await api('/api/fow/campanhas/c-fow/mapas/m-fow', { cookie: mestre })).status).toBe(
      404,
    );
    expect((await api('/api/fow/campanhas/c-fow/mapas/outro', { cookie: dona })).status).toBe(404);
    expect((await api('/api/fow/campanhas/c-fow/mapas/a.b', { cookie: dona })).status).toBe(404);
  });
});
