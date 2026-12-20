/**
 * Notebook de jogador (etapa 4): a visão player recebendo pela rede, da sala ao vivo da campanha.
 *
 * 1. O notebook guarda um token aleatório no navegador (nunca na URL).
 * 2. Sem pareamento, pede um código de 6 dígitos e o mostra; o mestre digita o código no Modo DM.
 * 3. Pareado, conecta por WebSocket (token no subprotocolo) e recebe as mesmas mensagens da TV.
 *
 * Se o mestre desconectar o notebook, o token é esquecido e o pareamento recomeça.
 */
import {
  MensagemInvalida,
  PING,
  PONG,
  SUBPROTOCOLO_TELA,
  decodificarBinario,
} from '../shared/ao-vivo';
import { VERSAO_PROTOCOLO, type MensagemDoMestre } from '../shared/protocolo';

const CHAVE_TOKEN = 'fog3d:tela-token';
const INTERVALO_CONSULTA_MS = 3000;
const INTERVALO_PING_MS = 25_000;
const ESPERA_MAXIMA_MS = 15_000;

/** O que a página mostra enquanto não há cena. */
export interface AvisosDaRede {
  /** Texto principal da espera; `null` esconde a espera. */
  espera(texto: string | null, codigo?: string | null, dica?: string | null): void;
}

function novoToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function token(): string {
  let t = localStorage.getItem(CHAVE_TOKEN);
  if (!t || !/^[A-Za-z0-9_-]{43}$/.test(t)) {
    t = novoToken();
    localStorage.setItem(CHAVE_TOKEN, t);
  }
  return t;
}

const esperar = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export class RedeDoJogador {
  private tentativas = 0;
  private pisoAnterior: Blob | null = null;
  private fila: Promise<void> = Promise.resolve();

  constructor(
    private readonly receber: (m: MensagemDoMestre) => void | Promise<void>,
    private readonly avisos: AvisosDaRede,
  ) {}

  /** Pareia (se preciso) e conecta. Não termina: reconecta sempre que cair. */
  async iniciar(): Promise<void> {
    for (;;) {
      const estado = await this.consultar();
      if (estado === 'pareado') {
        await this.conectar();
        continue;
      }
      if (estado === 'desconhecido') {
        // Sem pareamento válido, nada do mapa pode continuar na tela.
        await this.limparCena();
        await this.pedirCodigo();
      }
      await esperar(INTERVALO_CONSULTA_MS);
    }
  }

  /** Tira o mapa da tela (o mestre desconectou o notebook). */
  private async limparCena(): Promise<void> {
    this.pisoAnterior = null;
    await this.fila;
    await this.receber({ tipo: 'fim', versao: VERSAO_PROTOCOLO });
  }

  /** Pergunta ao servidor se este notebook já foi pareado. */
  private async consultar(): Promise<'pareado' | 'pendente' | 'desconhecido' | 'erro'> {
    try {
      const r = await fetch('/api/telas/eu', {
        headers: { Authorization: `Bearer ${token()}` },
        cache: 'no-store',
      });
      if (r.status === 200) return 'pareado';
      if (r.status === 202) return 'pendente';
      if (r.status === 401) return 'desconhecido';
      return 'erro';
    } catch {
      this.avisos.espera('Sem conexão com o servidor. Tentando de novo…');
      return 'erro';
    }
  }

  private async pedirCodigo(): Promise<void> {
    try {
      let r = await fetch('/api/telas/pareamentos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token() }),
      });
      if (r.status === 409) {
        // O token já foi de um notebook desconectado: começa do zero.
        localStorage.removeItem(CHAVE_TOKEN);
        r = await fetch('/api/telas/pareamentos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: token() }),
        });
      }
      if (!r.ok) throw new Error(String(r.status));
      const { codigo } = (await r.json()) as { codigo: string };
      this.avisos.espera(
        'Para mostrar a mesa neste notebook, o mestre digita este código:',
        `${codigo.slice(0, 3)} ${codigo.slice(3)}`,
        'No Modo DM: painel "Notebooks de jogador", campo Código. O código vale por 10 minutos.',
      );
    } catch {
      this.avisos.espera('Não deu para pedir o código. Tentando de novo…');
    }
  }

  /** Conecta à sala e fica até a conexão cair. */
  private conectar(): Promise<void> {
    this.avisos.espera('Conectando à mesa…');
    const url = new URL('/api/telas/ao-vivo', location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return new Promise((fim) => {
      const ws = new WebSocket(url, [SUBPROTOCOLO_TELA, token()]);
      ws.binaryType = 'arraybuffer';
      let ping = 0;
      ws.onopen = () => {
        this.tentativas = 0;
        this.avisos.espera('Conectado. Aguardando o mestre abrir um mapa…');
        ping = window.setInterval(() => ws.send(PING), INTERVALO_PING_MS);
      };
      ws.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
        // Na ordem em que chegaram, mesmo as imagens, que levam um tempo para abrir.
        this.fila = this.fila
          .then(() => this.tratar(e.data))
          .catch((erro: unknown) => {
            if (!(erro instanceof MensagemInvalida)) console.error(erro);
          });
      };
      ws.onclose = (e) => {
        window.clearInterval(ping);
        if (e.code === 4003) {
          localStorage.removeItem(CHAVE_TOKEN);
          void this.limparCena().then(() => {
            this.avisos.espera('O mestre desconectou este notebook.');
            fim();
          });
          return;
        }
        this.avisos.espera('A conexão caiu. Reconectando…');
        const espera = Math.min(ESPERA_MAXIMA_MS, 1000 * 2 ** this.tentativas++);
        setTimeout(fim, espera);
      };
    });
  }

  private async tratar(dados: string | ArrayBuffer): Promise<void> {
    if (dados === PONG) return;
    if (typeof dados !== 'string') {
      const m = await decodificarBinario(dados, this.pisoAnterior);
      if (m.tipo === 'imagens') this.pisoAnterior = m.imagens?.piso ?? null;
      await this.receber(m);
      return;
    }
    let m: MensagemDoMestre;
    try {
      m = JSON.parse(dados) as MensagemDoMestre;
    } catch {
      return;
    }
    if (m?.versao !== VERSAO_PROTOCOLO) return;
    await this.receber(m);
  }
}
