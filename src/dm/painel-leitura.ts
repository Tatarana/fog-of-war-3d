/**
 * Painel "Leitura da imagem" (etapa 2b): o mestre clica num trecho de piso e num de parede, e a imagem é
 * separada nas duas classes, mostrada numa camada colorida sobre o piso. Os exemplos valem só enquanto o mapa
 * está aberto; nada disso é salvo nem vai para a TV.
 */
import {
  CELULAS_POR_QUADRADO,
  classificarPiso,
  pxParaQuadrado,
  quadradoParaPx,
  type Celulas,
  type ClasseDeLeitura,
  type ExemploDeLeitura,
  type Mapa,
  type XY,
} from '../motor';
import { celulasDoMapa, desenharLeitura } from './leitura';
import type { Mesa3D } from './mesa3d';

export interface ContextoDaLeitura {
  mesa: Mesa3D;
  mapa(): Mapa | null;
  imagem(): HTMLCanvasElement | null;
  status(texto: string): void;
  /** Avisa a tela para atualizar botões e cursor. */
  mudou(): void;
}

export class PainelDeLeitura {
  /** Classe que o próximo clique marca; `null` = não está marcando. */
  marcando: ClasseDeLeitura | null = null;
  /** Exemplos em pixels da imagem: continuam no mesmo ponto da imagem se o grid for realinhado. */
  private exemplosPx: { classe: ClasseDeLeitura; px: number; py: number }[] = [];
  private celulas: Celulas | null = null;
  private chaveDasCelulas = '';
  private _mascara: Uint8Array | null = null;
  private visivel = true;

  constructor(private readonly ctx: ContextoDaLeitura) {}

  get mascara(): Uint8Array | null {
    return this._mascara;
  }

  get celulasLidas(): Celulas | null {
    return this.celulas;
  }

  get temExemplos(): boolean {
    return this.exemplosPx.length > 0;
  }

  /** Exemplos em quadrados, pelo alinhamento atual. */
  private get exemplos(): ExemploDeLeitura[] {
    const al = this.ctx.mapa()?.piso?.alinhamento;
    if (!al) return [];
    return this.exemplosPx.map((e) => {
      const [x, y] = pxParaQuadrado(al, e.px, e.py);
      return { classe: e.classe, x, y };
    });
  }

  /** Começa (ou para) de marcar exemplos da classe. */
  alternarMarcacao(classe: ClasseDeLeitura): void {
    this.marcando = this.marcando === classe ? null : classe;
    if (this.marcando)
      this.ctx.status(
        this.marcando === 'piso'
          ? 'Clique num trecho de chão. Pisos diferentes (tapete, terra, água) pedem um clique em cada um.'
          : 'Clique num trecho de parede, rocha ou vazio, fora das salas.',
      );
    this.ctx.mudou();
  }

  pararDeMarcar(): void {
    if (!this.marcando) return;
    this.marcando = null;
    this.ctx.mudou();
  }

  /** Clique na mesa enquanto marca: acrescenta um exemplo e refaz a leitura. */
  marcar(p: XY): void {
    const al = this.ctx.mapa()?.piso?.alinhamento;
    if (!this.marcando || !al) return;
    const [px, py] = quadradoParaPx(al, p.x, p.y);
    this.exemplosPx.push({ classe: this.marcando, px, py });
    this.reler();
  }

  limpar(): void {
    this.exemplosPx = [];
    this._mascara = null;
    this.marcando = null;
    this.desenhar();
    this.ctx.status('Exemplos da leitura apagados.');
    this.ctx.mudou();
  }

  definirVisivel(v: boolean): void {
    this.visivel = v;
    this.desenhar();
  }

  /** Mapa trocado: começa do zero. */
  reiniciar(): void {
    this.exemplosPx = [];
    this.celulas = null;
    this.chaveDasCelulas = '';
    this._mascara = null;
    this.marcando = null;
    this.ctx.mesa.mostrarLeitura(null, null);
  }

  /** Alinhamento mudou: a grade de células muda junto, e os exemplos continuam no mesmo ponto da imagem. */
  aoRealinhar(): void {
    if (this.exemplosPx.length) this.reler();
    else this.ctx.mesa.mostrarLeitura(null, null);
  }

  /** Lê as células (se a imagem ou o alinhamento mudaram), classifica e redesenha. */
  private reler(): void {
    const mapa = this.ctx.mapa();
    const imagem = this.ctx.imagem();
    if (!mapa?.piso || !imagem) return;
    const al = mapa.piso.alinhamento;
    const chave = `${mapa.piso.chave}|${al.pxPorQuadrado}|${al.origemX}|${al.origemY}`;
    if (!this.celulas || chave !== this.chaveDasCelulas) {
      this.celulas = celulasDoMapa(imagem, mapa.piso);
      this.chaveDasCelulas = chave;
    }
    if (!this.celulas) return;
    this._mascara = classificarPiso(this.celulas, this.exemplos);
    this.desenhar();
    this.ctx.status(this.resumo());
    this.ctx.mudou();
  }

  private resumo(): string {
    const temPiso = this.exemplosPx.some((e) => e.classe === 'piso');
    const temParede = this.exemplosPx.some((e) => e.classe === 'parede');
    if (!temPiso) return 'Agora marque um trecho de piso.';
    if (!temParede) return 'Agora marque um trecho de parede ou rocha.';
    const m = this._mascara;
    const c = this.celulas;
    if (!m || !c) return 'Não deu para separar com esses exemplos.';
    let piso = 0;
    for (const v of m) piso += v;
    const quadrados = Math.round(piso / (CELULAS_POR_QUADRADO * CELULAS_POR_QUADRADO));
    return `Leitura: cerca de ${quadrados} quadrados de piso (em verde). Se algo saiu errado, marque mais um exemplo ali.`;
  }

  private desenhar(): void {
    const c = this.celulas;
    if (!this.visivel || !c || (!this.exemplosPx.length && !this._mascara)) {
      this.ctx.mesa.mostrarLeitura(null, null);
      return;
    }
    const r = {
      x0: c.x0,
      y0: c.y0,
      x1: c.x0 + c.colunas / CELULAS_POR_QUADRADO,
      y1: c.y0 + c.linhas / CELULAS_POR_QUADRADO,
    };
    this.ctx.mesa.mostrarLeitura(desenharLeitura(c, this._mascara, this.exemplos), r);
  }
}
