/**
 * Servidor MCP mínimo (transporte "Streamable HTTP", sem estado, só respostas JSON, sem SSE).
 * Não autentica: quem chama autentica antes e passa o contexto às ferramentas.
 */

export type ConteudoMcp =
  { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

export interface ResultadoFerramenta {
  content: ConteudoMcp[];
  isError?: boolean;
}

export interface Ferramenta<C> {
  name: string;
  title?: string;
  description: string;
  /** JSON Schema (objeto). */
  inputSchema: object;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
  executar: (
    args: Record<string, unknown>,
    ctx: C,
  ) => Promise<ResultadoFerramenta> | ResultadoFerramenta;
}

export interface InfoServidor {
  nome: string;
  versao: string;
  instrucoes?: string;
}

/** Erro "de uso" lançado por ferramentas: vira resultado com `isError`, legível pelo modelo. */
export class ErroFerramenta extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroFerramenta';
  }
}

/**
 * Revisões do protocolo que sabemos atender, da mais nova para a mais antiga. A revisão 2026-07-28
 * (sem `initialize`, metadados em `_meta`) não é anunciada: os métodos aqui funcionam sem handshake,
 * mas o cliente recebe 400 com a lista e recua para uma versão suportada.
 */
export const VERSOES_SUPORTADAS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;

const CORPO_MAX = 1024 * 1024;

type Id = string | number | null;

const resposta = (corpo: unknown, status = 200, extra?: HeadersInit): Response => {
  const h = new Headers(extra);
  h.set('Cache-Control', 'no-store');
  return Response.json(corpo, { status, headers: h });
};

const erroRpc = (id: Id, code: number, message: string, status = 200): Response =>
  resposta({ jsonrpc: '2.0', id, error: { code, message } }, status);

const ehObjeto = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function tipoConfere(tipo: unknown, valor: unknown): boolean {
  switch (tipo) {
    case 'string':
      return typeof valor === 'string';
    case 'number':
      return typeof valor === 'number' && Number.isFinite(valor);
    case 'integer':
      return typeof valor === 'number' && Number.isInteger(valor);
    case 'boolean':
      return typeof valor === 'boolean';
    case 'array':
      return Array.isArray(valor);
    case 'object':
      return ehObjeto(valor);
    default:
      return true;
  }
}

const NOMES_TIPO: Record<string, string> = {
  string: 'texto',
  number: 'número',
  integer: 'número inteiro',
  boolean: 'verdadeiro/falso',
  array: 'lista',
  object: 'objeto',
};

/** Valida um valor contra o trecho de schema; devolve a mensagem de erro ou null. */
function validarValor(caminho: string, schema: unknown, valor: unknown): string | null {
  if (!ehObjeto(schema)) return null;
  if (schema.type !== undefined && !tipoConfere(schema.type, valor))
    return `O campo "${caminho}" deve ser ${NOMES_TIPO[String(schema.type)] ?? String(schema.type)}.`;
  if (Array.isArray(schema.enum) && !schema.enum.includes(valor))
    return `O campo "${caminho}" deve ser um destes valores: ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}.`;
  if (typeof valor === 'number') {
    if (typeof schema.minimum === 'number' && valor < schema.minimum)
      return `O campo "${caminho}" deve ser no mínimo ${schema.minimum}.`;
    if (typeof schema.maximum === 'number' && valor > schema.maximum)
      return `O campo "${caminho}" deve ser no máximo ${schema.maximum}.`;
  }
  if (Array.isArray(valor) && ehObjeto(schema.items) && schema.items.type !== undefined) {
    for (let i = 0; i < valor.length; i++) {
      if (!tipoConfere(schema.items.type, valor[i]))
        return `O item ${i} do campo "${caminho}" deve ser ${NOMES_TIPO[String(schema.items.type)] ?? String(schema.items.type)}.`;
    }
  }
  return null;
}

/** Validação mínima de argumentos contra um JSON Schema de objeto. null = ok. */
export function validarArgumentos(schema: object, args: unknown): string | null {
  if (!ehObjeto(args)) return 'Os argumentos devem ser um objeto.';
  const s = schema as Record<string, unknown>;
  const props = ehObjeto(s.properties) ? s.properties : {};
  if (Array.isArray(s.required)) {
    for (const nome of s.required) {
      if (typeof nome === 'string' && (args[nome] === undefined || args[nome] === null))
        return `O campo "${nome}" é obrigatório.`;
    }
  }
  for (const [nome, valor] of Object.entries(args)) {
    if (!(nome in props)) {
      if (s.additionalProperties === false) return `O campo "${nome}" não existe nesta ferramenta.`;
      continue;
    }
    const erro = validarValor(nome, props[nome], valor);
    if (erro) return erro;
  }
  return null;
}

const resultadoErro = (texto: string): ResultadoFerramenta => ({
  content: [{ type: 'text', text: texto }],
  isError: true,
});

async function chamarFerramenta<C>(
  params: Record<string, unknown>,
  ferramentas: readonly Ferramenta<C>[],
  ctx: C,
): Promise<ResultadoFerramenta | null> {
  const ferr = ferramentas.find((f) => f.name === params.name);
  if (!ferr) return null;
  const args = params.arguments ?? {};
  const invalido = validarArgumentos(ferr.inputSchema, args);
  if (invalido) return resultadoErro(invalido);
  try {
    return await ferr.executar(args as Record<string, unknown>, ctx);
  } catch (e) {
    if (e instanceof ErroFerramenta) return resultadoErro(e.message);
    console.error(`Erro na ferramenta MCP ${ferr.name}:`, e);
    return resultadoErro('Erro interno ao executar a ferramenta. Tente novamente.');
  }
}

/** Atende uma requisição ao endpoint MCP. */
export async function responderMcp<C>(
  req: Request,
  ferramentas: readonly Ferramenta<C>[],
  ctx: C,
  info: InfoServidor,
): Promise<Response> {
  if (req.method !== 'POST')
    return resposta({ erro: 'Método não permitido.' }, 405, { Allow: 'POST' });

  const origem = req.headers.get('Origin');
  if (origem && origem !== new URL(req.url).origin)
    return erroRpc(null, -32600, 'Origem não permitida.', 403);

  const tipo = req.headers.get('Content-Type') ?? '';
  if (!tipo.toLowerCase().startsWith('application/json'))
    return erroRpc(null, -32600, 'Content-Type deve ser application/json.', 415);

  const texto = await req.text();
  if (texto.length > CORPO_MAX) return erroRpc(null, -32600, 'Corpo grande demais.', 413);

  let msg: unknown;
  try {
    msg = JSON.parse(texto);
  } catch {
    return erroRpc(null, -32700, 'JSON inválido.', 400);
  }
  if (Array.isArray(msg)) return erroRpc(null, -32600, 'Lotes (batch) não são suportados.', 400);
  if (!ehObjeto(msg) || msg.jsonrpc !== '2.0')
    return erroRpc(null, -32600, 'Mensagem JSON-RPC 2.0 inválida.', 400);

  // Respostas do cliente (têm id, sem method) e notificações (method, sem id): só confirmamos.
  if (typeof msg.method !== 'string') return new Response(null, { status: 202 });
  if (msg.id === undefined) return new Response(null, { status: 202 });
  const id = msg.id as Id;
  if (id !== null && typeof id !== 'string' && typeof id !== 'number')
    return erroRpc(null, -32600, 'Id inválido.', 400);

  const params = ehObjeto(msg.params) ? msg.params : {};
  const ok = (result: unknown): Response => resposta({ jsonrpc: '2.0', id, result });

  if (msg.method === 'initialize') {
    const pedida = params.protocolVersion;
    const versao =
      typeof pedida === 'string' && (VERSOES_SUPORTADAS as readonly string[]).includes(pedida)
        ? pedida
        : VERSOES_SUPORTADAS[0];
    return ok({
      protocolVersion: versao,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: info.nome, version: info.versao },
      ...(info.instrucoes ? { instructions: info.instrucoes } : {}),
    });
  }

  // Após o handshake o cliente manda MCP-Protocol-Version; versão desconhecida => 400.
  const versaoHeader = req.headers.get('MCP-Protocol-Version');
  if (versaoHeader && !(VERSOES_SUPORTADAS as readonly string[]).includes(versaoHeader))
    return resposta(
      {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32602,
          message: `Versão do protocolo não suportada: ${versaoHeader}.`,
          data: { supported: VERSOES_SUPORTADAS },
        },
      },
      400,
    );

  switch (msg.method) {
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({
        tools: ferramentas.map((f) => ({
          name: f.name,
          ...(f.title ? { title: f.title } : {}),
          description: f.description,
          inputSchema: f.inputSchema,
          ...(f.annotations ? { annotations: f.annotations } : {}),
        })),
      });
    case 'tools/call': {
      if (typeof params.name !== 'string')
        return erroRpc(id, -32602, 'Parâmetro "name" é obrigatório.');
      const r = await chamarFerramenta(params, ferramentas, ctx);
      if (!r) return erroRpc(id, -32602, `Ferramenta desconhecida: ${params.name}.`);
      return ok(r);
    }
    default:
      return erroRpc(id, -32601, `Método não encontrado: ${msg.method}.`);
  }
}
