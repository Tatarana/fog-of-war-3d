/**
 * Tela inicial do Modo DM (parte 1e): entrar, escolher a campanha e abrir ou criar um mapa.
 * Sem conexão, mostra o que está guardado neste aparelho.
 */
import type { CampanhaResumo, RespostaEu } from '../shared/api';
import type { CampanhaDoFow } from '../shared/fow';
import type { MapaResumo } from '../shared/mapas';
import { euGuardado, guardarEu, registrosDaCampanha, type RegistroLocal } from './armazenamento';
import { ErroNuvem, nuvem } from './nuvem';

export interface AcoesDoInicio {
  abrir(campanhaId: string, mapaId: string): Promise<void>;
  novoDeImagem(campanhaId: string): void;
  novoExemplo(campanhaId: string): void;
  novoEmBranco(campanhaId: string): void;
  /** Projeto de IA (etapa 6): a partir de uma imagem, ou da imagem do mapa de exemplo. */
  novoProjeto(campanhaId: string): void;
  projetoDeExemplo(campanhaId: string): void;
  /** Importar um arquivo `.nevoa` do fog-of-war 2D. */
  importarNevoa(campanhaId: string): void;
  /** Importar um mapa direto do fog-of-war (cloud), escolhido na lista da conta. Devolve se importou. */
  importarDoFow(campanhaId: string, fowCampanha: string, fowMapa: string): Promise<boolean>;
  /** A lista de mapas de uma campanha apareceu (um mapa recebido do fog-of-war pode entrar agora). */
  campanhaPronta(campanhaId: string): void;
}

interface ItemDeMapa {
  id: string;
  nome: string;
  atualizadoEm: number;
  /** Só existe neste aparelho, ou tem alterações a enviar. */
  pendente: boolean;
}

const CHAVE_CAMPANHA = 'fog-of-war-3d/campanha';

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...filhos: (Node | string)[]
): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...filhos);
  return e;
};

const quando = (ms: number): string =>
  new Date(ms).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export class TelaInicial {
  private eu: RespostaEu | null = null;
  private semConexao = false;
  campanha: CampanhaResumo | null = null;

  constructor(
    private readonly conteudo: HTMLElement,
    private readonly acoes: AcoesDoInicio,
  ) {}

  get usuario(): RespostaEu['usuario'] | null {
    return this.eu?.usuario ?? null;
  }

  /** Mostra a tela: confere a sessão e segue para campanhas ou para o login. */
  async mostrar(): Promise<void> {
    this.desenhar(el('p', { className: 'dica' }, 'Conectando…'));
    try {
      this.eu = await nuvem.eu();
      this.semConexao = false;
      guardarEu(this.eu);
    } catch (e) {
      if (!(e instanceof ErroNuvem) || !e.semConexao) throw e;
      this.semConexao = true;
      this.eu = euGuardado();
    }
    if (!this.eu) return this.telaDeLogin();
    const ultima = localStorage.getItem(CHAVE_CAMPANHA);
    const campanhas = this.eu.campanhas.filter((c) => c.papel !== 'jogador');
    this.campanha =
      campanhas.find((c) => c.id === ultima) ?? (campanhas.length === 1 ? campanhas[0]! : null);
    if (this.campanha) await this.telaDeMapas(this.campanha);
    else this.telaDeCampanhas();
  }

  private desenhar(...filhos: Node[]): void {
    const topo = el('header', { className: 'topo-inicio' }, el('h1', {}, 'Fog of War 3D'));
    if (this.eu && this.eu.usuario) topo.append(this.cabecalhoDoUsuario());
    const avisos: Node[] = [topo];
    if (this.semConexao)
      avisos.push(
        el(
          'p',
          { className: 'aviso' },
          'Sem conexão com o servidor: mostrando o que está guardado neste aparelho.',
        ),
      );
    this.conteudo.replaceChildren(...avisos, ...filhos);
  }

  private async telaDeLogin(): Promise<void> {
    const [provedores, devs] = await Promise.all([
      nuvem.provedores().catch(() => ({ google: false })),
      nuvem.usuariosDev(),
    ]);
    const erro = new URLSearchParams(location.search).get('erro');
    const filhos: Node[] = [el('p', {}, 'Entre para abrir e salvar seus mapas na nuvem.')];
    if (erro === 'google')
      filhos.push(
        el('p', { className: 'aviso' }, 'O login com o Google não deu certo. Tente de novo.'),
      );
    if (provedores.google)
      filhos.push(
        el(
          'a',
          { className: 'botao principal', href: '/api/auth/google?volta=/' },
          'Entrar com Google',
        ),
      );
    if (devs.length) {
      filhos.push(el('p', { className: 'dica' }, 'Ambiente local: entrar como usuário de teste.'));
      const lista = el('div', { className: 'acoes' });
      for (const u of devs) {
        const b = el('button', { type: 'button' }, `Entrar como ${u.nome}`);
        b.addEventListener('click', () => {
          void nuvem.entrarDev(u.email).then(() => this.mostrar());
        });
        lista.append(b);
      }
      filhos.push(lista);
    }
    if (!provedores.google && !devs.length)
      filhos.push(
        el('p', { className: 'aviso' }, 'Nenhuma forma de login está configurada neste ambiente.'),
      );
    this.desenhar(...filhos);
  }

  private cabecalhoDoUsuario(): HTMLElement {
    const u = this.eu?.usuario;
    const sair = el('button', { type: 'button', className: 'discreto' }, 'Sair');
    sair.addEventListener('click', () => {
      void nuvem
        .sair()
        .catch(() => undefined)
        .then(() => {
          guardarEu(null);
          localStorage.removeItem(CHAVE_CAMPANHA);
          this.eu = null;
          return this.mostrar();
        });
    });
    return el(
      'div',
      { className: 'usuario' },
      el(
        'div',
        { className: 'quem' },
        el('span', { className: 'nome' }, u?.nome ?? ''),
        el('span', { className: 'email' }, u?.email ?? ''),
      ),
      sair,
    );
  }

  private telaDeCampanhas(): void {
    const eu = this.eu;
    if (!eu) return;
    const campanhas = eu.campanhas.filter((c) => c.papel !== 'jogador');
    const filhos: Node[] = [el('h2', {}, 'Campanhas')];
    if (!campanhas.length)
      filhos.push(el('p', { className: 'dica' }, 'Você ainda não mestra nenhuma campanha.'));
    const lista = el('ul', { className: 'lista' });
    for (const c of campanhas) {
      const b = el('button', { type: 'button' }, c.nome);
      b.addEventListener('click', () => {
        localStorage.setItem(CHAVE_CAMPANHA, c.id);
        this.campanha = c;
        void this.telaDeMapas(c);
      });
      lista.append(el('li', {}, b));
    }
    filhos.push(lista);
    if (eu.podeCriarCampanha && !this.semConexao) {
      const nome = el('input', { type: 'text', placeholder: 'Nome da campanha', maxLength: 80 });
      const criar = el('button', { type: 'submit', className: 'principal' }, 'Criar campanha');
      const form = el('form', { className: 'acoes' }, nome, criar);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const n = nome.value.trim();
        if (!n) return;
        void nuvem.criarCampanha(n).then((c) => {
          eu.campanhas.push(c);
          localStorage.setItem(CHAVE_CAMPANHA, c.id);
          this.campanha = c;
          return this.telaDeMapas(c);
        });
      });
      filhos.push(form);
    }
    this.desenhar(...filhos);
  }

  private async telaDeMapas(c: CampanhaResumo): Promise<void> {
    this.desenhar(el('p', { className: 'dica' }, 'Carregando os mapas…'));
    let daNuvem: MapaResumo[] = [];
    if (!this.semConexao)
      try {
        daNuvem = await nuvem.mapas(c.id);
      } catch (e) {
        if (!(e instanceof ErroNuvem) || !e.semConexao) throw e;
        this.semConexao = true;
      }
    const locais: RegistroLocal[] = await registrosDaCampanha(c.id).catch(() => []);
    const itens = new Map<string, ItemDeMapa>();
    for (const m of daNuvem)
      itens.set(m.id, { id: m.id, nome: m.nome, atualizadoEm: m.atualizadoEm, pendente: false });
    for (const r of locais) {
      const ja = itens.get(r.mapa.id);
      // Na nuvem e sem pendência: vale o que veio da nuvem. Só local ou pendente: aparece marcado.
      if (!ja && (r.pendente || this.semConexao))
        itens.set(r.mapa.id, {
          id: r.mapa.id,
          nome: r.mapa.nome,
          atualizadoEm: r.atualizadoEm,
          pendente: r.pendente,
        });
      else if (ja && r.pendente) ja.pendente = true;
    }

    const trocar = el('button', { type: 'button', className: 'discreto' }, 'Trocar');
    trocar.addEventListener('click', () => {
      localStorage.removeItem(CHAVE_CAMPANHA);
      this.campanha = null;
      this.telaDeCampanhas();
    });
    const filhos: Node[] = [
      el(
        'div',
        { className: 'titulo-campanha' },
        el('div', {}, el('span', { className: 'rotulo' }, 'Campanha'), el('h2', {}, c.nome)),
        trocar,
      ),
    ];

    const ordenados = [...itens.values()].sort((a, b) => b.atualizadoEm - a.atualizadoEm);
    const secaoMapas = el(
      'section',
      { className: 'secao-inicio' },
      el(
        'h3',
        {},
        'Mapas',
        el('span', { className: 'contagem' }, ordenados.length ? String(ordenados.length) : ''),
      ),
    );
    if (!ordenados.length)
      secaoMapas.append(
        el(
          'p',
          { className: 'lista-vazia' },
          'Nenhum mapa ainda. Comece por uma imagem, um mapa em branco ou um projeto de IA.',
        ),
      );
    else {
      const lista = el('ul', { className: 'lista-mapas' });
      for (const m of ordenados) {
        const abrir = el(
          'button',
          { type: 'button', className: 'item-mapa', title: `Abrir “${m.nome}”` },
          el('span', { className: 'nome' }, m.nome),
          el(
            'span',
            { className: 'meta' },
            ...(m.pendente ? [el('span', { className: 'chip' }, 'a enviar')] : []),
            quando(m.atualizadoEm),
          ),
        );
        abrir.addEventListener('click', () => void this.acoes.abrir(c.id, m.id));
        const apagar = el(
          'button',
          {
            type: 'button',
            className: 'apagar-mapa',
            title: `Apagar “${m.nome}”`,
            ariaLabel: `Apagar ${m.nome}`,
          },
          '×',
        );
        apagar.disabled = this.semConexao;
        apagar.addEventListener('click', () => {
          if (!window.confirm(`Apagar o mapa "${m.nome}"? Não dá para desfazer.`)) return;
          void nuvem.apagarMapa(c.id, m.id).then(() => this.telaDeMapas(c));
        });
        lista.append(el('li', {}, abrir, apagar));
      }
      secaoMapas.append(lista);
    }
    filhos.push(secaoMapas);

    const opcao = (titulo: string, descricao: string, acao: () => void, principal = false) => {
      const b = el(
        'button',
        { type: 'button', className: principal ? 'opcao principal' : 'opcao' },
        el('span', { className: 'titulo' }, titulo),
        el('span', { className: 'descricao' }, descricao),
      );
      b.addEventListener('click', acao);
      return b;
    };
    const link = (texto: string, acao: () => void) => {
      const b = el('button', { type: 'button', className: 'link' }, texto);
      b.addEventListener('click', acao);
      return b;
    };
    const grupo = (titulo: string, dica: string, extras: HTMLElement[], ...opcoes: HTMLElement[]) =>
      el(
        'div',
        { className: 'grupo-criar' },
        el('h4', {}, titulo),
        el('div', { className: 'opcoes' }, ...opcoes),
        el('p', { className: 'dica' }, dica, ...extras.flatMap((e) => [' ', e])),
      );
    filhos.push(
      el(
        'section',
        { className: 'secao-inicio' },
        el('h3', {}, 'Criar'),
        el(
          'div',
          { className: 'grupos-criar' },
          grupo(
            'Mapa 3D',
            'Também dá para arrastar uma imagem ou um .nevoa para esta janela, ou usar o botão Abrir em 3D no fog-of-war.',
            [link('Importar arquivo .nevoa', () => this.acoes.importarNevoa(c.id))],
            opcao(
              'A partir de imagem',
              'Sobe um mapa 2D e o Fog monta o 3D',
              () => this.acoes.novoDeImagem(c.id),
              true,
            ),
            opcao('Em branco', 'Desenhe do zero', () => this.acoes.novoEmBranco(c.id)),
            opcao('Exemplo', 'Masmorra pronta para testar', () => this.acoes.novoExemplo(c.id)),
            opcao('Do fog-of-war', 'Escolha um mapa da sua conta', () => void this.telaDoFow(c)),
          ),
          grupo(
            'Com agente de IA',
            'Você sobe a imagem e confirma o grid; seu agente (por exemplo, o Claude Code) monta o 3D pelas ferramentas do Fog.',
            [],
            opcao('Novo projeto para agente de IA', 'A partir da sua imagem', () =>
              this.acoes.novoProjeto(c.id),
            ),
            opcao('Projeto com a imagem de exemplo', 'Para experimentar o fluxo', () =>
              this.acoes.projetoDeExemplo(c.id),
            ),
          ),
        ),
      ),
    );
    this.desenhar(...filhos);
    this.acoes.campanhaPronta(c.id);
  }

  /** Escolher um mapa da conta no fog-of-war (cloud) e trazê-lo direto pelo servidor. */
  private async telaDoFow(c: CampanhaResumo): Promise<void> {
    const voltar = el('button', { type: 'button', className: 'discreto' }, 'Voltar');
    voltar.addEventListener('click', () => void this.telaDeMapas(c));
    const titulo = el(
      'div',
      { className: 'titulo-campanha' },
      el(
        'div',
        {},
        el('span', { className: 'rotulo' }, `Importar para ${c.nome}`),
        el('h2', {}, 'Mapas do fog-of-war'),
      ),
      voltar,
    );
    const situacao = el('p', { className: 'dica' }, 'Buscando os seus mapas no fog-of-war…');
    this.desenhar(titulo, situacao);
    let campanhas: CampanhaDoFow[];
    try {
      campanhas = await nuvem.campanhasDoFow();
    } catch (e) {
      situacao.className = 'aviso';
      situacao.textContent =
        e instanceof ErroNuvem ? e.message : 'Não foi possível falar com o fog-of-war.';
      return;
    }
    const comMapas = campanhas.filter((f) => f.mapas.length);
    if (!comMapas.length) {
      situacao.textContent = campanhas.length
        ? 'As suas campanhas no fog-of-war ainda não têm mapas.'
        : 'Não achei campanhas suas no fog-of-war. Entre lá com a mesma conta Google e confira se você é mestre da campanha.';
      return;
    }
    situacao.textContent =
      'Escolha um mapa: ele vira um mapa 3D novo nesta campanha, com paredes, portas, miniaturas e a área já explorada. O original no fog-of-war não muda.';
    const secoes = comMapas.map((f) => {
      const lista = el('ul', { className: 'lista-mapas' });
      for (const m of f.mapas) {
        const importar = el(
          'button',
          { type: 'button', className: 'item-mapa', title: `Importar “${m.nome}”` },
          el('span', { className: 'nome' }, m.nome),
          el(
            'span',
            { className: 'meta' },
            quando(m.atualizadoEm),
            el('span', { className: 'acao' }, 'Importar'),
          ),
        );
        importar.addEventListener('click', () => {
          for (const b of this.conteudo.querySelectorAll<HTMLButtonElement>('.item-mapa'))
            b.disabled = true;
          situacao.className = 'dica';
          situacao.textContent = `Trazendo “${m.nome}” do fog-of-war…`;
          void this.acoes.importarDoFow(c.id, f.id, m.id).then((ok) => {
            if (ok) return;
            for (const b of this.conteudo.querySelectorAll<HTMLButtonElement>('.item-mapa'))
              b.disabled = false;
            situacao.className = 'aviso';
            situacao.textContent = `Não consegui importar “${m.nome}”. Veja a mensagem no rodapé e tente de novo.`;
          });
        });
        lista.append(el('li', {}, importar));
      }
      return el(
        'section',
        { className: 'secao-inicio' },
        el('h3', {}, f.nome, el('span', { className: 'contagem' }, String(f.mapas.length))),
        lista,
      );
    });
    this.desenhar(titulo, situacao, ...secoes);
  }
}
