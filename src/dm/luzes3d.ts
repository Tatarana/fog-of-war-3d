/**
 * Luzes em 3D (etapa 3d): cada tocha de miniatura e cada luz fixa acesa vira uma luz pontual do Three.js, na
 * cor e na altura dela. As primeiras (até o limite de sombras) projetam sombra das paredes, das peças e das
 * miniaturas. As luzes fixas ganham uma chama com brilho; no Modo DM, também uma haste e uma marca para
 * clicar, mesmo apagadas.
 *
 * O que os jogadores enxergam continua decidido pela camada de escuridão do motor; aqui é só a aparência.
 */
import * as THREE from 'three';
import { fontesDaCena, type Luz, type Mapa, type XY } from '../motor';

/** Limite de luzes acesas desenhadas (o resto continua valendo na regra da escuridão). */
export const MAXIMO_DE_LUZES = 16;
/** Limite de luzes com sombra: cada uma ocupa uma textura do shader. */
export const MAXIMO_DE_SOMBRAS = 6;

/** Intensidade de cada luz pontual. O piso recebe luz × cosseno ÷ π (física do Three.js). */
const INTENSIDADE = 5;
const TAMANHO_DA_SOMBRA = 512;

const COR_SELECIONADA = 0xffd34d;
const COR_SOBRE = 0xb9e8ff;
const COR_APAGADA = 0x56525c;

const chama = new THREE.SphereGeometry(0.08, 14, 10);
const alvo = new THREE.SphereGeometry(0.3, 10, 8);
const haste = new THREE.CylinderGeometry(0.03, 0.05, 1, 8).translate(0, 0.5, 0);
const anel = new THREE.RingGeometry(0.28, 0.36, 32).rotateX(-Math.PI / 2).translate(0, 0.02, 0);

/** Brilho em volta da chama: um gradiente radial desenhado uma vez. */
function texturaDoBrilho(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.45)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface OpcoesLuzes {
  selecionada: string | null;
  sobre: string | null;
  comoJogadores: boolean;
  /** Quantas luzes projetam sombra (0 desliga as sombras). */
  sombras: number;
  /** Ponto de interesse (o centro da tela): as luzes mais perto dele ganham a sombra primeiro. */
  perto: XY;
}

export class CamadaDeLuzes {
  /** Luzes pontuais. */
  readonly luzes = new THREE.Group();
  /** Chamas, hastes e marcas (o que o cursor acerta). */
  readonly marcas = new THREE.Group();
  private readonly pontuais: THREE.PointLight[] = [];
  private brilho: THREE.Texture | null = null;
  private readonly matChama = new Map<string, THREE.MeshBasicMaterial>();
  private readonly matBrilho = new Map<string, THREE.SpriteMaterial>();
  private readonly matHaste = new THREE.MeshStandardMaterial({ color: 0x3b3630, roughness: 0.8 });
  private readonly matAlvo = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  private readonly matSelecionada = new THREE.MeshBasicMaterial({
    color: COR_SELECIONADA,
    side: THREE.DoubleSide,
    depthTest: false,
  });
  private readonly matSobre = new THREE.MeshBasicMaterial({
    color: COR_SOBRE,
    side: THREE.DoubleSide,
    depthTest: false,
  });

  /** Quantas luzes acesas estão desenhadas agora. */
  get acesas(): number {
    return this.pontuais.filter((l) => l.visible).length;
  }

  montar(mapa: Mapa, op: OpcoesLuzes): void {
    this.montarPontuais(mapa, op);
    this.montarMarcas(mapa, op);
  }

  /**
   * As luzes pontuais são reaproveitadas: o Three.js recompila os shaders quando muda o número de luzes ou
   * de sombras, então só se criam luzes novas quando faltam, e as que sobram ficam desligadas.
   */
  private montarPontuais(mapa: Mapa, op: OpcoesLuzes): void {
    const fontes = fontesDaCena(mapa, op.perto).slice(0, MAXIMO_DE_LUZES);
    const sombras = Math.max(0, Math.min(MAXIMO_DE_SOMBRAS, Math.round(op.sombras)));
    while (this.pontuais.length < fontes.length) {
      const l = new THREE.PointLight(0xffffff, INTENSIDADE, 8, 0);
      l.shadow.mapSize.set(TAMANHO_DA_SOMBRA, TAMANHO_DA_SOMBRA);
      l.shadow.bias = -0.004;
      l.shadow.camera.near = 0.05;
      this.pontuais.push(l);
      this.luzes.add(l);
    }
    this.pontuais.forEach((l, i) => {
      const f = fontes[i];
      l.visible = !!f;
      // Ligar ou desligar a sombra recompila os shaders: só as luzes em uso mudam.
      const sombra = !!f && i < sombras;
      if (l.castShadow !== sombra) l.castShadow = sombra;
      if (!f) return;
      l.color.set(f.cor);
      l.position.set(f.x, f.altura, f.y);
      l.distance = f.alcance * 1.05;
      l.shadow.camera.far = f.alcance * 1.1;
    });
  }

  private montarMarcas(mapa: Mapa, op: OpcoesLuzes): void {
    this.marcas.clear();
    for (const l of mapa.luzes) {
      if (l.andar !== 0) continue;
      if (op.comoJogadores && !l.acesa) continue;
      this.marcas.add(this.marca(l, op));
    }
  }

  private marca(l: Luz, op: OpcoesLuzes): THREE.Group {
    const g = new THREE.Group();
    const dados = { tipo: 'luz', id: l.id };
    const fogo = new THREE.Mesh(chama, this.materialDaChama(l));
    fogo.position.y = l.altura;
    g.add(fogo);
    if (l.acesa) {
      const s = new THREE.Sprite(this.materialDoBrilho(l.cor));
      s.position.y = l.altura;
      s.scale.setScalar(0.7);
      s.renderOrder = 4;
      g.add(s);
    }
    if (!op.comoJogadores) {
      const h = new THREE.Mesh(haste, this.matHaste);
      h.scale.y = Math.max(0.01, l.altura - 0.06);
      h.userData = { ...dados, semSombra: true };
      const a = new THREE.Mesh(alvo, this.matAlvo);
      a.position.y = l.altura;
      a.userData = { ...dados, semSombra: true };
      g.add(h, a);
      const marca =
        op.selecionada === l.id ? this.matSelecionada : op.sobre === l.id ? this.matSobre : null;
      if (marca) {
        const r = new THREE.Mesh(anel, marca);
        r.renderOrder = 5;
        g.add(r);
      }
    }
    fogo.userData = { ...dados, semSombra: true };
    g.position.set(l.x, 0, l.y);
    g.userData = dados;
    return g;
  }

  private materialDaChama(l: Luz): THREE.MeshBasicMaterial {
    const chave = l.acesa ? l.cor : 'apagada';
    let m = this.matChama.get(chave);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color: l.acesa ? new THREE.Color(l.cor) : COR_APAGADA });
      this.matChama.set(chave, m);
    }
    return m;
  }

  private materialDoBrilho(cor: string): THREE.SpriteMaterial {
    let m = this.matBrilho.get(cor);
    if (!m) {
      this.brilho ??= texturaDoBrilho();
      m = new THREE.SpriteMaterial({
        map: this.brilho,
        color: new THREE.Color(cor),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      });
      this.matBrilho.set(cor, m);
    }
    return m;
  }
}
