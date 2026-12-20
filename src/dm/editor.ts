/**
 * Ferramentas do mestre: selecionar, parede, sala e porta (parte 1b); miniatura e névoa (parte 1c); peça
 * (etapa 3c); luz (etapa 3d).
 * As regras de edição ficam no motor (`motor/edicao.ts` e `motor/miniaturas.ts`); aqui só ficam o cursor,
 * as guias e o painel.
 */
import {
  adicionarParedes,
  ajustarPonto,
  alternarPorta,
  apagar,
  atualizarParede,
  atualizarPorta,
  dividirParede,
  elementoMaisProximo,
  inserirPorta,
  juntarNoPonto,
  moverPontas,
  pontaMaisProxima,
  pontasDoElemento,
  segmentosDaSequencia,
  segmentosDoRetangulo,
  pintarRetangulo,
  trocarPortaPorParede,
  vaoDaPorta,
  adicionarMiniatura,
  apagarMiniatura,
  atualizarMiniatura,
  centroDoQuadrado,
  miniaturaEm,
  novaMiniatura,
  CATALOGO,
  ESCALA_MAXIMA,
  ESCALA_MINIMA,
  MODELO_PADRAO,
  adicionarPeca,
  apagarPeca,
  atualizarPeca,
  contornoDaPeca,
  duplicarPeca,
  encaixarNoGrid,
  girarPeca,
  modeloDaPeca,
  novaPeca,
  pecaEm,
  ALCANCE_MAXIMO,
  ALCANCE_MINIMO,
  ALTURA_MAXIMA,
  ALTURA_MINIMA,
  MODELOS_DE_LUZ,
  MODELO_DE_LUZ_PADRAO,
  adicionarLuz,
  alternarLuz,
  apagarLuz,
  aplicarModeloDeLuz,
  atualizarLuz,
  duplicarLuz,
  luzEm,
  modeloDeLuz,
  novaLuz,
  type Luz,
  type Mapa,
  type Peca,
  type Miniatura,
  type Ponto,
  type RefPonta,
  type TipoAjuste,
  type TipoElemento,
  type TipoPorta,
  type XY,
} from '../motor';
import type { Guias, Mesa3D } from './mesa3d';

export type Ferramenta =
  'selecionar' | 'parede' | 'sala' | 'porta' | 'miniatura' | 'peca' | 'luz' | 'nevoa';

type TipoSelecionavel = TipoElemento | 'miniatura' | 'peca' | 'luz';

/** O que o editor precisa do resto do aplicativo. */
export interface ContextoEditor {
  mesa: Mesa3D;
  obterMapa(): Mapa | null;
  /** Grava uma alteração no histórico. `antes` é o estado a restaurar no desfazer (padrão: o atual). */
  alterar(novo: Mapa, mensagem: string, antes?: Mapa): void;
  /** Mostra um estado provisório (arrastando um ponto), sem gravar no histórico. */
  previsualizar(provisorio: Mapa): void;
  status(texto: string): void;
  aoMudarFerramenta(): void;
  /** Destaque das miniaturas (seleção e cursor). */
  destacarMiniaturas(selecionada: string | null, sobre: string | null): void;
  /** Uma miniatura foi arrastada de `de` até `para` (a memória guarda o caminho). */
  aoMoverMiniatura(mapa: Mapa, de: XY, para: XY): void;
  /** Pincel de névoa: revela ou cobre um círculo. */
  pintarNevoa(p: XY, raio: number, revelar: boolean): void;
  /** Revela ou cobre o mapa inteiro. */
  nevoaTudo(revelar: boolean): void;
  /** Escolhe e recorta a foto de uma miniatura real e a guarda; devolve o hash, ou `null` (etapa 5). */
  escolherFoto(): Promise<string | null>;
  /** Endereço da foto já carregada, para a miniatura no painel; `null` enquanto carrega. */
  urlDaFoto(hash: string): string | null;
}

type Selecao = { tipo: TipoSelecionavel; id: string } | { ponto: Ponto } | null;

/** Raio de captura do cursor, em pixels da tela. */
const RAIO_PX = 12;

const COR_PONTA = 0x5cf29a;
const COR_PORTA = 0xff9b4d;

const NOMES_TIPO: Record<TipoPorta, string> = {
  madeira: 'Porta de madeira',
  ferro: 'Porta de ferro',
  grade: 'Grade',
  janela: 'Janela',
};

const DICAS: Record<Ferramenta, string> = {
  selecionar:
    'Clique numa parede ou porta para ver as opções. Arraste um canto para movê-lo. Clique duplo numa parede para dividi-la.',
  parede:
    'Clique para marcar os pontos da parede. Clique duplo, Enter ou botão direito terminam; clicar no primeiro ponto fecha a sala.',
  sala: 'Clique em dois cantos opostos para criar as quatro paredes de uma sala.',
  porta:
    'Clique sobre uma parede para pôr uma porta ou janela. Clique numa porta para abri-la ou fechá-la.',
  miniatura:
    'Clique num quadrado vazio para pôr uma miniatura. Arraste uma miniatura para movê-la; a névoa se abre conforme o que os jogadores veem.',
  peca: 'Escolha a peça e clique no mapa para colocá-la. Arraste uma peça para movê-la; Q e E giram (com Shift, de 45 em 45°).',
  luz: 'Escolha o tipo de luz e clique no mapa para acendê-la. Arraste uma luz para movê-la; O acende ou apaga a selecionada.',
  nevoa: 'Arraste para revelar. Com Shift, arraste para cobrir de novo.',
};

const NOMES_FERRAMENTA: Record<Ferramenta, string> = {
  selecionar: 'Selecionar',
  parede: 'Parede',
  sala: 'Sala',
  porta: 'Porta',
  miniatura: 'Miniatura',
  peca: 'Peça',
  luz: 'Luz',
  nevoa: 'Névoa',
};

export class Editor {
  ferramenta: Ferramenta = 'selecionar';
  tipoPorta: TipoPorta = 'madeira';
  ladoMiniatura: Miniatura['lado'] = 'jogador';
  /** Modelo e giro da próxima peça colocada. */
  modeloPeca = MODELO_PADRAO.id;
  giroPeca = 0;
  /** Modelo da próxima luz. */
  modeloLuz = MODELO_DE_LUZ_PADRAO.id;
  /** Raio do pincel de névoa, em quadrados. */
  raioPincel = 1.5;
  imaNoGrid = true;
  /** Alt pressionado: desliga todo ímã enquanto estiver apertado. */
  semIma = false;

  private selecao: Selecao = null;
  private pontos: Ponto[] = [];
  private cursor: XY | null = null;
  private arrasto: { refs: RefPonta[]; antes: Mapa; atual: Mapa } | null = null;
  private arrastoMini: { id: string; antes: Mapa; atual: Mapa; de: XY } | null = null;
  /** Arrasto de peça; `pega` é a distância do cursor ao centro, para a peça não pular. */
  private arrastoPeca: { id: string; antes: Mapa; atual: Mapa; pega: XY } | null = null;
  private arrastoLuz: { id: string; antes: Mapa; atual: Mapa; pega: XY } | null = null;
  private pintura: { revelar: boolean; ultimo: XY } | null = null;

  constructor(
    private readonly ctx: ContextoEditor,
    private readonly painel: HTMLElement,
  ) {}

  get dica(): string {
    return DICAS[this.ferramenta];
  }

  get desenhando(): boolean {
    return this.pontos.length > 0;
  }

  get arrastando(): boolean {
    return (
      !!this.arrasto ||
      !!this.arrastoMini ||
      !!this.arrastoPeca ||
      !!this.arrastoLuz ||
      !!this.pintura
    );
  }

  escolher(f: Ferramenta): void {
    this.cancelar();
    this.ferramenta = f;
    if (f !== 'selecionar') this.selecao = null;
    this.ctx.status(this.dica);
    this.atualizar();
    this.ctx.aoMudarFerramenta();
  }

  /** Cancela o traçado em andamento. Devolve `true` se havia algo para cancelar. */
  cancelar(): boolean {
    const havia =
      this.pontos.length > 0 ||
      !!this.arrasto ||
      !!this.arrastoMini ||
      !!this.arrastoPeca ||
      !!this.arrastoLuz;
    if (this.arrasto) this.ctx.previsualizar(this.arrasto.antes);
    if (this.arrastoLuz) this.ctx.previsualizar(this.arrastoLuz.antes);
    if (this.arrastoMini) this.ctx.previsualizar(this.arrastoMini.antes);
    if (this.arrastoPeca) this.ctx.previsualizar(this.arrastoPeca.antes);
    this.pontos = [];
    this.arrasto = null;
    this.arrastoMini = null;
    this.arrastoPeca = null;
    this.arrastoLuz = null;
    this.pintura = null;
    this.atualizar();
    return havia;
  }

  /** Esquece a seleção (por exemplo, depois de desfazer). */
  limparSelecao(): void {
    this.selecao = null;
    this.atualizar();
  }

  // ---------- Eventos ----------

  pairar(clienteX: number, clienteY: number): void {
    this.cursor = this.ctx.mesa.pontoNoChao(clienteX, clienteY);
    if (this.arrasto && this.cursor) this.arrastarPara(this.cursor);
    if (this.arrastoMini && this.cursor) this.arrastarMiniatura(this.cursor);
    if (this.arrastoPeca && this.cursor) this.arrastarPeca(this.cursor);
    if (this.arrastoLuz && this.cursor) this.arrastarLuz(this.cursor);
    if (this.pintura && this.cursor) this.pintarAte(this.cursor);
    this.atualizar(clienteX, clienteY);
  }

  sair(): void {
    this.cursor = null;
    this.atualizar();
  }

  /** Começo de um arrasto com o botão esquerdo. Devolve `true` se o editor ficou com ele. */
  pressionar(clienteX: number, clienteY: number, shift = false): boolean {
    const mapa = this.ctx.obterMapa();
    const p = this.ctx.mesa.pontoNoChao(clienteX, clienteY);
    if (!mapa || !p) return false;
    if (this.ferramenta === 'nevoa') {
      this.pintura = { revelar: !shift, ultimo: p };
      this.ctx.pintarNevoa(p, this.raioPincel, !shift);
      return true;
    }
    if (
      this.ferramenta !== 'selecionar' &&
      this.ferramenta !== 'miniatura' &&
      this.ferramenta !== 'peca' &&
      this.ferramenta !== 'luz'
    )
      return false;
    if (this.ferramenta === 'selecionar' || this.ferramenta === 'luz') {
      const luz = this.luzSob(mapa, p, clienteX, clienteY);
      if (luz) {
        this.arrastoLuz = {
          id: luz.id,
          antes: mapa,
          atual: mapa,
          pega: { x: p.x - luz.x, y: p.y - luz.y },
        };
        this.selecao = { tipo: 'luz', id: luz.id };
        return true;
      }
      if (this.ferramenta === 'luz') return false;
    }
    const mini = this.ferramenta !== 'peca' ? this.miniaturaSob(mapa, p, clienteX, clienteY) : null;
    if (mini) {
      this.arrastoMini = { id: mini.id, antes: mapa, atual: mapa, de: { x: mini.x, y: mini.y } };
      this.selecao = { tipo: 'miniatura', id: mini.id };
      return true;
    }
    const peca = this.ferramenta !== 'miniatura' ? this.pecaSob(mapa, p, clienteX, clienteY) : null;
    if (peca) {
      this.arrastoPeca = {
        id: peca.id,
        antes: mapa,
        atual: mapa,
        pega: { x: p.x - peca.x, y: p.y - peca.y },
      };
      this.selecao = { tipo: 'peca', id: peca.id };
      return true;
    }
    if (this.ferramenta !== 'selecionar') return false;
    const ponta = pontaMaisProxima(mapa, p, this.raio());
    if (!ponta) return false;
    this.arrasto = { refs: ponta.refs, antes: mapa, atual: mapa };
    this.selecao = { ponto: ponta.ponto };
    return true;
  }

  soltar(): void {
    if (this.pintura) {
      this.pintura = null;
      this.atualizar();
      return;
    }
    const al = this.arrastoLuz;
    if (al) {
      this.arrastoLuz = null;
      if (al.atual !== al.antes) this.ctx.alterar(al.atual, 'Luz movida.', al.antes);
      this.atualizar();
      return;
    }
    const ap = this.arrastoPeca;
    if (ap) {
      this.arrastoPeca = null;
      const peca = ap.atual.pecas.find((q) => q.id === ap.id);
      if (ap.atual !== ap.antes && peca)
        this.ctx.alterar(ap.atual, `Peça movida: ${modeloDaPeca(peca.modelo).nome}.`, ap.antes);
      this.atualizar();
      return;
    }
    const am = this.arrastoMini;
    if (am) {
      this.arrastoMini = null;
      const t = am.atual.miniaturas.find((q) => q.id === am.id);
      if (am.atual !== am.antes && t) {
        this.ctx.alterar(am.atual, `Miniatura movida: ${t.nome}.`, am.antes);
        this.ctx.aoMoverMiniatura(am.atual, am.de, { x: t.x, y: t.y });
      }
      this.atualizar();
      return;
    }
    const a = this.arrasto;
    if (!a) return;
    this.arrasto = null;
    if (a.atual !== a.antes) {
      const novo = a.atual;
      const ponto = a.refs[0] && this.pontoDaRef(novo, a.refs[0]);
      this.selecao = ponto ? { ponto } : null;
      this.ctx.alterar(novo, 'Canto movido.', a.antes);
    }
    this.atualizar();
  }

  clicar(clienteX: number, clienteY: number): void {
    const mapa = this.ctx.obterMapa();
    const p = this.ctx.mesa.pontoNoChao(clienteX, clienteY);
    if (!mapa || !p) return;
    if (this.ferramenta === 'selecionar') this.clicarSelecionar(mapa, p, clienteX, clienteY);
    else if (this.ferramenta === 'parede') this.clicarParede(mapa, p);
    else if (this.ferramenta === 'sala') this.clicarSala(mapa, p);
    else if (this.ferramenta === 'porta') this.clicarPorta(mapa, p, clienteX, clienteY);
    else if (this.ferramenta === 'miniatura') this.clicarMiniatura(mapa, p, clienteX, clienteY);
    else if (this.ferramenta === 'peca') this.clicarPeca(mapa, p, clienteX, clienteY);
    else if (this.ferramenta === 'luz') this.clicarLuz(mapa, p, clienteX, clienteY);
    this.atualizar(clienteX, clienteY);
  }

  cliqueDireito(): void {
    if (this.ferramenta === 'parede') this.terminarParede(false);
    else this.cancelar();
  }

  duploClique(clienteX: number, clienteY: number): void {
    const mapa = this.ctx.obterMapa();
    const p = this.ctx.mesa.pontoNoChao(clienteX, clienteY);
    if (!mapa || !p || this.ferramenta !== 'selecionar') return;
    const alvo = this.elementoSob(mapa, p, clienteX, clienteY);
    if (!alvo || alvo.tipo !== 'parede') return;
    // Com o ímã ligado, divide no cruzamento do grid mais próximo (projetado na parede).
    const q = alvo.ponto;
    const ponto = this.imaNoGrid && !this.semIma ? { x: Math.round(q.x), y: Math.round(q.y) } : q;
    const novo = dividirParede(mapa, alvo.id, ponto);
    if (novo === mapa) return;
    this.selecao = null;
    this.ctx.alterar(novo, 'Parede dividida em duas.');
  }

  /** Teclas do editor. Devolve `true` se a tecla foi usada. */
  tecla(e: KeyboardEvent): boolean {
    const mapa = this.ctx.obterMapa();
    if (!mapa) return false;
    const k = e.key.toLowerCase();
    if (k === 'enter' && this.ferramenta === 'parede') {
      this.terminarParede(false);
      return true;
    }
    if (k === 'escape') {
      if (this.cancelar()) return true;
      if (this.selecao) {
        this.selecao = null;
        this.atualizar();
        return true;
      }
      return false;
    }
    if ((k === 'delete' || k === 'backspace') && this.selecao) {
      this.apagarSelecao();
      return true;
    }
    // Na ferramenta Peça, Q e E giram a peça; fora dela, giram a câmera.
    if ((k === 'q' || k === 'e') && this.ferramenta === 'peca') {
      const graus = (k === 'q' ? -1 : 1) * (e.shiftKey ? 45 : 90);
      const s = this.selecao;
      if (s && 'tipo' in s && s.tipo === 'peca') {
        this.ctx.alterar(girarPeca(mapa, s.id, graus), 'Peça girada.');
        return true;
      }
      this.giroPeca = (((this.giroPeca + graus) % 360) + 360) % 360;
      this.ctx.status(`Próxima peça: giro de ${this.giroPeca}°.`);
      this.atualizar();
      return true;
    }
    const sel = this.selecao;
    if (k === 'o' && sel && 'tipo' in sel && sel.tipo === 'luz') {
      const l = mapa.luzes.find((q) => q.id === sel.id);
      this.ctx.alterar(alternarLuz(mapa, sel.id), l?.acesa ? 'Luz apagada.' : 'Luz acesa.');
      return true;
    }
    if (k === 'o' && this.selecao && 'tipo' in this.selecao && this.selecao.tipo === 'porta') {
      this.ctx.alterar(alternarPorta(mapa, this.selecao.id), 'Porta aberta ou fechada.');
      return true;
    }
    const atalhos: Record<string, Ferramenta> = {
      v: 'selecionar',
      w: 'parede',
      r: 'sala',
      d: 'porta',
      m: 'miniatura',
      p: 'peca',
      l: 'luz',
      n: 'nevoa',
    };
    const f = atalhos[k];
    if (f) {
      this.escolher(f);
      return true;
    }
    return false;
  }

  // ---------- Ferramentas ----------

  private clicarSelecionar(mapa: Mapa, p: XY, cx: number, cy: number): void {
    const luz = this.luzSob(mapa, p, cx, cy);
    if (luz) {
      this.selecao = { tipo: 'luz', id: luz.id };
      return;
    }
    const mini = this.miniaturaSob(mapa, p, cx, cy);
    if (mini) {
      this.selecao = { tipo: 'miniatura', id: mini.id };
      return;
    }
    const peca = this.pecaSob(mapa, p, cx, cy);
    if (peca) {
      this.selecao = { tipo: 'peca', id: peca.id };
      return;
    }
    const ponta = pontaMaisProxima(mapa, p, this.raio());
    if (ponta) this.selecao = { ponto: ponta.ponto };
    else {
      const el = this.elementoSob(mapa, p, cx, cy);
      this.selecao = el ? { tipo: el.tipo, id: el.id } : null;
    }
  }

  private clicarParede(mapa: Mapa, p: XY): void {
    const { ponto } = this.ajustar(mapa, p);
    const primeiro = this.pontos[0];
    const ultimo = this.pontos[this.pontos.length - 1];
    // Clicar de novo no mesmo ponto (clique duplo) termina; clicar no primeiro fecha a sala.
    if (ultimo && iguais(ponto, ultimo)) return this.terminarParede(false);
    if (primeiro && this.pontos.length > 2 && iguais(ponto, primeiro))
      return this.terminarParede(true);
    this.pontos.push(ponto);
    if (this.pontos.length === 1)
      this.ctx.status('Clique no próximo ponto. Enter, clique duplo ou botão direito terminam.');
  }

  private terminarParede(fechar: boolean): void {
    const mapa = this.ctx.obterMapa();
    const segs = segmentosDaSequencia(this.pontos, fechar);
    this.pontos = [];
    if (mapa && segs.length) {
      const n = segs.length;
      this.ctx.alterar(
        adicionarParedes(mapa, segs),
        n === 1 ? 'Parede criada.' : `${n} paredes criadas.`,
      );
    }
    this.atualizar();
  }

  private clicarSala(mapa: Mapa, p: XY): void {
    const { ponto } = this.ajustar(mapa, p);
    const [a] = this.pontos;
    if (!a) {
      this.pontos = [ponto];
      this.ctx.status('Agora clique no canto oposto da sala.');
      return;
    }
    this.pontos = [];
    const segs = segmentosDoRetangulo(a, ponto);
    if (!segs.length) {
      this.ctx.status('A sala precisa ter largura e comprimento. Tente de novo.');
      return;
    }
    // Mapa em branco: a sala também vira piso.
    const comParedes = adicionarParedes(mapa, segs);
    this.ctx.alterar(
      mapa.piso ? comParedes : pintarRetangulo(comParedes, a, ponto, true),
      'Sala criada.',
    );
  }

  private clicarPorta(mapa: Mapa, p: XY, cx: number, cy: number): void {
    const el = this.elementoSob(mapa, p, cx, cy);
    if (el?.tipo === 'porta') {
      const porta = mapa.portas.find((q) => q.id === el.id);
      this.ctx.alterar(
        alternarPorta(mapa, el.id),
        porta?.aberta ? 'Porta fechada.' : 'Porta aberta.',
      );
      return;
    }
    if (el?.tipo !== 'parede') {
      this.ctx.status('Clique sobre uma parede para pôr a porta.');
      return;
    }
    const r = inserirPorta(mapa, el.id, el.ponto, this.tipoPorta);
    if (!r) return;
    this.selecao = { tipo: 'porta', id: r.portaId };
    this.ctx.alterar(r.mapa, `${NOMES_TIPO[this.tipoPorta]} criada.`);
  }

  private arrastarPara(p: XY): void {
    const a = this.arrasto;
    if (!a) return;
    // O ímã ignora as pontas que estão sendo arrastadas, para o ponto não grudar em si mesmo.
    const ids = new Set(a.refs.map((r) => r.id));
    const semElas: Mapa = {
      ...a.antes,
      paredes: a.antes.paredes.filter((w) => !ids.has(w.id)),
      portas: a.antes.portas.filter((w) => !ids.has(w.id)),
    };
    const { ponto } = this.ajustar(semElas, p);
    a.atual = moverPontas(a.antes, a.refs, ponto);
    this.ctx.previsualizar(a.atual);
  }

  private apagarSelecao(): void {
    const mapa = this.ctx.obterMapa();
    const s = this.selecao;
    if (!mapa || !s) return;
    this.selecao = null;
    if ('ponto' in s) {
      // Apagar um canto apaga as paredes e portas que chegam nele.
      const refs = pontaMaisProxima(mapa, { x: s.ponto[0], y: s.ponto[1] }, 1e-3)?.refs ?? [];
      let m = mapa;
      for (const r of refs) m = apagar(m, r.tipo, r.id);
      this.ctx.alterar(m, 'Canto apagado.');
      return;
    }
    if (s.tipo === 'luz') {
      this.ctx.alterar(apagarLuz(mapa, s.id), 'Luz retirada.');
      return;
    }
    if (s.tipo === 'peca') {
      const peca = mapa.pecas.find((q) => q.id === s.id);
      this.ctx.alterar(
        apagarPeca(mapa, s.id),
        `Peça retirada: ${peca ? modeloDaPeca(peca.modelo).nome : 'sem nome'}.`,
      );
      return;
    }
    if (s.tipo === 'miniatura') {
      const t = mapa.miniaturas.find((q) => q.id === s.id);
      this.ctx.alterar(
        apagarMiniatura(mapa, s.id),
        `Miniatura retirada: ${t?.nome ?? 'sem nome'}.`,
      );
      return;
    }
    this.ctx.alterar(
      apagar(mapa, s.tipo, s.id),
      s.tipo === 'parede' ? 'Parede apagada.' : 'Porta apagada; o vão ficou livre.',
    );
  }

  private clicarMiniatura(mapa: Mapa, p: XY, cx: number, cy: number): void {
    const existente = this.miniaturaSob(mapa, p, cx, cy);
    if (existente) {
      this.selecao = { tipo: 'miniatura', id: existente.id };
      return;
    }
    const lugar = this.semIma ? p : centroDoQuadrado(p, 1);
    const t = novaMiniatura(mapa, this.ladoMiniatura, lugar);
    this.selecao = { tipo: 'miniatura', id: t.id };
    this.ctx.alterar(adicionarMiniatura(mapa, t), `Miniatura colocada: ${t.nome}.`);
  }

  private clicarPeca(mapa: Mapa, p: XY, cx: number, cy: number): void {
    const existente = this.pecaSob(mapa, p, cx, cy);
    if (existente) {
      this.selecao = { tipo: 'peca', id: existente.id };
      return;
    }
    const peca = this.pecaProvisoria(p);
    this.selecao = { tipo: 'peca', id: peca.id };
    this.ctx.alterar(
      adicionarPeca(mapa, peca),
      `Peça colocada: ${modeloDaPeca(peca.modelo).nome}.`,
    );
  }

  private clicarLuz(mapa: Mapa, p: XY, cx: number, cy: number): void {
    const existente = this.luzSob(mapa, p, cx, cy);
    if (existente) {
      this.selecao = { tipo: 'luz', id: existente.id };
      return;
    }
    const l = novaLuz(this.modeloLuz, this.lugarDaLuz(p));
    this.selecao = { tipo: 'luz', id: l.id };
    this.ctx.alterar(adicionarLuz(mapa, l), `Luz acesa: ${modeloDeLuz(this.modeloLuz).nome}.`);
  }

  /** Com o ímã ligado, a luz vai para o centro do quadrado. */
  private lugarDaLuz(p: XY): XY {
    return this.imaNoGrid && !this.semIma ? centroDoQuadrado(p, 1) : p;
  }

  private arrastarLuz(p: XY): void {
    const a = this.arrastoLuz;
    if (!a) return;
    const luz = a.antes.luzes.find((q) => q.id === a.id);
    if (!luz) return;
    const lugar = this.lugarDaLuz({ x: p.x - a.pega.x, y: p.y - a.pega.y });
    if (lugar.x === luz.x && lugar.y === luz.y && a.atual === a.antes) return;
    a.atual = atualizarLuz(a.antes, a.id, lugar);
    this.ctx.previsualizar(a.atual);
  }

  /** Luz sob o cursor: a chama (pelo 3D) ou o pé dela no chão. */
  private luzSob(mapa: Mapa, p: XY, cx: number, cy: number): Luz | null {
    const hit = this.ctx.mesa.objetoSob(cx, cy);
    if (hit?.tipo === 'luz') return mapa.luzes.find((q) => q.id === hit.id) ?? null;
    return luzEm(mapa, p, Math.max(0.35, this.raio()));
  }

  /** A próxima peça, no ponto (encaixada no grid com o ímã ligado). */
  private pecaProvisoria(p: XY): Peca {
    const base = novaPeca(this.modeloPeca, p, this.giroPeca);
    const lugar = this.imaNoGrid && !this.semIma ? encaixarNoGrid(base, p) : p;
    return { ...base, x: lugar.x, y: lugar.y };
  }

  private arrastarPeca(p: XY): void {
    const a = this.arrastoPeca;
    if (!a) return;
    const peca = a.antes.pecas.find((q) => q.id === a.id);
    if (!peca) return;
    const alvo = { x: p.x - a.pega.x, y: p.y - a.pega.y };
    const lugar = this.imaNoGrid && !this.semIma ? encaixarNoGrid(peca, alvo) : alvo;
    if (lugar.x === peca.x && lugar.y === peca.y && a.atual === a.antes) return;
    a.atual = atualizarPeca(a.antes, a.id, lugar);
    this.ctx.previsualizar(a.atual);
  }

  /** Peça sob o cursor: primeiro pelo 3D (acerta o corpo da peça), depois pela base. */
  private pecaSob(mapa: Mapa, p: XY, cx: number, cy: number): Peca | null {
    const hit = this.ctx.mesa.objetoSob(cx, cy);
    if (hit?.tipo === 'peca') return mapa.pecas.find((q) => q.id === hit.id) ?? null;
    if (hit?.tipo === 'miniatura') return null;
    return pecaEm(mapa, p, this.raio() * 0.3);
  }

  private arrastarMiniatura(p: XY): void {
    const a = this.arrastoMini;
    if (!a) return;
    const t = a.antes.miniaturas.find((q) => q.id === a.id);
    if (!t) return;
    const lugar = this.imaNoGrid && !this.semIma ? centroDoQuadrado(p, t.tamanho) : p;
    if (lugar.x === t.x && lugar.y === t.y && a.atual === a.antes) return;
    a.atual = atualizarMiniatura(a.antes, a.id, lugar);
    this.ctx.previsualizar(a.atual);
  }

  /** Pincel contínuo: carimba ao longo do caminho, para não deixar falhas num arrasto rápido. */
  private pintarAte(p: XY): void {
    const pt = this.pintura;
    if (!pt) return;
    const passo = Math.max(0.1, this.raioPincel / 3);
    const d = Math.hypot(p.x - pt.ultimo.x, p.y - pt.ultimo.y);
    const n = Math.max(1, Math.ceil(d / passo));
    for (let i = 1; i <= n; i++)
      this.ctx.pintarNevoa(
        {
          x: pt.ultimo.x + ((p.x - pt.ultimo.x) * i) / n,
          y: pt.ultimo.y + ((p.y - pt.ultimo.y) * i) / n,
        },
        this.raioPincel,
        pt.revelar,
      );
    pt.ultimo = p;
  }

  /** Miniatura sob o cursor: primeiro pelo 3D (acerta o corpo do peão), depois pela planta. */
  private miniaturaSob(mapa: Mapa, p: XY, cx: number, cy: number): Miniatura | null {
    const hit = this.ctx.mesa.objetoSob(cx, cy);
    if (hit?.tipo === 'miniatura') return mapa.miniaturas.find((t) => t.id === hit.id) ?? null;
    return miniaturaEm(mapa, p, this.raio() * 0.5);
  }

  // ---------- Apoio ----------

  private raio(): number {
    return RAIO_PX * this.ctx.mesa.quadradosPorPixel();
  }

  private ajustar(mapa: Mapa, p: XY): { ponto: Ponto; tipo: TipoAjuste } {
    if (this.semIma) return { ponto: [p.x, p.y], tipo: 'livre' };
    return ajustarPonto(mapa, p, { grid: this.imaNoGrid, raio: this.raio() });
  }

  /** Parede ou porta sob o cursor: primeiro pelo 3D (acerta a face da parede), depois pela planta. */
  private elementoSob(
    mapa: Mapa,
    p: XY,
    cx: number,
    cy: number,
  ): { tipo: TipoElemento; id: string; ponto: XY } | null {
    const hit = this.ctx.mesa.objetoSob(cx, cy);
    if (hit && (hit.tipo === 'parede' || hit.tipo === 'porta'))
      return { tipo: hit.tipo, id: hit.id, ponto: hit.ponto };
    const el = elementoMaisProximo(mapa, p, this.raio());
    return el ? { tipo: el.tipo, id: el.id, ponto: p } : null;
  }

  private pontoDaRef(mapa: Mapa, r: RefPonta): Ponto | null {
    const lista: { id: string; a: Ponto; b: Ponto }[] =
      r.tipo === 'parede' ? mapa.paredes : mapa.portas;
    const el = lista.find((q) => q.id === r.id);
    return el ? el[r.ponta] : null;
  }

  // ---------- Desenho das guias e do painel ----------

  /** Redesenha guias, destaques e painel. Coordenadas do cursor, se houver, para o destaque 3D. */
  atualizar(clienteX?: number, clienteY?: number): void {
    const mapa = this.ctx.obterMapa();
    const mesa = this.ctx.mesa;
    const guias: Guias = { linhas: [], marcas: [] };
    let sobre: { tipo: TipoElemento; id: string } | null = null;
    let miniSobre: string | null = null;
    let pecaSobre: string | null = null;
    let luzSobre: string | null = null;

    if (mapa && this.cursor && !this.arrasto) {
      const c = this.cursor;
      const temCursorNaTela = clienteX !== undefined && clienteY !== undefined;
      if (this.ferramenta === 'parede' || this.ferramenta === 'sala') {
        const aj = this.ajustar(mapa, c);
        const ponto = { x: aj.ponto[0], y: aj.ponto[1] };
        guias.marcas.push(aj.tipo === 'ponta' ? { p: ponto, cor: COR_PONTA } : { p: ponto });
        if (this.ferramenta === 'parede' && this.pontos.length) {
          guias.linhas.push({ pontos: [...this.pontos.map(paraXY), ponto] });
          for (const q of this.pontos) guias.marcas.push({ p: paraXY(q), raio: 0.1 });
        }
        if (this.ferramenta === 'sala' && this.pontos[0]) {
          const a = paraXY(this.pontos[0]);
          guias.linhas.push({
            pontos: [a, { x: ponto.x, y: a.y }, ponto, { x: a.x, y: ponto.y }],
            fechar: true,
          });
        }
      } else if (this.ferramenta === 'porta' && temCursorNaTela) {
        const el = this.elementoSob(mapa, c, clienteX, clienteY);
        if (el?.tipo === 'porta') sobre = el;
        const w = el?.tipo === 'parede' ? mapa.paredes.find((q) => q.id === el.id) : undefined;
        const vao = w && el ? vaoDaPorta(w, el.ponto) : null;
        if (vao) guias.linhas.push({ pontos: vao.map(paraXY), cor: COR_PORTA });
      } else if (
        (this.ferramenta === 'selecionar' || this.ferramenta === 'miniatura') &&
        temCursorNaTela
      ) {
        const luz =
          this.ferramenta === 'selecionar' ? this.luzSob(mapa, c, clienteX, clienteY) : null;
        const mini = luz ? null : this.miniaturaSob(mapa, c, clienteX, clienteY);
        const peca =
          !luz && !mini && this.ferramenta === 'selecionar'
            ? this.pecaSob(mapa, c, clienteX, clienteY)
            : null;
        if (luz) luzSobre = luz.id;
        else if (mini) miniSobre = mini.id;
        else if (peca) pecaSobre = peca.id;
        else if (this.ferramenta === 'selecionar') {
          const ponta = pontaMaisProxima(mapa, c, this.raio());
          if (ponta) guias.marcas.push({ p: paraXY(ponta.ponto), cor: COR_PONTA });
          else {
            const el = this.elementoSob(mapa, c, clienteX, clienteY);
            if (el) sobre = el;
          }
        } else {
          const lugar = this.semIma ? c : centroDoQuadrado(c, 1);
          guias.marcas.push({ p: lugar, raio: 0.45 });
        }
      } else if (this.ferramenta === 'peca' && temCursorNaTela) {
        const peca = this.arrastoPeca ? null : this.pecaSob(mapa, c, clienteX, clienteY);
        if (peca) pecaSobre = peca.id;
        else if (!this.arrastoPeca)
          guias.linhas.push({
            pontos: contornoDaPeca(this.pecaProvisoria(c)).map(paraXY),
            fechar: true,
          });
      } else if (this.ferramenta === 'luz' && temCursorNaTela) {
        const luz = this.arrastoLuz ? null : this.luzSob(mapa, c, clienteX, clienteY);
        if (luz) luzSobre = luz.id;
        else if (!this.arrastoLuz) {
          const lugar = this.lugarDaLuz(c);
          guias.marcas.push({ p: lugar, raio: 0.3, cor: COR_LUZ });
          guias.linhas.push({
            pontos: circulo(lugar, modeloDeLuz(this.modeloLuz).alcance),
            fechar: true,
            cor: COR_LUZ,
          });
        }
      } else if (this.ferramenta === 'nevoa') {
        // Contorno do pincel.
        const n = 40;
        guias.linhas.push({
          pontos: Array.from({ length: n }, (_, i) => ({
            x: c.x + this.raioPincel * Math.cos((2 * Math.PI * i) / n),
            y: c.y + this.raioPincel * Math.sin((2 * Math.PI * i) / n),
          })),
          fechar: true,
          cor: this.pintura && !this.pintura.revelar ? 0x7fa7ff : COR_PONTA,
        });
      }
    }

    // Pontas da seleção.
    const s = this.selecao;
    let destaque: { tipo: TipoElemento; id: string } | null = null;
    let miniSelecionada: string | null = null;
    let pecaSelecionada: string | null = null;
    let luzSelecionada: string | null = null;
    if (mapa && s) {
      if ('ponto' in s) guias.marcas.push({ p: paraXY(s.ponto), raio: 0.22 });
      else if (s.tipo === 'luz') {
        luzSelecionada = s.id;
        const l = (this.arrastoLuz?.atual ?? mapa).luzes.find((q) => q.id === s.id);
        if (l) guias.linhas.push({ pontos: circulo(l, l.alcance), fechar: true, cor: COR_LUZ });
      } else if (s.tipo === 'miniatura') miniSelecionada = s.id;
      else if (s.tipo === 'peca') pecaSelecionada = s.id;
      else {
        destaque = { tipo: s.tipo, id: s.id };
        for (const q of pontasDoElemento(mapa, s.tipo, s.id))
          guias.marcas.push({ p: q, raio: 0.12 });
      }
    }
    if (this.arrasto) {
      const r = this.arrasto.refs[0];
      const q = r && this.pontoDaRef(this.arrasto.atual, r);
      if (q) guias.marcas.push({ p: paraXY(q), cor: COR_PONTA, raio: 0.22 });
    }
    mesa.mostrarGuias(guias);
    mesa.destacar(destaque, sobre);
    this.ctx.destacarMiniaturas(miniSelecionada, miniSobre);
    mesa.definirPecas(pecaSelecionada, pecaSobre);
    mesa.definirLuzes(luzSelecionada, luzSobre);
    this.desenharPainel(mapa);
  }

  /** O painel só é refeito quando muda o que ele mostra (refazer a cada movimento do mouse tiraria o foco). */
  private painelDe: {
    mapa: Mapa | null;
    selecao: Selecao;
    ferramenta: Ferramenta;
    proxima: string;
  } | null = null;

  private desenharPainel(mapa: Mapa | null): void {
    const s = this.selecao;
    const antes = this.painelDe;
    const proxima = `${this.modeloPeca}|${this.giroPeca}|${this.modeloLuz}`;
    if (
      antes &&
      antes.mapa === mapa &&
      antes.ferramenta === this.ferramenta &&
      antes.proxima === proxima &&
      JSON.stringify(antes.selecao) === JSON.stringify(s)
    )
      return;
    this.painelDe = { mapa, selecao: s, ferramenta: this.ferramenta, proxima };
    const p = this.painel;
    p.replaceChildren();
    const titulo = (t: string): void => {
      const h = document.createElement('h2');
      h.textContent = t;
      p.append(h);
    };
    const texto = (t: string, classe = 'dica'): void => {
      const el = document.createElement('p');
      el.className = classe;
      el.textContent = t;
      p.append(el);
    };
    const botao = (rotulo: string, acao: () => void, desativado = false): void => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = rotulo;
      b.disabled = desativado;
      b.addEventListener('click', acao);
      acoes.append(b);
    };
    const acoes = document.createElement('div');
    acoes.className = 'acoes-painel';

    if (!mapa || !s) {
      titulo(NOMES_FERRAMENTA[this.ferramenta]);
      texto(this.dica);
      if (this.ferramenta === 'porta') p.append(this.campoTipoPorta());
      if (this.ferramenta === 'miniatura') p.append(this.campoLado());
      if (this.ferramenta === 'peca') {
        p.append(this.campoModelo());
        texto(`Giro da próxima peça: ${this.giroPeca}° (Q e E giram).`);
      }
      if (this.ferramenta === 'luz') {
        p.append(this.campoModeloLuz());
        texto(
          'Com qualquer luz acesa, os jogadores só enxergam o que está iluminado (ou o que a infravisão alcança).',
        );
      }
      if (this.ferramenta === 'nevoa') {
        p.append(
          campoNumero('Raio do pincel (quadrados)', this.raioPincel, 0.25, 10, 0.25, (v) => {
            this.raioPincel = v;
          }),
        );
        botao('Revelar tudo', () => this.ctx.nevoaTudo(true));
        botao('Cobrir tudo', () => {
          if (
            window.confirm('Cobrir o mapa inteiro? A memória do que já foi visto também é apagada.')
          )
            this.ctx.nevoaTudo(false);
        });
        p.append(acoes);
      }
      if (mapa)
        texto(
          `${mapa.paredes.length} paredes, ${mapa.portas.length} portas, ${mapa.pecas.length} peças e ${mapa.luzes.length} luzes neste mapa.`,
          'contagem',
        );
      return;
    }

    if ('ponto' in s) {
      titulo('Canto');
      const juntar = juntarNoPonto(mapa, s.ponto);
      const n = pontaMaisProxima(mapa, { x: s.ponto[0], y: s.ponto[1] }, 1e-3)?.refs.length ?? 0;
      texto(`${n} ${n === 1 ? 'ponta chega' : 'pontas chegam'} neste canto. Arraste para mover.`);
      botao(
        'Juntar paredes',
        () => {
          if (!juntar) return;
          this.selecao = null;
          this.ctx.alterar(juntar, 'Paredes juntadas em uma só.');
        },
        !juntar,
      );
      botao('Apagar', () => this.apagarSelecao());
      p.append(acoes);
      return;
    }

    if (s.tipo === 'luz') {
      const luz = mapa.luzes.find((q) => q.id === s.id);
      if (!luz) return;
      const mudar = (m: Partial<Luz>, msg = 'Luz alterada.'): void =>
        this.ctx.alterar(atualizarLuz(mapa, luz.id, m), msg);
      const igual = MODELOS_DE_LUZ.find(
        (m) => m.alcance === luz.alcance && m.altura === luz.altura && m.cor === luz.cor,
      );
      titulo(igual?.nome ?? 'Luz');
      p.append(
        this.campoModeloLuz(igual?.id ?? '', (id) =>
          this.ctx.alterar(
            aplicarModeloDeLuz(mapa, luz.id, id),
            `Luz trocada por ${modeloDeLuz(id).nome}.`,
          ),
        ),
        campoNumero(
          `Alcance (quadrados; ${formatar(luz.alcance * 5)} pés)`,
          luz.alcance,
          ALCANCE_MINIMO,
          ALCANCE_MAXIMO,
          1,
          (v) => mudar({ alcance: v }, 'Alcance alterado.'),
        ),
        campoNumero('Altura (quadrados)', luz.altura, ALTURA_MINIMA, ALTURA_MAXIMA, 0.1, (v) =>
          mudar({ altura: v }, 'Altura alterada.'),
        ),
      );
      const cor = document.createElement('label');
      cor.className = 'linha';
      const rc = document.createElement('span');
      rc.textContent = 'Cor';
      const ic = document.createElement('input');
      ic.type = 'color';
      ic.value = luz.cor;
      ic.addEventListener('change', () => mudar({ cor: ic.value }, 'Cor alterada.'));
      cor.append(rc, ic);
      p.append(cor);
      const l = document.createElement('label');
      l.className = 'alternar linha-marcar';
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = luz.acesa;
      c.addEventListener('change', () =>
        mudar({ acesa: c.checked }, c.checked ? 'Luz acesa.' : 'Luz apagada.'),
      );
      l.append(c, ' Acesa (O)');
      p.append(l);
      botao('Duplicar', () => {
        const d = duplicarLuz(mapa, luz.id);
        if (!d) return;
        this.selecao = { tipo: 'luz', id: d.luzId };
        this.ctx.alterar(d.mapa, 'Luz duplicada.');
      });
      botao('Retirar do mapa', () => this.apagarSelecao());
      p.append(acoes);
      texto(
        'Arraste a chama para mover. As paredes e as peças que bloqueiam a visão cortam a luz e fazem sombra.',
      );
      return;
    }

    if (s.tipo === 'peca') {
      const peca = mapa.pecas.find((q) => q.id === s.id);
      if (!peca) return;
      const mudar = (m: Partial<Peca>, msg = 'Peça alterada.'): void =>
        this.ctx.alterar(atualizarPeca(mapa, peca.id, m), msg);
      titulo(modeloDaPeca(peca.modelo).nome);
      p.append(
        this.campoModelo(peca.modelo, (modelo) => {
          // Trocar o modelo devolve as medidas do catálogo e a regra de visão do modelo novo.
          const novo = modeloDaPeca(modelo);
          const resto = { ...peca, modelo, bloqueiaVisao: novo.bloqueiaVisao };
          delete resto.largura;
          delete resto.profundidade;
          this.ctx.alterar(
            { ...mapa, pecas: mapa.pecas.map((q) => (q.id === peca.id ? resto : q)) },
            `Peça trocada por ${novo.nome}.`,
          );
        }),
        campoNumero('Giro (graus)', peca.giro, 0, 359, 15, (v) =>
          mudar({ giro: v }, 'Peça girada.'),
        ),
        campoNumero('Escala', peca.escala, ESCALA_MINIMA, ESCALA_MAXIMA, 0.25, (v) =>
          mudar({ escala: v }, 'Escala alterada.'),
        ),
      );
      const l = document.createElement('label');
      l.className = 'alternar linha-marcar';
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = peca.bloqueiaVisao;
      c.addEventListener('change', () =>
        mudar(
          { bloqueiaVisao: c.checked },
          c.checked ? 'A peça bloqueia a visão.' : 'A peça deixa ver por cima.',
        ),
      );
      l.append(c, ' Bloqueia a visão e a luz');
      p.append(l);
      botao('↺ 90°', () => this.ctx.alterar(girarPeca(mapa, peca.id, -90), 'Peça girada.'));
      botao('↻ 90°', () => this.ctx.alterar(girarPeca(mapa, peca.id, 90), 'Peça girada.'));
      botao('Duplicar', () => {
        const d = duplicarPeca(mapa, peca.id);
        if (!d) return;
        this.selecao = { tipo: 'peca', id: d.pecaId };
        this.ctx.alterar(d.mapa, 'Peça duplicada.');
      });
      botao('Retirar do mapa', () => this.apagarSelecao());
      p.append(acoes);
      texto(
        'Arraste para mover. Na ferramenta Peça, Q e E giram de 90 em 90° (com Shift, 45°). Delete retira.',
      );
      return;
    }

    if (s.tipo === 'miniatura') {
      const t = mapa.miniaturas.find((q) => q.id === s.id);
      if (!t) return;
      const mudar = (m: Partial<Miniatura>, msg = 'Miniatura alterada.'): void =>
        this.ctx.alterar(atualizarMiniatura(mapa, t.id, m), msg);
      titulo(t.nome);
      const nome = document.createElement('label');
      nome.className = 'linha';
      const rot = document.createElement('span');
      rot.textContent = 'Nome';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = t.nome;
      inp.maxLength = 40;
      inp.className = 'texto';
      inp.addEventListener('change', () => {
        const v = inp.value.trim();
        if (v) mudar({ nome: v }, 'Nome alterado.');
        else inp.value = t.nome;
      });
      nome.append(rot, inp);
      p.append(
        nome,
        this.campoLado(t.lado, (lado) => mudar({ lado }, 'Lado alterado.')),
      );
      const cor = document.createElement('label');
      cor.className = 'linha';
      const rc = document.createElement('span');
      rc.textContent = t.aparencia.tipo === 'foto' ? 'Cor do peão' : 'Cor';
      const ic = document.createElement('input');
      ic.type = 'color';
      ic.value = t.aparencia.tipo === 'peao' ? t.aparencia.cor : '#9aa0aa';
      ic.addEventListener('change', () => mudar({ aparencia: { tipo: 'peao', cor: ic.value } }));
      cor.append(rc, ic);
      // Foto da miniatura real (etapa 5).
      const foto = document.createElement('div');
      foto.className = 'linha linha-foto';
      const rf = document.createElement('span');
      rf.textContent = 'Foto';
      foto.append(rf);
      if (t.aparencia.tipo === 'foto') {
        const url = this.ctx.urlDaFoto(t.aparencia.chave);
        if (url) {
          const img = document.createElement('img');
          img.src = url;
          img.alt = `Foto de ${t.nome}`;
          foto.append(img);
        }
      }
      const bf = document.createElement('button');
      bf.type = 'button';
      bf.textContent = t.aparencia.tipo === 'foto' ? 'Trocar…' : 'Usar foto…';
      bf.title = 'Foto da miniatura real, com o fundo removido, em pé sobre a base';
      bf.addEventListener('click', () => {
        void this.ctx.escolherFoto().then((hash) => {
          const agora = this.ctx.obterMapa();
          if (hash && agora)
            this.ctx.alterar(
              atualizarMiniatura(agora, t.id, { aparencia: { tipo: 'foto', chave: hash } }),
              `Foto de ${t.nome} na mesa.`,
            );
        });
      });
      foto.append(bf);
      if (t.aparencia.tipo === 'foto') {
        const bp = document.createElement('button');
        bp.type = 'button';
        bp.textContent = 'Peão';
        bp.title = 'Voltar ao peão colorido';
        bp.addEventListener('click', () =>
          mudar({ aparencia: { tipo: 'peao', cor: ic.value } }, `${t.nome} voltou a ser peão.`),
        );
        foto.append(bp);
      }
      p.append(
        cor,
        foto,
        campoNumero('Tamanho (quadrados)', t.tamanho, 1, 4, 1, (v) => mudar({ tamanho: v })),
      );
      const marcarMini = (
        rotulo: string,
        valor: boolean,
        m: (v: boolean) => Partial<Miniatura>,
      ): void => {
        const l = document.createElement('label');
        l.className = 'alternar linha-marcar';
        const c = document.createElement('input');
        c.type = 'checkbox';
        c.checked = valor;
        c.addEventListener('change', () => mudar(m(c.checked)));
        l.append(c, ` ${rotulo}`);
        p.append(l);
      };
      marcarMini('Tocha (8 quadrados de luz)', t.tocha, (v) => ({ tocha: v }));
      if (t.lado === 'jogador')
        p.append(
          campoNumero('Infravisão (quadrados)', t.infravisao, 0, 24, 1, (v) =>
            mudar({ infravisao: v }),
          ),
        );
      else {
        marcarMini('Sangue frio (escapa da infravisão)', t.sangueFrio, (v) => ({ sangueFrio: v }));
        marcarMini('Sempre visível aos jogadores', t.sempreVisivel, (v) => ({ sempreVisivel: v }));
      }
      botao('Retirar do mapa', () => this.apagarSelecao());
      p.append(acoes);
      return;
    }

    if (s.tipo === 'parede') {
      const w = mapa.paredes.find((q) => q.id === s.id);
      if (!w) return;
      titulo('Parede');
      const comp = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
      texto(`Comprimento: ${formatar(comp)} quadrados (${formatar(comp * 5)} pés).`, 'contagem');
      p.append(
        campoNumero('Altura (quadrados)', w.altura, 0.5, 6, 0.25, (v) =>
          this.ctx.alterar(atualizarParede(mapa, w.id, { altura: v }), 'Altura alterada.'),
        ),
      );
      botao('Dividir ao meio', () => {
        const meio = { x: (w.a[0] + w.b[0]) / 2, y: (w.a[1] + w.b[1]) / 2 };
        this.selecao = null;
        this.ctx.alterar(dividirParede(mapa, w.id, meio), 'Parede dividida em duas.');
      });
      botao('Apagar', () => this.apagarSelecao());
      p.append(acoes);
      return;
    }

    const porta = mapa.portas.find((q) => q.id === s.id);
    if (!porta) return;
    titulo(NOMES_TIPO[porta.tipo]);
    p.append(
      this.campoTipoPorta(porta.tipo, (t) =>
        this.ctx.alterar(atualizarPorta(mapa, porta.id, { tipo: t }), 'Tipo alterado.'),
      ),
    );
    const marcar = (rotulo: string, valor: boolean, mudar: (v: boolean) => void): void => {
      const l = document.createElement('label');
      l.className = 'alternar linha-marcar';
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = valor;
      c.addEventListener('change', () => mudar(c.checked));
      l.append(c, ` ${rotulo}`);
      p.append(l);
    };
    marcar('Aberta (O)', porta.aberta, (v) =>
      this.ctx.alterar(
        atualizarPorta(mapa, porta.id, { aberta: v }),
        v ? 'Porta aberta.' : 'Porta fechada.',
      ),
    );
    marcar('Trancada', porta.trancada, (v) =>
      this.ctx.alterar(atualizarPorta(mapa, porta.id, { trancada: v }), 'Porta alterada.'),
    );
    marcar('Secreta', porta.secreta, (v) =>
      this.ctx.alterar(atualizarPorta(mapa, porta.id, { secreta: v }), 'Porta alterada.'),
    );
    if (porta.secreta)
      texto('Para os jogadores, uma porta secreta é parede comum até você revelá-la.');
    botao('Trocar por parede', () => {
      this.selecao = null;
      this.ctx.alterar(trocarPortaPorParede(mapa, porta.id), 'Porta trocada por parede.');
    });
    botao('Apagar', () => this.apagarSelecao());
    p.append(acoes);
  }

  private campoLado(
    valor: Miniatura['lado'] = this.ladoMiniatura,
    mudar?: (l: Miniatura['lado']) => void,
  ): HTMLElement {
    const l = document.createElement('label');
    l.className = 'linha';
    const nome = document.createElement('span');
    nome.textContent = 'Lado';
    const sel = document.createElement('select');
    for (const [v, t] of [
      ['jogador', 'Jogador'],
      ['criatura', 'Criatura ou PdM'],
    ] as const) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = t;
      o.selected = v === valor;
      sel.append(o);
    }
    sel.addEventListener('change', () => {
      const v = sel.value as Miniatura['lado'];
      if (mudar) mudar(v);
      else this.ladoMiniatura = v;
    });
    l.append(nome, sel);
    return l;
  }

  private campoModelo(valor: string = this.modeloPeca, mudar?: (m: string) => void): HTMLElement {
    const l = document.createElement('label');
    l.className = 'linha';
    const nome = document.createElement('span');
    nome.textContent = 'Peça';
    const sel = document.createElement('select');
    for (const m of CATALOGO) {
      const o = document.createElement('option');
      o.value = m.id;
      o.textContent = m.nome;
      o.selected = m.id === valor;
      sel.append(o);
    }
    sel.addEventListener('change', () => {
      if (mudar) mudar(sel.value);
      else {
        this.modeloPeca = sel.value;
        this.atualizar();
      }
    });
    l.append(nome, sel);
    return l;
  }

  /** Tipo de luz. Com `mudar`, aplica o modelo à luz selecionada; sem, escolhe a próxima luz. */
  private campoModeloLuz(valor: string = this.modeloLuz, mudar?: (m: string) => void): HTMLElement {
    const l = document.createElement('label');
    l.className = 'linha';
    const nome = document.createElement('span');
    nome.textContent = 'Tipo';
    const sel = document.createElement('select');
    if (!MODELOS_DE_LUZ.some((m) => m.id === valor)) {
      const o = document.createElement('option');
      o.value = '';
      o.textContent = 'Personalizada';
      o.selected = true;
      o.disabled = true;
      sel.append(o);
    }
    for (const m of MODELOS_DE_LUZ) {
      const o = document.createElement('option');
      o.value = m.id;
      o.textContent = `${m.nome} (${formatar(m.alcance)} q)`;
      o.selected = m.id === valor;
      sel.append(o);
    }
    sel.addEventListener('change', () => {
      if (mudar) mudar(sel.value);
      else {
        this.modeloLuz = sel.value;
        this.atualizar();
      }
    });
    l.append(nome, sel);
    return l;
  }

  private campoTipoPorta(
    valor: TipoPorta = this.tipoPorta,
    mudar?: (t: TipoPorta) => void,
  ): HTMLElement {
    const l = document.createElement('label');
    l.className = 'linha';
    const nome = document.createElement('span');
    nome.textContent = 'Tipo';
    const sel = document.createElement('select');
    for (const t of Object.keys(NOMES_TIPO) as TipoPorta[]) {
      const o = document.createElement('option');
      o.value = t;
      o.textContent = NOMES_TIPO[t];
      o.selected = t === valor;
      sel.append(o);
    }
    sel.addEventListener('change', () => {
      const t = sel.value as TipoPorta;
      if (mudar) mudar(t);
      else this.tipoPorta = t;
    });
    l.append(nome, sel);
    return l;
  }
}

function campoNumero(
  rotulo: string,
  valor: number,
  min: number,
  max: number,
  passo: number,
  mudar: (v: number) => void,
): HTMLElement {
  const l = document.createElement('label');
  l.className = 'linha';
  const nome = document.createElement('span');
  nome.textContent = rotulo;
  const i = document.createElement('input');
  i.type = 'number';
  i.min = String(min);
  i.max = String(max);
  i.step = String(passo);
  i.value = String(valor);
  i.addEventListener('change', () => {
    const v = Number(i.value);
    if (Number.isFinite(v) && v >= min && v <= max) mudar(v);
    else i.value = String(valor);
  });
  l.append(nome, i);
  return l;
}

const COR_LUZ = 0xffb060;

const paraXY = (p: Ponto): XY => ({ x: p[0], y: p[1] });
const circulo = (c: XY, r: number, n = 48): XY[] =>
  Array.from({ length: n }, (_, i) => ({
    x: c.x + r * Math.cos((2 * Math.PI * i) / n),
    y: c.y + r * Math.sin((2 * Math.PI * i) / n),
  }));
const iguais = (p: Ponto, q: Ponto): boolean => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
const formatar = (n: number): string => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
