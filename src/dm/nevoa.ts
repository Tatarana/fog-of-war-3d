/**
 * Névoa do Modo DM: guarda as camadas (canvas) e as transforma em texturas para a cena 3D.
 * As regras de composição ficam no motor (`motor/camadas.ts`); aqui ficam os canvas, a leitura de pontos
 * e a correção quando o grid é realinhado.
 */
import * as THREE from 'three';
import {
  comporCobertura,
  comporEscuridao,
  carimbar,
  enquadrarCamadas,
  escuridaoAtiva,
  iniciarCamadas,
  caixaDescoberta,
  limitesDaImagem,
  quadradoParaPx,
  marcarTrajetoNaMemoria,
  preencherTudo,
  transformarCamada,
  OPCOES_PADRAO,
  type Alinhamento,
  type Amostras,
  type Camada,
  type Enquadramento,
  type Mapa,
  type OpcoesVisao,
  type XY,
} from '../motor';
import type { ImagensJogadores } from '../shared/protocolo';

type NomeCamada = 'nevoa' | 'memoria' | 'visao' | 'cobertura' | 'escuridao';

interface CamadaCanvas extends Camada {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

function novaCamada(e: Enquadramento): CamadaCanvas {
  const canvas = document.createElement('canvas');
  canvas.width = e.largura;
  canvas.height = e.altura;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('O navegador não conseguiu criar a camada de névoa.');
  transformarCamada(ctx, e);
  return { canvas, ctx, imagem: canvas, largura: e.largura, altura: e.altura };
}

/** Área das camadas: a imagem do mapa (ou o mapa todo), com um quadrado de folga em volta. */
function areaDoMapa(mapa: Mapa): Enquadramento {
  const l = mapa.piso
    ? limitesDaImagem(mapa.piso)
    : { x0: 0, y0: 0, x1: mapa.largura, y1: mapa.altura };
  return enquadrarCamadas(
    Math.floor(l.x0) - 1,
    Math.floor(l.y0) - 1,
    Math.ceil(l.x1) + 1,
    Math.ceil(l.y1) + 1,
  );
}

/** Uniforms compartilhados por todos os materiais que mostram a névoa. */
export interface UniformsNevoa {
  uCobertura: { value: THREE.Texture | null };
  uVisao: { value: THREE.Texture | null };
  uEscuridao: { value: THREE.Texture | null };
  /** x0, y0, largura e altura da área das camadas, em quadrados. */
  uArea: { value: THREE.Vector4 };
  /** 0 = visão do mestre; 1 = como os jogadores veem. */
  uModo: { value: number };
  /** 1 se há alguma luz acesa (a escuridão vale); 0 se não. */
  uEscuridaoAtiva: { value: number };
  /** 0 desliga a névoa na tela do mestre. */
  uLigada: { value: number };
  /** 1 quando a cena 3D acende as luzes: elas fazem o degradê, e a escuridão só corta a borda. */
  uLuz3D: { value: number };
}

export class Nevoa {
  opcoes: OpcoesVisao = { ...OPCOES_PADRAO };
  readonly uniforms: UniformsNevoa = {
    uCobertura: { value: null },
    uVisao: { value: null },
    uEscuridao: { value: null },
    uArea: { value: new THREE.Vector4(0, 0, 1, 1) },
    uModo: { value: 0 },
    uEscuridaoAtiva: { value: 0 },
    uLigada: { value: 1 },
    uLuz3D: { value: 0 },
  };

  private area: Enquadramento | null = null;
  private alinhamento: Alinhamento | null = null;
  private camadas: Record<NomeCamada, CamadaCanvas> | null = null;
  private texturas: Partial<Record<'cobertura' | 'visao' | 'escuridao', THREE.CanvasTexture>> = {};
  private leituraCobertura: ImageData | null = null;
  private leituraEscuridao: ImageData | null = null;

  /** Camadas novas para um mapa: tudo coberto, memória vazia. */
  iniciar(mapa: Mapa): void {
    this.area = areaDoMapa(mapa);
    this.alinhamento = mapa.piso?.alinhamento ?? null;
    const e = this.area;
    this.camadas = {
      nevoa: novaCamada(e),
      memoria: novaCamada(e),
      visao: novaCamada(e),
      cobertura: novaCamada(e),
      escuridao: novaCamada(e),
    };
    iniciarCamadas(this.camadas.nevoa, this.camadas.memoria);
    this.criarTexturas();
    this.recompor(mapa);
  }

  private criarTexturas(): void {
    if (!this.camadas || !this.area) return;
    for (const t of Object.values(this.texturas)) t.dispose();
    const textura = (c: CamadaCanvas): THREE.CanvasTexture => {
      const t = new THREE.CanvasTexture(c.canvas);
      t.colorSpace = THREE.NoColorSpace;
      t.minFilter = THREE.LinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      // A linha 0 do canvas é o topo do mapa (menor y), que o shader lê como v = 0.
      t.flipY = false;
      return t;
    };
    this.texturas = {
      cobertura: textura(this.camadas.cobertura),
      visao: textura(this.camadas.visao),
      escuridao: textura(this.camadas.escuridao),
    };
    const e = this.area;
    this.uniforms.uCobertura.value = this.texturas.cobertura ?? null;
    this.uniforms.uVisao.value = this.texturas.visao ?? null;
    this.uniforms.uEscuridao.value = this.texturas.escuridao ?? null;
    this.uniforms.uArea.value.set(e.x0, e.y0, e.largura / e.K, e.altura / e.K);
  }

  /**
   * O grid foi realinhado (ou o realinhamento foi desfeito): as coordenadas em quadrados mudaram. Redesenha
   * a névoa e a memória para continuarem sobre os mesmos pontos da imagem.
   */
  sincronizar(mapa: Mapa): void {
    const novo = mapa.piso?.alinhamento ?? null;
    const antigo = this.alinhamento;
    if (!this.camadas || !this.area || !novo || !antigo) return;
    if (
      novo.pxPorQuadrado === antigo.pxPorQuadrado &&
      novo.origemX === antigo.origemX &&
      novo.origemY === antigo.origemY
    )
      return;
    const ea = this.area;
    const en = areaDoMapa(mapa);
    const s = antigo.pxPorQuadrado / novo.pxPorQuadrado;
    // Pixel (u, v) da camada antiga → quadrado antigo → pixel da imagem → quadrado novo → pixel novo.
    const A = s * (en.K / ea.K);
    const Bx =
      en.K *
      ((antigo.origemX + ea.x0 * antigo.pxPorQuadrado - novo.origemX) / novo.pxPorQuadrado - en.x0);
    const By =
      en.K *
      ((antigo.origemY + ea.y0 * antigo.pxPorQuadrado - novo.origemY) / novo.pxPorQuadrado - en.y0);
    const camadas = this.camadas;
    const refazer = (velha: CamadaCanvas, fundo: string | null): CamadaCanvas => {
      const c = novaCamada(en);
      c.ctx.save();
      c.ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (fundo) {
        c.ctx.fillStyle = fundo;
        c.ctx.fillRect(0, 0, c.largura, c.altura);
        c.ctx.globalCompositeOperation = 'destination-out';
        // A névoa guarda o que está coberto; fora da área antiga, continua coberto.
        c.ctx.setTransform(A, 0, 0, A, Bx, By);
        const inversa = document.createElement('canvas');
        inversa.width = velha.largura;
        inversa.height = velha.altura;
        const ic = inversa.getContext('2d');
        if (ic) {
          ic.fillStyle = '#000';
          ic.fillRect(0, 0, inversa.width, inversa.height);
          ic.globalCompositeOperation = 'destination-out';
          ic.drawImage(velha.canvas, 0, 0);
        }
        c.ctx.drawImage(inversa, 0, 0);
      } else {
        c.ctx.setTransform(A, 0, 0, A, Bx, By);
        c.ctx.drawImage(velha.canvas, 0, 0);
      }
      c.ctx.restore();
      return c;
    };
    this.camadas = {
      nevoa: refazer(camadas.nevoa, '#000'),
      memoria: refazer(camadas.memoria, null),
      visao: novaCamada(en),
      cobertura: novaCamada(en),
      escuridao: novaCamada(en),
    };
    this.area = en;
    this.alinhamento = novo;
    this.criarTexturas();
  }

  /** Recompõe visão, cobertura e escuridão para o mapa atual. */
  recompor(mapa: Mapa): void {
    const c = this.camadas;
    if (!c) return;
    comporCobertura(c.cobertura, c.visao, c.nevoa, c.memoria, mapa, this.opcoes);
    comporEscuridao(c.escuridao, mapa, this.opcoes);
    this.uniforms.uEscuridaoAtiva.value = escuridaoAtiva(mapa) ? 1 : 0;
    for (const t of Object.values(this.texturas)) t.needsUpdate = true;
    this.leituraCobertura = null;
    this.leituraEscuridao = null;
  }

  /** Guarda na memória o caminho de uma miniatura de jogador que foi arrastada. */
  marcarTrajeto(mapa: Mapa, de: XY, para: XY): void {
    if (this.camadas) marcarTrajetoNaMemoria(this.camadas.memoria, mapa, this.opcoes, de, para);
  }

  /** Pincel do mestre. */
  pincel(p: XY, raio: number, revelar: boolean): void {
    if (this.camadas) carimbar(this.camadas.nevoa, p.x, p.y, raio, revelar);
  }

  tudo(revelar: boolean): void {
    if (this.camadas) preencherTudo(this.camadas.nevoa, this.camadas.memoria, revelar);
  }

  /** Névoa e memória em PNG, para salvar. */
  async exportar(): Promise<{ nevoa: Blob | null; memoria: Blob | null }> {
    const c = this.camadas;
    if (!c) return { nevoa: null, memoria: null };
    const png = (camada: CamadaCanvas): Promise<Blob | null> =>
      new Promise((ok) => camada.canvas.toBlob(ok, 'image/png'));
    const [nevoa, memoria] = await Promise.all([png(c.nevoa), png(c.memoria)]);
    return { nevoa, memoria };
  }

  /**
   * Carrega névoa e memória salvas. Chamar logo depois de `iniciar` com o mesmo mapa: a área das camadas
   * depende do alinhamento, então o PNG salvo tem o tamanho certo. Se não tiver, é esticado para caber.
   */
  async carregar(nevoa: Blob | null, memoria: Blob | null): Promise<void> {
    const c = this.camadas;
    if (!c) return;
    const desenhar = async (camada: CamadaCanvas, b: Blob | null): Promise<void> => {
      if (!b) return;
      const img = await createImageBitmap(b);
      camada.ctx.save();
      camada.ctx.setTransform(1, 0, 0, 1, 0, 0);
      camada.ctx.globalCompositeOperation = 'source-over';
      camada.ctx.clearRect(0, 0, camada.largura, camada.altura);
      camada.ctx.drawImage(img, 0, 0, camada.largura, camada.altura);
      camada.ctx.restore();
      img.close();
    };
    await Promise.all([desenhar(c.nevoa, nevoa), desenhar(c.memoria, memoria)]);
  }

  /**
   * Carrega névoa e memória vindas do fog-of-war 2D. Lá as camadas cobrem exatamente a imagem; aqui a área
   * tem um quadrado de folga, então o PNG vai para o retângulo da imagem. Fora dela fica coberto. Chamar
   * logo depois de `iniciar`.
   */
  async carregarDoFow(mapa: Mapa, nevoa: Blob | null, memoria: Blob | null): Promise<void> {
    const c = this.camadas;
    if (!c || !mapa.piso) return;
    const l = limitesDaImagem(mapa.piso);
    const w = l.x1 - l.x0;
    const h = l.y1 - l.y0;
    const desenhar = async (camada: CamadaCanvas, b: Blob | null): Promise<void> => {
      if (!b) return;
      const img = await createImageBitmap(b).catch(() => null);
      if (!img) return;
      // A camada já desenha em quadrados (transformarCamada).
      camada.ctx.save();
      camada.ctx.globalCompositeOperation = 'source-over';
      camada.ctx.clearRect(l.x0, l.y0, w, h);
      camada.ctx.drawImage(img, l.x0, l.y0, w, h);
      camada.ctx.restore();
      img.close();
    };
    await Promise.all([desenhar(c.nevoa, nevoa), desenhar(c.memoria, memoria)]);
  }

  /** Leitura de pontos das camadas compostas, para saber quem está escondido. */
  /**
   * Recortes para a visão player: a caixa da área descoberta, as três máscaras recortadas nela e a imagem do
   * piso recortada, com o que está coberto apagado. Nada fora da caixa sai, nem o tamanho do mapa.
   */
  async recortesParaJogadores(
    mapa: Mapa,
    piso: HTMLCanvasElement | null,
  ): Promise<ImagensJogadores | null> {
    const e = this.area;
    const c = this.camadas;
    if (!e || !c) return null;
    const cob = c.cobertura.ctx.getImageData(0, 0, c.cobertura.largura, c.cobertura.altura);
    const caixa = caixaDescoberta((i) => cob.data[i * 4 + 3] ?? 255, cob.width, cob.height);
    if (!caixa) return null;
    // Um pouco de folga, para a borda suave da área descoberta não ser cortada.
    const folga = 2;
    const u0 = Math.max(0, caixa.u0 - folga);
    const v0 = Math.max(0, caixa.v0 - folga);
    const u1 = Math.min(cob.width, caixa.u1 + folga);
    const v1 = Math.min(cob.height, caixa.v1 + folga);
    const w = u1 - u0;
    const h = v1 - v0;
    const area = {
      x0: e.x0 + u0 / e.K,
      y0: e.y0 + v0 / e.K,
      x1: e.x0 + u1 / e.K,
      y1: e.y0 + v1 / e.K,
    };
    const alfa = (camada: CamadaCanvas): Uint8Array => {
      const d = camada.ctx.getImageData(u0, v0, w, h).data;
      const r = new Uint8Array(w * h);
      for (let i = 0; i < r.length; i++) r[i] = d[i * 4 + 3] ?? 255;
      return r;
    };
    const mascaras = {
      largura: w,
      altura: h,
      cobertura: alfa(c.cobertura),
      visao: alfa(c.visao),
      escuridao: alfa(c.escuridao),
    };

    let blob: Blob | null = null;
    // Mapa em branco (etapa 3a): o piso desenhado cobre o mapa inteiro, a partir do quadrado (0, 0).
    const ref = mapa.piso ?? {
      alinhamento: { pxPorQuadrado: piso ? piso.width / mapa.largura : 1, origemX: 0, origemY: 0 },
      larguraPx: piso?.width ?? 1,
    };
    if (piso) {
      const al = ref.alinhamento;
      // O canvas do piso pode estar reduzido em relação à imagem original.
      const s = piso.width / ref.larguraPx;
      const [px0, py0] = quadradoParaPx(al, area.x0, area.y0);
      const [px1, py1] = quadradoParaPx(al, area.x1, area.y1);
      const pxPorQuadrado = Math.min(64, al.pxPorQuadrado * s);
      const saida = document.createElement('canvas');
      saida.width = Math.max(1, Math.round((area.x1 - area.x0) * pxPorQuadrado));
      saida.height = Math.max(1, Math.round((area.y1 - area.y0) * pxPorQuadrado));
      const ctx = saida.getContext('2d');
      if (ctx) {
        ctx.drawImage(
          piso,
          px0 * s,
          py0 * s,
          (px1 - px0) * s,
          (py1 - py0) * s,
          0,
          0,
          saida.width,
          saida.height,
        );
        // Apaga o que está coberto: a máscara opaca onde está descoberto, em "destination-in".
        const m = document.createElement('canvas');
        m.width = w;
        m.height = h;
        const mc = m.getContext('2d');
        if (mc) {
          const img = mc.createImageData(w, h);
          for (let i = 0; i < w * h; i++)
            img.data[i * 4 + 3] = 255 - (mascaras.cobertura[i] ?? 255);
          mc.putImageData(img, 0, 0);
          ctx.globalCompositeOperation = 'destination-in';
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(m, 0, 0, saida.width, saida.height);
        }
        blob = await new Promise<Blob | null>((ok) => saida.toBlob(ok, 'image/webp', 0.9));
      }
    }
    return { area, piso: blob, mascaras };
  }

  amostras(): Amostras {
    const ler = (nome: 'cobertura' | 'escuridao'): ((x: number, y: number) => number) => {
      return (x, y) => {
        const e = this.area;
        const c = this.camadas?.[nome];
        if (!e || !c) return 255;
        let dados = nome === 'cobertura' ? this.leituraCobertura : this.leituraEscuridao;
        if (!dados) {
          dados = c.ctx.getImageData(0, 0, c.largura, c.altura);
          if (nome === 'cobertura') this.leituraCobertura = dados;
          else this.leituraEscuridao = dados;
        }
        const u = Math.floor((x - e.x0) * e.K);
        const v = Math.floor((y - e.y0) * e.K);
        if (u < 0 || v < 0 || u >= c.largura || v >= c.altura) return 255;
        return dados.data[(v * c.largura + u) * 4 + 3] ?? 255;
      };
    };
    return { cobertura: ler('cobertura'), escuridao: ler('escuridao') };
  }
}

/**
 * Ensina um material do Three.js a escurecer o que está sob a névoa. O material lê as camadas pela posição
 * no mundo (X e Z), então piso, paredes e portas usam a mesma máscara.
 */
export function aplicarNevoa(material: THREE.Material, u: UniformsNevoa): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMundoNevoa;')
      .replace(
        '#include <fog_vertex>',
        '#include <fog_vertex>\nvMundoNevoa = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vMundoNevoa;
uniform sampler2D uCobertura;
uniform sampler2D uVisao;
uniform sampler2D uEscuridao;
uniform vec4 uArea;
uniform float uModo;
uniform float uEscuridaoAtiva;
uniform float uLigada;
uniform float uLuz3D;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
// Cor própria da superfície (sem luz), no espaço de cor da tela.
vec3 albNevoa = linearToOutputTexel(vec4(diffuseColor.rgb, 1.0)).rgb;
// Com as luzes 3D acesas, o mestre nunca fica no escuro: o que a luz não alcança aparece a 60%.
if (uLuz3D > 0.5 && uModo < 0.5) gl_FragColor.rgb = max(gl_FragColor.rgb, albNevoa * 0.6);
if (uLigada > 0.5) {
  vec2 uvNevoa = (vMundoNevoa.xz - uArea.xy) / uArea.zw;
  float dentro = step(0.0, uvNevoa.x) * step(uvNevoa.x, 1.0) * step(0.0, uvNevoa.y) * step(uvNevoa.y, 1.0);
  float cob = mix(1.0, texture2D(uCobertura, uvNevoa).a, dentro);
  float vis = texture2D(uVisao, uvNevoa).a * dentro;
  float esc = texture2D(uEscuridao, uvNevoa).a * uEscuridaoAtiva;
  if (uModo < 0.5) {
    // Mestre: vê tudo; o que os jogadores não veem fica um pouco escurecido e azulado, mas legível (num mapa
    // novo, tudo está coberto e o mestre precisa enxergar a imagem para trabalhar).
    float k = (1.0 - 0.3 * cob) * (1.0 - 0.45 * esc * (1.0 - cob));
    gl_FragColor.rgb = mix(gl_FragColor.rgb * k, vec3(0.06, 0.08, 0.2), 0.12 * cob);
  } else {
    // Jogadores: coberto some; lembrado (fora da visão de agora) fica esmaecido.
    float k = (1.0 - cob) * (1.0 - 0.45 * (1.0 - vis) * (1.0 - esc));
    // Com as luzes 3D, perto da chama manda a luz (com cor e sombra); a camada de escuridão corta o que fica
    // fora do alcance ou atrás de parede e garante um mínimo para o que é lembrado.
    vec3 cor = uLuz3D > 0.5
      ? max(gl_FragColor.rgb * (1.0 - smoothstep(0.3, 0.6, esc)), albNevoa * 0.55 * (1.0 - esc))
      : gl_FragColor.rgb * (1.0 - esc);
    gl_FragColor.rgb = cor * k;
  }
}`,
      );
  };
  material.needsUpdate = true;
}

/** Textura de máscara a partir de um byte de alfa por pixel (usada na visão player). */
export function texturaDeMascara(
  alfa: Uint8Array,
  largura: number,
  altura: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = largura;
  canvas.height = altura;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(largura, altura);
    for (let i = 0; i < largura * altura; i++) img.data[i * 4 + 3] = alfa[i] ?? 255;
    ctx.putImageData(img, 0, 0);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.NoColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.flipY = false;
  return t;
}

/** Uniforms da névoa vazios (tudo coberto até chegar a primeira máscara). */
export function novosUniformsNevoa(): UniformsNevoa {
  return {
    uCobertura: { value: null },
    uVisao: { value: null },
    uEscuridao: { value: null },
    uArea: { value: new THREE.Vector4(0, 0, 1, 1) },
    uModo: { value: 1 },
    uEscuridaoAtiva: { value: 0 },
    uLigada: { value: 1 },
    uLuz3D: { value: 0 },
  };
}
