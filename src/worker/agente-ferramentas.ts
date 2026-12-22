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
import { disco, linha, preencherRetangulo, texto, type Cor, type Imagem } from '../shared/raster';
import { lerPisoDesenhado } from '../motor/piso-desenhado';
import {
  ErroDePlanta,
  MAX_OPERACOES,
  TIPOS_DE_PORTA_DO_AGENTE,
  aplicarOperacoes,
  descreverPlanta,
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
    if (e instanceof ProjetoNaoEncontrado) throw new ErroFerramenta(e.message);
    throw e;
  }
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
    '[x, y] em linhas do grid (inteiros). (0, 0) é o canto de cima à esquerda; x cresce para a direita, y para baixo.',
};

const MANUAL = `Como montar o mapa (todas as coordenadas são LINHAS do grid, números inteiros):
- O mapa tem largura × altura quadrados; x vai de 0 a largura, y de 0 a altura. O quadrado (x, y) fica entre as linhas x e x+1, y e y+1.
- Não conte quadrados a olho: use ver_trecho, que mostra 10 × 10 quadrados (mais 1 de contexto em volta) com o número de cada linha escrito nas margens. Leia o número da linha onde a parede ou a borda da sala está.
- Piso: operação “piso” com “de” e “ate” = cantos opostos do retângulo (linhas). Ex.: uma sala que ocupa os quadrados de x 2 a 9 e y 3 a 7 é {op:"piso", de:[2,3], ate:[10,8]}. Salas em L ou irregulares = vários retângulos. Corredores também são piso.
- Paredes da borda do piso (piso encostado no vazio/rocha) nascem sozinhas. NÃO desenhe essas.
- Quando duas áreas de piso se encostam (sala e corredor lado a lado, duas salas vizinhas), não há parede entre elas até você pôr: use {op:"parede", de, ate} sobre a linha que as separa, menos onde há porta ou passagem aberta.
- Portas: {op:"porta", de, ate, tipo} sobre a linha da parede (normalmente 1 quadrado de largura). A porta abre o vão sozinha. Tipos: ${TIPOS_DE_PORTA_DO_AGENTE.join(', ')}.
- “abrir” tira paredes de um trecho (passagem sem porta). “vazio” tira piso. “apagar” remove parede ou porta pelo id (porta apagada vira parede). “mudar_porta” muda tipo/aberta/trancada.
- Todas as operações de uma chamada valem juntas ou nenhuma vale: se uma tiver erro, a resposta diz qual e nada muda.
- Depois de montar, use conferir em cada trecho: a planta aparece desenhada por cima da imagem (verde = piso, vermelho = parede da borda, laranja = parede avulsa, azul = porta, roxo = porta secreta, amarelo = comentário do mestre). Corrija o que não bate.
- Dúvidas que a imagem não responde (ex.: se uma escada sobe ou desce, se um desenho é porta ou janela), pergunte ao usuário no chat, todas de uma vez.
- O mestre pode corrigir à mão no Fog 3D e deixar comentários em pontos do mapa. Antes de mexer de novo, chame ver_mapa e ver_comentarios: trabalhe sobre o estado atual, não apague o que o mestre fez, e responda cada comentário com responder_comentario.`;

export const INFO_DO_SERVIDOR: InfoServidor = {
  nome: 'fog-of-war-3d',
  versao: '0.6.0',
  instrucoes: `Fog of War 3D: o usuário sobe um mapa 2D no Fog 3D (projeto de IA) e passa o código ou o nome. Você monta o mapa 3D fiel à imagem: piso, paredes e portas, com a medida exata. Comece com abrir_projeto.\n\n${MANUAL}`,
};

/* ---------- desenho da conferência ---------- */

const COR_PISO: Cor = [40, 220, 90, 80];
const COR_PAREDE_AUTO: Cor = [235, 40, 40, 255];
const COR_PAREDE: Cor = [255, 150, 0, 255];
const COR_PORTA: Cor = [40, 120, 255, 255];
const COR_SECRETA: Cor = [190, 60, 255, 255];
const COR_COMENTARIO: Cor = [255, 220, 0, 255];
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
  const bits = lerPisoDesenhado(m);
  for (let y = t.y0; y < t.y1; y++)
    for (let x = t.x0; x < t.x1; x++)
      if (bits[y * m.largura + x])
        preencherRetangulo(img, px(x), py(y), px(x + 1), py(y + 1), COR_PISO);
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
  const piso = lerPisoDesenhado(m).reduce((s, v) => s + v, 0);
  const regioes = regioesDoPiso(m);
  return `${m.largura} × ${m.altura} quadrados; piso: ${piso} quadrados em ${regioes.length} região(ões); paredes: ${m.paredes.length} trechos (${m.paredes.filter((w) => !w.auto).length} avulsas); portas: ${m.portas.length}.`;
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
          'Nenhum projeto. O usuário cria um no Fog 3D: “Novo projeto para agente de IA”.',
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
    name: 'abrir_projeto',
    title: 'Abrir projeto',
    description:
      'Abre o projeto: tamanho exato em quadrados (medido pelo grid que o mestre confirmou), os trechos disponíveis, o estado atual e a visão geral da imagem com as linhas numeradas de 5 em 5. Comece por aqui.',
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
        `Tamanho: ${p.mapa.largura} × ${p.mapa.altura} quadrados (1 quadrado = 1,5 m). Esse tamanho é exato: vem do grid da imagem, confirmado pelo mestre.`,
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
- {"op":"apagar","id":"..."}: apaga parede ou porta (porta vira parede).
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
      'Mostra o trecho da imagem original que contém o quadrado (x, y) com a planta atual desenhada por cima: verde = piso, vermelho = parede da borda, laranja = parede avulsa, azul = porta (P1, P2…), roxo = porta secreta, amarelo = comentário do mestre (C1…). Use para achar o que não bate.',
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
