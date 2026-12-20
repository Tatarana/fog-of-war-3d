/**
 * Texturas das fotos das miniaturas (etapa 5), pelo hash da foto. Servem ao Modo DM e à visão player: cada
 * um diz de onde vem a foto (`fonte`). Enquanto a foto carrega, a miniatura aparece como peão.
 */
import * as THREE from 'three';

export interface FotoPronta {
  textura: THREE.Texture;
  /** Largura ÷ altura da foto. */
  aspecto: number;
}

export class TexturasDeFotos {
  private readonly prontas = new Map<string, FotoPronta>();
  private readonly pedidas = new Set<string>();

  /** De onde vêm as fotos (a nuvem, no Modo DM; o que o mestre mandou, na TV). */
  fonte: ((hash: string) => Promise<Blob | null>) | null = null;
  /** Uma foto acabou de carregar: a cena precisa ser remontada. */
  aoCarregar: (() => void) | null = null;

  /** A foto, se já estiver pronta; se não, pede e devolve `null`. */
  obter(hash: string): FotoPronta | null {
    const p = this.prontas.get(hash);
    if (p) return p;
    if (!this.pedidas.has(hash) && this.fonte) {
      this.pedidas.add(hash);
      void this.carregar(hash);
    }
    return null;
  }

  /** Usa uma foto que já está à mão (acabou de ser recortada, ou chegou do mestre). */
  async guardar(hash: string, blob: Blob): Promise<void> {
    if (this.prontas.has(hash)) return;
    const bmp = await createImageBitmap(blob, { imageOrientation: 'flipY' });
    const t = new THREE.Texture(bmp);
    // O bitmap já vem de cabeça para baixo (flipY acima): o Three.js não vira um ImageBitmap.
    t.flipY = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.needsUpdate = true;
    this.prontas.set(hash, { textura: t, aspecto: bmp.width / Math.max(1, bmp.height) });
    this.pedidas.add(hash);
    this.aoCarregar?.();
  }

  private async carregar(hash: string): Promise<void> {
    try {
      const blob = await this.fonte?.(hash);
      if (blob) await this.guardar(hash, blob);
      else this.tentarDepois(hash);
    } catch (e) {
      console.error('Foto da miniatura:', e);
      this.tentarDepois(hash);
    }
  }

  /** Sem a foto agora (rede, ou ainda não chegou): tenta de novo daqui a pouco, não a cada quadro. */
  private tentarDepois(hash: string): void {
    setTimeout(() => this.pedidas.delete(hash), 10_000);
  }
}
