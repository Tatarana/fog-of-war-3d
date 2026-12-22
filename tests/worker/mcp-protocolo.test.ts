import { describe, expect, it } from 'vitest';
import {
  ErroFerramenta,
  responderMcp,
  validarArgumentos,
  type Ferramenta,
} from '../../src/worker/mcp/protocolo';

interface Ctx {
  usuario: string;
}

const ferramentas: Ferramenta<Ctx>[] = [
  {
    name: 'ver',
    title: 'Ver',
    description: 'Devolve texto e imagem.',
    inputSchema: {
      type: 'object',
      properties: {
        nome: { type: 'string' },
        n: { type: 'integer', minimum: 1, maximum: 5 },
        modo: { type: 'string', enum: ['a', 'b'] },
        lista: { type: 'array', items: { type: 'number' } },
      },
      required: ['nome'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    executar: (args, ctx) => ({
      content: [
        { type: 'text', text: `${ctx.usuario}:${String(args.nome)}` },
        { type: 'image', data: 'AAAA', mimeType: 'image/png' },
      ],
    }),
  },
  {
    name: 'falha',
    description: 'Sempre falha.',
    inputSchema: { type: 'object', properties: {} },
    executar: () => {
      throw new ErroFerramenta('Mapa não encontrado.');
    },
  },
];

const info = { nome: 'fow3d', versao: '1.0.0', instrucoes: 'Use com cuidado.' };

const chamar = (corpo: unknown, headers: Record<string, string> = {}) =>
  responderMcp(
    new Request('https://exemplo.test/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
    }),
    ferramentas,
    { usuario: 'u1' },
    info,
  );

const rpc = (method: string, params?: unknown) => ({ jsonrpc: '2.0', id: 1, method, params });

describe('responderMcp', () => {
  it('initialize ecoa versão conhecida', async () => {
    const r = await chamar(rpc('initialize', { protocolVersion: '2025-03-26' }));
    expect(r.status).toBe(200);
    expect(r.headers.get('Cache-Control')).toBe('no-store');
    const j = (await r.json()) as { result: Record<string, unknown> };
    expect(j.result).toEqual({
      protocolVersion: '2025-03-26',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'fow3d', version: '1.0.0' },
      instructions: 'Use com cuidado.',
    });
  });

  it('initialize devolve a versão mais nova para versão desconhecida', async () => {
    const r = await chamar(rpc('initialize', { protocolVersion: '1999-01-01' }));
    const j = (await r.json()) as { result: { protocolVersion: string } };
    expect(j.result.protocolVersion).toBe('2025-11-25');
  });

  it('notificações recebem 202 sem corpo', async () => {
    const r = await chamar({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(r.status).toBe(202);
    expect(await r.text()).toBe('');
  });

  it('tools/list não expõe executar', async () => {
    const r = await chamar(rpc('tools/list'));
    const j = (await r.json()) as { result: { tools: Record<string, unknown>[] } };
    expect(j.result.tools).toHaveLength(2);
    expect(j.result.tools[0]!).toMatchObject({
      name: 'ver',
      title: 'Ver',
      annotations: { readOnlyHint: true },
    });
    expect(j.result.tools[0]!).not.toHaveProperty('executar');
  });

  it('tools/call com sucesso', async () => {
    const r = await chamar(rpc('tools/call', { name: 'ver', arguments: { nome: 'x' } }));
    const j = (await r.json()) as { result: { content: unknown[]; isError?: boolean } };
    expect(j.result.isError).toBeUndefined();
    expect(j.result.content).toEqual([
      { type: 'text', text: 'u1:x' },
      { type: 'image', data: 'AAAA', mimeType: 'image/png' },
    ]);
  });

  it('erro de validação vira resultado com isError', async () => {
    const r = await chamar(rpc('tools/call', { name: 'ver', arguments: { n: 2 } }));
    const j = (await r.json()) as { result: { isError: boolean; content: { text: string }[] } };
    expect(j.result.isError).toBe(true);
    expect(j.result.content[0]?.text).toContain('"nome"');
  });

  it('ErroFerramenta vira resultado com isError', async () => {
    const r = await chamar(rpc('tools/call', { name: 'falha', arguments: {} }));
    const j = (await r.json()) as { result: { isError: boolean; content: { text: string }[] } };
    expect(j.result.isError).toBe(true);
    expect(j.result.content[0]?.text).toBe('Mapa não encontrado.');
  });

  it('ferramenta desconhecida é erro JSON-RPC -32602', async () => {
    const r = await chamar(rpc('tools/call', { name: 'nada' }));
    const j = (await r.json()) as { error: { code: number } };
    expect(j.error.code).toBe(-32602);
  });

  it('método desconhecido é -32601', async () => {
    const r = await chamar(rpc('foo/bar'));
    const j = (await r.json()) as { error: { code: number } };
    expect(j.error.code).toBe(-32601);
  });

  it('ping responde {}', async () => {
    const r = await chamar(rpc('ping'));
    expect(((await r.json()) as { result: object }).result).toEqual({});
  });

  it('batch é rejeitado', async () => {
    const r = await chamar([rpc('ping')]);
    expect(r.status).toBe(400);
    expect(((await r.json()) as { error: { code: number } }).error.code).toBe(-32600);
  });

  it('JSON inválido é -32700', async () => {
    const r = await chamar('{oops');
    expect(r.status).toBe(400);
    expect(((await r.json()) as { error: { code: number } }).error.code).toBe(-32700);
  });

  it('versão de protocolo desconhecida no header dá 400', async () => {
    const r = await chamar(rpc('tools/list'), { 'MCP-Protocol-Version': '2026-07-28' });
    expect(r.status).toBe(400);
  });

  it('GET dá 405 com Allow: POST', async () => {
    const r = await responderMcp(
      new Request('https://exemplo.test/mcp'),
      ferramentas,
      { usuario: 'u1' },
      info,
    );
    expect(r.status).toBe(405);
    expect(r.headers.get('Allow')).toBe('POST');
  });

  it('Origin de outra origem dá 403', async () => {
    const r = await chamar(rpc('ping'), { Origin: 'https://mal.test' });
    expect(r.status).toBe(403);
  });

  it('Content-Type errado dá 415', async () => {
    const r = await responderMcp(
      new Request('https://exemplo.test/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: '{}',
      }),
      ferramentas,
      { usuario: 'u1' },
      info,
    );
    expect(r.status).toBe(415);
  });
});

describe('validarArgumentos', () => {
  const schema = ferramentas[0]!.inputSchema;
  it('aceita argumentos válidos', () => {
    expect(validarArgumentos(schema, { nome: 'a', n: 3, modo: 'a', lista: [1, 2] })).toBeNull();
  });
  it('rejeita tipo, enum, limites, itens e campos extras', () => {
    expect(validarArgumentos(schema, { nome: 1 })).toContain('"nome"');
    expect(validarArgumentos(schema, { nome: 'a', modo: 'z' })).toContain('"modo"');
    expect(validarArgumentos(schema, { nome: 'a', n: 9 })).toContain('"n"');
    expect(validarArgumentos(schema, { nome: 'a', n: 1.5 })).toContain('"n"');
    expect(validarArgumentos(schema, { nome: 'a', lista: ['x'] })).toContain('"lista"');
    expect(validarArgumentos(schema, { nome: 'a', extra: 1 })).toContain('"extra"');
    expect(validarArgumentos(schema, 'x')).not.toBeNull();
  });
});
