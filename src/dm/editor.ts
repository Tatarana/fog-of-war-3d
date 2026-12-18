/**
 * Ferramentas do mestre para paredes e portas (parte 1b): selecionar, parede, sala e porta.
 * As regras de edição ficam no motor (`motor/edicao.ts`); aqui só ficam o cursor, as guias e o painel.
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
  trocarPortaPorParede,
  vaoDaPorta,
  type Mapa,
  type Ponto,
  type RefPonta,
  type TipoAjuste,
  type TipoElemento,
  type TipoPorta,
  type XY,
} from '../motor';
import type { Guias, Mesa3D } from './mesa3d';

export type Ferramenta = 'selecionar' | 'parede' | 'sala' | 'porta';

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
}

type Selecao = { tipo: TipoElemento; id: string } | { ponto: Ponto } | null;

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
};

export class Editor {
  ferramenta: Ferramenta = 'selecionar';
  tipoPorta: TipoPorta = 'madeira';
  imaNoGrid = true;
  /** Alt pressionado: desliga todo ímã enquanto estiver apertado. */
  semIma = false;

  private selecao: Selecao = null;
  private pontos: Ponto[] = [];
  private cursor: XY | null = null;
  private arrasto: { refs: RefPonta[]; antes: Mapa; atual: Mapa } | null = null;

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
    return !!this.arrasto;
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
    const havia = this.pontos.length > 0 || !!this.arrasto;
    if (this.arrasto) this.ctx.previsualizar(this.arrasto.antes);
    this.pontos = [];
    this.arrasto = null;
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
    this.atualizar(clienteX, clienteY);
  }

  sair(): void {
    this.cursor = null;
    this.atualizar();
  }

  /** Começo de um arrasto com o botão esquerdo. Devolve `true` se o editor ficou com ele. */
  pressionar(clienteX: number, clienteY: number): boolean {
    const mapa = this.ctx.obterMapa();
    const p = this.ctx.mesa.pontoNoChao(clienteX, clienteY);
    if (!mapa || !p || this.ferramenta !== 'selecionar') return false;
    const ponta = pontaMaisProxima(mapa, p, this.raio());
    if (!ponta) return false;
    this.arrasto = { refs: ponta.refs, antes: mapa, atual: mapa };
    this.selecao = { ponto: ponta.ponto };
    return true;
  }

  soltar(): void {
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
    else this.clicarPorta(mapa, p, clienteX, clienteY);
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
    if (alvo?.tipo !== 'parede') return;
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
    if (k === 'o' && this.selecao && 'tipo' in this.selecao && this.selecao.tipo === 'porta') {
      this.ctx.alterar(alternarPorta(mapa, this.selecao.id), 'Porta aberta ou fechada.');
      return true;
    }
    const atalhos: Record<string, Ferramenta> = {
      v: 'selecionar',
      w: 'parede',
      r: 'sala',
      d: 'porta',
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
    this.ctx.alterar(adicionarParedes(mapa, segs), 'Sala criada.');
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
    this.ctx.alterar(
      apagar(mapa, s.tipo, s.id),
      s.tipo === 'parede' ? 'Parede apagada.' : 'Porta apagada; o vão ficou livre.',
    );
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
    if (hit) return hit;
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
      } else if (this.ferramenta === 'selecionar' && temCursorNaTela) {
        const ponta = pontaMaisProxima(mapa, c, this.raio());
        if (ponta) guias.marcas.push({ p: paraXY(ponta.ponto), cor: COR_PONTA });
        else {
          const el = this.elementoSob(mapa, c, clienteX, clienteY);
          if (el) sobre = el;
        }
      }
    }

    // Pontas da seleção.
    const s = this.selecao;
    let destaque: { tipo: TipoElemento; id: string } | null = null;
    if (mapa && s) {
      if ('ponto' in s) guias.marcas.push({ p: paraXY(s.ponto), raio: 0.22 });
      else {
        destaque = s;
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
    this.desenharPainel(mapa);
  }

  /** O painel só é refeito quando muda o que ele mostra (refazer a cada movimento do mouse tiraria o foco). */
  private painelDe: { mapa: Mapa | null; selecao: Selecao; ferramenta: Ferramenta } | null = null;

  private desenharPainel(mapa: Mapa | null): void {
    const s = this.selecao;
    const antes = this.painelDe;
    if (
      antes &&
      antes.mapa === mapa &&
      antes.ferramenta === this.ferramenta &&
      JSON.stringify(antes.selecao) === JSON.stringify(s)
    )
      return;
    this.painelDe = { mapa, selecao: s, ferramenta: this.ferramenta };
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
      titulo(
        {
          selecionar: 'Selecionar',
          parede: 'Parede',
          sala: 'Sala',
          porta: 'Porta',
        }[this.ferramenta],
      );
      texto(this.dica);
      if (this.ferramenta === 'porta') p.append(this.campoTipoPorta());
      if (mapa)
        texto(
          `${mapa.paredes.length} paredes e ${mapa.portas.length} portas neste mapa.`,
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

const paraXY = (p: Ponto): XY => ({ x: p[0], y: p[1] });
const iguais = (p: Ponto, q: Ponto): boolean => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
const formatar = (n: number): string => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
