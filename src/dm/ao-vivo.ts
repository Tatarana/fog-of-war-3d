/**
 * Conexão do Modo DM com a sala ao vivo (etapa 4): leva aos notebooks de jogador as mesmas mensagens que
 * a TV recebe pelo canal local. Tudo já sai filtrado da `Transmissao`.
 *
 * - Conecta quando um mapa da campanha está aberto e reconecta sozinha se a rede cair.
 * - A câmera, que muda a cada quadro quando o mestre arrasta, sai no máximo 20 vezes por segundo.
 * - O piso só vai quando muda; as máscaras vão comprimidas (`shared/ao-vivo.ts`).
 */
import { PING, PONG, codificarFotos, codificarImagens, type AvisoDaSala } from '../shared/ao-vivo';
import type { MensagemDoMestre } from '../shared/protocolo';

const INTERVALO_CAMERA_MS = 50;
const INTERVALO_PING_MS = 25_000;
const ESPERA_MAXIMA_MS = 15_000;

export class SalaAoVivo {
  private ws: WebSocket | null = null;
  private campanha: string | null = null;
  private tentativas = 0;
  private religar: number | null = null;
  private ping: number | null = null;
  private ultimaCamera = 0;
  private cameraPendente: MensagemDoMestre | null = null;
  private cameraAgendada: number | null = null;
  /** Resumo do último piso mandado: o mesmo piso não vai de novo. */
  private ultimoPiso: string | undefined = undefined;
  /** Fila das imagens, para não ultrapassarem umas às outras enquanto comprimem. */
  private fila: Promise<void> = Promise.resolve();

  /** Notebooks conectados agora. */
  telas = 0;
  /** Chamado quando muda o número de notebooks ou o estado da conexão. */
  aoMudar: (() => void) | null = null;
  /** Um notebook acabou de entrar: mandar tudo de novo. */
  aoPedirTudo: (() => void) | null = null;

  get conectada(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  /** Entra na sala da campanha (ou sai, com `null`). */
  usarCampanha(id: string | null): void {
    if (id === this.campanha) return;
    this.fechar();
    this.campanha = id;
    this.tentativas = 0;
    if (id) this.abrir();
  }

  private abrir(): void {
    if (!this.campanha) return;
    const url = new URL(
      `/api/campanhas/${encodeURIComponent(this.campanha)}/ao-vivo`,
      location.href,
    );
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      this.tentativas = 0;
      this.ultimoPiso = undefined;
      this.ping = window.setInterval(() => this.mandar(PING), INTERVALO_PING_MS);
      this.aoMudar?.();
    };
    ws.onmessage = (e: MessageEvent<unknown>) => {
      if (typeof e.data !== 'string' || e.data === PONG) return;
      let aviso: AvisoDaSala;
      try {
        aviso = JSON.parse(e.data) as AvisoDaSala;
      } catch {
        return;
      }
      if (aviso.tipo !== 'presenca') return;
      this.telas = aviso.telas;
      this.aoMudar?.();
      if (aviso.pedirTudo) {
        this.ultimoPiso = undefined;
        this.aoPedirTudo?.();
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.limpar();
      this.telas = 0;
      this.aoMudar?.();
      if (!this.campanha) return;
      // Reconecta com espera crescente (1 s, 2 s, 4 s… até 15 s).
      const espera = Math.min(ESPERA_MAXIMA_MS, 1000 * 2 ** this.tentativas++);
      this.religar = window.setTimeout(() => {
        this.religar = null;
        this.abrir();
      }, espera);
    };
  }

  private limpar(): void {
    if (this.ping !== null) window.clearInterval(this.ping);
    this.ping = null;
    this.ws = null;
  }

  private fechar(): void {
    if (this.religar !== null) window.clearTimeout(this.religar);
    this.religar = null;
    const ws = this.ws;
    this.limpar();
    ws?.close(1000, 'O mestre saiu.');
    this.telas = 0;
  }

  private mandar(dados: string | ArrayBuffer): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(dados);
  }

  /** Manda uma mensagem da transmissão aos notebooks (se houver algum). */
  enviar(m: MensagemDoMestre): void {
    if (!this.conectada || this.telas === 0) return;
    if (m.tipo === 'imagens') {
      this.fila = this.fila
        .then(async () => {
          const piso = m.imagens?.piso ?? null;
          const chave = piso ? await resumo(piso) : 'sem piso';
          const mandarPiso = chave !== this.ultimoPiso;
          this.ultimoPiso = chave;
          return codificarImagens(m, mandarPiso);
        })
        .then((dados) => this.mandar(dados))
        .catch((e: unknown) => console.error('Imagens para os notebooks:', e));
      return;
    }
    if (m.tipo === 'fotos') {
      this.fila = this.fila
        .then(() => codificarFotos(m))
        .then((dados) => this.mandar(dados))
        .catch((e: unknown) => console.error('Fotos para os notebooks:', e));
      return;
    }
    if (m.tipo === 'camera') {
      this.cameraPendente = m;
      if (this.cameraAgendada !== null) return;
      const espera = Math.max(0, INTERVALO_CAMERA_MS - (Date.now() - this.ultimaCamera));
      this.cameraAgendada = window.setTimeout(() => {
        this.cameraAgendada = null;
        this.ultimaCamera = Date.now();
        if (this.cameraPendente) this.mandar(JSON.stringify(this.cameraPendente));
        this.cameraPendente = null;
      }, espera);
      return;
    }
    this.mandar(JSON.stringify(m));
  }
}

/** Resumo (SHA-1) do conteúdo, só para saber se o piso mudou. */
async function resumo(b: Blob): Promise<string> {
  const d = await crypto.subtle.digest('SHA-1', await b.arrayBuffer());
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
