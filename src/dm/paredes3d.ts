/**
 * Paredes e portas em 3D, montadas a partir do mapa. Peças simples por enquanto: blocos de pedra e portas
 * lisas. O acabamento estilizado vem na etapa 3, com os temas.
 */
import * as THREE from 'three';
import { temaDoMapa, type Mapa, type Parede, type Porta, type XY } from '../motor';
import { ALTURA_REBAIXADA, escondeFoco, naFrente, type ModoCorte } from './corte';
import { aplicarNevoa, type UniformsNevoa } from './nevoa';

/** Espessura da parede, em quadrados. */
export const ESPESSURA = 0.2;
const ESPESSURA_PORTA = 0.1;
const ALTURA_PORTA = 1.6;
const PEITORIL = 0.8;
const TOPO_JANELA = 1.7;

export type Destaque = { tipo: 'parede' | 'porta'; id: string } | null;

interface Peca {
  objeto: THREE.Object3D;
  /** Partes que encolhem ou ficam transparentes no corte. */
  partes: THREE.Mesh[];
  meio: XY;
  a: XY;
  b: XY;
  tipo: 'parede' | 'porta';
  id: string;
  /** Altura de cada parte quando inteira. */
  alturas: number[];
}

const caixa = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);

function material(cor: number, transparente = false): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: cor,
    roughness: 0.9,
    metalness: 0,
    transparent: transparente,
    opacity: transparente ? 0.22 : 1,
    depthWrite: !transparente,
  });
}

const CORES = {
  parede: 0x77707d,
  madeira: 0x7a4a22,
  ferro: 0x4a4d55,
  grade: 0x8a8f99,
  vidro: 0x9fd4ff,
  secreta: 0x8a6fb0,
  selecionado: 0xffd34d,
  sobre: 0xb9e8ff,
};

export class CamadaDeParedes {
  readonly grupo = new THREE.Group();
  private pecas: Peca[] = [];
  private modo: ModoCorte = 'rebaixadas';

  private readonly materiais = {
    parede: material(CORES.parede),
    madeira: material(CORES.madeira),
    ferro: material(CORES.ferro),
    grade: new THREE.MeshStandardMaterial({
      color: CORES.grade,
      transparent: true,
      opacity: 0.55,
      roughness: 0.5,
    }),
    vidro: new THREE.MeshStandardMaterial({
      color: CORES.vidro,
      transparent: true,
      opacity: 0.35,
      roughness: 0.1,
      depthWrite: false,
    }),
    secreta: material(CORES.secreta),
    selecionado: material(CORES.selecionado),
    sobre: material(CORES.sobre),
    fantasma: material(CORES.parede, true),
  };

  /** Liga a máscara de névoa nos materiais de parede e porta (os de destaque ficam de fora). */
  aplicarNevoa(u: UniformsNevoa): void {
    const m = this.materiais;
    for (const mat of [m.parede, m.madeira, m.ferro, m.grade, m.vidro, m.secreta, m.fantasma])
      aplicarNevoa(mat, u);
  }

  get modoCorte(): ModoCorte {
    return this.modo;
  }

  definirModo(m: ModoCorte): void {
    this.modo = m;
  }

  /** Remonta todas as paredes e portas. O mapa tem no máximo centenas delas: refazer tudo é barato. */
  montar(mapa: Mapa, selecao: Destaque, sobre: Destaque, comoJogadores = false): void {
    this.grupo.clear();
    // Cor das paredes pelo tema do mapa (etapa 3b).
    const cor = temaDoMapa(mapa.tema).corParede;
    this.materiais.parede.color.setHex(cor);
    this.materiais.fantasma.color.setHex(cor);
    this.pecas = [];
    const marca = (tipo: 'parede' | 'porta', id: string): THREE.Material | null => {
      if (selecao?.tipo === tipo && selecao.id === id) return this.materiais.selecionado;
      if (sobre?.tipo === tipo && sobre.id === id) return this.materiais.sobre;
      return null;
    };
    for (const w of mapa.paredes) this.montarParede(w, marca('parede', w.id));
    for (const p of mapa.portas) {
      // Para os jogadores, a porta secreta fechada é parede comum.
      if (comoJogadores && p.secreta && !p.aberta)
        this.montarParede(
          { id: p.id, a: p.a, b: p.b, altura: 2, material: 'pedra', andar: p.andar },
          null,
          'porta',
        );
      else this.montarPorta(p, marca('porta', p.id));
    }
  }

  private registrar(
    objeto: THREE.Object3D,
    partes: THREE.Mesh[],
    tipo: 'parede' | 'porta',
    id: string,
    a: readonly [number, number],
    b: readonly [number, number],
  ): void {
    for (const m of partes) m.userData = { tipo, id };
    objeto.userData = { tipo, id };
    this.grupo.add(objeto);
    this.pecas.push({
      objeto,
      partes,
      meio: { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 },
      a: { x: a[0], y: a[1] },
      b: { x: b[0], y: b[1] },
      tipo,
      id,
      alturas: partes.map((m) => m.scale.y),
    });
  }

  private montarParede(
    w: Parede,
    destaque: THREE.Material | null,
    tipo: 'parede' | 'porta' = 'parede',
  ): void {
    const dx = w.b[0] - w.a[0];
    const dz = w.b[1] - w.a[1];
    const comprimento = Math.hypot(dx, dz);
    const m = new THREE.Mesh(caixa, destaque ?? this.materiais.parede);
    // Comprida meia espessura a mais em cada ponta, para os cantos fecharem sem fresta.
    m.scale.set(comprimento + ESPESSURA, w.altura, ESPESSURA);
    m.position.set((w.a[0] + w.b[0]) / 2, 0, (w.a[1] + w.b[1]) / 2);
    m.rotation.y = -Math.atan2(dz, dx);
    this.registrar(m, [m], tipo, w.id, w.a, w.b);
  }

  private montarPorta(p: Porta, destaque: THREE.Material | null): void {
    const dx = p.b[0] - p.a[0];
    const dz = p.b[1] - p.a[1];
    const comprimento = Math.hypot(dx, dz);
    const angulo = -Math.atan2(dz, dx);
    // A dobradiça fica na ponta A; a folha gira 90° para abrir.
    const dobradica = new THREE.Group();
    dobradica.position.set(p.a[0], 0, p.a[1]);
    dobradica.rotation.y = angulo;
    const partes: THREE.Mesh[] = [];
    const parte = (
      mat: THREE.Material,
      x: number,
      y0: number,
      altura: number,
      esp: number,
      w: number,
    ) => {
      const m = new THREE.Mesh(caixa, destaque ?? mat);
      m.scale.set(w, altura, esp);
      m.position.set(x, y0, 0);
      dobradica.add(m);
      partes.push(m);
      return m;
    };

    if (p.tipo === 'janela') {
      // Peitoril e verga fixos; a vidraça some quando a janela está aberta.
      parte(
        this.materiais.parede,
        comprimento / 2,
        0,
        PEITORIL,
        ESPESSURA,
        comprimento + ESPESSURA,
      );
      parte(
        this.materiais.parede,
        comprimento / 2,
        TOPO_JANELA,
        2 - TOPO_JANELA,
        ESPESSURA,
        comprimento + ESPESSURA,
      );
      if (!p.aberta)
        parte(
          this.materiais.vidro,
          comprimento / 2,
          PEITORIL,
          TOPO_JANELA - PEITORIL,
          0.04,
          comprimento,
        );
    } else if (p.tipo === 'grade') {
      // Grade levadiça: aberta, sobe para dentro da parede.
      parte(
        this.materiais.grade,
        comprimento / 2,
        p.aberta ? 1.6 : 0,
        2 - (p.aberta ? 1.6 : 0),
        0.06,
        comprimento,
      );
    } else {
      const mat = p.secreta
        ? this.materiais.secreta
        : p.tipo === 'ferro'
          ? this.materiais.ferro
          : this.materiais.madeira;
      const folha = parte(mat, comprimento / 2, 0, ALTURA_PORTA, ESPESSURA_PORTA, comprimento);
      if (p.aberta) {
        // Gira a folha em torno da dobradiça (x = 0), para o lado de dentro (+z local).
        folha.position.set(0, 0, comprimento / 2);
        folha.rotation.y = Math.PI / 2;
      }
      // Verga sobre a porta, para a parede não parecer interrompida.
      parte(
        this.materiais.parede,
        comprimento / 2,
        ALTURA_PORTA,
        2 - ALTURA_PORTA,
        ESPESSURA,
        comprimento + ESPESSURA,
      );
    }
    this.registrar(dobradica, partes, 'porta', p.id, p.a, p.b);
  }

  /** Aplica o corte das paredes da frente para a câmera atual. */
  aplicarCorte(alvo: XY, azimute: number, elevacao: number, focos: readonly XY[] = []): void {
    for (const peca of this.pecas) {
      const frente =
        naFrente(peca.meio, alvo, azimute, elevacao) ||
        escondeFoco(peca.a, peca.b, focos, azimute, elevacao);
      peca.partes.forEach((m, i) => {
        const alturaInteira = peca.alturas[i] ?? 1;
        const base = m.position.y;
        if (this.modo === 'rebaixadas') {
          // Na frente, cada parte encolhe até a altura rebaixada; as que começam acima dela somem.
          const limite = Math.max(0, ALTURA_REBAIXADA - base);
          m.visible = !frente || limite > 0;
          m.scale.y = frente ? Math.min(alturaInteira, limite) : alturaInteira;
          this.trocarFantasma(m, false);
        } else {
          m.visible = true;
          m.scale.y = alturaInteira;
          this.trocarFantasma(m, frente);
        }
      });
    }
  }

  private trocarFantasma(m: THREE.Mesh, fantasma: boolean): void {
    const original =
      (m.userData.original as THREE.Material | undefined) ?? (m.material as THREE.Material);
    m.userData.original = original;
    m.material = fantasma ? this.materiais.fantasma : original;
  }
}
