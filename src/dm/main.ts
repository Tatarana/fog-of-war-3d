/**
 * Modo DM. Parte 1a: abrir uma imagem, alinhar o grid e ver o mapa na vista isométrica, com zoom, arraste e
 * giro. Parte 1b: traçar paredes e portas. Parte 1c: miniaturas e névoa (docs/arquitetura.md §7). O mapa
 * ainda fica só na memória; salvar na nuvem é a parte 1e.
 */
import {
  Historico,
  PX_POR_QUADRADO_MINIMO,
  alinhamentoInicial,
  alinhamentoPorCantos,
  criarMapa,
  escondidaDosJogadores,
  LADO_MAXIMO_EM_BRANCO,
  TEMAS,
  alinhamentoDoFow,
  converterDoFow,
  contarPiso,
  levantarParedes,
  pintarDisco,
  redimensionarEmBranco,
  montarMasmorraDeExemplo,
  novoId,
  quadradoParaPx,
  realinhar,
  tamanhoDoProjeto,
  type Alinhamento,
  type Comentario,
  type ImagemPiso,
  type Mapa,
  type XY,
} from '../motor';
import type { ModoCorte } from './corte';
import { Editor, type Ferramenta } from './editor';
import { desenharMapaDeExemplo } from './exemplo';
import { detectarGridNoCanvas, refinarGridNoCanvas } from './leitura';
import { PainelDeLeitura } from './painel-leitura';
import { desenharPisoDoTema } from './temas';
import { desenharPreviaDoGrid, gerarArquivosDoProjeto, pisoDoMestre } from './projeto-ia';
import { carregarImagem, tamanhoQueCabe } from './imagem';
import { SalaAoVivo } from './ao-vivo';
import { Mesa3D, SOMBRAS_PADRAO } from './mesa3d';
import { escolherFotoDaMiniatura } from './painel-foto';
import { carregarFoto, codificarFoto, mascaraDaFigura, recortar } from './recorte-foto';
import { PainelNotebooks } from './painel-notebooks';
import { Nevoa } from './nevoa';
import { chaveDoRegistro, lerRegistro } from './armazenamento';
import { TelaInicial } from './inicio';
import { ErroNuvem, nuvem } from './nuvem';
import { Salvamento, type EstadoSalvamento } from './salvamento';
import { Transmissao } from './transmissao';
import type { CameraJogadores } from '../shared/protocolo';
import { ArquivoNevoaInvalido, lerArquivoNevoa } from '../shared/arquivo-nevoa';
import { apagarPendente, lerPendente, receberDoFow } from './importar-fow';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Elemento #${id} não encontrado.`);
  return el as T;
};

const mesa = new Mesa3D($('mesa'));
const painel = $('painel');

/** Em telas largas, o painel fica sobre o mapa à direita; o enquadramento desconta esse espaço. */
function atualizarMargem(): void {
  mesa.margemDireita = painel.hidden || window.innerWidth <= 720 ? 0 : painel.offsetWidth + 24;
}
new ResizeObserver(atualizarMargem).observe(painel);
const historico = new Historico<Mapa>();
const nevoa = new Nevoa();
mesa.usarNevoa(nevoa.uniforms);

/** Miniaturas destacadas e criaturas que os jogadores não veem agora. */
let miniSelecionada: string | null = null;
let miniSobre: string | null = null;
let escondidas = new Set<string>();

function atualizarMiniaturas(m: Mapa | null = mapa): void {
  if (!m) return;
  const a = nevoa.amostras();
  escondidas = new Set(m.miniaturas.filter((t) => escondidaDosJogadores(m, t, a)).map((t) => t.id));
  mesa.definirMiniaturas({ selecionada: miniSelecionada, sobre: miniSobre, escondidas });
}

/** Assinatura do piso desenhado de um mapa em branco: muda quando é preciso redesenhar a imagem do piso. */
let assinaturaDoPiso = '';
const assinar = (m: Mapa): string =>
  `${m.tema}|${m.largura}x${m.altura}|${m.pisoDesenhado ?? ''}|${JSON.stringify(m.pocos ?? {})}|${m.projeto ? `${JSON.stringify(m.comentarios ?? [])}|${referenciaVisivel()}` : ''}`;

/** Mostra um estado do mapa: recompõe a névoa e remonta a cena. */
function mostrarMapa(m: Mapa): void {
  // Mapa em branco: piso, tema ou tamanho mudaram, então a imagem do piso é redesenhada.
  if (!m.piso && assinar(m) !== assinaturaDoPiso) {
    const mudouTamanho = !assinaturaDoPiso.includes(`|${m.largura}x${m.altura}|`);
    assinaturaDoPiso = assinar(m);
    imagem = desenharPisoDoTema(m);
    if (mudouTamanho) nevoa.iniciar(m);
    mesa.definirMapa(m, pisoNaMesa(m));
  }
  nevoa.sincronizar(m);
  nevoa.recompor(m);
  mesa.atualizarMapa(m);
  atualizarMiniaturas(m);
  transmitir();
}

/** O pincel de névoa pode carimbar várias vezes por movimento; a recomposição sai uma vez por quadro. */
let recomposicaoAgendada = 0;
function agendarRecomposicao(): void {
  if (recomposicaoAgendada) return;
  recomposicaoAgendada = requestAnimationFrame(() => {
    recomposicaoAgendada = 0;
    if (!mapa) return;
    nevoa.recompor(mapa);
    atualizarMiniaturas();
    mesa.pedirDesenho();
    transmitir();
  });
}

// ---------- Tela dos jogadores (TV) ----------

const transmissao = new Transmissao({
  mapa: () => mapa,
  nevoa,
  piso: () => imagem,
  escondida: (t) => escondidas.has(t.id),
  corte: () => $<HTMLSelectElement>('corte').value as ModoCorte,
  sombras: () => mesa.sombras,
  foto: (hash) => fotoDaCampanha(hash),
  camera: cameraDaTv,
});

// Notebooks de jogador (etapa 4): as mesmas mensagens da TV, pela sala ao vivo da campanha.
const sala = new SalaAoVivo();
transmissao.rede = sala;
sala.aoPedirTudo = () => {
  if (mapa) transmissao.enviarTudo();
};
const notebooks = new PainelNotebooks({ sala, campanha: () => campanhaAtual(), status });
sala.aoMudar = () => notebooks.desenhar();

/** Enquadramento guardado pelo botão "Enviar meu enquadramento" (modo "fixa"). */
let enquadramentoFixo: CameraJogadores | null = null;

function modoCameraTv(): string {
  return $<HTMLSelectElement>('camera-tv').value;
}

function cameraDaTv(): CameraJogadores | null {
  if (!mapa) return null;
  const minha = mesa.estadoCamera;
  const modo = modoCameraTv();
  if (modo === 'fixa') return enquadramentoFixo ?? minha;
  if (modo === 'grupo') {
    const js = mapa.miniaturas.filter((t) => t.lado === 'jogador');
    if (!js.length) return minha;
    const x = js.reduce((s, t) => s + t.x, 0) / js.length;
    const y = js.reduce((s, t) => s + t.y, 0) / js.length;
    return { ...minha, alvoX: x, alvoZ: y };
  }
  return minha;
}

/** A cena e os recortes vão para a TV; no modo "segue o grupo", a câmera também. */
function transmitir(): void {
  if (!mapa) return;
  transmissao.atualizar();
  if (modoCameraTv() === 'grupo') transmissao.enviarCamera(true);
}

transmissao.aoMudarTelas = (n) => {
  $('estado-tv').textContent = n
    ? `TV aberta. Arraste a janela para a TV e clique nela para pôr em tela cheia.`
    : 'Nenhuma tela aberta.';
};

$('abrir-tv').addEventListener('click', () => {
  const janela = window.open(
    '/jogador.html',
    'fog-of-war-3d-tv',
    'popup=yes,width=1280,height=720',
  );
  if (!janela)
    status('O navegador bloqueou a janela da TV. Permita janelas pop-up para este site.');
});
$('camera-tv').addEventListener('change', () => transmissao.enviarCamera(true));
$('enviar-enquadramento').addEventListener('click', () => {
  enquadramentoFixo = mesa.estadoCamera;
  $<HTMLSelectElement>('camera-tv').value = 'fixa';
  transmissao.enviarCamera(true);
  status('Enquadramento enviado à TV. A câmera da TV ficou fixa.');
});

/** No modo "espelha a sua", a câmera da TV acompanha a do mestre, no máximo uma vez por quadro. */
let cameraAgendada = 0;
function espelharCamera(): void {
  if (cameraAgendada || modoCameraTv() !== 'espelhar') return;
  cameraAgendada = requestAnimationFrame(() => {
    cameraAgendada = 0;
    transmissao.enviarCamera(false);
  });
}

/** Toda alteração do mapa passa por aqui: histórico, cena, TV e salvamento. */
function alterarMapa(novo: Mapa, mensagem: string, antes?: Mapa): void {
  historico.registrar(antes ?? mapa ?? novo);
  mapa = novo;
  mostrarMapa(mapa);
  salvamento.agendar();
  atualizarInterface();
  status(mensagem);
}

const editor = new Editor(
  {
    mesa,
    obterMapa: () => mapa,
    alterar: alterarMapa,
    previsualizar(provisorio) {
      mostrarMapa(provisorio);
    },
    status,
    aoMudarFerramenta: () => atualizarInterface(),
    destacarMiniaturas(selecionada, sobre) {
      miniSelecionada = selecionada;
      miniSobre = sobre;
      mesa.definirMiniaturas({ selecionada, sobre, escondidas });
    },
    aoMoverMiniatura(m, de, para) {
      nevoa.marcarTrajeto(m, de, para);
      salvamento.agendar();
      agendarRecomposicao();
    },
    pintarNevoa(p, raio, revelar) {
      nevoa.pincel(p, raio, revelar);
      salvamento.agendar();
      agendarRecomposicao();
    },
    nevoaTudo(revelar) {
      nevoa.tudo(revelar);
      salvamento.agendar();
      agendarRecomposicao();
      status(revelar ? 'Mapa inteiro revelado.' : 'Mapa inteiro coberto.');
    },
    escolherFoto: () => escolherFoto(),
    urlDaFoto: (hash) => fotosBaixadas.get(hash)?.url ?? null,
  },
  $('painel-edicao'),
);

// ---------- Fotos das miniaturas (etapa 5) ----------

/** Fotos já à mão nesta sessão, pelo hash: o arquivo e um endereço para mostrar no painel. */
const fotosBaixadas = new Map<string, { blob: Blob; url: string }>();

function guardarFotoLocal(hash: string, blob: Blob): void {
  if (!fotosBaixadas.has(hash)) fotosBaixadas.set(hash, { blob, url: URL.createObjectURL(blob) });
}

/** A foto pelo hash: da memória ou da campanha na nuvem. */
async function fotoDaCampanha(hash: string): Promise<Blob | null> {
  const f = fotosBaixadas.get(hash);
  if (f) return f.blob;
  const c = campanhaAtual();
  if (!c) return null;
  const blob = await nuvem.baixarFoto(c, hash);
  if (blob) guardarFotoLocal(hash, blob);
  return blob;
}
mesa.fotos.fonte = fotoDaCampanha;

/** A foto de um token do fog-of-war 2D (data URL), como foto de miniatura guardada na campanha. */
async function fotoDoToken(c: string, dataUrl: string | null): Promise<string | null> {
  const m = dataUrl
    ? /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
    : null;
  if (!m) return null;
  try {
    const bytes = Uint8Array.from(atob(m[2]!), (ch) => ch.charCodeAt(0));
    const { dados } = await carregarFoto(new Blob([bytes], { type: m[1] ?? 'image/png' }));
    // O token já vem pronto: sem tirar fundo (o que for transparente continua transparente).
    const recorte = recortar(dados, mascaraDaFigura(dados, 0));
    if (!recorte) return null;
    const foto = await codificarFoto(recorte);
    const hash = await nuvem.enviarFoto(c, foto);
    guardarFotoLocal(hash, foto);
    return hash;
  } catch {
    return null;
  }
}

/** Escolhe, recorta e guarda na campanha a foto de uma miniatura. */
async function escolherFoto(arquivo?: Blob): Promise<string | null> {
  const c = campanhaAtual();
  if (!c) {
    status('Abra um mapa de uma campanha para usar fotos.');
    return null;
  }
  const foto = await escolherFotoDaMiniatura(arquivo);
  if (!foto) return null;
  status('Guardando a foto…');
  try {
    const hash = await nuvem.enviarFoto(c, foto);
    guardarFotoLocal(hash, foto);
    await mesa.fotos.guardar(hash, foto);
    return hash;
  } catch (e) {
    status(`Não deu para guardar a foto. ${e instanceof Error ? e.message : ''}`);
    return null;
  }
}

let mapa: Mapa | null = null;
let imagem: HTMLCanvasElement | null = null;
/** Arquivo original da imagem do mapa, para salvar na nuvem. */
let imagemOriginal: Blob | null = null;

/** Alinhamento em andamento: `null` = desligado; `[]` = esperando o 1º canto; `[a]` = esperando o 2º. */
let cantos: XY[] | null = null;

const formatar = (n: number, casas = 1): string =>
  n.toLocaleString('pt-BR', { maximumFractionDigits: casas });

function status(texto: string): void {
  $('status').textContent = texto;
}

const leitura = new PainelDeLeitura({
  mesa,
  mapa: () => mapa,
  imagem: () => imagem,
  status,
  alterar: (novo, mensagem) => alterarMapa(novo, mensagem),
  mudou: () => atualizarInterface(),
});

// ---------- Abrir mapa ----------

/** Mostra um mapa na mesa: camadas de névoa (salvas ou novas), cena 3D, TV e salvamento. */
async function exibirMapa(
  m: Mapa,
  canvas: HTMLCanvasElement | null,
  original: Blob | null,
  camadas: { nevoa: Blob | null; memoria: Blob | null } | null,
): Promise<void> {
  // Antes de trocar de mapa, o atual termina de salvar: nada do que foi feito nele pode se perder.
  if (mapa) await salvamento.salvar().catch(() => undefined);
  salvamento.parar();
  // Cada mapa abre na visão do mestre.
  if (comoJogadores.checked) {
    comoJogadores.checked = false;
    comoJogadores.dispatchEvent(new Event('change'));
  }
  mapa = m;
  imagem = m.piso ? canvas : desenharPisoDoTema(m);
  assinaturaDoPiso = m.piso ? '' : assinar(m);
  imagemOriginal = original;
  // A imagem original de outro projeto não pode aparecer por baixo deste mapa.
  if (referenciaDe !== original) {
    referencia?.close();
    referencia = null;
    referenciaDe = null;
  }
  comentando = false;
  document.body.classList.remove('comentando');
  nevoa.iniciar(m);
  if (camadas) await nevoa.carregar(camadas.nevoa, camadas.memoria);
  nevoa.recompor(m);
  historico.limpar();
  cancelarAlinhamento();
  leitura.reiniciar();
  editor.cancelar();
  editor.limparSelecao();
  pincelDePiso = null;
  document.body.classList.add('com-mapa');
  document.body.classList.toggle('mapa-em-branco', !m.piso);
  painel.hidden = false;
  atualizarMargem();
  mesa.definirMapa(m, pisoNaMesa(m));
  atualizarMiniaturas(m);
  mesa.definirVista('isometrica');
  mesa.enquadrar(false);
  atualizarInterface();
  sala.usarCampanha(campanhaAtual());
  void notebooks.atualizarLista();
  transmitir();
  transmissao.enviarCamera(false);
}

/** Campanha escolhida na tela inicial; mapas novos vão para ela. */
function campanhaAtual(): string | null {
  return inicio.campanha?.id ?? null;
}

async function abrirMapa(
  nome: string,
  canvas: HTMLCanvasElement,
  larguraPx: number,
  alturaPx: number,
  original: Blob,
  montar?: (m: Mapa) => Mapa,
): Promise<void> {
  const c = campanhaAtual();
  if (!c) {
    status('Escolha uma campanha antes de abrir um mapa.');
    return;
  }
  const vazio = criarMapa(nome, {
    chave: novoId(),
    larguraPx,
    alturaPx,
    alinhamento: alinhamentoInicial(larguraPx),
  });
  const m = montar ? montar(vazio) : vazio;
  await exibirMapa(m, canvas, original, null);
  salvamento.iniciar(c, m.id, 0, true);
  if (montar) {
    status(`“${nome}” aberto, com paredes, portas e miniaturas prontas.`);
    return;
  }
  // Mapa novo: o primeiro passo é alinhar o grid, que a leitura tenta achar sozinha.
  $<HTMLDetailsElement>('painel-grid').open = true;
  if (!detectarGridAutomatico(`“${nome}” aberto.`)) {
    status(`“${nome}” aberto. Não achei o grid na imagem: alinhe com Alinhar grid.`);
    return;
  }
  // Com o grid achado, a leitura já sugere paredes e portas; o mestre revisa e aceita.
  if (leitura.lerAutomaticamente()) {
    $<HTMLDetailsElement>('painel-grid').open = false;
    $<HTMLDetailsElement>('painel-leitura').open = true;
    $('painel-leitura').scrollIntoView({ block: 'nearest' });
    status(
      `“${nome}” aberto, com grid, paredes e portas sugeridos. Confira as sugestões (amarelo e azul), descarte o que estiver errado com um clique e clique em Aceitar as sugestões.`,
    );
  }
}

async function abrirArquivo(arquivo: File): Promise<void> {
  if (!campanhaAtual()) {
    status('Entre e escolha uma campanha antes de abrir um mapa.');
    return;
  }
  status('Abrindo a imagem…');
  try {
    const img = await carregarImagem(arquivo, mesa.ladoMaximoDeTextura);
    await abrirMapa(
      arquivo.name.replace(/\.[^.]+$/, ''),
      img.canvas,
      img.larguraPx,
      img.alturaPx,
      arquivo,
    );
    if (img.canvas.width < img.larguraPx)
      status(
        `Imagem grande: exibida com ${img.canvas.width} px de largura, o máximo desta placa de vídeo. O alinhamento usa o tamanho original.`,
      );
  } catch (e) {
    status(e instanceof Error ? e.message : 'Não foi possível abrir a imagem.');
  }
}

async function abrirExemplo(): Promise<void> {
  const original = desenharMapaDeExemplo();
  const blob = await new Promise<Blob | null>((ok) => original.toBlob(ok, 'image/png'));
  if (!blob) return;
  const t = tamanhoQueCabe(original.width, original.height, mesa.ladoMaximoDeTextura);
  let canvas = original;
  if (t.largura < original.width) {
    canvas = document.createElement('canvas');
    canvas.width = t.largura;
    canvas.height = t.altura;
    canvas.getContext('2d')?.drawImage(original, 0, 0, t.largura, t.altura);
  }
  // Nome com data e hora, para vários exemplos não ficarem iguais na lista.
  const quando = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  await abrirMapa(
    `Masmorra de exemplo ${quando}`,
    canvas,
    original.width,
    original.height,
    blob,
    montarMasmorraDeExemplo,
  );
}

/** Mapa do zero (etapa 3a): sem imagem; o mestre pinta o piso e levanta as paredes. */
async function abrirEmBranco(): Promise<void> {
  const c = campanhaAtual();
  if (!c) {
    status('Escolha uma campanha antes de criar um mapa.');
    return;
  }
  const quando = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const m: Mapa = {
    ...criarMapa(`Mapa em branco ${quando}`),
    largura: 30,
    altura: 20,
    pisoDesenhado: '',
  };
  await exibirMapa(m, null, null, null);
  mesa.definirVista('cima');
  mesa.enquadrar(false);
  $<HTMLDetailsElement>('painel-piso').open = true;
  salvamento.iniciar(c, m.id, 0, true);
  atualizarInterface();
  status(
    `“${m.nome}” criado. Pinte o piso com o pincel ou crie salas com a ferramenta Sala; depois, Levantar paredes.`,
  );
}

/**
 * Abre um mapa salvo. Usa a cópia deste aparelho se ela tiver alterações ainda não enviadas sobre a mesma
 * versão da nuvem, ou se não houver conexão; senão, baixa da nuvem.
 */
async function abrirSalvo(c: string, id: string): Promise<void> {
  status('Abrindo o mapa…');
  const local = await lerRegistro(chaveDoRegistro(c, id)).catch(() => undefined);
  let fonte: {
    mapa: Mapa;
    versao: number;
    pendente: boolean;
    imagem: Blob | null;
    nevoa: Blob | null;
    memoria: Blob | null;
  };
  try {
    const remoto = await nuvem.mapa(c, id);
    // Este aparelho tem alterações que não chegaram à nuvem e a nuvem mudou depois delas: o mestre escolhe.
    const recuperar =
      local?.pendente &&
      local.versao !== remoto.versao &&
      window.confirm(
        `Este aparelho tem alterações em “${local.mapa.nome}” que não chegaram à nuvem ` +
          `(feitas em ${new Date(local.atualizadoEm).toLocaleString('pt-BR')}).\n\n` +
          'OK: abrir as alterações deste aparelho (elas vão para a nuvem).\n' +
          'Cancelar: abrir a versão da nuvem.',
      );
    if (local?.pendente && local.versao === remoto.versao) fonte = local;
    else if (local && recuperar) fonte = { ...local, versao: remoto.versao, pendente: true };
    else {
      const [img, nv, mem] = await Promise.all([
        remoto.imagemKey ? nuvem.baixarArquivo(c, id, 'imagem') : Promise.resolve(null),
        remoto.nevoaKey ? nuvem.baixarArquivo(c, id, 'nevoa') : Promise.resolve(null),
        remoto.memoriaKey ? nuvem.baixarArquivo(c, id, 'memoria') : Promise.resolve(null),
      ]);
      fonte = {
        mapa: remoto.mapa,
        versao: remoto.versao,
        pendente: false,
        imagem: img,
        nevoa: nv,
        memoria: mem,
      };
    }
  } catch (e) {
    if (!(e instanceof ErroNuvem) || !e.semConexao || !local) {
      status(
        e instanceof Error ? `Não foi possível abrir: ${e.message}` : 'Não foi possível abrir.',
      );
      return;
    }
    fonte = local;
  }
  let canvas: HTMLCanvasElement | null = null;
  if (fonte.mapa.piso && fonte.imagem)
    canvas = (await carregarImagem(fonte.imagem, mesa.ladoMaximoDeTextura)).canvas;
  await exibirMapa(fonte.mapa, canvas, fonte.imagem, {
    nevoa: fonte.nevoa,
    memoria: fonte.memoria,
  });
  salvamento.iniciar(c, fonte.mapa.id, fonte.versao, fonte.pendente);
  status(`“${fonte.mapa.nome}” aberto.`);
  if (fonte.mapa.projeto) void carregarReferencia();
}

const ehNevoa = (f: File): boolean => /\.nevoa$/i.test(f.name);

/**
 * Importa mapas do fog-of-war 2D (arquivo `.nevoa`, ou o que o botão "Abrir em 3D" do cloud enviou). Cada
 * mapa vira um mapa 3D novo nesta campanha, com paredes, portas, miniaturas, notas, luzes e a área já
 * explorada; o último fica aberto. Devolve se importou algum.
 */
async function importarNevoa(arquivo: Blob): Promise<boolean> {
  const c = campanhaAtual();
  if (!c) {
    status('Entre e escolha uma campanha antes de importar.');
    return false;
  }
  status('Lendo o mapa do fog-of-war…');
  let conteudo;
  try {
    conteudo = await lerArquivoNevoa(arquivo);
  } catch (e) {
    status(
      e instanceof ArquivoNevoaInvalido
        ? `${e.message} Exporte o mapa de novo no fog-of-war.`
        : 'Não foi possível ler o arquivo.',
    );
    return false;
  }
  if (!conteudo.mapas.length) {
    status('O arquivo não tem nenhum mapa.');
    return false;
  }
  // As fotos dos tokens dos jogadores vão para a campanha uma vez e servem a todos os mapas do arquivo.
  if (conteudo.fotos.some(Boolean)) status('Guardando as fotos dos jogadores…');
  const fotosDosJogadores = await Promise.all(conteudo.fotos.map((d) => fotoDoToken(c, d)));
  let importados = 0;
  let ultimo = '';
  for (const [i, m] of conteudo.mapas.entries()) {
    status(`Importando “${m.nome}” (${i + 1} de ${conteudo.mapas.length})…`);
    let img;
    try {
      img = await carregarImagem(m.imagem, mesa.ladoMaximoDeTextura);
    } catch {
      status(`A imagem de “${m.nome}” não abriu; pulei esse mapa.`);
      continue;
    }
    // Grid calibrado no fog-of-war; sem ele, a leitura da imagem; sem leitura, o mestre alinha depois.
    let alinhamento = alinhamentoDoFow(m.estado.grid);
    let semGrid = false;
    if (!alinhamento) {
      const achado = detectarGridNoCanvas(img.canvas, img.larguraPx);
      alinhamento = achado?.confiavel ? achado.alinhamento : alinhamentoInicial(img.larguraPx);
      semGrid = !achado?.confiavel;
    }
    const { mapa: novo, contagem } = converterDoFow(
      m.estado,
      m.nome,
      { chave: novoId(), larguraPx: img.larguraPx, alturaPx: img.alturaPx, alinhamento },
      fotosDosJogadores,
    );
    await exibirMapa(novo, img.canvas, m.imagem, null);
    if (m.nevoa || m.memoria) {
      await nevoa.carregarDoFow(novo, m.nevoa, m.memoria);
      nevoa.recompor(novo);
      transmitir();
    }
    salvamento.iniciar(c, novo.id, 0, true);
    // Com mais mapas pela frente, este termina de salvar antes do próximo abrir.
    if (i < conteudo.mapas.length - 1) await salvamento.salvar().catch(() => undefined);
    importados++;
    const partes = [
      `${contagem.paredes} paredes`,
      `${contagem.portas} portas`,
      `${contagem.jogadores + contagem.criaturas} miniaturas`,
    ];
    if (contagem.notas) partes.push(`${contagem.notas} notas`);
    if (contagem.luzes) partes.push(`${contagem.luzes} luzes`);
    ultimo =
      `“${novo.nome}” importado do fog-of-war: ${partes.join(', ')}.` +
      (semGrid ? ' O mapa não tinha grid calibrado: confira com Alinhar grid.' : '');
  }
  if (!importados) return false;
  status(
    conteudo.mapas.length > 1
      ? `${importados} mapas importados; o último está aberto. ${ultimo}`
      : ultimo,
  );
  return true;
}

/** Traz um mapa direto do fog-of-war (cloud), pelo servidor, e importa como os `.nevoa`. */
async function importarDoFow(fowCampanha: string, fowMapa: string): Promise<boolean> {
  status('Trazendo o mapa do fog-of-war…');
  let arquivo: Blob;
  try {
    arquivo = await nuvem.mapaDoFow(fowCampanha, fowMapa);
  } catch (e) {
    status(e instanceof ErroNuvem ? e.message : 'Não foi possível trazer o mapa do fog-of-war.');
    return false;
  }
  return importarNevoa(arquivo);
}

/** Mapa recebido pelo "Abrir em 3D" e ainda não importado: entra assim que houver campanha escolhida. */
let importandoPendente = false;
async function importarPendente(): Promise<void> {
  if (importandoPendente) return;
  importandoPendente = true;
  try {
    const arquivo = await lerPendente();
    if (!arquivo) return;
    await apagarPendente();
    await importarNevoa(arquivo);
  } finally {
    importandoPendente = false;
  }
}

/** Volta à lista de mapas, salvando antes. */
async function voltarAoInicio(): Promise<void> {
  if (mapa) await salvamento.salvar().catch(() => undefined);
  salvamento.parar();
  mapa = null;
  imagem = null;
  imagemOriginal = null;
  comentando = false;
  cancelarAlinhamento();
  editor.cancelar();
  document.body.classList.remove('com-mapa');
  painel.hidden = true;
  transmissao.fim();
  atualizarInterface();
  status('Nenhum mapa aberto.');
  await inicio.mostrar();
}

const arquivo = $<HTMLInputElement>('arquivo');
arquivo.addEventListener('change', () => {
  const f = arquivo.files?.[0];
  if (f) void abrirArquivo(f);
  arquivo.value = '';
});
const nomeMapa = $<HTMLInputElement>('nome-mapa');
nomeMapa.addEventListener('change', () => {
  const nome = nomeMapa.value.trim().slice(0, 80);
  if (!mapa || !nome || nome === mapa.nome) {
    nomeMapa.value = mapa?.nome ?? '';
    return;
  }
  alterarMapa({ ...mapa, nome }, `Mapa renomeado para “${nome}”.`);
});

// Ao esconder ou fechar a página, o que estiver esperando para salvar sai na hora.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && mapa) void salvamento.salvar();
});
$('voltar-inicio').addEventListener('click', () => void voltarAoInicio());

const inicio = new TelaInicial($('inicio-conteudo'), {
  abrir: abrirSalvo,
  novoProjeto: () => arquivoProjeto.click(),
  projetoDeExemplo: () => void projetoDeExemplo(),
  novoDeImagem: () => arquivo.click(),
  novoExemplo: () => void abrirExemplo(),
  novoEmBranco: () => void abrirEmBranco(),
  importarNevoa: () => arquivoNevoa.click(),
  importarDoFow: (_c, fowCampanha, fowMapa) => importarDoFow(fowCampanha, fowMapa),
  campanhaPronta: () => void importarPendente(),
});
const arquivoNevoa = $<HTMLInputElement>('arquivo-nevoa');
arquivoNevoa.addEventListener('change', () => {
  const f = arquivoNevoa.files?.[0];
  if (f) void importarNevoa(f);
  arquivoNevoa.value = '';
});

// ---------- Salvamento ----------

const salvamento = new Salvamento(async () => {
  // Lê tudo antes de esperar a exportação da névoa: se o mapa mudar no meio, a fotografia não mistura.
  const m = mapa;
  const original = imagemOriginal;
  if (!m) return null;
  const camadas = await nevoa.exportar();
  return { mapa: m, imagem: original, ...camadas };
});
const NOMES_ESTADO: Record<EstadoSalvamento, string> = {
  salvo: 'Salvo',
  salvando: 'Salvando…',
  pendente: 'A enviar',
  conflito: 'Conflito',
  erro: 'Erro ao salvar',
};
salvamento.aoMudarEstado = (e, detalhe) => {
  const chip = $('salvamento');
  chip.textContent = NOMES_ESTADO[e];
  chip.title = detalhe;
  chip.dataset.estado = e;
  if (e === 'conflito') {
    status(detalhe);
    const sobrescrever = window.confirm(
      `${detalhe}\n\nOK: gravar a versão deste aparelho por cima.\nCancelar: voltar à lista e abrir a versão da nuvem.`,
    );
    if (sobrescrever) void salvamento.sobrescrever(salvamento.conflito);
    else {
      salvamento.parar();
      void voltarAoInicio();
    }
  } else if (e === 'erro') status(detalhe);
};

// Arrastar e soltar um arquivo na janela.
let arrastosDeArquivo = 0;
const temArquivo = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files');
window.addEventListener('dragenter', (e) => {
  if (!temArquivo(e)) return;
  arrastosDeArquivo++;
  $('soltar').hidden = false;
});
window.addEventListener('dragleave', (e) => {
  if (!temArquivo(e)) return;
  arrastosDeArquivo = Math.max(0, arrastosDeArquivo - 1);
  if (!arrastosDeArquivo) $('soltar').hidden = true;
});
window.addEventListener('dragover', (e) => {
  if (temArquivo(e)) e.preventDefault();
});
window.addEventListener('drop', (e) => {
  if (!temArquivo(e)) return;
  e.preventDefault();
  arrastosDeArquivo = 0;
  $('soltar').hidden = true;
  const f = e.dataTransfer?.files[0];
  if (f) void (ehNevoa(f) ? importarNevoa(f) : abrirArquivo(f));
});

// ---------- Alinhamento do grid ----------

function aplicarAlinhamento(al: Alinhamento): void {
  if (!mapa?.piso) return;
  historico.registrar(mapa);
  mapa = realinhar(mapa, al);
  mostrarMapa(mapa);
  leitura.aoRealinhar();
  salvamento.agendar();
  atualizarInterface();
}

function iniciarAlinhamento(): void {
  if (!mapa) return;
  editor.cancelar();
  leitura.pararDeMarcar();
  $<HTMLDetailsElement>('painel-grid').open = true;
  cantos = [];
  document.body.classList.add('alinhando');
  mesa.definirVista('cima');
  mesa.definirGridVisivel(true);
  atualizarInterface();
  status('Alinhar grid: clique num canto de um quadrado desenhado na imagem. Esc cancela.');
}

function cancelarAlinhamento(): void {
  cantos = null;
  document.body.classList.remove('alinhando');
  mesa.mostrarPrevia(null, null);
}

function marcarCanto(p: XY): void {
  if (!cantos || !mapa?.piso) return;
  if (cantos.length === 0) {
    cantos = [p];
    mesa.mostrarPrevia(p, p);
    const [nx, ny] = quadradosEntreCliques();
    status(
      nx === 1 && ny === 1
        ? 'Agora clique no canto oposto do mesmo quadrado.'
        : `Agora clique no canto oposto, ${nx} × ${ny} quadrados adiante.`,
    );
    return;
  }
  const [a] = cantos;
  if (!a) return;
  const al = mapa.piso.alinhamento;
  const pa = quadradoParaPx(al, a.x, a.y);
  const pb = quadradoParaPx(al, p.x, p.y);
  const [nx, ny] = quadradosEntreCliques();
  const novo = alinhamentoPorCantos(pa, pb, nx, ny);
  cancelarAlinhamento();
  if (!novo) {
    status('Os cantos ficaram próximos demais. Tente de novo com mais zoom.');
    return;
  }
  aplicarAlinhamento(novo);
  mesa.enquadrar();
  status(
    `Grid alinhado: ${formatar(novo.pxPorQuadrado)} px por quadrado. Confira as linhas e use o ajuste fino se precisar.`,
  );
}

function quadradosEntreCliques(): [number, number] {
  const ler = (id: string): number =>
    Math.max(1, Math.min(50, Math.round(Number($<HTMLInputElement>(id).value) || 1)));
  return [ler('cliques-x'), ler('cliques-y')];
}

/**
 * Procura o grid na imagem e o aplica se a leitura for confiável. Devolve se aplicou. O mestre pode desfazer
 * ou corrigir com Alinhar grid.
 */
function detectarGridAutomatico(prefixo: string): boolean {
  if (!mapa?.piso || !imagem) return false;
  const achado = detectarGridNoCanvas(imagem, mapa.piso.larguraPx);
  if (!achado?.confiavel) return false;
  aplicarAlinhamento(achado.alinhamento);
  mesa.enquadrar();
  const px = formatar(achado.alinhamento.pxPorQuadrado);
  status(
    `${prefixo} Grid detectado: ${px} px por quadrado. Confira as linhas; se estiver errado, use Alinhar grid.`.trim(),
  );
  return true;
}

// ---------- Piso desenhado e tema (etapa 3) ----------

/** Pincel do piso desenhado (mapa em branco): pinta ou apaga quadrados de chão. */
let pincelDePiso: 'pintar' | 'apagar' | null = null;
let arrastoDoPincelDePiso = false;
const RAIO_DO_PINCEL_DE_PISO = 0.6;

function alternarPincelDePiso(modo: 'pintar' | 'apagar'): void {
  if (!mapa || mapa.piso) return;
  if (cantos) cancelarAlinhamento();
  editor.cancelar();
  leitura.pararDeMarcar();
  pincelDePiso = pincelDePiso === modo ? null : modo;
  if (pincelDePiso)
    status(
      pincelDePiso === 'pintar'
        ? 'Pincel de piso: clique ou arraste para pintar chão. Esc encerra.'
        : 'Pincel de piso: clique ou arraste para apagar chão. Esc encerra.',
    );
  atualizarInterface();
}

/** Uma pincelada no piso desenhado. O traço inteiro vira um passo só no desfazer. */
let ultimaPinceladaDePiso: XY | null = null;
function pincelarPiso(p: XY, comeco: boolean): void {
  if (!mapa || mapa.piso || !pincelDePiso) return;
  if (comeco) {
    historico.registrar(mapa);
    ultimaPinceladaDePiso = null;
  }
  // Os eventos do arrasto chegam espaçados: preenche o caminho desde a última pincelada.
  const de = ultimaPinceladaDePiso ?? p;
  const passos = Math.max(1, Math.ceil(Math.hypot(p.x - de.x, p.y - de.y) / 0.25));
  let m = mapa;
  for (let i = 1; i <= passos; i++) {
    const t = i / passos;
    m = pintarDisco(
      m,
      de.x + (p.x - de.x) * t,
      de.y + (p.y - de.y) * t,
      RAIO_DO_PINCEL_DE_PISO,
      pincelDePiso === 'pintar',
    );
  }
  ultimaPinceladaDePiso = p;
  mapa = m;
  mostrarMapa(mapa);
}

for (const [id, modo] of [
  ['pintar-piso-desenhado', 'pintar'],
  ['apagar-piso-desenhado', 'apagar'],
] as const)
  $(id).addEventListener('click', () => alternarPincelDePiso(modo));

$('levantar-paredes').addEventListener('click', () => {
  if (!mapa || mapa.piso) return;
  if (!contarPiso(mapa)) {
    status('Pinte o piso antes de levantar as paredes.');
    return;
  }
  const novo = levantarParedes(mapa);
  alterarMapa(
    novo,
    'Paredes levantadas pela borda do piso (passagens abertas onde o piso continua). Portas: ferramenta Porta. Ctrl+Z desfaz.',
  );
});

$('aplicar-tamanho').addEventListener('click', () => {
  if (!mapa || mapa.piso) return;
  const l = Number($<HTMLInputElement>('largura-mapa').value);
  const a = Number($<HTMLInputElement>('altura-mapa').value);
  if (!(l >= 1 && a >= 1 && l <= LADO_MAXIMO_EM_BRANCO && a <= LADO_MAXIMO_EM_BRANCO)) {
    status(`O tamanho vai de 1 a ${LADO_MAXIMO_EM_BRANCO} quadrados.`);
    return;
  }
  alterarMapa(
    redimensionarEmBranco(mapa, l, a),
    `Mapa com ${Math.round(l)} × ${Math.round(a)} quadrados.`,
  );
  mesa.enquadrar();
});

const seletorDeTema = $<HTMLSelectElement>('tema');
for (const t of TEMAS) seletorDeTema.append(new Option(t.nome, t.id));
seletorDeTema.addEventListener('change', () => {
  if (!mapa) return;
  const t = TEMAS.find((x) => x.id === seletorDeTema.value);
  if (t) alterarMapa({ ...mapa, tema: t.id }, `Tema: ${t.nome}.`);
});

// ---------- Leitura da imagem ----------

for (const [id, classe] of [
  ['marcar-piso', 'piso'],
  ['marcar-parede', 'parede'],
  ['pintar-piso', 'pintar'],
  ['apagar-piso', 'apagar'],
] as const)
  $(id).addEventListener('click', () => {
    if (!mapa?.piso) return;
    if (cantos) cancelarAlinhamento();
    editor.cancelar();
    leitura.alternarMarcacao(classe);
  });
$('limpar-leitura').addEventListener('click', () => leitura.limpar());
$('sugerir-paredes').addEventListener('click', () => leitura.sugerir());
$('aceitar-paredes').addEventListener('click', () => leitura.aceitar());
$('descartar-duvidosas').addEventListener('click', () => leitura.descartarDuvidosas());
$<HTMLInputElement>('mostrar-leitura').addEventListener('change', (e) =>
  leitura.definirVisivel((e.target as HTMLInputElement).checked),
);

$('detectar-grid').addEventListener('click', () => {
  if (cantos) cancelarAlinhamento();
  if (!detectarGridAutomatico(''))
    status('Não achei um grid confiável na imagem. Alinhe com Alinhar grid.');
  atualizarInterface();
});

$('alinhar').addEventListener('click', () => {
  if (cantos) cancelarAlinhamento();
  else iniciarAlinhamento();
  atualizarInterface();
});

function ajusteFino(): void {
  if (!mapa?.piso) return;
  const lado = Number($<HTMLInputElement>('lado').value);
  const ox = Number($<HTMLInputElement>('origem-x').value);
  const oy = Number($<HTMLInputElement>('origem-y').value);
  if (!(lado >= PX_POR_QUADRADO_MINIMO) || !Number.isFinite(ox) || !Number.isFinite(oy)) {
    atualizarInterface();
    status(`O lado do quadrado precisa ter pelo menos ${PX_POR_QUADRADO_MINIMO} px.`);
    return;
  }
  const atual = mapa.piso.alinhamento;
  if (lado === atual.pxPorQuadrado && ox === atual.origemX && oy === atual.origemY) return;
  aplicarAlinhamento({ pxPorQuadrado: lado, origemX: ox, origemY: oy });
  status(`Ajuste aplicado: ${formatar(lado, 2)} px por quadrado.`);
}
for (const id of ['lado', 'origem-x', 'origem-y']) $(id).addEventListener('change', ajusteFino);

// ---------- Desfazer ----------

function desfazer(): void {
  if (!mapa) return;
  editor.cancelar();
  const anterior = historico.desfazer(mapa);
  if (!anterior) return;
  mapa = anterior;
  editor.limparSelecao();
  mostrarMapa(mapa);
  atualizarInterface();
  salvamento.agendar();
  status('Desfeito.');
}

function refazer(): void {
  if (!mapa) return;
  editor.cancelar();
  const proximo = historico.refazer(mapa);
  if (!proximo) return;
  mapa = proximo;
  editor.limparSelecao();
  mostrarMapa(mapa);
  atualizarInterface();
  salvamento.agendar();
  status('Refeito.');
}

$('desfazer').addEventListener('click', desfazer);
$('refazer').addEventListener('click', refazer);

// ---------- Ferramentas ----------

const botoesFerramenta = [...document.querySelectorAll<HTMLButtonElement>('[data-ferramenta]')];
for (const b of botoesFerramenta)
  b.addEventListener('click', () => {
    if (cantos) cancelarAlinhamento();
    leitura.pararDeMarcar();
    pincelDePiso = null;
    editor.escolher(b.dataset.ferramenta as Ferramenta);
  });
const ima = $<HTMLInputElement>('ima');
ima.addEventListener('change', () => {
  editor.imaNoGrid = ima.checked;
  editor.atualizar();
});
const corte = $<HTMLSelectElement>('corte');
corte.addEventListener('change', () => {
  mesa.definirModoCorte(corte.value as ModoCorte);
  transmissao.enviarCena();
});

// ---------- Névoa e visão ----------

const mostrarNevoa = $<HTMLInputElement>('mostrar-nevoa');
const comoJogadores = $<HTMLInputElement>('como-jogadores');
const revelarAoMover = $<HTMLInputElement>('revelar-ao-mover');
const lembrarVisto = $<HTMLInputElement>('lembrar-visto');
const alcanceSemLuz = $<HTMLInputElement>('alcance-sem-luz');

mostrarNevoa.addEventListener('change', () => {
  nevoa.uniforms.uLigada.value = mostrarNevoa.checked || comoJogadores.checked ? 1 : 0;
  mesa.pedirDesenho();
});
comoJogadores.addEventListener('change', () => {
  const v = comoJogadores.checked;
  mesa.definirComoJogadores(v);
  nevoa.uniforms.uLigada.value = v || mostrarNevoa.checked ? 1 : 0;
  // Os jogadores não veem o grid do mestre.
  mesa.definirGridVisivel(!v && mostrarGrid.checked);
  status(
    v
      ? 'Mostrando o que os jogadores veem. Desmarque para voltar à visão do mestre.'
      : 'Visão do mestre.',
  );
  atualizarMiniaturas();
});
function mudarOpcoes(): void {
  const alcance = Number(alcanceSemLuz.value);
  nevoa.opcoes = {
    revelarAoMover: revelarAoMover.checked,
    lembrarVisto: lembrarVisto.checked,
    alcanceSemLuz: Number.isFinite(alcance) && alcance > 0 ? alcance : nevoa.opcoes.alcanceSemLuz,
  };
  alcanceSemLuz.value = String(nevoa.opcoes.alcanceSemLuz);
  agendarRecomposicao();
}
for (const el of [revelarAoMover, lembrarVisto, alcanceSemLuz])
  el.addEventListener('change', mudarOpcoes);
// Sombras: ajuste desta máquina (depende da placa de vídeo), guardado no navegador.
const sombras = $<HTMLSelectElement>('sombras');
const CHAVE_SOMBRAS = 'fog3d:sombras';
const sombrasGuardadas = Number(localStorage.getItem(CHAVE_SOMBRAS) ?? SOMBRAS_PADRAO);
mesa.definirSombras([0, 2, 4, 6].includes(sombrasGuardadas) ? sombrasGuardadas : SOMBRAS_PADRAO);
sombras.value = String(mesa.sombras);
sombras.addEventListener('change', () => {
  mesa.definirSombras(Number(sombras.value));
  localStorage.setItem(CHAVE_SOMBRAS, String(mesa.sombras));
  transmissao.enviarCena();
});
revelarAoMover.checked = nevoa.opcoes.revelarAoMover;
lembrarVisto.checked = nevoa.opcoes.lembrarVisto;
alcanceSemLuz.value = String(nevoa.opcoes.alcanceSemLuz);

// ---------- Câmera ----------

const vistaIso = $('vista-iso');
const vistaCima = $('vista-cima');
vistaIso.addEventListener('click', () => {
  mesa.definirVista('isometrica');
  atualizarInterface();
});
vistaCima.addEventListener('click', () => {
  mesa.definirVista('cima');
  atualizarInterface();
});
$('girar-anti').addEventListener('click', () => mesa.girar(-1));
$('girar-hor').addEventListener('click', () => mesa.girar(1));
$('zoom-mais').addEventListener('click', () => mesa.zoomNoCentro(1.25));
$('zoom-menos').addEventListener('click', () => mesa.zoomNoCentro(1 / 1.25));
$('enquadrar').addEventListener('click', () => mesa.enquadrar());
const mostrarGrid = $<HTMLInputElement>('mostrar-grid');
mostrarGrid.addEventListener('change', () => mesa.definirGridVisivel(mostrarGrid.checked));

mesa.aoMudarCamera = () => {
  espelharCamera();
  const giro = mesa.passoDeGiro * 90;
  $('camera-info').textContent = mapa
    ? `Zoom ${Math.round(mesa.zoom * 100)}% · ${mesa.vista === 'cima' ? 'de cima' : 'isométrica'}${giro ? `, girada ${giro}°` : ''}`
    : '';
};

// Mouse e toque: arrastar move o mapa; clique, no modo de alinhamento, marca um canto; roda dá zoom.
const tela = mesa.renderer.domElement;
const ponteiros = new Map<number, { x: number; y: number }>();
let inicioDoGesto: { x: number; y: number; moveu: boolean } | null = null;
let distanciaDaPinca = 0;
/** O editor ficou com o arrasto (movendo um canto): o mapa não se mexe. */
let arrastoDoEditor = false;
/** O pincel da leitura ficou com o arrasto: pinta em vez de mover o mapa. */
let arrastoDoPincel = false;
const LIMIAR_DE_CLIQUE = 5;

tela.addEventListener('pointerdown', (e) => {
  if (!mapa) return;
  tela.setPointerCapture(e.pointerId);
  ponteiros.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ponteiros.size === 1) {
    inicioDoGesto = { x: e.clientX, y: e.clientY, moveu: false };
    arrastoDoPincelDePiso = !!pincelDePiso && e.button === 0;
    if (arrastoDoPincelDePiso) {
      const p = mesa.pontoNoChao(e.clientX, e.clientY);
      if (p) pincelarPiso(p, true);
    }
    arrastoDoPincel = leitura.pincelAtivo && e.button === 0;
    if (arrastoDoPincel) {
      const p = mesa.pontoNoChao(e.clientX, e.clientY);
      if (p) leitura.marcar(p);
    }
    arrastoDoEditor =
      !comentando &&
      !cantos &&
      !leitura.marcando &&
      !pincelDePiso &&
      e.button === 0 &&
      editor.pressionar(e.clientX, e.clientY, e.shiftKey);
  }
  if (ponteiros.size === 2) {
    const [p, q] = [...ponteiros.values()];
    if (p && q) distanciaDaPinca = Math.hypot(p.x - q.x, p.y - q.y);
    if (inicioDoGesto) inicioDoGesto.moveu = true;
  }
});

tela.addEventListener('pointermove', (e) => {
  const anterior = ponteiros.get(e.pointerId);
  if (cantos?.length === 1 && cantos[0]) {
    const p = mesa.pontoNoChao(e.clientX, e.clientY);
    if (p) mesa.mostrarPrevia(cantos[0], p);
  }
  if (!anterior) {
    if (!cantos && !leitura.marcando && !pincelDePiso && !comentando)
      editor.pairar(e.clientX, e.clientY);
    return;
  }
  ponteiros.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (arrastoDoPincel) {
    const p = mesa.pontoNoChao(e.clientX, e.clientY);
    if (p) leitura.marcar(p);
    return;
  }
  if (arrastoDoPincelDePiso) {
    const p = mesa.pontoNoChao(e.clientX, e.clientY);
    if (p) pincelarPiso(p, false);
    return;
  }
  if (arrastoDoEditor) {
    editor.pairar(e.clientX, e.clientY);
    return;
  }
  if (ponteiros.size === 2) {
    const [p, q] = [...ponteiros.values()];
    if (!p || !q) return;
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (distanciaDaPinca > 0)
      mesa.zoomNoPonto(d / distanciaDaPinca, (p.x + q.x) / 2, (p.y + q.y) / 2);
    distanciaDaPinca = d;
    return;
  }
  if (
    inicioDoGesto &&
    !inicioDoGesto.moveu &&
    Math.hypot(e.clientX - inicioDoGesto.x, e.clientY - inicioDoGesto.y) > LIMIAR_DE_CLIQUE
  ) {
    inicioDoGesto.moveu = true;
    document.body.classList.add('arrastando');
  }
  if (inicioDoGesto?.moveu) mesa.arrastar(anterior.x, anterior.y, e.clientX, e.clientY);
});

function soltarPonteiro(e: PointerEvent): void {
  if (!ponteiros.delete(e.pointerId)) return;
  if (ponteiros.size === 0) {
    const parado = !!inicioDoGesto && !inicioDoGesto.moveu && e.type === 'pointerup';
    inicioDoGesto = null;
    document.body.classList.remove('arrastando');
    if (arrastoDoPincel) leitura.soltarPincel();
    arrastoDoPincel = false;
    if (arrastoDoPincelDePiso) {
      arrastoDoPincelDePiso = false;
      salvamento.agendar();
      atualizarInterface();
      return;
    }
    if (arrastoDoEditor) {
      arrastoDoEditor = false;
      editor.soltar();
      // Um clique num canto, sem arrastar, só o seleciona.
      if (parado) editor.clicar(e.clientX, e.clientY);
    } else if (parado && e.button === 0) {
      if (comentando) {
        const p = mesa.pontoNoChao(e.clientX, e.clientY);
        if (p) comentarEm(p);
      } else if (cantos) {
        const p = mesa.pontoNoChao(e.clientX, e.clientY);
        if (p) marcarCanto(p);
      } else if (leitura.marcando) {
        const p = mesa.pontoNoChao(e.clientX, e.clientY);
        if (p && !leitura.pincelAtivo) leitura.marcar(p);
      } else {
        const p = mesa.pontoNoChao(e.clientX, e.clientY);
        // Com a ferramenta de selecionar, um clique perto de uma sugestão da leitura a descarta ou recupera.
        const naSugestao =
          !!p && editor.ferramenta === 'selecionar' && leitura.clicarSugestao(p, e.shiftKey);
        if (!naSugestao) editor.clicar(e.clientX, e.clientY);
      }
    } else if (parado && e.button === 2 && !cantos && !leitura.marcando) editor.cliqueDireito();
  }
  if (ponteiros.size < 2) distanciaDaPinca = 0;
}
tela.addEventListener('pointerup', soltarPonteiro);
tela.addEventListener('pointercancel', soltarPonteiro);
tela.addEventListener('contextmenu', (e) => e.preventDefault());
tela.addEventListener('dblclick', (e) => {
  if (mapa && !cantos && !leitura.marcando) editor.duploClique(e.clientX, e.clientY);
});
tela.addEventListener('pointerleave', () => editor.sair());
tela.addEventListener(
  'wheel',
  (e) => {
    if (!mapa) return;
    e.preventDefault();
    // Mouse com "degraus" e touchpad têm escalas diferentes; o expoente suaviza os dois.
    const passo = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    mesa.zoomNoPonto(Math.exp(-passo * 0.0015), e.clientX, e.clientY);
  },
  { passive: false },
);

// ---------- Teclado ----------

window.addEventListener('keydown', (e) => {
  if (e.key === 'Alt') {
    // Alt solta o ímã enquanto estiver apertado (e não abre o menu do navegador).
    e.preventDefault();
    if (!editor.semIma) {
      editor.semIma = true;
      editor.atualizar();
    }
    return;
  }
  if (
    !mapa ||
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLSelectElement ||
    e.target instanceof HTMLTextAreaElement
  )
    return;
  const ctrl = e.ctrlKey || e.metaKey;
  const tecla = e.key.toLowerCase();
  if (!ctrl && !e.altKey && !cantos && editor.tecla(e)) {
    e.preventDefault();
    atualizarInterface();
    return;
  }
  if (ctrl && tecla === 'z' && !e.shiftKey) desfazer();
  else if (ctrl && (tecla === 'y' || (tecla === 'z' && e.shiftKey))) refazer();
  else if (ctrl || e.altKey) return;
  else if (tecla === 'q') mesa.girar(-1);
  else if (tecla === 'e') mesa.girar(1);
  else if (tecla === 'f') mesa.enquadrar();
  else if (tecla === 't') {
    mesa.definirVista(mesa.vista === 'cima' ? 'isometrica' : 'cima');
    atualizarInterface();
  } else if (tecla === 'g') {
    mostrarGrid.checked = !mostrarGrid.checked;
    mesa.definirGridVisivel(mostrarGrid.checked);
  } else if (tecla === 'a') {
    if (cantos) cancelarAlinhamento();
    else iniciarAlinhamento();
  } else if (tecla === 'escape' && cantos) {
    cancelarAlinhamento();
    status('Alinhamento cancelado.');
  } else if (tecla === 'escape' && pincelDePiso) {
    pincelDePiso = null;
    status('Pincel de piso encerrado.');
  } else if (tecla === 'escape' && leitura.marcando) {
    leitura.pararDeMarcar();
    status('Marcação da leitura encerrada.');
  } else return;
  e.preventDefault();
  atualizarInterface();
});

window.addEventListener('keyup', (e) => {
  if (e.key === 'Alt' && editor.semIma) {
    editor.semIma = false;
    editor.atualizar();
  }
});
window.addEventListener('blur', () => {
  editor.semIma = false;
});

// ---------- Interface ----------

function atualizarInterface(): void {
  vistaIso.setAttribute('aria-pressed', String(mesa.vista === 'isometrica'));
  vistaCima.setAttribute('aria-pressed', String(mesa.vista === 'cima'));
  $('alinhar').setAttribute('aria-pressed', String(!!cantos));
  $('marcar-piso').setAttribute('aria-pressed', String(leitura.marcando === 'piso'));
  $('marcar-parede').setAttribute('aria-pressed', String(leitura.marcando === 'parede'));
  document.body.classList.toggle('marcando-leitura', !!leitura.marcando || !!pincelDePiso);
  $('pintar-piso-desenhado').setAttribute('aria-pressed', String(pincelDePiso === 'pintar'));
  $('apagar-piso-desenhado').setAttribute('aria-pressed', String(pincelDePiso === 'apagar'));
  if (mapa) {
    seletorDeTema.value = mapa.tema;
    if (!mapa.piso) {
      if (document.activeElement !== $('largura-mapa'))
        $<HTMLInputElement>('largura-mapa').value = String(mapa.largura);
      if (document.activeElement !== $('altura-mapa'))
        $<HTMLInputElement>('altura-mapa').value = String(mapa.altura);
    }
  }
  $('pintar-piso').setAttribute('aria-pressed', String(leitura.marcando === 'pintar'));
  $('apagar-piso').setAttribute('aria-pressed', String(leitura.marcando === 'apagar'));
  $<HTMLButtonElement>('aceitar-paredes').disabled = !leitura.temSugestoes;
  $<HTMLButtonElement>('descartar-duvidosas').disabled = !leitura.temDuvidosas;
  $<HTMLInputElement>('mostrar-leitura').checked = leitura.camadaVisivel;
  mostrarGrid.checked = mesa.gridVisivel;
  document.body.dataset.ferramenta = cantos ? 'alinhar' : editor.ferramenta;
  for (const b of botoesFerramenta)
    b.setAttribute(
      'aria-pressed',
      String(!cantos && !pincelDePiso && b.dataset.ferramenta === editor.ferramenta),
    );
  ima.checked = editor.imaNoGrid;
  $<HTMLButtonElement>('desfazer').disabled = !historico.podeDesfazer;
  $<HTMLButtonElement>('refazer').disabled = !historico.podeRefazer;
  const piso = mapa?.piso;
  if (piso && mapa) {
    const al = piso.alinhamento;
    const arred = (n: number): string => String(Math.round(n * 100) / 100);
    $<HTMLInputElement>('lado').value = arred(al.pxPorQuadrado);
    $<HTMLInputElement>('origem-x').value = arred(al.origemX);
    $<HTMLInputElement>('origem-y').value = arred(al.origemY);
    $('dado-imagem').textContent = `${piso.larguraPx} × ${piso.alturaPx} px`;
    $('dado-tamanho').textContent = `${mapa.largura} × ${mapa.altura} quadrados`;
  }
  if (mapa && document.activeElement !== nomeMapa) nomeMapa.value = mapa.nome;
  atualizarPainelDoProjeto();
  mesa.aoMudarCamera?.();
  editor.atualizar();
}

// ---------- Projeto de IA (etapa 6) ----------

/** Imagem original do projeto aberto, para mostrar por baixo do mapa (só para o mestre). */
let referencia: ImageBitmap | null = null;
let referenciaDe: Blob | null = null;
/** Próximo clique no mapa deixa um comentário para o agente. */
let comentando = false;
const mostrarReferencia = $<HTMLInputElement>('mostrar-referencia');
mostrarReferencia.checked = true;

function referenciaVisivel(): boolean {
  return mostrarReferencia.checked && !!referencia;
}

function pisoNaMesa(m: Mapa): HTMLCanvasElement | null {
  if (!imagem || !m.projeto) return imagem;
  return pisoDoMestre(imagem, m, referenciaVisivel() ? referencia : null, 0.6);
}

/** Carrega a imagem original do projeto aberto e redesenha o piso do mestre. */
async function carregarReferencia(): Promise<void> {
  const m = mapa;
  if (!m?.projeto || !imagemOriginal) return;
  if (referenciaDe !== imagemOriginal) {
    const origem = imagemOriginal;
    const bmp = await createImageBitmap(origem);
    if (imagemOriginal !== origem) return bmp.close();
    referencia?.close();
    referencia = bmp;
    referenciaDe = origem;
  }
  redesenharPisoDoMestre();
}

function redesenharPisoDoMestre(): void {
  if (!mapa?.projeto) return;
  assinaturaDoPiso = assinar(mapa);
  mesa.definirMapa(mapa, pisoNaMesa(mapa));
}

mostrarReferencia.addEventListener('change', () => {
  if (mostrarReferencia.checked && !referencia) void carregarReferencia();
  else redesenharPisoDoMestre();
});

const dialogoProjeto = $<HTMLDialogElement>('dialogo-projeto');

/** Mostra o grid achado sobre a imagem para o mestre conferir; devolve o nome e o grid confirmados. */
function confirmarGrid(
  fonte: ImageBitmap,
  leitura: HTMLCanvasElement,
  nome: string,
  sugerido: Alinhamento,
  achou: boolean,
): Promise<{ nome: string; alinhamento: Alinhamento } | null> {
  const lado = $<HTMLInputElement>('lado-projeto');
  const ox = $<HTMLInputElement>('origem-x-projeto');
  const oy = $<HTMLInputElement>('origem-y-projeto');
  const campoNome = $<HTMLInputElement>('nome-projeto');
  const arred = (n: number): string => String(Math.round(n * 100) / 100);
  campoNome.value = nome;
  lado.value = arred(sugerido.pxPorQuadrado);
  ox.value = arred(sugerido.origemX);
  oy.value = arred(sugerido.origemY);
  const ler = (): Alinhamento | null => {
    const al = {
      pxPorQuadrado: Number(lado.value),
      origemX: Number(ox.value),
      origemY: Number(oy.value),
    };
    return al.pxPorQuadrado >= PX_POR_QUADRADO_MINIMO &&
      Number.isFinite(al.origemX) &&
      Number.isFinite(al.origemY)
      ? al
      : null;
  };
  const previa = $<HTMLCanvasElement>('previa-projeto');
  const caixa = previa.parentElement!;
  const dica = $('dica-marcar');
  let zoom = 1;
  let escala = 1;
  let marcando = false;
  let primeiro: { x: number; y: number } | null = null;
  let origemDoGrid = achou
    ? 'Grid achado na imagem.'
    : 'Não achei o grid sozinho: use “Marcar um quadrado” ou ajuste o lado e a origem.';
  const desenhar = (): void => {
    const al = ler();
    const info = $('tamanho-projeto');
    if (!al) {
      info.textContent = 'Lado do quadrado inválido.';
      return;
    }
    escala = desenharPreviaDoGrid(previa, fonte, al, fonte.width, fonte.height, zoom, primeiro);
    caixa.classList.toggle('ampliada', zoom > 1);
    previa.style.width = zoom > 1 ? `${previa.width}px` : '';
    $('zoom-projeto').textContent = `${zoom}×`;
    const t = tamanhoDoProjeto({
      chave: '',
      larguraPx: fonte.width,
      alturaPx: fonte.height,
      alinhamento: al,
    });
    info.textContent = `${origemDoGrid} O mapa terá ${t.largura} × ${t.altura} quadrados (${fonte.width} × ${fonte.height} px).`;
  };
  const avisar = (texto: string | null): void => {
    dica.hidden = !texto;
    dica.textContent = texto ?? '';
  };
  const pararDeMarcar = (): void => {
    marcando = false;
    primeiro = null;
    caixa.classList.remove('marcando');
  };
  $('marcar-quadrado').onclick = () => {
    marcando = true;
    primeiro = null;
    caixa.classList.add('marcando');
    if (zoom === 1 && Math.max(fonte.width, fonte.height) < 1400) zoom = 2;
    avisar(
      'Clique num canto de um quadrado (de preferência onde as linhas do piso se cruzam) e depois no canto oposto. Se marcar uma sala inteira, diga quantos quadrados ela tem de lado em “Quadrados entre os cliques”.',
    );
    desenhar();
  };
  previa.onclick = (e) => {
    if (!marcando) return;
    const r = previa.getBoundingClientRect();
    const p = {
      x: (((e.clientX - r.left) / r.width) * previa.width) / escala,
      y: (((e.clientY - r.top) / r.height) * previa.height) / escala,
    };
    if (!primeiro) {
      primeiro = p;
      avisar('Agora clique no canto oposto.');
      desenhar();
      return;
    }
    const n = Math.max(1, Math.round(Number($<HTMLInputElement>('quadrados-marcados').value) || 1));
    const chute: Alinhamento = {
      pxPorQuadrado: Math.max(Math.abs(p.x - primeiro.x), Math.abs(p.y - primeiro.y)) / n,
      origemX: Math.min(p.x, primeiro.x),
      origemY: Math.min(p.y, primeiro.y),
    };
    pararDeMarcar();
    if (chute.pxPorQuadrado < PX_POR_QUADRADO_MINIMO) {
      avisar('Os dois cliques ficaram perto demais. Marque os cantos opostos de um quadrado.');
      desenhar();
      return;
    }
    const fino = refinarGridNoCanvas(leitura, fonte.width, chute);
    const al = fino && fino.confianca >= 0.08 ? fino.alinhamento : chute;
    lado.value = arred(al.pxPorQuadrado);
    ox.value = arred(al.origemX);
    oy.value = arred(al.origemY);
    origemDoGrid =
      fino && fino.confianca >= 0.08
        ? 'Grid ajustado pelo quadrado que você marcou.'
        : 'Grid pelo quadrado que você marcou (não deu para refinar pela imagem: confira).';
    avisar(
      'Confira se as linhas azuis caem sobre as linhas do mapa. Se não, marque de novo ou ajuste o lado com − e +.',
    );
    desenhar();
  };
  const mudarZoom = (z: number): void => {
    zoom = Math.min(4, Math.max(1, z));
    desenhar();
  };
  $('zoom-mais-projeto').onclick = () => mudarZoom(zoom * 2);
  $('zoom-menos-projeto').onclick = () => mudarZoom(zoom / 2);
  const mudarLado = (d: number): void => {
    lado.value = arred(Number(lado.value) + d);
    desenhar();
  };
  $('lado-menos-projeto').onclick = () => mudarLado(-0.05);
  $('lado-mais-projeto').onclick = () => mudarLado(0.05);
  pararDeMarcar();
  avisar(null);
  desenhar();
  for (const c of [lado, ox, oy]) c.oninput = desenhar;
  dialogoProjeto.showModal();
  return new Promise((ok) => {
    const fechar = (r: { nome: string; alinhamento: Alinhamento } | null): void => {
      $('criar-projeto').onclick = null;
      $('cancelar-projeto').onclick = null;
      dialogoProjeto.onclose = null;
      dialogoProjeto.close();
      ok(r);
    };
    $('criar-projeto').onclick = () => {
      const al = ler();
      if (!al) return;
      fechar({ nome: campoNome.value.trim().slice(0, 80) || nome, alinhamento: al });
    };
    $('cancelar-projeto').onclick = () => fechar(null);
    dialogoProjeto.onclose = () => fechar(null);
  });
}

/**
 * Cria o projeto de IA: o mestre confirma o grid, o mapa é gravado com o piso vazio e a imagem como planta, os
 * trechos com as coordenadas vão para a nuvem e o código aparece para passar ao agente.
 */
async function criarProjeto(original: Blob, nome: string): Promise<void> {
  const c = campanhaAtual();
  if (!c) {
    status('Escolha uma campanha antes de criar um projeto.');
    return;
  }
  status('Abrindo a imagem…');
  let fonte: ImageBitmap;
  let img;
  try {
    fonte = await createImageBitmap(original);
    img = await carregarImagem(original, mesa.ladoMaximoDeTextura);
  } catch {
    status('Não foi possível abrir a imagem.');
    return;
  }
  const achado = detectarGridNoCanvas(img.canvas, img.larguraPx);
  const sugerido = achado?.confiavel ? achado.alinhamento : alinhamentoInicial(fonte.width);
  const ok = await confirmarGrid(fonte, img.canvas, nome, sugerido, !!achado?.confiavel);
  if (!ok) {
    fonte.close();
    status('Projeto cancelado.');
    return;
  }
  const referenciaDoProjeto: ImagemPiso = {
    chave: novoId(),
    larguraPx: fonte.width,
    alturaPx: fonte.height,
    alinhamento: ok.alinhamento,
  };
  const { largura, altura } = tamanhoDoProjeto(referenciaDoProjeto);
  const m: Mapa = {
    ...criarMapa(ok.nome),
    largura,
    altura,
    pisoDesenhado: '',
    resolucaoPiso: 2,
    projeto: { codigo: '', referencia: referenciaDoProjeto },
    comentarios: [],
  };
  await exibirMapa(m, null, original, null);
  mesa.definirVista('cima');
  mesa.enquadrar(false);
  salvamento.iniciar(c, m.id, 0, true);
  mostrarReferencia.checked = true;
  referencia?.close();
  referencia = fonte;
  referenciaDe = original;
  redesenharPisoDoMestre();
  try {
    await salvamento.salvar();
    if (salvamento.estado !== 'salvo') throw new Error('o mapa não foi salvo na nuvem');
    const { arquivos } = await gerarArquivosDoProjeto(
      fonte,
      ok.alinhamento,
      largura,
      altura,
      (f, t) => status(`Preparando os trechos para o agente… ${f} de ${t}`),
    );
    let n = 0;
    for (const [nomeArquivo, dados] of arquivos) {
      status(`Enviando os trechos… ${++n} de ${arquivos.size}`);
      await nuvem.enviarArquivoDoProjeto(c, m.id, nomeArquivo, dados);
    }
    const { codigo } = await nuvem.registrarProjeto(c, m.id);
    if (mapa?.id === m.id && mapa.projeto)
      alterarMapa(
        { ...mapa, projeto: { ...mapa.projeto, codigo } },
        `Projeto “${ok.nome}” criado (${largura} × ${altura} quadrados). Código para o agente: ${codigo}.`,
      );
    $<HTMLDetailsElement>('painel-projeto').open = true;
  } catch (e) {
    status(
      `Não foi possível preparar o projeto: ${e instanceof Error ? e.message : String(e)}. Tente de novo.`,
    );
  }
}

async function projetoDeExemplo(): Promise<void> {
  const canvas = desenharMapaDeExemplo();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'));
  if (!blob) return;
  const quando = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  await criarProjeto(blob, `Projeto de exemplo ${quando}`);
}

const arquivoProjeto = $<HTMLInputElement>('arquivo-projeto');
arquivoProjeto.addEventListener('change', () => {
  const f = arquivoProjeto.files?.[0];
  if (f) void criarProjeto(f, f.name.replace(/\.[^.]+$/, ''));
  arquivoProjeto.value = '';
});

function comentarEm(p: XY): void {
  comentando = false;
  document.body.classList.remove('comentando');
  atualizarInterface();
  if (!mapa?.projeto) return;
  const texto = window.prompt('Comentário para o agente de IA (o que está errado aqui?):')?.trim();
  if (!texto) {
    status('Comentário cancelado.');
    return;
  }
  const novo: Comentario = {
    id: novoId(),
    x: Math.round(p.x * 100) / 100,
    y: Math.round(p.y * 100) / 100,
    texto: texto.slice(0, 1000),
    criadoEm: Date.now(),
    resolvido: false,
  };
  const n = (mapa.comentarios ?? []).length + 1;
  alterarMapa(
    { ...mapa, comentarios: [...(mapa.comentarios ?? []), novo] },
    `Comentário C${n} deixado. Peça ao agente para ver os comentários do projeto.`,
  );
}

$('comentar').addEventListener('click', () => {
  comentando = !comentando;
  document.body.classList.toggle('comentando', comentando);
  if (comentando) {
    editor.cancelar();
    status('Clique no ponto do mapa para deixar o comentário.');
  }
  atualizarInterface();
});

$('copiar-codigo').addEventListener('click', () => {
  const codigo = mapa?.projeto?.codigo;
  if (codigo)
    void navigator.clipboard.writeText(codigo).then(() => status(`Código ${codigo} copiado.`));
});

function atualizarPainelDoProjeto(): void {
  const proj = mapa?.projeto;
  const painelProjeto = $<HTMLDetailsElement>('painel-projeto');
  painelProjeto.hidden = !proj;
  if (!proj || !mapa) return;
  $('codigo-projeto').textContent = proj.codigo || 'preparando…';
  $('codigo-projeto-frase').textContent = proj.codigo || '…';
  $('comentar').setAttribute('aria-pressed', String(comentando));
  const lista = $('lista-comentarios');
  const comentarios = mapa.comentarios ?? [];
  const assinatura = JSON.stringify(comentarios);
  if (lista.dataset.assinatura === assinatura) return;
  lista.dataset.assinatura = assinatura;
  lista.replaceChildren(
    ...comentarios.map((k) => {
      const li = document.createElement('li');
      li.append(`${k.texto} — ${k.resolvido ? 'resolvido' : 'em aberto'}`);
      if (k.resposta) {
        const r = document.createElement('span');
        r.className = 'resposta';
        r.textContent = `Agente: ${k.resposta}`;
        li.append(r);
      }
      const apagar = document.createElement('button');
      apagar.type = 'button';
      apagar.className = 'discreto';
      apagar.textContent = 'Apagar';
      apagar.addEventListener('click', () => {
        if (!mapa) return;
        alterarMapa(
          { ...mapa, comentarios: (mapa.comentarios ?? []).filter((q) => q.id !== k.id) },
          'Comentário apagado.',
        );
      });
      li.append(' ', apagar);
      return li;
    }),
  );
}

/** Acesso do agente: tokens pessoais. */
async function atualizarTokens(): Promise<void> {
  const lista = $('lista-tokens');
  try {
    const tokens = await nuvem.tokensDoAgente();
    lista.replaceChildren(
      ...tokens.map((t) => {
        const li = document.createElement('li');
        const uso = t.ultimoUso
          ? `usado em ${new Date(t.ultimoUso).toLocaleString('pt-BR')}`
          : 'nunca usado';
        li.append(`${t.nome} (${uso})`);
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = 'Revogar';
        b.addEventListener('click', () => {
          if (!window.confirm(`Revogar o token “${t.nome}”? O agente que usa ele perde o acesso.`))
            return;
          void nuvem.revogarTokenDoAgente(t.id).then(atualizarTokens);
        });
        li.append(b);
        return li;
      }),
    );
  } catch (e) {
    lista.replaceChildren(e instanceof Error ? e.message : 'Não foi possível listar os tokens.');
  }
}
$('acesso-agente').addEventListener('toggle', () => {
  if ($<HTMLDetailsElement>('acesso-agente').open) void atualizarTokens();
});
$('criar-token').addEventListener('click', () => {
  void (async () => {
    try {
      const t = await nuvem.criarTokenDoAgente('Agente de IA');
      const pre = $('token-novo');
      const endereco = `${location.origin}/mcp`;
      pre.textContent =
        `Claude Code (rode no terminal):\nclaude mcp add --transport http fog3d ${endereco} --header "Authorization: Bearer ${t.token}"\n\n` +
        `Outros clientes MCP: endereço ${endereco} (HTTP), cabeçalho Authorization: Bearer ${t.token}\n\n` +
        'O token só aparece agora. Guarde-o como uma senha; para cortar o acesso, revogue-o abaixo.';
      pre.hidden = false;
      await atualizarTokens();
    } catch (e) {
      status(e instanceof Error ? e.message : 'Não foi possível criar o token.');
    }
  })();
});

/**
 * O agente grava o mapa pela nuvem: com o projeto aberto e nada esperando para salvar, o Modo DM confere a
 * versão a cada 3 s e, se mudou, troca pelo estado novo (dá para desfazer).
 */
async function verificarAgente(): Promise<void> {
  const m = mapa;
  const c = campanhaAtual();
  if (!m?.projeto || !c || document.visibilityState !== 'visible') return;
  if (!salvamento.ocioso || salvamento.mapaAtual !== m.id) return;
  const { versao } = await nuvem.versaoDoMapa(c, m.id);
  if (versao <= salvamento.versaoNaNuvem) return;
  const remoto = await nuvem.mapa(c, m.id);
  if (mapa !== m || !salvamento.ocioso) return;
  historico.registrar(m);
  mapa = remoto.mapa;
  salvamento.iniciar(c, m.id, remoto.versao, false);
  mostrarMapa(mapa);
  atualizarInterface();
  status(`O mapa foi atualizado na nuvem pelo agente (versão ${remoto.versao}). Ctrl+Z desfaz.`);
}
window.setInterval(() => void verificarAgente().catch(() => undefined), 3000);

atualizarInterface();
void (async () => {
  // Aberto pelo "Abrir em 3D" do cloud: recebe o mapa antes de qualquer coisa (o login pode recarregar a
  // página e cortar a ligação com a aba do cloud).
  if (new URLSearchParams(location.search).has('de')) {
    status('Recebendo o mapa do fog-of-war…');
    const recebido = await receberDoFow();
    status(
      recebido
        ? 'Mapa do fog-of-war recebido. Entre, se preciso, e escolha a campanha para onde ele vai.'
        : 'O mapa do fog-of-war não chegou. Clique de novo em Abrir em 3D, sem fechar a aba do fog-of-war.',
    );
  }
  await inicio.mostrar();
})();

// Só no ambiente local: acesso para inspecionar a cena pelo console do navegador.
if (import.meta.env.DEV)
  Object.assign(window, {
    __fog: {
      mesa,
      editor,
      salvamento,
      nevoa,
      mapa: () => mapa,
      alterar: alterarMapa,
      escondida: (id: string) => escondidas.has(id),
      comentarEm,
    },
  });
