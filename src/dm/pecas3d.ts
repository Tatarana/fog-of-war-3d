/**
 * Peças em 3D (etapa 3c): cada modelo do catálogo montado com formas simples (caixas, cilindros, esferas),
 * nas medidas da peça. Servem tanto no Modo DM quanto na TV. Os modelos detalhados podem substituir estes
 * depois, sem mudar o mapa.
 */
import * as THREE from 'three';
import { contornoDaPeca, medidasDaPeca, type Mapa, type Peca } from '../motor';
import { aplicarNevoa, type UniformsNevoa } from './nevoa';

type NomeMaterial =
  | 'madeira'
  | 'madeiraClara'
  | 'pedra'
  | 'pedraEscura'
  | 'metal'
  | 'tecido'
  | 'ouro'
  | 'livros'
  | 'fogo';

const CORES: Record<NomeMaterial, number> = {
  madeira: 0x6e4220,
  madeiraClara: 0x9a6a3a,
  pedra: 0x8f8a95,
  pedraEscura: 0x5d5862,
  metal: 0x50545c,
  tecido: 0x7c2f2f,
  ouro: 0xc9a640,
  livros: 0x3f5a7a,
  fogo: 0xff9a30,
};

const COR_SELECIONADA = 0xffd34d;
const COR_SOBRE = 0xb9e8ff;

type Construtor = (b: Montagem, w: number, d: number, h: number) => void;

/** Acumula as partes de uma peça, em coordenadas locais: x = largura, z = profundidade, y = altura. */
class Montagem {
  readonly grupo = new THREE.Group();
  constructor(
    private readonly material: (n: NomeMaterial) => THREE.Material,
    private readonly id: string,
  ) {}

  private por(
    geo: THREE.BufferGeometry,
    mat: NomeMaterial,
    x: number,
    y: number,
    z: number,
  ): THREE.Mesh {
    const m = new THREE.Mesh(geo, this.material(mat));
    m.position.set(x, y, z);
    m.userData = { tipo: 'peca', id: this.id };
    this.grupo.add(m);
    return m;
  }

  /** Caixa com a base em `y`. */
  caixa(mat: NomeMaterial, w: number, h: number, d: number, x = 0, y = 0, z = 0): THREE.Mesh {
    return this.por(new THREE.BoxGeometry(w, h, d), mat, x, y + h / 2, z);
  }

  /** Cilindro (ou elipse, com `d` diferente de `w`) com a base em `y`. */
  cilindro(
    mat: NomeMaterial,
    w: number,
    h: number,
    d = w,
    x = 0,
    y = 0,
    z = 0,
    topo = 1,
  ): THREE.Mesh {
    const m = this.por(new THREE.CylinderGeometry(0.5 * topo, 0.5, h, 20), mat, x, y + h / 2, z);
    m.scale.set(w, 1, d);
    return m;
  }

  esfera(mat: NomeMaterial, r: number, x = 0, y = 0, z = 0): THREE.Mesh {
    return this.por(new THREE.SphereGeometry(r, 16, 12), mat, x, y, z);
  }
}

/** Quatro pés nos cantos de um retângulo. */
function pes(
  b: Montagem,
  mat: NomeMaterial,
  w: number,
  d: number,
  h: number,
  grossura: number,
): void {
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      b.caixa(
        mat,
        grossura,
        h,
        grossura,
        sx * (w / 2 - grossura / 2),
        0,
        sz * (d / 2 - grossura / 2),
      );
}

const CONSTRUTORES: Record<string, Construtor> = {
  mesa: (b, w, d, h) => {
    const t = Math.min(0.08, h * 0.15);
    b.caixa('madeiraClara', w, t, d, 0, h - t);
    pes(b, 'madeira', w * 0.92, d * 0.85, h - t, Math.min(w, d) * 0.08);
  },
  'mesa-redonda': (b, w, d, h) => {
    const t = Math.min(0.08, h * 0.15);
    b.cilindro('madeiraClara', w, t, d, 0, h - t);
    b.cilindro('madeira', w * 0.12, h - t, d * 0.12);
    b.cilindro('madeira', w * 0.45, 0.04, d * 0.45);
  },
  cadeira: (b, w, d, h) => {
    const assento = h * 0.55;
    b.caixa('madeiraClara', w, 0.06, d, 0, assento - 0.06);
    pes(b, 'madeira', w, d, assento - 0.06, w * 0.12);
    b.caixa('madeira', w, h - assento, 0.06, 0, assento, -d / 2 + 0.03);
  },
  banco: (b, w, d, h) => {
    b.caixa('madeiraClara', w, 0.07, d, 0, h - 0.07);
    for (const sx of [-1, 1]) b.caixa('madeira', 0.08, h - 0.07, d * 0.9, sx * (w / 2 - 0.15));
  },
  cama: (b, w, d, h) => {
    b.caixa('madeira', w, h * 0.5, d);
    b.caixa('tecido', w * 0.92, h * 0.35, d * 0.95, 0, h * 0.5, d * 0.02);
    b.caixa('madeiraClara', w * 0.6, h * 0.18, d * 0.15, 0, h * 0.85, -d * 0.36);
    b.caixa('madeira', w, h * 1.4, 0.08, 0, 0, -d / 2 + 0.04);
  },
  bau: (b, w, d, h) => {
    const corpo = h * 0.65;
    b.caixa('madeira', w, corpo, d);
    b.caixa('madeiraClara', w * 1.02, h - corpo, d * 1.02, 0, corpo);
    for (const sx of [-0.3, 0.3]) b.caixa('metal', 0.05, corpo + 0.01, d + 0.02, sx * w);
    b.caixa('ouro', 0.1, 0.12, 0.03, 0, corpo - 0.14, d / 2 + 0.01);
  },
  barril: (b, w, d, h) => {
    b.cilindro('madeira', w * 0.85, h * 0.5, d * 0.85, 0, 0, 0, 1 / 0.85);
    b.cilindro('madeira', w, h * 0.5, d, 0, h * 0.5, 0, 0.85);
    for (const y of [0.15, 0.5, 0.85])
      b.cilindro(
        'metal',
        w * (y === 0.5 ? 1.02 : 0.92),
        0.04,
        d * (y === 0.5 ? 1.02 : 0.92),
        0,
        h * y - 0.02,
      );
  },
  caixote: (b, w, d, h) => {
    b.caixa('madeiraClara', w, h, d);
    b.caixa('madeira', w * 1.01, 0.06, d * 1.01, 0, h - 0.06);
    b.caixa('madeira', w * 1.01, 0.06, d * 1.01, 0, 0);
  },
  estante: (b, w, d, h) => {
    b.caixa('madeira', w, h, 0.05, 0, 0, -d / 2 + 0.025);
    for (const sx of [-1, 1]) b.caixa('madeira', 0.06, h, d, sx * (w / 2 - 0.03));
    const prateleiras = 4;
    for (let i = 0; i <= prateleiras; i++) {
      const y = (i / prateleiras) * (h - 0.05);
      b.caixa('madeiraClara', w - 0.1, 0.05, d * 0.95, 0, y);
      if (i < prateleiras)
        for (let k = 0; k < 5; k++)
          b.caixa(
            k % 2 ? 'tecido' : 'livros',
            (w - 0.2) / 6,
            (h / prateleiras) * (0.55 + 0.1 * (k % 3)),
            d * 0.7,
            -w / 2 + 0.2 + ((k + 0.5) * (w - 0.3)) / 5,
            y + 0.05,
          );
    }
  },
  armario: (b, w, d, h) => {
    b.caixa('madeira', w, h, d);
    b.caixa('madeiraClara', w * 0.44, h * 0.85, 0.03, -w * 0.24, h * 0.07, d / 2);
    b.caixa('madeiraClara', w * 0.44, h * 0.85, 0.03, w * 0.24, h * 0.07, d / 2);
  },
  altar: (b, w, d, h) => {
    b.caixa('pedraEscura', w * 0.85, h * 0.85, d * 0.8);
    b.caixa('pedra', w, h * 0.15, d, 0, h * 0.85);
    b.caixa('tecido', w * 0.3, 0.02, d * 1.01, 0, h, 0);
  },
  sarcofago: (b, w, d, h) => {
    b.caixa('pedraEscura', w, h * 0.7, d);
    b.caixa('pedra', w * 1.05, h * 0.3, d * 1.03, 0, h * 0.7);
  },
  estatua: (b, w, d, h) => {
    b.caixa('pedraEscura', w, h * 0.15, d);
    b.cilindro('pedra', w * 0.5, h * 0.6, d * 0.4, 0, h * 0.15, 0, 0.7);
    b.esfera('pedra', Math.min(w, d) * 0.18, 0, h * 0.85);
  },
  coluna: (b, w, d, h) => {
    b.cilindro('pedraEscura', w * 1.15, h * 0.08, d * 1.15);
    b.cilindro('pedra', w, h * 0.84, d, 0, h * 0.08);
    b.cilindro('pedraEscura', w * 1.15, h * 0.08, d * 1.15, 0, h * 0.92);
  },
  bloco: (b, w, d, h) => {
    b.caixa('pedra', w, h, d);
  },
  braseiro: (b, w, d, h) => {
    b.cilindro('metal', w, h * 0.25, d, 0, h * 0.6, 0, 1.3);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      b.caixa('metal', 0.05, h * 0.6, 0.05, Math.cos(a) * w * 0.3, 0, Math.sin(a) * d * 0.3);
    }
    b.esfera('fogo', Math.min(w, d) * 0.3, 0, h * 0.9);
  },
  entulho: (b, w, d, h) => {
    // Pedras em posições fixas (sem aleatoriedade: a peça não muda a cada redesenho).
    const pedras = [
      [0, 0, 0.5, 1],
      [-0.25, 0.2, 0.35, 0.7],
      [0.28, -0.15, 0.3, 0.6],
      [0.1, 0.3, 0.25, 0.5],
      [-0.2, -0.28, 0.28, 0.55],
    ] as const;
    for (const [px, pz, s, a] of pedras)
      b.caixa(
        s > 0.3 ? 'pedra' : 'pedraEscura',
        w * s,
        h * a,
        d * s,
        px * w,
        0,
        pz * d,
      ).rotation.y = px * 3;
  },
};

const construtorPadrao: Construtor = (b, w, d, h) => {
  b.caixa('madeira', w, h, d);
};

export class CamadaDePecas {
  readonly grupo = new THREE.Group();
  private readonly materiais = new Map<NomeMaterial, THREE.MeshStandardMaterial>();
  private readonly linhas = {
    selecionada: new THREE.LineBasicMaterial({ color: COR_SELECIONADA, depthTest: false }),
    sobre: new THREE.LineBasicMaterial({ color: COR_SOBRE, depthTest: false }),
  };
  private uniforms: UniformsNevoa | null = null;

  private material(n: NomeMaterial): THREE.MeshStandardMaterial {
    let m = this.materiais.get(n);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color: CORES[n],
        roughness: n === 'metal' || n === 'ouro' ? 0.45 : 0.85,
        metalness: n === 'metal' || n === 'ouro' ? 0.4 : 0,
        emissive: n === 'fogo' ? CORES.fogo : 0x000000,
        emissiveIntensity: n === 'fogo' ? 0.9 : 0,
      });
      if (this.uniforms) aplicarNevoa(m, this.uniforms);
      this.materiais.set(n, m);
    }
    return m;
  }

  /** Liga a máscara de névoa nos materiais das peças. */
  aplicarNevoa(u: UniformsNevoa): void {
    this.uniforms = u;
    for (const m of this.materiais.values()) {
      aplicarNevoa(m, u);
      m.needsUpdate = true;
    }
  }

  /** Remonta todas as peças. */
  montar(
    mapa: Mapa,
    selecionada: string | null,
    sobre: string | null,
    comoJogadores: boolean,
  ): void {
    this.grupo.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineLoop) o.geometry.dispose();
    });
    this.grupo.clear();
    for (const p of mapa.pecas) {
      if (p.andar !== 0) continue;
      this.grupo.add(this.peca(p));
      if (comoJogadores) continue;
      const marca =
        p.id === selecionada ? this.linhas.selecionada : p.id === sobre ? this.linhas.sobre : null;
      if (marca) this.grupo.add(this.contorno(p, marca));
    }
  }

  private peca(p: Peca): THREE.Group {
    const md = medidasDaPeca(p);
    const b = new Montagem((n) => this.material(n), p.id);
    (CONSTRUTORES[p.modelo] ?? construtorPadrao)(b, md.largura, md.profundidade, md.altura);
    const g = b.grupo;
    g.position.set(p.x, 0, p.y);
    // Giro no sentido horário da tela (y do mapa para baixo = +z na cena).
    g.rotation.y = (-p.giro * Math.PI) / 180;
    g.userData = { tipo: 'peca', id: p.id };
    return g;
  }

  private contorno(p: Peca, mat: THREE.LineBasicMaterial): THREE.LineLoop {
    const pontos = contornoDaPeca(p).map(([x, y]) => new THREE.Vector3(x, 0.03, y));
    const l = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pontos), mat);
    l.renderOrder = 6;
    return l;
  }
}
