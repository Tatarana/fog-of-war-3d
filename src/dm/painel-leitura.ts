/**
 * Painel "Leitura da imagem" (etapa 2): o mestre clica num trecho de piso e num de parede, e a imagem é
 * separada nas duas classes, mostrada numa camada colorida sobre o piso (2b). O pincel corrige a separação à
 * mão. Colunas e estátuas redondas são achadas na imagem e sugeridas como peças Coluna, sem paredes em volta.
 * A borda do piso vira paredes e portas sugeridas (2c); o mestre descarta o que estiver errado, uma por
 * uma ou em grupo, e aceita o resto (2d). Os exemplos valem só enquanto o mapa está aberto; nada disso é salvo
 * nem vai para a TV até ser aceito.
 */
import {
  CELULAS_POR_QUADRADO,
  adicionarParedes,
  aplicarPortaSugerida,
  acharColunasNaImagem,
  adicionarPeca,
  classificarPiso,
  distanciaAoSegmento,
  exemplosAutomaticos,
  gruposDeParedes,
  novaPeca,
  paredesDaMascara,
  paredesDuvidosas,
  pocosComoPiso,
  portasSugeridas,
  pxParaQuadrado,
  quadradoParaPx,
  tirarColunasDaMascara,
  type ColunaAchada,
  type Celulas,
  type ClasseDeLeitura,
  type ExemploDeLeitura,
  type Mapa,
  type Ponto,
  type XY,
} from '../motor';
import { celulasDoMapa, desenharLeitura, type SugestoesDesenhadas } from './leitura';
import type { Mesa3D } from './mesa3d';

export interface ContextoDaLeitura {
  mesa: Mesa3D;
  mapa(): Mapa | null;
  imagem(): HTMLCanvasElement | null;
  status(texto: string): void;
  /** Aplica uma alteração ao mapa (com desfazer, cena, TV e salvamento). */
  alterar(novo: Mapa, mensagem: string): void;
  /** Avisa a tela para atualizar botões e cursor. */
  mudou(): void;
}

/** O que o próximo clique faz: marcar um exemplo ou pintar/apagar piso com o pincel. */
export type Marcacao = ClasseDeLeitura | 'pintar' | 'apagar';

/** Raio do pincel, em quadrados. */
const RAIO_DO_PINCEL = 0.5;

interface Sugestoes {
  paredes: [Ponto, Ponto][];
  grupos: number[];
  duvidosas: boolean[];
  descartadas: boolean[];
  portas: [Ponto, Ponto][];
  portasDescartadas: boolean[];
  colunas: ColunaAchada[];
  colunasDescartadas: boolean[];
}

export class PainelDeLeitura {
  /** O que o próximo clique faz; `null` = nada da leitura. */
  marcando: Marcacao | null = null;
  /** Exemplos em pixels da imagem: continuam no mesmo ponto da imagem se o grid for realinhado. */
  private exemplosPx: { classe: ClasseDeLeitura; px: number; py: number }[] = [];
  /** Pinceladas, também em pixels da imagem, aplicadas por cima da separação automática. */
  private pinceladas: { piso: boolean; px: number; py: number }[] = [];
  private celulas: Celulas | null = null;
  private chaveDasCelulas = '';
  private _mascara: Uint8Array | null = null;
  /**
   * Colunas e estátuas redondas achadas na imagem (com a chave das células em que foram achadas). A área delas
   * volta a ser piso na máscara, para as paredes não as contornarem.
   */
  private colunas: { chave: string; lista: ColunaAchada[] } | null = null;
  private visivel = true;
  /** Sugestões; `null` = o mestre ainda não pediu. Depois de pedidas, acompanham cada mudança da leitura. */
  private sug: Sugestoes | null = null;
  /** Última pincelada do arrasto em andamento (pixels da imagem). */
  private ultimaPincelada: { px: number; py: number } | null = null;

  constructor(private readonly ctx: ContextoDaLeitura) {}

  get mascara(): Uint8Array | null {
    return this._mascara;
  }

  get temSugestoes(): boolean {
    return (
      !!this.sug &&
      (this.sug.paredes.length > 0 || this.sug.portas.length > 0 || this.sug.colunas.length > 0)
    );
  }

  get temDuvidosas(): boolean {
    return !!this.sug?.duvidosas.some((d, i) => d && !this.sug?.descartadas[i]);
  }

  get pincelAtivo(): boolean {
    return this.marcando === 'pintar' || this.marcando === 'apagar';
  }

  get camadaVisivel(): boolean {
    return this.visivel;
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

  /** Começa (ou para) de marcar exemplos de uma classe ou de usar o pincel. */
  alternarMarcacao(m: Marcacao): void {
    this.marcando = this.marcando === m ? null : m;
    const dicas: Record<Marcacao, string> = {
      piso: 'Clique num trecho de chão. Pisos diferentes (tapete, terra, água) pedem um clique em cada um.',
      parede: 'Clique num trecho de parede, rocha ou vazio, fora das salas.',
      pintar: 'Pincel: clique ou arraste para pintar piso onde a leitura errou.',
      apagar: 'Pincel: clique ou arraste para apagar piso onde a leitura errou.',
    };
    if (this.marcando) this.ctx.status(dicas[this.marcando]);
    if (this.pincelAtivo && !this._mascara)
      this.ctx.status(
        'O pincel corrige a leitura: primeiro marque um trecho de piso e um de parede.',
      );
    this.ctx.mudou();
  }

  /** Fim de um arrasto do pincel: a próxima pincelada começa um traço novo. */
  soltarPincel(): void {
    this.ultimaPincelada = null;
  }

  pararDeMarcar(): void {
    if (!this.marcando) return;
    this.marcando = null;
    this.ctx.mudou();
  }

  /** Clique na mesa enquanto marca: acrescenta um exemplo (e refaz a leitura) ou dá uma pincelada. */
  marcar(p: XY): void {
    const al = this.ctx.mapa()?.piso?.alinhamento;
    if (!this.marcando || !al) return;
    const [px, py] = quadradoParaPx(al, p.x, p.y);
    if (this.marcando === 'pintar' || this.marcando === 'apagar') {
      if (!this._mascara) return;
      // Num arrasto, os eventos chegam espaçados: preenche o caminho desde a última pincelada.
      const piso = this.marcando === 'pintar';
      const anterior = this.ultimaPincelada;
      const passos = anterior
        ? Math.max(
            1,
            Math.ceil(Math.hypot(px - anterior.px, py - anterior.py) / (al.pxPorQuadrado * 0.25)),
          )
        : 1;
      for (let i = 1; i <= passos; i++) {
        const t = i / passos;
        const ponto = anterior
          ? {
              piso,
              px: anterior.px + (px - anterior.px) * t,
              py: anterior.py + (py - anterior.py) * t,
            }
          : { piso, px, py };
        this.pinceladas.push(ponto);
        this.aplicarPincelada(ponto);
      }
      this.ultimaPincelada = { px, py };
      this.depoisDeMudarMascara(false);
      return;
    }
    this.exemplosPx.push({ classe: this.marcando, px, py });
    this.reler();
  }

  limpar(): void {
    this.exemplosPx = [];
    this.pinceladas = [];
    this._mascara = null;
    this.sug = null;
    this.marcando = null;
    this.desenhar();
    this.ctx.status('Exemplos e pinceladas da leitura apagados.');
    this.ctx.mudou();
  }

  /**
   * Primeira leitura de uma imagem nova, sem cliques: escolhe exemplos de piso e de parede sozinho e já
   * sugere paredes e portas. Devolve se conseguiu; se a imagem não se divide bem em dois tons, o mestre marca
   * os exemplos à mão.
   */
  lerAutomaticamente(): boolean {
    const mapa = this.ctx.mapa();
    const imagem = this.ctx.imagem();
    if (!mapa?.piso || !imagem) return false;
    const c = celulasDoMapa(imagem, mapa.piso);
    if (!c) return false;
    const exemplos = exemplosAutomaticos(c);
    if (!exemplos) return false;
    const al = mapa.piso.alinhamento;
    this.exemplosPx = exemplos.map((e) => {
      const [px, py] = quadradoParaPx(al, e.x, e.y);
      return { classe: e.classe, px, py };
    });
    this.reler();
    if (!this._mascara) return false;
    this.sugerir();
    return this.temSugestoes;
  }

  /** Sugere paredes e portas pela borda do piso. */
  sugerir(): void {
    if (!this._mascara || !this.celulas) {
      this.ctx.status('Primeiro marque um trecho de piso e um de parede.');
      return;
    }
    this.marcando = null;
    this.visivel = true;
    this.calcularSugestoes();
    this.desenhar();
    this.ctx.status(this.resumoDasSugestoes());
    this.ctx.mudou();
  }

  private resumoDasSugestoes(): string {
    const s = this.sug;
    if (!s || (!s.paredes.length && !s.portas.length))
      return 'Nenhuma parede sugerida: a leitura não achou bordas de piso.';
    const duvidosas = s.duvidosas.filter((d, i) => d && !s.descartadas[i]).length;
    const colunas = s.colunas.length ? `, ${s.colunas.length} colunas (em lilás)` : '';
    return (
      `${s.paredes.length} paredes e ${s.portas.length} portas sugeridas${colunas}` +
      (duvidosas ? `, ${duvidosas} duvidosas (em laranja)` : '') +
      '. Clique numa sugestão para descartá-la ou recuperá-la; Shift+clique vale para o grupo todo.'
    );
  }

  /**
   * Clique na mesa com sugestões à vista: descarta ou recupera a sugestão mais próxima (Shift: o grupo de
   * paredes ligadas a ela). Devolve se havia uma sugestão perto do clique.
   */
  clicarSugestao(p: XY, grupo: boolean): boolean {
    const s = this.sug;
    if (!s || !this.visivel) return false;
    const raio = Math.max(0.2, this.ctx.mesa.quadradosPorPixel() * 8);
    let melhor: { tipo: 'parede' | 'porta' | 'coluna'; i: number; d: number } | null = null;
    s.paredes.forEach(([a, b], i) => {
      const d = distanciaAoSegmento(p, a, b);
      if (d <= raio && (!melhor || d < melhor.d)) melhor = { tipo: 'parede', i, d };
    });
    s.portas.forEach(([a, b], i) => {
      const d = distanciaAoSegmento(p, a, b);
      // Portas ficam por cima: ganham por pouca diferença.
      if (d <= raio && (!melhor || d < melhor.d + 0.05)) melhor = { tipo: 'porta', i, d };
    });
    s.colunas.forEach((c, i) => {
      const d = Math.max(0, Math.hypot(p.x - c.x, p.y - c.y) - c.diametro / 2);
      if (d <= raio && (!melhor || d < melhor.d)) melhor = { tipo: 'coluna', i, d };
    });
    const achada = melhor as { tipo: 'parede' | 'porta' | 'coluna'; i: number; d: number } | null;
    if (!achada) return false;
    if (achada.tipo === 'coluna') {
      s.colunasDescartadas[achada.i] = !s.colunasDescartadas[achada.i];
    } else if (achada.tipo === 'porta') {
      s.portasDescartadas[achada.i] = !s.portasDescartadas[achada.i];
    } else {
      const novo = !s.descartadas[achada.i];
      if (grupo) {
        const g = s.grupos[achada.i];
        s.grupos.forEach((gi, j) => {
          if (gi === g) s.descartadas[j] = novo;
        });
      } else s.descartadas[achada.i] = novo;
    }
    this.desenhar();
    this.ctx.status(this.resumoDasSugestoes());
    this.ctx.mudou();
    return true;
  }

  descartarDuvidosas(): void {
    const s = this.sug;
    if (!s) return;
    s.duvidosas.forEach((d, i) => {
      if (d) s.descartadas[i] = true;
    });
    this.desenhar();
    this.ctx.status(this.resumoDasSugestoes());
    this.ctx.mudou();
  }

  /** Acrescenta ao mapa as paredes e portas sugeridas que não foram descartadas (dá para desfazer). */
  aceitar(): void {
    const mapa = this.ctx.mapa();
    const s = this.sug;
    if (!mapa || !s) return;
    const paredes = s.paredes.filter((_, i) => !s.descartadas[i]);
    const portas = s.portas.filter((_, i) => !s.portasDescartadas[i]);
    const colunas = s.colunas.filter((_, i) => !s.colunasDescartadas[i]);
    if (!paredes.length && !portas.length && !colunas.length) {
      this.ctx.status('Todas as sugestões estão descartadas.');
      return;
    }
    let novo = adicionarParedes(mapa, paredes);
    for (const [p, q] of portas) novo = aplicarPortaSugerida(novo, p, q);
    // Colunas e estátuas viram peças Coluna, cilíndricas, que ocupam o lugar e bloqueiam a visão.
    for (const c of colunas)
      novo = adicionarPeca(novo, {
        ...novaPeca('coluna', { x: c.x, y: c.y }),
        largura: c.diametro,
        profundidade: c.diametro,
      });
    this.sug = null;
    // O que foi aceito aparece na cena; a camada some para não atrapalhar a conferência.
    this.visivel = false;
    this.desenhar();
    this.ctx.alterar(
      novo,
      `${paredes.length} paredes, ${portas.length} portas e ${colunas.length} colunas acrescentadas. Ctrl+Z desfaz.`,
    );
  }

  private calcularSugestoes(): void {
    const c = this.celulas;
    if (!this._mascara || !c) {
      this.sug = null;
      return;
    }
    const paredes = paredesDaMascara(this._mascara, c.colunas, c.linhas, c.x0, c.y0);
    const grupos = gruposDeParedes(paredes);
    const colunas = this.colunas?.lista ?? [];
    // Porta encostada numa coluna é resto do contorno da coluna, não porta.
    const portas = portasSugeridas(paredes, c, this._mascara).filter(([a, b]) => {
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2;
      return !colunas.some((k) => Math.hypot(mx - k.x, my - k.y) < k.diametro / 2 + 0.6);
    });
    this.sug = {
      paredes,
      grupos,
      duvidosas: paredesDuvidosas(paredes, grupos),
      descartadas: paredes.map(() => false),
      portas,
      portasDescartadas: portas.map(() => false),
      colunas,
      colunasDescartadas: colunas.map(() => false),
    };
  }

  definirVisivel(v: boolean): void {
    this.visivel = v;
    this.desenhar();
  }

  /** Mapa trocado: começa do zero. */
  reiniciar(): void {
    this.exemplosPx = [];
    this.pinceladas = [];
    this.sug = null;
    this.celulas = null;
    this.chaveDasCelulas = '';
    this._mascara = null;
    this.colunas = null;
    this.marcando = null;
    this.ctx.mesa.mostrarLeitura(null, null);
  }

  /** Alinhamento mudou: a grade de células muda junto, e os exemplos continuam no mesmo ponto da imagem. */
  aoRealinhar(): void {
    if (this.exemplosPx.length) this.reler();
    else this.ctx.mesa.mostrarLeitura(null, null);
  }

  /** Lê as células (se a imagem ou o alinhamento mudaram), classifica, aplica o pincel e redesenha. */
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
    const c = this.celulas;
    let mascara = classificarPiso(c, this.exemplos);
    if (mascara) mascara = pocosComoPiso(c, mascara).mascara;
    if (mascara && c.brilho) {
      // As colunas são achadas uma vez por imagem e alinhamento (é a parte demorada da leitura).
      if (this.colunas?.chave !== chave)
        this.colunas = {
          chave,
          lista: acharColunasNaImagem(c.brilho, mascara, c.colunas, c.linhas),
        };
      mascara = tirarColunasDaMascara(mascara, c.colunas, c.linhas, c.x0, c.y0, this.colunas.lista);
    }
    this._mascara = mascara;
    if (this._mascara) for (const p of this.pinceladas) this.aplicarPincelada(p);
    this.depoisDeMudarMascara(true);
  }

  private depoisDeMudarMascara(comResumo: boolean): void {
    if (this.sug) this.calcularSugestoes();
    this.visivel = true;
    this.desenhar();
    if (comResumo) this.ctx.status(this.sug ? this.resumoDasSugestoes() : this.resumo());
    this.ctx.mudou();
  }

  /** Pinta (ou apaga) piso num disco em volta da pincelada. */
  private aplicarPincelada(p: { piso: boolean; px: number; py: number } | undefined): void {
    const c = this.celulas;
    const m = this._mascara;
    const al = this.ctx.mapa()?.piso?.alinhamento;
    if (!p || !c || !m || !al) return;
    const [qx, qy] = pxParaQuadrado(al, p.px, p.py);
    const k = CELULAS_POR_QUADRADO;
    const r = RAIO_DO_PINCEL * k;
    const ccx = (qx - c.x0) * k;
    const ccy = (qy - c.y0) * k;
    for (let cy = Math.floor(ccy - r); cy <= Math.ceil(ccy + r); cy++)
      for (let cx = Math.floor(ccx - r); cx <= Math.ceil(ccx + r); cx++) {
        if (cx < 0 || cy < 0 || cx >= c.colunas || cy >= c.linhas) continue;
        if (Math.hypot(cx + 0.5 - ccx, cy + 0.5 - ccy) > r) continue;
        const i = cy * c.colunas + cx;
        if (c.dentro[i]) m[i] = p.piso ? 1 : 0;
      }
  }

  private resumo(): string {
    const temPiso = this.exemplosPx.some((e) => e.classe === 'piso');
    const temParede = this.exemplosPx.some((e) => e.classe === 'parede');
    if (!temPiso) return 'Agora marque um trecho de piso.';
    if (!temParede) return 'Agora marque um trecho de parede ou rocha.';
    const m = this._mascara;
    if (!m) return 'Não deu para separar com esses exemplos.';
    let piso = 0;
    for (const v of m) piso += v;
    const quadrados = Math.round(piso / (CELULAS_POR_QUADRADO * CELULAS_POR_QUADRADO));
    return `Leitura: cerca de ${quadrados} quadrados de piso (em verde). Se algo saiu errado, marque mais um exemplo ali ou use o pincel.`;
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
    const s = this.sug;
    const desenhadas: SugestoesDesenhadas | null = s
      ? {
          paredes: s.paredes.map((seg, i) => ({
            seg,
            estado: s.descartadas[i] ? 'descartada' : s.duvidosas[i] ? 'duvidosa' : 'normal',
          })),
          portas: s.portas.map((seg, i) => ({
            seg,
            estado: s.portasDescartadas[i] ? 'descartada' : 'normal',
          })),
          colunas: s.colunas.map((coluna, i) => ({
            coluna,
            estado: s.colunasDescartadas[i] ? 'descartada' : 'normal',
          })),
        }
      : null;
    this.ctx.mesa.mostrarLeitura(desenharLeitura(c, this._mascara, this.exemplos, desenhadas), r);
  }
}
