/**
 * Cena 3D do Modo DM: piso com a imagem do mapa, grid por cima e câmera da mesa.
 * Só redesenha quando algo muda (docs/arquitetura.md §5, desempenho).
 */
import * as THREE from 'three';
import { limitesDaImagem, type Mapa, type XY } from '../motor';
import type { ModoCorte } from './corte';
import { CamadaDeLuzes } from './luzes3d';
import { CamadaDeMiniaturas, type OpcoesMiniaturas } from './miniaturas3d';
import { aplicarNevoa, type UniformsNevoa } from './nevoa';
import { CamadaDeParedes, type Destaque } from './paredes3d';
import { CamadaDePecas } from './pecas3d';
import { TexturasDeFotos } from './texturas-de-fotos';

export type TipoObjeto = 'parede' | 'porta' | 'miniatura' | 'peca' | 'luz';
import {
  AZIMUTE_INICIAL,
  ELEVACAO_CIMA,
  ELEVACAO_ISOMETRICA,
  PASSO_DE_GIRO,
  anguloMaisProximo,
  azimuteAoTrocarDeVista,
  azimuteNoPasso,
  cimaDaCamera,
  elevacaoDaVista,
  indiceDoGiro,
  interpolar,
  limitarZoom,
  posicaoDaCamera,
  type EstadoCamera,
  type Vista,
} from './camera';

/** Altura visível, em quadrados, com zoom 1. */
const ALTURA_DA_VISTA = 24;
const DISTANCIA_DA_CAMERA = 400;
const DURACAO_ANIMACAO_MS = 350;
const COR_FUNDO = 0x0e0d12;
const COR_GUIA = 0xffd34d;

/**
 * Luz ambiente e "sol". Sem nenhuma luz acesa, a cena é clara e o piso é a própria imagem. Com luz acesa, o
 * ambiente cai e o piso passa a receber as luzes e as sombras; o mestre continua enxergando o bastante para
 * trabalhar, e a TV fica no escuro.
 */
const AMBIENTE = { claro: 1.6, mestre: 0.5, jogadores: 0.15 };
const SOL = { claro: 1.4, mestre: 0.2, jogadores: 0 };

/** Sombras das luzes, de acordo com a placa de vídeo (docs/arquitetura.md, setup mínimo e ideal). */
export const SOMBRAS_PADRAO = 4;

export interface Guias {
  linhas: { pontos: XY[]; fechar?: boolean; cor?: number }[];
  marcas: { p: XY; cor?: number; raio?: number }[];
}

interface Animacao {
  de: EstadoCamera;
  para: EstadoCamera;
  inicio: number;
}

interface Retangulo {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export class Mesa3D {
  readonly renderer: THREE.WebGLRenderer;
  private readonly cena = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000);
  private readonly raycaster = new THREE.Raycaster();
  private readonly chao = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private estado: EstadoCamera = {
    alvoX: 0,
    alvoZ: 0,
    azimute: AZIMUTE_INICIAL,
    elevacao: elevacaoDaVista('isometrica'),
    zoom: 1,
  };
  private animacao: Animacao | null = null;
  private pedido = 0;
  private _vista: Vista = 'isometrica';

  private piso: THREE.Mesh | null = null;
  private textura: THREE.Texture | null = null;
  private grid: THREE.LineSegments | null = null;
  private leitura: THREE.Mesh | null = null;
  private readonly guias = new THREE.Group();
  readonly paredes = new CamadaDeParedes();
  readonly miniaturas = new CamadaDeMiniaturas();
  readonly pecas = new CamadaDePecas();
  readonly luzes = new CamadaDeLuzes();
  /** Fotos das miniaturas (etapa 5); quem usa a mesa diz de onde elas vêm. */
  readonly fotos = new TexturasDeFotos();
  private luzSelecionada: string | null = null;
  private luzSobre: string | null = null;
  private _sombras = SOMBRAS_PADRAO;
  private iluminada = false;
  private readonly ambiente = new THREE.HemisphereLight(0xdfe6ff, 0x3a3328, AMBIENTE.claro);
  private readonly sol = new THREE.DirectionalLight(0xffffff, SOL.claro);
  private pecaSelecionada: string | null = null;
  private pecaSobre: string | null = null;
  private uniformsNevoa: UniformsNevoa | null = null;
  private _comoJogadores = false;
  private opMiniaturas: OpcoesMiniaturas = {
    selecionada: null,
    sobre: null,
    escondidas: new Set(),
    comoJogadores: false,
  };
  private mapa: Mapa | null = null;
  private selecao: Destaque = null;
  private sobre: Destaque = null;
  private limites: Retangulo = { x0: 0, y0: 0, x1: 20, y1: 20 };
  private _gridVisivel = true;

  /** Pixels à direita cobertos por um painel: o enquadramento centraliza o mapa no espaço livre. */
  margemDireita = 0;

  /** Chamado a cada mudança de câmera, para a interface acompanhar. */
  aoMudarCamera: (() => void) | null = null;

  constructor(private readonly recipiente: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(COR_FUNDO);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    recipiente.appendChild(this.renderer.domElement);
    this.cena.add(
      this.guias,
      this.paredes.grupo,
      this.miniaturas.grupo,
      this.pecas.grupo,
      this.luzes.luzes,
      this.luzes.marcas,
    );
    // Luz para as paredes e portas (sem luz acesa, o piso é a própria imagem, sem sombreamento).
    this.sol.position.set(-6, 12, -3);
    this.cena.add(this.ambiente, this.sol);
    this.miniaturas.fotos = this.fotos;
    this.fotos.aoCarregar = () => {
      if (this.mapa) this.miniaturas.montar(this.mapa, this.opMiniaturas);
      this.pedirDesenho();
    };
    new ResizeObserver(() => this.ajustarTamanho()).observe(recipiente);
    this.ajustarTamanho();
  }

  /** Maior textura que a placa de vídeo aceita. */
  get ladoMaximoDeTextura(): number {
    return this.renderer.capabilities.maxTextureSize;
  }

  get vista(): Vista {
    return this._vista;
  }

  get gridVisivel(): boolean {
    return this._gridVisivel;
  }

  get zoom(): number {
    return this.estado.zoom;
  }

  /** Giro atual em passos de 90° (0 a 3). */
  get passoDeGiro(): number {
    return indiceDoGiro((this.animacao?.para ?? this.estado).azimute, this._vista);
  }

  // ---------- Mapa ----------

  /** Troca a imagem do piso e monta a cena do mapa. */
  definirMapa(mapa: Mapa, imagem: HTMLCanvasElement | null): void {
    this.textura?.dispose();
    this.textura = null;
    if (imagem) {
      const t = new THREE.CanvasTexture(imagem);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      this.textura = t;
    }
    this.atualizarMapa(mapa);
  }

  /** Remonta piso e grid depois de uma mudança no mapa (por exemplo, o alinhamento). */
  atualizarMapa(mapa: Mapa): void {
    this.mapa = mapa;
    this.paredes.montar(mapa, this.selecao, this.sobre, this._comoJogadores);
    this.miniaturas.montar(mapa, this.opMiniaturas);
    this.pecas.montar(mapa, this.pecaSelecionada, this.pecaSobre, this._comoJogadores);
    this.montarLuzes();
    this.limites = mapa.piso
      ? limitesDaImagem(mapa.piso)
      : { x0: 0, y0: 0, x1: mapa.largura, y1: mapa.altura };
    this.montarPiso();
    this.montarGrid();
    this.pedirDesenho();
  }

  private montarLuzes(): void {
    if (!this.mapa) return;
    this.luzes.montar(this.mapa, {
      selecionada: this.luzSelecionada,
      sobre: this.luzSobre,
      comoJogadores: this._comoJogadores,
      sombras: this._sombras,
      perto: { x: this.estado.alvoX, y: this.estado.alvoZ },
    });
    const iluminada = this.luzes.acesas > 0;
    const modo = iluminada ? (this._comoJogadores ? 'jogadores' : 'mestre') : 'claro';
    this.ambiente.intensity = AMBIENTE[modo];
    this.sol.intensity = SOL[modo];
    if (this.uniformsNevoa) this.uniformsNevoa.uLuz3D.value = iluminada ? 1 : 0;
    if (iluminada !== this.iluminada) {
      this.iluminada = iluminada;
      // O piso troca de material: só recebe luz e sombra quando há luz acesa.
      if (this.piso) this.montarPiso();
    }
  }

  /** Quantas luzes projetam sombra (0 a 6). */
  get sombras(): number {
    return this._sombras;
  }

  definirSombras(n: number): void {
    if (n === this._sombras) return;
    this._sombras = n;
    this.montarLuzes();
    this.pedirDesenho();
  }

  /** Luz selecionada e luz sob o cursor (anel no chão). */
  definirLuzes(selecionada: string | null, sobre: string | null): void {
    if (selecionada === this.luzSelecionada && sobre === this.luzSobre) return;
    this.luzSelecionada = selecionada;
    this.luzSobre = sobre;
    this.montarLuzes();
    this.pedirDesenho();
  }

  /** Quem faz e quem recebe sombra: tudo que é sólido, menos chamas, marcas e o que é transparente. */
  private marcarSombras(): void {
    for (const g of [this.paredes.grupo, this.pecas.grupo, this.miniaturas.grupo])
      g.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const m = o.material as THREE.Material;
        const solido =
          !(m instanceof THREE.MeshBasicMaterial) && !m.transparent && !o.userData['semSombra'];
        o.castShadow = solido;
        o.receiveShadow = solido;
      });
  }

  private montarPiso(): void {
    if (this.piso) {
      this.cena.remove(this.piso);
      this.piso.geometry.dispose();
      (this.piso.material as THREE.Material).dispose();
    }
    const { x0, y0, x1, y1 } = this.limites;
    const geo = new THREE.PlaneGeometry(x1 - x0, y1 - y0);
    // O plano nasce de pé (XY); deitado, o topo da imagem fica do lado de −Z, que é o y menor do mapa.
    geo.rotateX(-Math.PI / 2);
    const cor = this.textura ? { map: this.textura } : { color: 0x3a3740 };
    const mat = this.iluminada
      ? new THREE.MeshLambertMaterial(cor)
      : new THREE.MeshBasicMaterial(cor);
    if (this.uniformsNevoa) aplicarNevoa(mat, this.uniformsNevoa);
    this.piso = new THREE.Mesh(geo, mat);
    this.piso.receiveShadow = true;
    this.piso.position.set((x0 + x1) / 2, 0, (y0 + y1) / 2);
    this.cena.add(this.piso);
  }

  private montarGrid(): void {
    if (this.grid) {
      this.cena.remove(this.grid);
      this.grid.geometry.dispose();
      (this.grid.material as THREE.Material).dispose();
    }
    const { x0, y0, x1, y1 } = this.limites;
    const xs = Math.ceil(x0);
    const xe = Math.floor(x1);
    const ys = Math.ceil(y0);
    const ye = Math.floor(y1);
    const pontos: number[] = [];
    const h = 0.01;
    for (let x = xs; x <= xe; x++) pontos.push(x, h, y0, x, h, y1);
    for (let y = ys; y <= ye; y++) pontos.push(x0, h, y, x1, h, y);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pontos, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0x7fe3ff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.grid = new THREE.LineSegments(geo, mat);
    this.grid.visible = this._gridVisivel;
    this.grid.renderOrder = 1;
    this.cena.add(this.grid);
  }

  definirGridVisivel(v: boolean): void {
    this._gridVisivel = v;
    if (this.grid) this.grid.visible = v;
    this.pedirDesenho();
  }

  /**
   * Camada da leitura da imagem (etapa 2): uma imagem semitransparente deitada sobre o piso, cobrindo o
   * retângulo `r` em quadrados. `null` tira a camada.
   */
  mostrarLeitura(imagem: HTMLCanvasElement | null, r: Retangulo | null): void {
    if (this.leitura) {
      this.cena.remove(this.leitura);
      this.leitura.geometry.dispose();
      const mat = this.leitura.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.dispose();
      this.leitura = null;
    }
    if (imagem && r) {
      const t = new THREE.CanvasTexture(imagem);
      t.colorSpace = THREE.SRGBColorSpace;
      t.magFilter = THREE.NearestFilter;
      t.minFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      const geo = new THREE.PlaneGeometry(r.x1 - r.x0, r.y1 - r.y0);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false });
      this.leitura = new THREE.Mesh(geo, mat);
      this.leitura.position.set((r.x0 + r.x1) / 2, 0.005, (r.y0 + r.y1) / 2);
      this.leitura.renderOrder = 1;
      this.cena.add(this.leitura);
    }
    this.pedirDesenho();
  }

  /** Retângulo de prévia do alinhamento (do primeiro clique até o cursor) e marcas dos cliques. */
  mostrarPrevia(a: XY | null, b: XY | null): void {
    const marcas = [a, b].filter((p): p is XY => !!p).map((p) => ({ p }));
    const linhas =
      a && b
        ? [
            {
              pontos: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }],
              fechar: true,
            },
          ]
        : [];
    this.mostrarGuias({ linhas, marcas });
  }

  /** Desenha guias por cima de tudo: linhas do traçado em andamento e marcas de pontos. */
  mostrarGuias(g: Guias): void {
    for (const filho of this.guias.children) {
      const obj = filho as THREE.Mesh | THREE.Line;
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
    this.guias.clear();
    const h = 0.03;
    for (const l of g.linhas) {
      if (l.pontos.length < 2) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          l.pontos.flatMap((p) => [p.x, h, p.y]),
          3,
        ),
      );
      const mat = new THREE.LineBasicMaterial({ color: l.cor ?? COR_GUIA, depthTest: false });
      const linha = l.fechar ? new THREE.LineLoop(geo, mat) : new THREE.Line(geo, mat);
      linha.renderOrder = 10;
      this.guias.add(linha);
    }
    for (const m of g.marcas) {
      const r = m.raio ?? 0.16;
      const anel = new THREE.Mesh(
        new THREE.RingGeometry(r * 0.5, r, 24).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: m.cor ?? COR_GUIA, depthTest: false }),
      );
      anel.position.set(m.p.x, h, m.p.y);
      anel.renderOrder = 11;
      this.guias.add(anel);
    }
    this.pedirDesenho();
  }

  /** Destaca a parede ou porta selecionada e a que está sob o cursor. */
  destacar(selecao: Destaque, sobre: Destaque): void {
    const igual = (x: Destaque, y: Destaque): boolean => x?.tipo === y?.tipo && x?.id === y?.id;
    if (igual(selecao, this.selecao) && igual(sobre, this.sobre)) return;
    this.selecao = selecao;
    this.sobre = sobre;
    if (this.mapa) this.paredes.montar(this.mapa, selecao, sobre, this._comoJogadores);
    this.pedirDesenho();
  }

  /** Liga a máscara de névoa no piso, nas paredes e nas portas. */
  usarNevoa(u: UniformsNevoa): void {
    this.uniformsNevoa = u;
    this.paredes.aplicarNevoa(u);
    this.pecas.aplicarNevoa(u);
    u.uLuz3D.value = this.iluminada ? 1 : 0;
    if (this.piso) aplicarNevoa(this.piso.material as THREE.Material, u);
    this.pedirDesenho();
  }

  get comoJogadores(): boolean {
    return this._comoJogadores;
  }

  /** Mostra a cena como os jogadores a veriam: portas secretas viram parede e o que está escondido some. */
  definirComoJogadores(v: boolean): void {
    this._comoJogadores = v;
    this.opMiniaturas = { ...this.opMiniaturas, comoJogadores: v };
    if (this.uniformsNevoa) this.uniformsNevoa.uModo.value = v ? 1 : 0;
    if (this.mapa) this.atualizarMapa(this.mapa);
    this.pedirDesenho();
  }

  /** Seleção, destaque e criaturas escondidas das miniaturas. */
  definirMiniaturas(op: Omit<OpcoesMiniaturas, 'comoJogadores'>): void {
    const igual =
      op.selecionada === this.opMiniaturas.selecionada &&
      op.sobre === this.opMiniaturas.sobre &&
      op.escondidas.size === this.opMiniaturas.escondidas.size &&
      [...op.escondidas].every((id) => this.opMiniaturas.escondidas.has(id));
    if (igual) return;
    this.opMiniaturas = { ...op, comoJogadores: this._comoJogadores };
    if (this.mapa) this.miniaturas.montar(this.mapa, this.opMiniaturas);
    this.pedirDesenho();
  }

  /** Peça selecionada e peça sob o cursor (contorno no chão). */
  definirPecas(selecionada: string | null, sobre: string | null): void {
    if (selecionada === this.pecaSelecionada && sobre === this.pecaSobre) return;
    this.pecaSelecionada = selecionada;
    this.pecaSobre = sobre;
    if (this.mapa) this.pecas.montar(this.mapa, selecionada, sobre, this._comoJogadores);
    this.pedirDesenho();
  }

  definirModoCorte(m: ModoCorte): void {
    this.paredes.definirModo(m);
    this.pedirDesenho();
  }

  /** Miniatura, peça, parede ou porta sob o cursor, com o ponto atingido projetado no chão (em quadrados). */
  objetoSob(
    clienteX: number,
    clienteY: number,
  ): { tipo: TipoObjeto; id: string; ponto: XY } | null {
    this.raioDoCursor(clienteX, clienteY);
    const alvos = [
      ...this.luzes.marcas.children,
      ...this.miniaturas.grupo.children,
      ...this.pecas.grupo.children,
      ...this.paredes.grupo.children,
    ];
    for (const hit of this.raycaster.intersectObjects(alvos, true)) {
      if (!hit.object.visible) continue;
      const d = hit.object.userData as { tipo?: TipoObjeto; id?: string };
      if (d.tipo && d.id)
        return { tipo: d.tipo, id: d.id, ponto: { x: hit.point.x, y: hit.point.z } };
    }
    return null;
  }

  /** Quantos quadrados cabem num pixel da tela, no zoom atual (medido na horizontal). */
  quadradosPorPixel(): number {
    const largura = Math.max(1, this.recipiente.clientWidth);
    return (this.camera.right - this.camera.left) / this.estado.zoom / largura;
  }

  private raioDoCursor(clienteX: number, clienteY: number): void {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clienteX - r.left) / r.width) * 2 - 1,
      -((clienteY - r.top) / r.height) * 2 + 1,
    );
    this.aplicarCamera(this.estado);
    this.raycaster.setFromCamera(ndc, this.camera);
  }

  // ---------- Câmera ----------

  /** Ponto do chão sob o cursor, em quadrados do mapa. */
  pontoNoChao(clienteX: number, clienteY: number): XY | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clienteX - r.left) / r.width) * 2 - 1,
      -((clienteY - r.top) / r.height) * 2 + 1,
    );
    this.aplicarCamera(this.estado);
    this.raycaster.setFromCamera(ndc, this.camera);
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.chao, p) ? { x: p.x, y: p.z } : null;
  }

  /** Arrasta o mapa: o ponto do chão que estava sob o cursor continua sob ele. */
  arrastar(deX: number, deY: number, paraX: number, paraY: number): void {
    this.cancelarAnimacao();
    const a = this.pontoNoChao(deX, deY);
    const b = this.pontoNoChao(paraX, paraY);
    if (!a || !b) return;
    this.estado = {
      ...this.estado,
      alvoX: this.estado.alvoX + a.x - b.x,
      alvoZ: this.estado.alvoZ + a.y - b.y,
    };
    this.mudouCamera();
  }

  /** Zoom em torno do cursor. */
  zoomNoPonto(fator: number, clienteX: number, clienteY: number): void {
    this.cancelarAnimacao();
    const antes = this.pontoNoChao(clienteX, clienteY);
    this.estado = { ...this.estado, zoom: limitarZoom(this.estado.zoom * fator) };
    const depois = this.pontoNoChao(clienteX, clienteY);
    if (antes && depois)
      this.estado = {
        ...this.estado,
        alvoX: this.estado.alvoX + antes.x - depois.x,
        alvoZ: this.estado.alvoZ + antes.y - depois.y,
      };
    this.mudouCamera();
  }

  /** Zoom em torno do centro da tela (botões + e −). */
  zoomNoCentro(fator: number): void {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.zoomNoPonto(fator, r.left + r.width / 2, r.top + r.height / 2);
  }

  /** Estado da câmera (o destino, se estiver animando). */
  get estadoCamera(): EstadoCamera {
    return { ...(this.animacao?.para ?? this.estado) };
  }

  /** Põe a câmera num estado vindo de fora (a TV seguindo o mestre). */
  definirCamera(e: EstadoCamera, animar: boolean): void {
    if (animar) this.animarPara(e);
    else {
      this.cancelarAnimacao();
      this.estado = { ...e };
      this.mudouCamera();
    }
  }

  /** Gira 90° em torno do centro da tela. `sentido` = +1 (horário) ou −1. */
  girar(sentido: 1 | -1): void {
    const base = this.animacao?.para ?? this.estado;
    this.animarPara({
      ...base,
      azimute: azimuteNoPasso(base.azimute, this._vista) + sentido * PASSO_DE_GIRO,
    });
  }

  definirVista(v: Vista): void {
    const base = this.animacao?.para ?? this.estado;
    const azimute = azimuteAoTrocarDeVista(base.azimute, this._vista, v);
    this._vista = v;
    this.animarPara({ ...base, azimute, elevacao: elevacaoDaVista(v) });
  }

  /** Centraliza o mapa inteiro na tela. */
  enquadrar(animado = true): void {
    const base = this.animacao?.para ?? this.estado;
    const { x0, y0, x1, y1 } = this.limites;
    const alvo: EstadoCamera = { ...base, alvoX: (x0 + x1) / 2, alvoZ: (y0 + y1) / 2, zoom: 1 };
    this.aplicarCamera(alvo);
    const cantos = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ].map(([x, z]) => new THREE.Vector3(x, 0, z).applyMatrix4(this.camera.matrixWorldInverse));
    const largura = Math.max(...cantos.map((c) => c.x)) - Math.min(...cantos.map((c) => c.x));
    const altura = Math.max(...cantos.map((c) => c.y)) - Math.min(...cantos.map((c) => c.y));
    const larguraTela = Math.max(1, this.recipiente.clientWidth);
    const margem = Math.min(this.margemDireita, larguraTela * 0.5);
    const larguraUtil = (this.camera.right - this.camera.left) * (1 - margem / larguraTela);
    const alturaUtil = this.camera.top - this.camera.bottom;
    const zoom = limitarZoom(0.92 * Math.min(larguraUtil / largura, alturaUtil / altura));
    // Desloca o alvo para a direita da tela, para o mapa ficar no meio do espaço livre.
    const desvio = (margem / 2) * ((this.camera.right - this.camera.left) / zoom / larguraTela);
    const final = {
      ...alvo,
      zoom,
      alvoX: alvo.alvoX + desvio * Math.cos(alvo.azimute),
      alvoZ: alvo.alvoZ - desvio * Math.sin(alvo.azimute),
    };
    if (animado) this.animarPara(final);
    else {
      this.cancelarAnimacao();
      this.estado = final;
      this.mudouCamera();
    }
  }

  private animarPara(para: EstadoCamera): void {
    const de = this.estado;
    this.animacao = {
      de,
      para: { ...para, azimute: anguloMaisProximo(de.azimute, para.azimute) },
      inicio: performance.now(),
    };
    this.pedirDesenho();
  }

  private cancelarAnimacao(): void {
    if (!this.animacao) return;
    this.estado = { ...this.animacao.para };
    this.animacao = null;
  }

  private mudouCamera(): void {
    this.aoMudarCamera?.();
    this.pedirDesenho();
  }

  private aplicarCamera(e: EstadoCamera): void {
    const [x, y, z] = posicaoDaCamera(e, DISTANCIA_DA_CAMERA);
    const [ux, uy, uz] = cimaDaCamera(e);
    this.camera.position.set(x, y, z);
    this.camera.up.set(ux, uy, uz);
    this.camera.lookAt(e.alvoX, 0, e.alvoZ);
    if (this.camera.zoom !== e.zoom) {
      this.camera.zoom = e.zoom;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  }

  private ajustarTamanho(): void {
    const w = Math.max(1, this.recipiente.clientWidth);
    const h = Math.max(1, this.recipiente.clientHeight);
    this.renderer.setSize(w, h, false);
    const meiaAltura = ALTURA_DA_VISTA / 2;
    const meiaLargura = meiaAltura * (w / h);
    Object.assign(this.camera, {
      left: -meiaLargura,
      right: meiaLargura,
      top: meiaAltura,
      bottom: -meiaAltura,
    });
    this.camera.updateProjectionMatrix();
    this.pedirDesenho();
  }

  // ---------- Desenho ----------

  pedirDesenho(): void {
    if (this.pedido) return;
    this.pedido = requestAnimationFrame((agora) => {
      this.pedido = 0;
      this.desenhar(agora);
    });
  }

  private desenhar(agora: number): void {
    if (this.animacao) {
      const t = (agora - this.animacao.inicio) / DURACAO_ANIMACAO_MS;
      this.estado = interpolar(this.animacao.de, this.animacao.para, t);
      if (t >= 1) {
        this.estado = { ...this.animacao.para };
        this.animacao = null;
      }
      this.aoMudarCamera?.();
    }
    this.aplicarCamera(this.estado);
    this.paredes.aplicarCorte(
      { x: this.estado.alvoX, y: this.estado.alvoZ },
      this.estado.azimute,
      this.estado.elevacao,
      this.mapa?.miniaturas ?? [],
    );
    const deitar =
      (this.estado.elevacao - ELEVACAO_ISOMETRICA) / (ELEVACAO_CIMA - ELEVACAO_ISOMETRICA);
    this.miniaturas.virarParaCamera(this.estado.azimute, Math.min(1, Math.max(0, deitar)));
    this.marcarSombras();
    this.renderer.render(this.cena, this.camera);
    if (this.animacao) this.pedirDesenho();
  }
}
