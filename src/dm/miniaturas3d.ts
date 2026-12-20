/**
 * Miniaturas em 3D: peões simples, na cor de cada uma. A foto e o modelo próprio entram na etapa 5.
 */
import * as THREE from 'three';
import type { Mapa, Miniatura } from '../motor';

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
    for (const t of mapa.miniaturas) {
      const escondida = op.escondidas.has(t.id);
      if (escondida && op.comoJogadores) continue;
      this.grupo.add(this.peao(t, escondida, op));
    }
  }

  private peao(t: Miniatura, escondida: boolean, op: OpcoesMiniaturas): THREE.Group {
    const g = new THREE.Group();
    const cor = t.aparencia.tipo === 'peao' ? t.aparencia.cor : '#9aa0aa';
    const mat = this.material(cor, escondida);
    for (const geo of [base, corpo, cabeca]) {
      const m = new THREE.Mesh(geo, mat);
      m.userData = { tipo: 'miniatura', id: t.id };
      g.add(m);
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
}
