/**
 * Miniaturas em 3D: peões simples, na cor de cada uma, ou a foto da miniatura real em pé sobre a base, como
 * um display de papelão (etapa 5). A foto fica sempre de frente para a câmera e, na vista de cima, deita.
 */
import * as THREE from 'three';
import type { Mapa, Miniatura } from '../motor';
import type { TexturasDeFotos } from './texturas-de-fotos';

/** Altura da figura da foto, em quadrados, numa miniatura de tamanho 1. */
const ALTURA_DA_FIGURA = 1.35;
/** Largura máxima da figura (uma foto muito larga não passa da base). */
const LARGURA_MAXIMA_DA_FIGURA = 1.1;
const plano = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
const baseDaFoto = new THREE.CylinderGeometry(0.42, 0.46, 0.08, 32).translate(0, 0.04, 0);

const base = new THREE.CylinderGeometry(0.42, 0.46, 0.1, 32).translate(0, 0.05, 0);
const corpo = new THREE.CylinderGeometry(0.16, 0.3, 0.62, 24).translate(0, 0.41, 0);
const cabeca = new THREE.SphereGeometry(0.17, 24, 16).translate(0, 0.86, 0);
const chama = new THREE.SphereGeometry(0.07, 12, 8).translate(0.24, 0.98, 0);
const anel = new THREE.RingGeometry(0.5, 0.6, 40).rotateX(-Math.PI / 2).translate(0, 0.02, 0);

export interface OpcoesMiniaturas {
  selecionada: string | null;
  sobre: string | null;
  /** Criaturas que os jogadores não veem agora. */
  escondidas: ReadonlySet<string>;
  /** Mostrar como os jogadores veem: as escondidas somem. */
  comoJogadores: boolean;
}

export class CamadaDeMiniaturas {
  readonly grupo = new THREE.Group();
  /** Fotos das miniaturas (quem monta a mesa diz de onde vêm). */
  fotos: TexturasDeFotos | null = null;
  private readonly figuras: THREE.Object3D[] = [];
  private readonly matBase = new THREE.MeshStandardMaterial({ color: 0x2b2a30, roughness: 0.7 });
  private readonly matFotos = new Map<string, THREE.MeshStandardMaterial>();
  private readonly materiais = new Map<string, THREE.MeshStandardMaterial>();
  private readonly fantasmas = new Map<string, THREE.MeshStandardMaterial>();
  private readonly matChama = new THREE.MeshBasicMaterial({ color: 0xffb340 });
  private readonly matSelecao = new THREE.MeshBasicMaterial({
    color: 0xffd34d,
    side: THREE.DoubleSide,
    depthTest: false,
  });
  private readonly matSobre = new THREE.MeshBasicMaterial({
    color: 0xb9e8ff,
    side: THREE.DoubleSide,
    depthTest: false,
  });

  private material(cor: string, fantasma: boolean): THREE.MeshStandardMaterial {
    const mapa = fantasma ? this.fantasmas : this.materiais;
    let m = mapa.get(cor);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(cor),
        // Um pouco de brilho próprio: no escuro das tochas, o peão continua reconhecível.
        emissive: new THREE.Color(cor),
        emissiveIntensity: 0.15,
        roughness: 0.55,
        transparent: fantasma,
        opacity: fantasma ? 0.35 : 1,
        depthWrite: !fantasma,
      });
      mapa.set(cor, m);
    }
    return m;
  }

  montar(mapa: Mapa, op: OpcoesMiniaturas): void {
    this.grupo.clear();
    this.figuras.length = 0;
    for (const t of mapa.miniaturas) {
      const escondida = op.escondidas.has(t.id);
      if (escondida && op.comoJogadores) continue;
      this.grupo.add(this.peao(t, escondida, op));
    }
  }

  private peao(t: Miniatura, escondida: boolean, op: OpcoesMiniaturas): THREE.Group {
    const g = new THREE.Group();
    const foto = t.aparencia.tipo === 'foto' ? this.fotos?.obter(t.aparencia.chave) : null;
    if (foto) this.figura(g, t, foto.textura, foto.aspecto, escondida);
    else {
      const cor = t.aparencia.tipo === 'peao' ? t.aparencia.cor : '#9aa0aa';
      const mat = this.material(cor, escondida);
      for (const geo of [base, corpo, cabeca]) {
        const m = new THREE.Mesh(geo, mat);
        m.userData = { tipo: 'miniatura', id: t.id };
        g.add(m);
      }
    }
    if (t.tocha) g.add(new THREE.Mesh(chama, this.matChama));
    const marca =
      op.selecionada === t.id ? this.matSelecao : op.sobre === t.id ? this.matSobre : null;
    if (marca && !op.comoJogadores) {
      const a = new THREE.Mesh(anel, marca);
      a.renderOrder = 5;
      g.add(a);
    }
    const escala = Math.max(0.5, t.tamanho);
    g.scale.setScalar(escala);
    g.position.set(t.x, 0, t.y);
    g.userData = { tipo: 'miniatura', id: t.id };
    return g;
  }

  /** A foto em pé sobre uma base escura; o pivô fica no pé da figura, para girar e deitar. */
  private figura(
    g: THREE.Group,
    t: Miniatura,
    textura: THREE.Texture,
    aspecto: number,
    escondida: boolean,
  ): void {
    const dados = { tipo: 'miniatura', id: t.id };
    const b = new THREE.Mesh(baseDaFoto, this.matBase);
    b.userData = dados;
    g.add(b);
    const chave = `${textura.uuid}|${escondida ? 'f' : 'n'}`;
    let mat = this.matFotos.get(chave);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        map: textura,
        // Brilho próprio: a foto precisa ser reconhecível mesmo de costas para a tocha.
        emissiveMap: textura,
        emissive: 0xffffff,
        emissiveIntensity: 0.45,
        roughness: 0.85,
        side: THREE.DoubleSide,
        alphaTest: 0.5,
        transparent: escondida,
        opacity: escondida ? 0.35 : 1,
        depthWrite: !escondida,
      });
      this.matFotos.set(chave, mat);
    }
    let h = ALTURA_DA_FIGURA;
    let w = h * aspecto;
    if (w > LARGURA_MAXIMA_DA_FIGURA) {
      h *= LARGURA_MAXIMA_DA_FIGURA / w;
      w = LARGURA_MAXIMA_DA_FIGURA;
    }
    const p = new THREE.Mesh(plano, mat);
    p.scale.set(w, h, 1);
    p.userData = dados;
    const pivo = new THREE.Group();
    pivo.position.y = 0.08;
    pivo.rotation.order = 'YXZ';
    pivo.add(p);
    g.add(pivo);
    this.figuras.push(pivo);
  }

  /**
   * Vira as fotos para a câmera: `azimute` é o giro da câmera; `deitar` vai de 0 (em pé, na isométrica) a 1
   * (deitada no chão, na vista de cima, onde uma figura em pé seria só um risco).
   */
  virarParaCamera(azimute: number, deitar: number): void {
    for (const f of this.figuras) {
      f.rotation.y = azimute;
      f.rotation.x = -deitar * (Math.PI / 2) * 0.97;
    }
  }
}
