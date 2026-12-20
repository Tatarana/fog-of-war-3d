/**
 * Visão player (parte 1d): a janela da TV. Só conhece o que o mestre mandou, já filtrado no PC dele
 * (docs/arquitetura.md §4). Não lê o mapa, o armazenamento nem nada do Modo DM.
 *
 * A mesma página vai servir ao notebook de jogador na etapa 4, com as mensagens chegando pela rede.
 */
import { VERSAO_FORMATO, type Mapa, type Porta } from '../motor/tipos';
import { Mesa3D } from '../dm/mesa3d';
import { novosUniformsNevoa, texturaDeMascara } from '../dm/nevoa';
import {
  CANAL_LOCAL,
  VERSAO_PROTOCOLO,
  type AreaDescoberta,
  type CenaJogadores,
  type MensagemDaTela,
  type MensagemDoMestre,
} from '../shared/protocolo';

const $ = (id: string): HTMLElement => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Elemento #${id} não encontrado.`);
  return el;
};

const mesa = new Mesa3D($('mesa'));
const uniforms = novosUniformsNevoa();
mesa.usarNevoa(uniforms);
mesa.definirComoJogadores(true);
mesa.definirGridVisivel(false);

let cena: CenaJogadores | null = null;
let piso: { area: AreaDescoberta; canvas: HTMLCanvasElement } | null = null;

/** Monta, a partir do que chegou, um mapa só com o que os jogadores podem ver. */
function mapaDaTela(c: CenaJogadores): Mapa {
  const pq = piso ? piso.canvas.width / Math.max(1e-6, piso.area.x1 - piso.area.x0) : 1;
  return {
    formato: VERSAO_FORMATO,
    id: 'tela',
    nome: '',
    largura: 0,
    altura: 0,
    tema: c.tema ?? 'masmorra',
    piso: piso
      ? {
          chave: 'tela',
          larguraPx: piso.canvas.width,
          alturaPx: piso.canvas.height,
          alinhamento: {
            pxPorQuadrado: pq,
            origemX: -piso.area.x0 * pq,
            origemY: -piso.area.y0 * pq,
          },
        }
      : null,
    paredes: c.paredes.map((p) => ({ ...p, material: 'pedra', andar: 0 })),
    portas: c.portas.map((p): Porta => ({ ...p, trancada: false, secreta: false, andar: 0 })),
    pecas: (c.pecas ?? []).map((p) => ({ ...p, bloqueiaVisao: false, andar: 0 })),
    luzes: c.luzes.map((l) => ({ ...l, acesa: true, andar: 0 })),
    miniaturas: c.miniaturas.map((t) => ({
      id: t.id,
      nome: t.nome ?? '',
      lado: t.lado,
      tamanho: t.tamanho,
      x: t.x,
      y: t.y,
      tocha: t.tocha,
      infravisao: 0,
      sangueFrio: false,
      sempreVisivel: true,
      aparencia: { tipo: 'peao', cor: t.cor },
      andar: 0,
    })),
    notas: [],
  };
}

function mostrarEspera(v: boolean): void {
  $('espera').hidden = !v;
}

function redesenhar(novaImagem: boolean): void {
  if (!cena) return;
  const m = mapaDaTela(cena);
  if (novaImagem) mesa.definirMapa(m, piso?.canvas ?? null);
  else mesa.atualizarMapa(m);
  mostrarEspera(false);
}

async function receberImagens(
  imagens: Extract<MensagemDoMestre, { tipo: 'imagens' }>['imagens'],
): Promise<void> {
  if (!imagens) {
    // Nada descoberto ainda: tudo preto.
    piso = null;
    uniforms.uCobertura.value = null;
    redesenhar(true);
    return;
  }
  const { area, mascaras } = imagens;
  for (const t of [uniforms.uCobertura.value, uniforms.uVisao.value, uniforms.uEscuridao.value])
    t?.dispose();
  uniforms.uCobertura.value = texturaDeMascara(
    mascaras.cobertura,
    mascaras.largura,
    mascaras.altura,
  );
  uniforms.uVisao.value = texturaDeMascara(mascaras.visao, mascaras.largura, mascaras.altura);
  uniforms.uEscuridao.value = texturaDeMascara(
    mascaras.escuridao,
    mascaras.largura,
    mascaras.altura,
  );
  uniforms.uArea.value.set(area.x0, area.y0, area.x1 - area.x0, area.y1 - area.y0);

  let canvas: HTMLCanvasElement | null = null;
  if (imagens.piso) {
    const bitmap = await createImageBitmap(imagens.piso);
    canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
    bitmap.close();
  }
  piso = canvas ? { area, canvas } : null;
  redesenhar(true);
}

const canal = new BroadcastChannel(CANAL_LOCAL);
canal.onmessage = (e: MessageEvent<MensagemDoMestre>) => {
  const m = e.data;
  if (!m || m.versao !== VERSAO_PROTOCOLO) return;
  if (m.tipo === 'cena') {
    cena = m.cena;
    uniforms.uEscuridaoAtiva.value = m.cena.escuridaoAtiva ? 1 : 0;
    if (m.cena.sombras !== undefined) mesa.definirSombras(m.cena.sombras);
    mesa.definirModoCorte(m.cena.corte);
    redesenhar(false);
  } else if (m.tipo === 'imagens') {
    void receberImagens(m.imagens);
  } else if (m.tipo === 'camera') {
    mesa.definirCamera(m.camera, m.animar);
  } else if (m.tipo === 'fim') {
    cena = null;
    piso = null;
    mesa.atualizarMapa(
      mapaDaTela({
        paredes: [],
        portas: [],
        miniaturas: [],
        luzes: [],
        escuridaoAtiva: false,
        corte: 'rebaixadas',
      }),
    );
    mostrarEspera(true);
  }
};
const avisar = (m: MensagemDaTela): void => canal.postMessage(m);
avisar({ tipo: 'ola', versao: VERSAO_PROTOCOLO });
window.addEventListener('pagehide', () => avisar({ tipo: 'tchau', versao: VERSAO_PROTOCOLO }));

// Tela cheia precisa de um clique na própria janela (regra do navegador).
const botaoTelaCheia = $('tela-cheia');
botaoTelaCheia.addEventListener('click', () => {
  void document.documentElement.requestFullscreen?.().catch(() => undefined);
});
document.addEventListener('fullscreenchange', () => {
  botaoTelaCheia.hidden = !!document.fullscreenElement;
});
