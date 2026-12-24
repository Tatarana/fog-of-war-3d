/**
 * Ferramentas do agente de IA (etapa 6), servidas pelo MCP em /mcp. Elas suprem o que a IA faz mal:
 * a escala vem do grid confirmado pelo mestre, os trechos trazem as coordenadas escritas, `medir` faz a conta,
 * `conferir` desenha a planta por cima da imagem e as edições são operações validadas, nunca o mapa inteiro.
 */
import type { Usuario } from '../shared/api';
import { codificarPng, inflarRaw } from '../shared/png';
import {
  CONTEXTO_DO_TRECHO,
  QUADRADOS_POR_TRECHO,
  nomeDoTrecho,
  trechoDoQuadrado,
  type ManifestoDoProjeto,
  type TrechoDoProjeto,
} from '../shared/projeto-ia';
import {
  disco,
  larguraDoTexto,
  linha,
  preencherRetangulo,
  recortarAmpliado,
  texto,
  type Cor,
  type Imagem,
} from '../shared/raster';
import {
  celulasDoPiso,
  contarPiso,
  contarPocos,
  lerPisoDesenhado,
  pocosPorCelula,
  resolucaoDoPiso,
} from '../motor/piso-desenhado';
import { medidasDaPeca } from '../motor/pecas';
import { TIPOS_DE_POCO, type TipoPoco } from '../motor/tipos';
import {
  DIAMETRO_DA_COLUNA,
  ErroDePlanta,
  MAX_OPERACOES,
  TIPOS_DE_PORTA_DO_AGENTE,
  aplicarOperacoes,
  descreverPlanta,
  plantaVazia,
  problemasDaPlanta,
  regioesDoPiso,
} from '../motor/projeto';
import type { Mapa, Ponto } from '../motor/tipos';
import {
  MapaMudou,
  ProjetoNaoEncontrado,
  abrirProjeto,
  gravarDoAgente,
  lerArquivoDoProjeto,
  lerManifesto,
  projetosDoUsuario,
  type ProjetoAberto,
} from './agente';
import {
  campanhasDoMestre,
  criarPreparo,
  lerPreparo,
  lerRegua,
  prepararGrid,
  type Preparo,
} from './preparo';
import type { PedidoDeGrid, ResultadoDoPreparo } from '../shared/preparo';
import { PX_POR_QUADRADO_MINIMO } from '../motor/mapa';
import {
  ErroFerramenta,
  type Ferramenta,
  type InfoServidor,
  type ResultadoFerramenta,
} from './mcp/protocolo';

export interface ContextoDoAgente {
  env: Env;
  usuario: Usuario;
}

const texto1 = (t: string): ResultadoFerramenta => ({ content: [{ type: 'text', text: t }] });

function base64(bytes: Uint8Array): string {
  let s = '';
  const passo = 0x8000;
  for (let i = 0; i < bytes.length; i += passo)
    s += String.fromCharCode(...bytes.subarray(i, i + passo));
  return btoa(s);
}

async function projeto(
  ctx: ContextoDoAgente,
  args: Record<string, unknown>,
): Promise<ProjetoAberto> {
  try {
    return await abrirProjeto(ctx.env, ctx.usuario, String(args['projeto'] ?? ''));
  } catch (e) {
    if (!(e instanceof ProjetoNaoEncontrado)) throw e;
    // Criado pelo agente e ainda sem mapa: diz o passo que falta.
    const p = await lerPreparo(ctx.env, ctx.usuario, String(args['projeto'] ?? ''));
    if (p && p.estado !== 'pronto') throw new ErroFerramenta(oQueFalta(p));
    throw new ErroFerramenta(e.message);
  }
}

const oQueFalta = (p: Preparo): string =>
  p.estado === 'sem_imagem'
    ? `O projeto ${p.codigo} (“${p.nome}”) ainda não tem imagem: envie-a pelo endereço que criar_projeto devolveu. Se ele venceu, chame criar_projeto de novo.`
    : `O projeto ${p.codigo} (“${p.nome}”) ainda não tem grid: chame definir_grid.`;

/* ---------- criação do projeto e grid ---------- */

const doisNumeros = (v: unknown, nome: string): [number, number] => {
  if (Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(n)))
    return [Number(v[0]), Number(v[1])];
  throw new ErroFerramenta(`“${nome}” precisa ser [x, y], em pixels da imagem original.`);
};

/** Lê o grid que o agente pediu; `null` = a página procura sozinha. */
function lerPedidoDeGrid(args: Record<string, unknown>): PedidoDeGrid | null {
  const temMarca = ['de', 'ate', 'quadrados'].some((k) => args[k] !== undefined);
  const temExato = ['lado', 'origem'].some((k) => args[k] !== undefined);
  if (temMarca && temExato)
    throw new ErroFerramenta('Use “de/ate/quadrados” ou “lado/origem”, não os dois.');
  if (temExato) {
    const lado = Number(args['lado']);
    if (!(lado >= PX_POR_QUADRADO_MINIMO))
      throw new ErroFerramenta(`“lado” precisa ser de ${PX_POR_QUADRADO_MINIMO} px ou mais.`);
    const [ox, oy] = doisNumeros(args['origem'], 'origem');
    const fase = (o: number): number => ((o % lado) + lado) % lado;
    return {
      tipo: 'exato',
      alinhamento: { pxPorQuadrado: lado, origemX: fase(ox), origemY: fase(oy) },
    };
  }
  if (!temMarca) return null;
  const de = doisNumeros(args['de'], 'de');
  const ate = doisNumeros(args['ate'], 'ate');
  const quadrados = args['quadrados'] === undefined ? 1 : Number(args['quadrados']);
  const lado = Math.max(Math.abs(ate[0] - de[0]), Math.abs(ate[1] - de[1])) / quadrados;
  if (!(lado >= PX_POR_QUADRADO_MINIMO))
    throw new ErroFerramenta(
      `Com essa marca, cada quadrado teria ${lado.toFixed(1)} px. Marque cantos mais distantes ou confira “quadrados”.`,
    );
  return { tipo: 'marca', de, ate, quadrados };
}

const COMO_CORRIGIR =
  'Para marcar o grid, chame definir_grid com “de” e “ate” (dois cantos opostos de uma sala ou área reta, em pixels da imagem ORIGINAL) e “quadrados” (quantos quadrados cabem no lado maior dessa área). Quanto maior a área, mais preciso. O Fog refina o resultado pela imagem.';

const ORIGENS: Record<Extract<ResultadoDoPreparo, { tipo: 'pronto' }>['origem'], string> = {
  achado: 'achado sozinho na imagem',
  marca: 'a partir da sua marca, refinado pela imagem',
  marca_sem_refino:
    'direto da sua marca; não deu para refinar pela imagem, então confira com cuidado',
  exato: 'com os valores exatos que você passou',
};

async function mostrarGrid(ctx: ContextoDoAgente, codigo: string): Promise<ResultadoFerramenta> {
  const pr = await lerPreparo(ctx.env, ctx.usuario, codigo);
  const r = pr?.resultado_json ? (JSON.parse(pr.resultado_json) as ResultadoDoPreparo) : null;
  if (!pr || !r)
    throw new ErroFerramenta('O preparo ainda não terminou. Chame definir_grid de novo.');
  if (r.tipo === 'erro')
    throw new ErroFerramenta(`Não foi possível preparar a imagem: ${r.mensagem} ${COMO_CORRIGIR}`);
  if (r.tipo === 'sem_grid') {
    const regua = await lerRegua(ctx.env, pr);
    return {
      content: [
        {
          type: 'text',
          text: `Não achei o grid sozinho. A imagem tem ${r.larguraPx} × ${r.alturaPx} px; abaixo ela aparece com uma régua em pixels da imagem original. ${COMO_CORRIGIR} Se o mapa não tiver quadrados desenhados, pergunte ao usuário o tamanho de alguma sala.`,
        },
        ...(regua ? [{ type: 'image' as const, data: base64(regua), mimeType: 'image/jpeg' }] : []),
      ],
    };
  }
  const p = await projeto(ctx, { projeto: codigo });
  const man = await lerManifesto(ctx.env, p);
  // O erro do lado se acumula: um grid torto aparece longe da origem. Os trechos cortados pela borda quase não
  // têm linhas para comparar, então vale o maior deles e, entre os iguais, o mais distante.
  const area = (t: TrechoDoProjeto): number => (t.x1 - t.x0) * (t.y1 - t.y0);
  const longe = man.trechos.reduce((a, t) =>
    area(t) > area(a) || (area(t) === area(a) && t.x0 + t.y0 >= a.x0 + a.y0) ? t : a,
  );
  const [geral, canto] = await Promise.all([
    lerArquivoDoProjeto(ctx.env, p, 'visao-geral.jpg'),
    lerArquivoDoProjeto(ctx.env, p, nomeDoTrecho(longe.i, longe.j, 'jpg')),
  ]);
  const al = r.alinhamento;
  const content: ResultadoFerramenta['content'] = [
    {
      type: 'text',
      text: [
        `Projeto ${p.codigo} (“${p.mapa.nome}”, campanha ${p.campanhaNome}): ${p.mapa.largura} × ${p.mapa.altura} quadrados.`,
        `Grid ${ORIGENS[r.origem]}: ${al.pxPorQuadrado.toFixed(2)} px por quadrado, origem [${al.origemX.toFixed(1)}, ${al.origemY.toFixed(1)}] px, na imagem de ${r.larguraPx} × ${r.alturaPx} px.`,
        'Confira antes de montar: na visão geral (linhas de 5 em 5) e no trecho ampliado, longe da origem, as linhas azuis precisam cair sobre as linhas desenhadas no mapa. Olhe se elas não estão no dobro ou na metade do tamanho, nem deslocadas.',
        `Se estiverem certas, siga com abrir_projeto. ${COMO_CORRIGIR} Depois que houver algo montado, o grid não muda mais.`,
      ].join('\n\n'),
    },
  ];
  for (const img of [geral, canto])
    if (img) content.push({ type: 'image', data: base64(img), mimeType: 'image/jpeg' });
  return { content };
}

const PROJETO = {
  type: 'string',
  description:
    'Código do projeto (6 letras e números, como K7QM2X) ou o nome do mapa, como o usuário disse.',
};
const PONTO = {
  type: 'array',
  items: { type: 'number' },
  description:
    '[x, y] em linhas do grid: inteiros ou, nos projetos com meio quadrado, meias linhas (ex.: 5.5). (0, 0) é o canto de cima à esquerda; x cresce para a direita, y para baixo.',
};

const MANUAL = `Como montar o mapa (todas as coordenadas são LINHAS do grid):
- O mapa tem largura × altura quadrados; x vai de 0 a largura, y de 0 a altura. O quadrado (x, y) fica entre as linhas x e x+1, y e y+1.
- Não conte quadrados a olho: use ver_trecho, que mostra 10 × 10 quadrados (mais 1 de contexto em volta) com o número de cada linha escrito nas margens. Leia o número da linha onde a parede ou a borda da sala está.
- Detalhes finos (portas desenhadas como um traço fino no vão da parede, grades, janelas, alavancas) somem no ver_trecho quando a imagem é pequena. Use ampliar (lupa de 2 a 5 quadrados) em cada parede entre cômodos e em cada cômodo que pareça fechado, antes de concluir que não há porta. Um cômodo sem nenhuma saída quase sempre tem uma porta que você ainda não viu.
- Meias linhas: em mapas reais é comum a parede ficar no MEIO de um quadrado, e não sobre uma linha. Nos projetos com meio quadrado (abrir_projeto avisa), use x,5: uma parede no meio entre as linhas 5 e 6 está em 5.5. Os tracinhos nas margens de ver_trecho marcam as meias linhas. Para cada parede, olhe se o centro dela está SOBRE a linha numerada ou ENTRE duas linhas; não arredonde. O piso vai até o centro da parede.
- Piso: operação “piso” com “de” e “ate” = cantos opostos do retângulo (linhas). Ex.: uma sala que ocupa os quadrados de x 2 a 9 e y 3 a 7 é {op:"piso", de:[2,3], ate:[10,8]}. Salas em L ou irregulares = vários retângulos. Corredores também são piso.
- Paredes da borda do piso (piso encostado no vazio/rocha) nascem sozinhas. NÃO desenhe essas.
- Quando duas áreas de piso se encostam (sala e corredor lado a lado, duas salas vizinhas), não há parede entre elas até você pôr: use {op:"parede", de, ate} sobre a linha que as separa, menos onde há porta ou passagem aberta.
- Portas: {op:"porta", de, ate, tipo} sobre a linha da parede (normalmente 1 quadrado de largura). A porta abre o vão sozinha. Tipos: ${TIPOS_DE_PORTA_DO_AGENTE.join(', ')}.
- Colunas e estátuas (redondas ou quadradas, soltas ou encostadas na parede) NÃO são parede nem vazio: use {op:"coluna", em:[x, y], diametro}, com o CENTRO dela em quadrados (ex.: uma coluna no meio do quadrado 4,7 = em:[4.5, 7.5]) e o diâmetro em quadrados (padrão ${DIAMETRO_DA_COLUNA}). Ela vira uma coluna cilíndrica que ocupa o lugar e bloqueia a visão. O piso continua por baixo dela: não abra buraco no piso para a coluna.
- Lava, água funda e abismos são POÇOS: {op:"poco", de, ate, tipo} (tipos: ${TIPOS_DE_POCO.join(', ')}). O poço é chão aberto, sem parede em volta: deixa ver através, mas não se anda por ele. Não use “vazio” para eles (vazio vira rocha maciça). Formas irregulares = vários retângulos, como o piso.
- “abrir” tira paredes de um trecho (passagem sem porta). “vazio” tira piso. “apagar” remove parede, porta ou coluna pelo id (porta apagada vira parede). “mudar_porta” muda tipo/aberta/trancada.
- Todas as operações de uma chamada valem juntas ou nenhuma vale: se uma tiver erro, a resposta diz qual e nada muda.
- Depois de montar, use conferir em cada trecho: a planta aparece desenhada por cima da imagem (verde = piso, vermelho = parede da borda, laranja = parede avulsa, azul = porta, roxo = porta secreta, ciano = coluna, laranja-claro hachurado = poço, amarelo = comentário do mestre). Corrija o que não bate.
- Dúvidas que a imagem não responde (ex.: se uma escada sobe ou desce, se um desenho é porta ou janela), pergunte ao usuário no chat, todas de uma vez.
- O mestre pode corrigir à mão no Fog 3D e deixar comentários em pontos do mapa. Antes de mexer de novo, chame ver_mapa e ver_comentarios: trabalhe sobre o estado atual, não apague o que o mestre fez, e responda cada comentário com responder_comentario.`;

export const INFO_DO_SERVIDOR: InfoServidor = {
  nome: 'fog-of-war-3d',
  versao: '0.8.0',
  instrucoes: `Fog of War 3D: você transforma um mapa 2D em mapa 3D fiel à imagem: piso, paredes, portas, colunas e poços, com a medida exata.\n\nSe o usuário deu um arquivo de imagem: criar_projeto, envie o arquivo com o comando que ele devolve, definir_grid, confira o grid e siga com abrir_projeto. Se deu o código ou o nome de um projeto que já existe: comece com abrir_projeto. No fim, passe ao usuário o link do Fog 3D.\n\n${MANUAL}`,
};

/* ---------- desenho da conferência ---------- */

const COR_PISO: Cor = [40, 220, 90, 80];
const COR_PAREDE_AUTO: Cor = [235, 40, 40, 255];
const COR_PAREDE: Cor = [255, 150, 0, 255];
const COR_PORTA: Cor = [40, 120, 255, 255];
const COR_SECRETA: Cor = [190, 60, 255, 255];
const COR_COMENTARIO: Cor = [255, 220, 0, 255];
const COR_COLUNA: Cor = [0, 230, 255, 255];
const COR_POCO: Record<TipoPoco, Cor> = {
  lava: [255, 120, 0, 150],
  agua: [40, 140, 255, 150],
  abismo: [20, 20, 20, 170],
};
const COR_GRID: Cor = [0, 255, 255, 90];
const COR_ROTULO: Cor = [255, 255, 255, 255];
const FUNDO_ROTULO: Cor = [0, 0, 0, 200];

function desenharPlanta(
  img: Imagem,
  t: TrechoDoProjeto,
  man: ManifestoDoProjeto,
  m: Mapa,
): string[] {
  const s = man.pxPorQuadrado;
  const px = (x: number): number => man.margemPx + (x - t.x0) * s;
  const py = (y: number): number => man.margemPx + (y - t.y0) * s;
  // Grid fraco (os trechos novos vêm sem linhas; nos antigos ele só reforça as que já estão lá).
  for (let x = t.x0; x <= t.x1; x++)
    preencherRetangulo(img, px(x), py(t.y0), px(x) + 1, py(t.y1), COR_GRID);
  for (let y = t.y0; y <= t.y1; y++)
    preencherRetangulo(img, px(t.x0), py(y), px(t.x1), py(y) + 1, COR_GRID);
  const bits = lerPisoDesenhado(m);
  const { r, colunas } = celulasDoPiso(m);
  for (let cy = t.y0 * r; cy < t.y1 * r; cy++)
    for (let cx = t.x0 * r; cx < t.x1 * r; cx++)
      if (bits[cy * colunas + cx])
        preencherRetangulo(
          img,
          px(cx / r),
          py(cy / r),
          px((cx + 1) / r),
          py((cy + 1) / r),
          COR_PISO,
        );
  // Poços: hachura na cor do tipo, por cima do verde.
  const pocos = pocosPorCelula(m);
  for (let cy = t.y0 * r; cy < t.y1 * r; cy++)
    for (let cx = t.x0 * r; cx < t.x1 * r; cx++) {
      const tipo = pocos[cy * colunas + cx];
      if (!tipo) continue;
      const [x0, y0, x1, y1] = [px(cx / r), py(cy / r), px((cx + 1) / r), py((cy + 1) / r)];
      preencherRetangulo(img, x0, y0, x1, y1, COR_POCO[tipo]);
      for (let d = 0; d < x1 - x0; d += 6)
        linha(img, x0 + d, y0, x0, y0 + d, 1, [255, 255, 255, 120]);
    }
  const dentro = (a: Ponto, b: Ponto): boolean =>
    Math.max(a[0], b[0]) >= t.x0 &&
    Math.min(a[0], b[0]) <= t.x1 &&
    Math.max(a[1], b[1]) >= t.y0 &&
    Math.min(a[1], b[1]) <= t.y1;
  for (const w of m.paredes)
    if (dentro(w.a, w.b))
      linha(
        img,
        px(w.a[0]),
        py(w.a[1]),
        px(w.b[0]),
        py(w.b[1]),
        4,
        w.auto ? COR_PAREDE_AUTO : COR_PAREDE,
      );
  const legendas: string[] = [];
  m.portas.forEach((d, n) => {
    if (!dentro(d.a, d.b)) return;
    linha(
      img,
      px(d.a[0]),
      py(d.a[1]),
      px(d.b[0]),
      py(d.b[1]),
      8,
      d.secreta ? COR_SECRETA : COR_PORTA,
    );
    const rotulo = `P${n + 1}`;
    texto(
      img,
      (px(d.a[0]) + px(d.b[0])) / 2 + 6,
      (py(d.a[1]) + py(d.b[1])) / 2 + 6,
      rotulo,
      1,
      COR_ROTULO,
      FUNDO_ROTULO,
    );
    legendas.push(
      `${rotulo} = porta ${d.id} de [${d.a.join(', ')}] a [${d.b.join(', ')}] (${d.secreta ? 'secreta' : d.tipo})`,
    );
  });
  let nColuna = 0;
  for (const p of m.pecas) {
    if (p.modelo !== 'coluna') continue;
    nColuna++;
    if (p.x < t.x0 || p.x > t.x1 || p.y < t.y0 || p.y > t.y1) continue;
    const raio = (medidasDaPeca(p).largura / 2) * s;
    disco(img, px(p.x), py(p.y), raio, [0, 230, 255, 110]);
    for (let a = 0; a < 48; a++) {
      const a0 = (a / 48) * 2 * Math.PI;
      const a1 = ((a + 1) / 48) * 2 * Math.PI;
      linha(
        img,
        px(p.x) + Math.cos(a0) * raio,
        py(p.y) + Math.sin(a0) * raio,
        px(p.x) + Math.cos(a1) * raio,
        py(p.y) + Math.sin(a1) * raio,
        3,
        COR_COLUNA,
      );
    }
    const rotulo = `K${nColuna}`;
    texto(img, px(p.x) + raio + 3, py(p.y) - 4, rotulo, 1, COR_ROTULO, FUNDO_ROTULO);
    legendas.push(
      `${rotulo} = coluna ${p.id} em [${p.x}, ${p.y}], diâmetro ${medidasDaPeca(p).largura}`,
    );
  }
  (m.comentarios ?? []).forEach((c, n) => {
    if (c.resolvido || c.x < t.x0 || c.x > t.x1 || c.y < t.y0 || c.y > t.y1) return;
    disco(img, px(c.x), py(c.y), 9, COR_COMENTARIO);
    texto(img, px(c.x) + 11, py(c.y) - 4, `C${n + 1}`, 1, COR_ROTULO, FUNDO_ROTULO);
    legendas.push(
      `C${n + 1} = comentário ${c.id} em [${c.x.toFixed(1)}, ${c.y.toFixed(1)}]: “${c.texto}”`,
    );
  });
  return legendas;
}

function exigirQuadrado(args: Record<string, unknown>, m: Mapa): [number, number] {
  const x = Math.floor(Number(args['x']));
  const y = Math.floor(Number(args['y']));
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    x < 0 ||
    y < 0 ||
    x >= m.largura ||
    y >= m.altura
  )
    throw new ErroFerramenta(
      `x e y precisam ser um quadrado do mapa (x de 0 a ${m.largura - 1}, y de 0 a ${m.altura - 1}).`,
    );
  return [x, y];
}

function trechoOuErro(man: ManifestoDoProjeto, x: number, y: number): TrechoDoProjeto {
  const t = trechoDoQuadrado(man, x, y);
  if (!t) throw new ErroFerramenta('Esse trecho não existe neste projeto.');
  return t;
}

const descricaoDoTrecho = (t: TrechoDoProjeto): string =>
  `Trecho ${t.i},${t.j}: linhas x de ${t.x0} a ${t.x1} e y de ${t.y0} a ${t.y1} (miolo x ${t.i * QUADRADOS_POR_TRECHO}–${(t.i + 1) * QUADRADOS_POR_TRECHO}, y ${t.j * QUADRADOS_POR_TRECHO}–${(t.j + 1) * QUADRADOS_POR_TRECHO}, com ${CONTEXTO_DO_TRECHO} quadrado de contexto em volta).`;

function listaDeTrechos(man: ManifestoDoProjeto): string {
  return man.trechos
    .map(
      (t) =>
        `- ${t.i},${t.j}: x ${t.x0}–${t.x1}, y ${t.y0}–${t.y1} (peça com x=${t.i * QUADRADOS_POR_TRECHO}, y=${t.j * QUADRADOS_POR_TRECHO})`,
    )
    .join('\n');
}

function resumo(m: Mapa): string {
  const piso = contarPiso(m);
  const regioes = regioesDoPiso(m);
  const pocos = Object.entries(contarPocos(m))
    .map(([t, n]) => `${t} ${n}`)
    .join(', ');
  const colunas = m.pecas.filter((p) => p.modelo === 'coluna').length;
  return `${m.largura} × ${m.altura} quadrados; piso: ${piso} quadrados em ${regioes.length} região(ões); paredes: ${m.paredes.length} trechos (${m.paredes.filter((w) => !w.auto).length} avulsas); portas: ${m.portas.length}; colunas: ${colunas}; poços: ${pocos || 'nenhum'}.`;
}

/* ---------- ferramentas ---------- */

export const FERRAMENTAS: readonly Ferramenta<ContextoDoAgente>[] = [
  {
    name: 'listar_projetos',
    title: 'Listar projetos',
    description:
      'Lista os projetos de IA que você pode montar (código, nome do mapa, campanha, tamanho).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async executar(_args, ctx) {
      const lista = await projetosDoUsuario(ctx.env, ctx.usuario);
      if (!lista.length)
        return texto1(
          'Nenhum projeto. Crie um com criar_projeto, a partir do arquivo de imagem do usuário.',
        );
      return texto1(
        lista
          .map(
            (p) =>
              `- ${p.codigo}: “${p.nome}” (campanha ${p.campanha}), ${p.largura} × ${p.altura} quadrados`,
          )
          .join('\n'),
      );
    },
  },
  {
    name: 'criar_projeto',
    title: 'Criar projeto',
    description:
      'Cria um projeto a partir de um arquivo de imagem do usuário e devolve o código e o comando para enviar o arquivo. A imagem não passa por aqui: você a envia com um comando no computador onde ela está. Depois, chame definir_grid.',
    inputSchema: {
      type: 'object',
      properties: {
        nome: { type: 'string', description: 'Nome do mapa, como o usuário o chama.' },
        campanha: {
          type: 'string',
          description:
            'Nome ou id da campanha. Pode faltar se o usuário só tiver uma; se houver várias, a resposta as lista: pergunte ao usuário.',
        },
      },
      required: ['nome'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    async executar(args, ctx) {
      const nome = String(args['nome']).trim().slice(0, 80);
      if (!nome) throw new ErroFerramenta('Informe o nome do mapa.');
      const campanhas = await campanhasDoMestre(ctx.env, ctx.usuario);
      if (!campanhas.length)
        throw new ErroFerramenta(
          'O usuário não é mestre de nenhuma campanha. Ele precisa criar uma no Fog 3D antes.',
        );
      const lista = campanhas.map((c) => `“${c.nome}” (${c.id})`).join('; ');
      const pedida = String(args['campanha'] ?? '').trim();
      const achadas = pedida
        ? campanhas.filter((c) => c.id === pedida || c.nome.toLowerCase() === pedida.toLowerCase())
        : campanhas;
      if (achadas.length !== 1)
        throw new ErroFerramenta(
          `${!pedida ? 'Há mais de uma campanha' : achadas.length ? `Mais de uma campanha se chama “${pedida}”: use o id` : `Não achei a campanha “${pedida}”`}. Pergunte ao usuário em qual criar: ${lista}.`,
        );
      const c = achadas[0]!;
      const { codigo, envio } = await criarPreparo(ctx.env, ctx.usuario, c.id, nome);
      return texto1(
        [
          `Projeto ${codigo} (“${nome}”) reservado na campanha “${c.nome}”.`,
          `Agora envie o arquivo original (PNG, JPEG ou WebP, até 20 MB), sem redimensionar. O endereço serve uma vez e vale 30 minutos:\n\ncurl -X PUT --data-binary "@CAMINHO_DO_ARQUIVO" "${envio}"\n\nNo PowerShell, use curl.exe no lugar de curl.`,
          `Depois, chame definir_grid com projeto = ${codigo}.`,
        ].join('\n\n'),
      );
    },
  },
  {
    name: 'definir_grid',
    title: 'Definir o grid',
    description:
      'Prepara a imagem enviada: acha o grid sozinho, mede o mapa em quadrados e devolve imagens para você conferir. Se o grid sair errado ou não for achado, chame de novo com uma marca (de, ate, quadrados) ou com os valores exatos (lado, origem). Só funciona enquanto o mapa está vazio. Leva alguns segundos.',
    inputSchema: {
      type: 'object',
      properties: {
        projeto: { type: 'string', description: 'Código que criar_projeto devolveu.' },
        de: {
          type: 'array',
          items: { type: 'number' },
          description: 'Marca: canto [x, y] de uma área reta, em pixels da imagem original.',
        },
        ate: {
          type: 'array',
          items: { type: 'number' },
          description: 'Marca: canto oposto [x, y], em pixels da imagem original.',
        },
        quadrados: {
          type: 'integer',
          minimum: 1,
          maximum: 200,
          description: 'Marca: quantos quadrados cabem no lado MAIOR da área marcada (padrão 1).',
        },
        lado: { type: 'number', description: 'Exato: lado do quadrado, em pixels.' },
        origem: {
          type: 'array',
          items: { type: 'number' },
          description: 'Exato: um cruzamento de linhas do grid [x, y], em pixels.',
        },
      },
      required: ['projeto'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    async executar(args, ctx) {
      const codigo = String(args['projeto']);
      const p = await lerPreparo(ctx.env, ctx.usuario, codigo);
      if (!p)
        throw new ErroFerramenta(
          `Nenhum projeto ${codigo} criado por você. Projetos criados no Modo DM já têm grid: use abrir_projeto.`,
        );
      if (p.estado === 'sem_imagem') throw new ErroFerramenta(oQueFalta(p));
      const pedido = lerPedidoDeGrid(args);
      if (p.estado === 'pronto') {
        const { mapa } = await projeto(ctx, { projeto: p.codigo });
        if (pedido && !plantaVazia(mapa))
          throw new ErroFerramenta(
            'O mapa já tem coisas montadas: o grid não muda mais. Para usar outro grid, crie outro projeto.',
          );
      }
      // Sem pedido novo e com resposta guardada, só mostra de novo.
      if (pedido || !p.resultado_json || p.estado === 'com_imagem') {
        // A página do link anterior ainda não respondeu: o pedido dela continua valendo.
        const pendente =
          !p.resultado_json && p.pedido_json ? (JSON.parse(p.pedido_json) as PedidoDeGrid) : null;
        const link = await prepararGrid(ctx.env, p, pedido ?? pendente);
        if (link)
          return texto1(
            `O navegador remoto não está disponível agora. Peça ao usuário para abrir este link no navegador dele e esperar a mensagem “Pronto” (vale 15 minutos):\n\n${link}\n\nDepois, chame definir_grid com projeto = ${p.codigo}, sem mais nada.`,
          );
      }
      return mostrarGrid(ctx, p.codigo);
    },
  },
  {
    name: 'abrir_projeto',
    title: 'Abrir projeto',
    description:
      'Abre o projeto: tamanho exato em quadrados (medido pelo grid da imagem), os trechos disponíveis, o estado atual e a visão geral da imagem com as linhas numeradas de 5 em 5. Comece por aqui quando o projeto já existe.',
    inputSchema: {
      type: 'object',
      properties: { projeto: PROJETO },
      required: ['projeto'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async executar(args, ctx) {
      const p = await projeto(ctx, args);
      const man = await lerManifesto(ctx.env, p);
      const geral = await lerArquivoDoProjeto(ctx.env, p, 'visao-geral.jpg');
      const comentarios = (p.mapa.comentarios ?? []).filter((c) => !c.resolvido).length;
      const txt = [
        `Projeto ${p.codigo}: “${p.mapa.nome}” (campanha ${p.campanhaNome}).`,
        `Tamanho: ${p.mapa.largura} × ${p.mapa.altura} quadrados (1 quadrado = 1,5 m). Esse tamanho é exato: vem do grid da imagem.`,
        resolucaoDoPiso(p.mapa) === 2
          ? 'Este projeto tem MEIO QUADRADO de precisão: piso, paredes e portas aceitam meias linhas (ex.: [5.5, 12]).'
          : 'Este projeto usa só linhas inteiras do grid.',
        `Estado atual: ${resumo(p.mapa)}`,
        comentarios
          ? `Há ${comentarios} comentário(s) do mestre em aberto: veja ver_comentarios.`
          : 'Sem comentários do mestre em aberto.',
        `Trechos (use ver_trecho com qualquer quadrado do miolo):\n${listaDeTrechos(man)}`,
        MANUAL,
        'A imagem abaixo é a visão geral, com linhas a cada 5 quadrados. Para ler coordenadas, use ver_trecho.',
      ].join('\n\n');
      const content: ResultadoFerramenta['content'] = [{ type: 'text', text: txt }];
      if (geral) content.push({ type: 'image', data: base64(geral), mimeType: 'image/jpeg' });
      return { content };
    },
  },
  {
    name: 'ver_trecho',
    title: 'Ver trecho da imagem',
    description:
      'Mostra, na imagem original, o trecho de 10 × 10 quadrados que contém o quadrado (x, y), com 1 quadrado de contexto em volta, o grid desenhado e o número de cada linha nas quatro margens.',
    inputSchema: {
      type: 'object',
      properties: {
        projeto: PROJETO,
        x: { type: 'integer', minimum: 0, description: 'Coluna de um quadrado dentro do trecho.' },
        y: { type: 'integer', minimum: 0, description: 'Linha de um quadrado dentro do trecho.' },
      },
      required: ['projeto', 'x', 'y'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async executar(args, ctx) {
      const p = await projeto(ctx, args);
      const man = await lerManifesto(ctx.env, p);
      const [x, y] = exigirQuadrado(args, p.mapa);
      const t = trechoOuErro(man, x, y);
      const jpg = await lerArquivoDoProjeto(ctx.env, p, nomeDoTrecho(t.i, t.j, 'jpg'));
      if (!jpg) throw new ErroFerramenta('A imagem desse trecho não foi encontrada.');
      return {
        content: [
          {
            type: 'text',
            text: `${descricaoDoTrecho(t)} Os números nas margens são as linhas do grid.`,
          },
          { type: 'image', data: base64(jpg), mimeType: 'image/jpeg' },
        ],
      };
    },
  },
  {
    name: 'medir',
    title: 'Medir',
    description:
      'Distância entre dois pontos do grid, em quadrados e em metros, e quantos quadrados cabem entre eles em cada direção.',
    inputSchema: {
      type: 'object',
      properties: { projeto: PROJETO, de: PONTO, ate: PONTO },
      required: ['projeto', 'de', 'ate'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async executar(args, ctx) {
      const p = await projeto(ctx, args);
      const ponto = (v: unknown, nome: string): Ponto => {
        if (!Array.isArray(v) || v.length !== 2 || !v.every((n) => typeof n === 'number'))
          throw new ErroFerramenta(`“${nome}” precisa ser [x, y].`);
        return v as unknown as Ponto;
      };
      const a = ponto(args['de'], 'de');
      const b = ponto(args['ate'], 'ate');
      const dx = Math.abs(b[0] - a[0]);
      const dy = Math.abs(b[1] - a[1]);
      const d = Math.hypot(dx, dy);
      const fora = [a, b].some(
        (q) => q[0] < 0 || q[1] < 0 || q[0] > p.mapa.largura || q[1] > p.mapa.altura,
      );
      return texto1(
        `De [${a.join(', ')}] a [${b.join(', ')}]: ${dx} quadrado(s) em x (${(dx * 1.5).toFixed(1)} m), ${dy} em y (${(dy * 1.5).toFixed(1)} m); em linha reta ${d.toFixed(2)} quadrados (${(d * 1.5).toFixed(1)} m).${fora ? ' Atenção: um dos pontos está fora do mapa.' : ''}`,
      );
    },
  },
  {
    name: 'ver_mapa',
    title: 'Ver o mapa montado',
    description:
      'Estado atual do mapa no Fog 3D (inclui o que o mestre corrigiu à mão): o piso em texto com régua, as paredes avulsas e as portas com ids, e os problemas encontrados (portas soltas, regiões sem saída).',
    inputSchema: {
      type: 'object',
      properties: { projeto: PROJETO },
      required: ['projeto'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async executar(args, ctx) {
      const p = await projeto(ctx, args);
      return texto1(descreverPlanta(p.mapa));
    },
  },
  {
    name: 'editar_mapa',
    title: 'Editar o mapa',
    description: `Aplica operações à planta, em ordem, todas ou nenhuma. Operações (coordenadas em linhas do grid, inteiras):
- {"op":"piso","de":[x,y],"ate":[x,y]}: retângulo de piso (cantos opostos).
- {"op":"vazio","de":[x,y],"ate":[x,y]}: tira piso.
- {"op":"parede","de":[x,y],"ate":[x,y]}: parede avulsa horizontal ou vertical (entre duas áreas de piso encostadas).
- {"op":"abrir","de":[x,y],"ate":[x,y]}: tira as paredes do trecho (passagem sem porta).
- {"op":"porta","de":[x,y],"ate":[x,y],"tipo":"madeira|ferro|grade|janela|secreta"}: porta sobre a linha da parede.
- {"op":"poco","de":[x,y],"ate":[x,y],"tipo":"lava|agua|abismo"}: poço aberto (chão sem parede em volta, que não se atravessa).
- {"op":"coluna","em":[x,y],"diametro":0.8}: coluna ou estátua, pelo CENTRO (em quadrados, ex.: [4.5, 7.5]); cilíndrica, ocupa o lugar e bloqueia a visão.
- {"op":"apagar","id":"..."}: apaga parede, porta ou coluna (porta vira parede).
- {"op":"mudar_porta","id":"...","tipo":"...","aberta":false,"trancada":false}
- {"op":"responder_comentario","id":"...","resposta":"o que você fez","resolvido":true}
As paredes da borda do piso nascem e somem sozinhas. Até ${MAX_OPERACOES} operações por chamada.`,
    inputSchema: {
      type: 'object',
      properties: {
        projeto: PROJETO,
        operacoes: {
          type: 'array',
          items: { type: 'object' },
          description: 'Lista de operações, como descrito acima.',
        },
      },
      required: ['projeto', 'operacoes'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    async executar(args, ctx) {
      for (let tentativa = 0; tentativa < 3; tentativa++) {
        const p = await projeto(ctx, args);
        let r;
        try {
          r = aplicarOperacoes(p.mapa, args['operacoes']);
        } catch (e) {
          if (e instanceof ErroDePlanta) throw new ErroFerramenta(e.message);
          throw e;
        }
        try {
          const versao = await gravarDoAgente(ctx.env, p, r.mapa, ctx.usuario);
          const problemas = problemasDaPlanta(r.mapa);
          return texto1(
            [
              `Feito (versão ${versao}): ${r.feitas.length} operação(ões).`,
              ...r.feitas.map((f) => `- ${f}`),
              `Agora: ${resumo(r.mapa)}`,
              problemas.length
                ? `Problemas:\n${problemas.map((x) => `- ${x}`).join('\n')}`
                : 'Problemas: nenhum.',
              'Confira com conferir nos trechos que mudaram.',
            ].join('\n'),
          );
        } catch (e) {
          // O mestre gravou no meio: reaplica sobre o estado novo.
          if (!(e instanceof MapaMudou)) throw e;
        }
      }
      throw new ErroFerramenta(
        'O mapa está sendo alterado no Fog 3D agora. Tente de novo em alguns segundos.',
      );
    },
  },
  {
    name: 'conferir',
    title: 'Conferir trecho',
    description:
      'Mostra o trecho da imagem original que contém o quadrado (x, y) com a planta atual desenhada por cima: verde = piso, vermelho = parede da borda, laranja = parede avulsa, azul = porta (P1, P2…), roxo = porta secreta, ciano = coluna (K1, K2…), hachura laranja/azul/preta = poço de lava/água/abismo, amarelo = comentário do mestre (C1…). Use para achar o que não bate.',
    inputSchema: {
      type: 'object',
      properties: {
        projeto: PROJETO,
        x: { type: 'integer', minimum: 0 },
        y: { type: 'integer', minimum: 0 },
      },
      required: ['projeto', 'x', 'y'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async executar(args, ctx) {
      const p = await projeto(ctx, args);
      const man = await lerManifesto(ctx.env, p);
      const [x, y] = exigirQuadrado(args, p.mapa);
      const t = trechoOuErro(man, x, y);
      const bruto = await lerArquivoDoProjeto(ctx.env, p, nomeDoTrecho(t.i, t.j, 'rgbaz'));
      if (!bruto) throw new ErroFerramenta('A imagem desse trecho não foi encontrada.');
      const rgba = await inflarRaw(bruto);
      if (rgba.length !== t.larguraPx * t.alturaPx * 4)
        throw new ErroFerramenta(
          'A imagem desse trecho está corrompida. Peça ao usuário para recriar o projeto.',
        );
      const img: Imagem = { largura: t.larguraPx, altura: t.alturaPx, rgba };
      const legendas = desenharPlanta(img, t, man, p.mapa);
      const png = await codificarPng(img.rgba, img.largura, img.altura, { comprimir: false });
      const problemas = problemasDaPlanta(p.mapa);
      return {
        content: [
          {
            type: 'text',
            text: [
              descricaoDoTrecho(t),
              ...legendas,
              problemas.length
                ? `Problemas no mapa:\n${problemas.map((q) => `- ${q}`).join('\n')}`
                : 'Problemas no mapa: nenhum.',
            ].join('\n'),
          },
          { type: 'image', data: base64(png), mimeType: 'image/png' },
        ],
      };
    },
  },
  {
    name: 'ampliar',
    title: 'Ampliar um ponto da imagem',
    description:
      'Lupa: mostra de perto (cerca de 120 px por quadrado) um pedaço de 2 a 5 quadrados de lado em volta do ponto (x, y), com as linhas inteiras do grid (contínuas, numeradas) e as meias linhas (tracejadas). Use para ver detalhes finos que somem no ver_trecho: traços de porta, grades, janelas, se a parede está sobre a linha ou na meia linha. Com planta=true, desenha também a planta atual por cima.',
    inputSchema: {
      type: 'object',
      properties: {
        projeto: PROJETO,
        x: { type: 'number', minimum: 0, description: 'Centro da lupa, em quadrados.' },
        y: { type: 'number', minimum: 0, description: 'Centro da lupa, em quadrados.' },
        lado: {
          type: 'integer',
          minimum: 2,
          maximum: 5,
          description: 'Quadrados de lado (padrão 4).',
        },
        planta: { type: 'boolean', description: 'Desenhar a planta atual por cima (padrão não).' },
      },
      required: ['projeto', 'x', 'y'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async executar(args, ctx) {
      const p = await projeto(ctx, args);
      const man = await lerManifesto(ctx.env, p);
      const [qx, qy] = exigirQuadrado(args, p.mapa);
      const cx = Number(args['x']);
      const cy = Number(args['y']);
      const lado = Math.min(5, Math.max(2, Math.round(Number(args['lado'] ?? 4)) || 4));
      const t = trechoOuErro(man, qx, qy);
      const bruto = await lerArquivoDoProjeto(ctx.env, p, nomeDoTrecho(t.i, t.j, 'rgbaz'));
      if (!bruto) throw new ErroFerramenta('A imagem desse trecho não foi encontrada.');
      const rgba = await inflarRaw(bruto);
      if (rgba.length !== t.larguraPx * t.alturaPx * 4)
        throw new ErroFerramenta(
          'A imagem desse trecho está corrompida. Peça ao usuário para recriar o projeto.',
        );
      const img: Imagem = { largura: t.larguraPx, altura: t.alturaPx, rgba };
      if (args['planta'] === true) desenharPlanta(img, t, man, p.mapa);
      // Janela em meias linhas, dentro do trecho (que já traz 1 quadrado de contexto).
      const ladoX = Math.min(lado, t.x1 - t.x0);
      const ladoY = Math.min(lado, t.y1 - t.y0);
      const x0 = Math.min(t.x1 - ladoX, Math.max(t.x0, Math.round((cx - ladoX / 2) * 2) / 2));
      const y0 = Math.min(t.y1 - ladoY, Math.max(t.y0, Math.round((cy - ladoY / 2) * 2) / 2));
      const s = man.pxPorQuadrado;
      const z = 3;
      const M = 34;
      const out = recortarAmpliado(
        img,
        man.margemPx + (x0 - t.x0) * s,
        man.margemPx + (y0 - t.y0) * s,
        ladoX * s,
        ladoY * s,
        z,
        M,
        [32, 32, 32, 255],
      );
      const S = s * z;
      // Linhas fracas por dentro (não podem esconder traços finos do desenho), fortes nas margens.
      const CIANO: Cor = [0, 255, 255, 70];
      const CIANO_FRACO: Cor = [0, 255, 255, 55];
      const MARCA: Cor = [0, 255, 255, 255];
      const BRANCO: Cor = [255, 255, 255, 255];
      for (let k = 0; k <= ladoX * 2; k++) {
        const v = x0 + k / 2;
        const px = M + Math.round(k * (S / 2));
        const inteira = Number.isInteger(v);
        for (let py = M; py < out.altura - M; py++)
          if (inteira || Math.floor((py - M) / 6) % 2 === 0)
            preencherRetangulo(out, px, py, px + 1, py + 1, inteira ? CIANO : CIANO_FRACO);
        const tam = inteira ? 8 : 4;
        preencherRetangulo(out, px, M - tam, px + 1, M, MARCA);
        preencherRetangulo(out, px, out.altura - M, px + 1, out.altura - M + tam, MARCA);
        const rot = inteira ? String(v) : `${Math.floor(v)},5`;
        const e = inteira ? 2 : 1;
        const w = larguraDoTexto(rot, e);
        texto(out, px - w / 2, 4, rot, e, BRANCO);
        texto(out, px - w / 2, out.altura - M + 8, rot, e, BRANCO);
      }
      for (let k = 0; k <= ladoY * 2; k++) {
        const v = y0 + k / 2;
        const py = M + Math.round(k * (S / 2));
        const inteira = Number.isInteger(v);
        for (let px = M; px < out.largura - M; px++)
          if (inteira || Math.floor((px - M) / 6) % 2 === 0)
            preencherRetangulo(out, px, py, px + 1, py + 1, inteira ? CIANO : CIANO_FRACO);
        const tam = inteira ? 8 : 4;
        preencherRetangulo(out, M - tam, py, M, py + 1, MARCA);
        preencherRetangulo(out, out.largura - M, py, out.largura - M + tam, py + 1, MARCA);
        const rot = inteira ? String(v) : `${Math.floor(v)},5`;
        const e = inteira ? 2 : 1;
        const w = larguraDoTexto(rot, e);
        texto(out, Math.max(1, M / 2 - w / 2), py - 3.5 * e, rot, e, BRANCO);
        texto(out, out.largura - M / 2 - w / 2, py - 3.5 * e, rot, e, BRANCO);
      }
      const png = await codificarPng(out.rgba, out.largura, out.altura, { comprimir: false });
      return {
        content: [
          {
            type: 'text',
            text: `Lupa de x ${x0} a ${x0 + ladoX} e y ${y0} a ${y0 + ladoY} (${S} px por quadrado). Linhas contínuas numeradas = linhas inteiras do grid; tracejadas = meias linhas (,5).${args['planta'] === true ? ' Planta atual desenhada por cima, nas cores do conferir.' : ''}`,
          },
          { type: 'image', data: base64(png), mimeType: 'image/png' },
        ],
      };
    },
  },
  {
    name: 'ver_comentarios',
    title: 'Ver comentários do mestre',
    description:
      'Comentários que o mestre deixou em pontos do mapa no Fog 3D, com a posição, o que há perto (portas e paredes) e se já foram respondidos. Trate cada um e responda com editar_mapa (responder_comentario).',
    inputSchema: {
      type: 'object',
      properties: { projeto: PROJETO },
      required: ['projeto'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async executar(args, ctx) {
      const p = await projeto(ctx, args);
      const lista = p.mapa.comentarios ?? [];
      if (!lista.length) return texto1('Nenhum comentário.');
      const perto = (x: number, y: number): string => {
        const d = p.mapa.portas
          .map((q) => ({ q, d: Math.hypot((q.a[0] + q.b[0]) / 2 - x, (q.a[1] + q.b[1]) / 2 - y) }))
          .filter((o) => o.d <= 2)
          .sort((a, b) => a.d - b.d)
          .map(
            (o) =>
              `porta ${o.q.id} de [${o.q.a.join(', ')}] a [${o.q.b.join(', ')}] (${o.q.secreta ? 'secreta' : o.q.tipo})`,
          );
        return d.length ? ` Perto: ${d.join('; ')}.` : '';
      };
      return texto1(
        lista
          .map(
            (c, n) =>
              `C${n + 1} (${c.id}) em [${c.x.toFixed(1)}, ${c.y.toFixed(1)}] — quadrado (${Math.floor(c.x)}, ${Math.floor(c.y)}): “${c.texto}”. ${c.resolvido ? `Resolvido: ${c.resposta ?? ''}` : 'Em aberto.'}${perto(c.x, c.y)}`,
          )
          .join('\n'),
      );
    },
  },
];
