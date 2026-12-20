/**
 * Sala ao vivo de uma campanha (etapa 4): 1 Durable Object por campanha. Portada do `fog-of-war-cloud`.
 *
 * A sala só repassa: o mestre publica a cena já filtrada no PC dele (docs/arquitetura.md §4) e a sala manda
 * para os notebooks. Ela não guarda o mapa nem o que foi enviado. Quando um notebook entra, a sala pede ao
 * mestre que mande tudo de novo.
 *
 * - Só conexões de **mestre** publicam. Quem só assiste e insiste em mandar mensagens é desconectado.
 * - O Worker autentica antes e informa o papel pelos headers internos `X-Fog3d-*` (a sala só é acessível
 *   pelo binding do Worker).
 */
import { DurableObject } from 'cloudflare:workers';
import { PING, PONG, TAMANHO_MAX_MENSAGEM_AO_VIVO, type AvisoDaSala } from '../shared/ao-vivo';

export const HEADER_PAPEL = 'X-Fog3d-Papel';
export const HEADER_USUARIO = 'X-Fog3d-Usuario';
/** Id da tela pareada. */
export const HEADER_TELA = 'X-Fog3d-Tela';
/** Subprotocolo a devolver na resposta (as telas mandam o token no subprotocolo). */
export const HEADER_PROTOCOLO = 'X-Fog3d-Protocolo';

export type PapelNaSala = 'mestre' | 'tela';

interface Anexo {
  papel: PapelNaSala;
}

/** Máximo de mensagens ignoradas de quem só assiste, antes de desconectar. */
const MAX_IGNORADAS = 20;
/** Mestre: até 60 mensagens por segundo, com rajada de 120 (a câmera anda junto com o mestre). */
const TAXA_MESTRE = 60;
const RAJADA_MESTRE = 120;

export class Mesa extends DurableObject<Env> {
  /** Por conexão (perde-se ao hibernar, o que só zera os contadores). */
  private readonly baldes = new WeakMap<
    WebSocket,
    { fichas: number; em: number; ignoradas: number }
  >();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  override fetch(request: Request): Response {
    if (request.headers.get('Upgrade') !== 'websocket')
      return new Response('Esperado WebSocket.', { status: 426 });
    const papel = request.headers.get(HEADER_PAPEL);
    if (papel !== 'mestre' && papel !== 'tela')
      return new Response('Papel inválido.', { status: 400 });

    const { 0: cliente, 1: servidor } = new WebSocketPair();
    const tags = [`papel:${papel}`];
    const usuarioId = request.headers.get(HEADER_USUARIO);
    if (usuarioId) tags.push(`usuario:${usuarioId}`);
    if (papel === 'tela') {
      const tela = request.headers.get(HEADER_TELA);
      if (!tela) return new Response('Tela sem identificação.', { status: 400 });
      tags.push(`tela:${tela}`);
    }
    this.ctx.acceptWebSocket(servidor, tags);
    servidor.serializeAttachment({ papel } satisfies Anexo);
    // Quem chega precisa de tudo: o mestre manda de novo. Um mestre que chega também recebe a presença.
    this.avisarMestres(papel === 'tela');
    const protocolo = request.headers.get(HEADER_PROTOCOLO);
    return new Response(null, {
      status: 101,
      webSocket: cliente,
      ...(protocolo ? { headers: { 'Sec-WebSocket-Protocol': protocolo } } : {}),
    });
  }

  override webSocketMessage(ws: WebSocket, mensagem: string | ArrayBuffer): void {
    const tamanho = typeof mensagem === 'string' ? mensagem.length : mensagem.byteLength;
    if (tamanho > TAMANHO_MAX_MENSAGEM_AO_VIVO) {
      ws.close(1009, 'Mensagem grande demais.');
      return;
    }
    const { papel } = ws.deserializeAttachment() as Anexo;
    const balde = this.balde(ws);
    if (papel !== 'mestre') {
      if (++balde.ignoradas > MAX_IGNORADAS) ws.close(1008, 'Esta conexão só recebe.');
      return;
    }
    if (!this.consumirFicha(balde)) return; // acima da taxa: descarta
    // O conteúdo já saiu filtrado do PC do mestre; a sala só repassa, sem abrir.
    for (const tela of this.abertas('papel:tela'))
      try {
        tela.send(mensagem);
      } catch {
        /* conexão fechando */
      }
  }

  override webSocketClose(): void {
    this.avisarMestres(false);
  }

  override webSocketError(): void {
    this.avisarMestres(false);
  }

  private abertas(tag: string): WebSocket[] {
    return this.ctx.getWebSockets(tag).filter((w) => w.readyState === WebSocket.OPEN);
  }

  /** Conta quem está conectado e avisa os mestres; `pedir` = mandem tudo de novo. */
  private avisarMestres(pedir: boolean): void {
    const aviso: AvisoDaSala = {
      tipo: 'presenca',
      telas: this.abertas('papel:tela').length,
      mestres: this.abertas('papel:mestre').length,
      pedirTudo: pedir,
    };
    const texto = JSON.stringify(aviso);
    for (const ws of this.abertas('papel:mestre'))
      try {
        ws.send(texto);
      } catch {
        /* conexão fechando */
      }
  }

  private balde(ws: WebSocket): { fichas: number; em: number; ignoradas: number } {
    let b = this.baldes.get(ws);
    if (!b) {
      b = { fichas: RAJADA_MESTRE, em: Date.now(), ignoradas: 0 };
      this.baldes.set(ws, b);
    }
    return b;
  }

  private consumirFicha(b: { fichas: number; em: number }): boolean {
    const agora = Date.now();
    b.fichas = Math.min(RAJADA_MESTRE, b.fichas + ((agora - b.em) / 1000) * TAXA_MESTRE);
    b.em = agora;
    if (b.fichas < 1) return false;
    b.fichas -= 1;
    return true;
  }

  /* ---------- chamadas do Worker (RPC) ---------- */

  /** Quantas conexões estão abertas agora (testes). */
  conexoes(): number {
    return this.ctx.getWebSockets().length;
  }

  /**
   * Derruba na hora a conexão de uma tela desconectada pelo mestre: ela para de receber na mesma hora (sai
   * da lista das abertas), e o notebook, ao ver o código 4003, tira o mapa da tela.
   */
  desconectarTela(telaId: string): number {
    const lista = this.ctx.getWebSockets(`tela:${telaId}`);
    for (const ws of lista) ws.close(4003, 'Este notebook foi desconectado pelo mestre.');
    return lista.length;
  }
}
