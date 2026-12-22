/**
 * Tela inicial do Modo DM (parte 1e): entrar, escolher a campanha e abrir ou criar um mapa.
 * Sem conexão, mostra o que está guardado neste aparelho.
 */
import type { CampanhaResumo, RespostaEu } from '../shared/api';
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
    const avisos: Node[] = [];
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
          return this.mostrar();
        });
    });
    return el(
      'div',
      { className: 'usuario' },
      el('span', {}, u ? `${u.nome} · ${u.email}` : ''),
      sair,
    );
  }

  private telaDeCampanhas(): void {
    const eu = this.eu;
    if (!eu) return;
    const campanhas = eu.campanhas.filter((c) => c.papel !== 'jogador');
    const filhos: Node[] = [this.cabecalhoDoUsuario(), el('h2', {}, 'Campanhas')];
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

    const trocar = el('button', { type: 'button', className: 'discreto' }, 'Trocar de campanha');
    trocar.addEventListener('click', () => {
      localStorage.removeItem(CHAVE_CAMPANHA);
      this.campanha = null;
      this.telaDeCampanhas();
    });
    const filhos: Node[] = [
      this.cabecalhoDoUsuario(),
      el('div', { className: 'titulo-campanha' }, el('h2', {}, c.nome), trocar),
    ];
    const lista = el('ul', { className: 'lista' });
    const ordenados = [...itens.values()].sort((a, b) => b.atualizadoEm - a.atualizadoEm);
    for (const m of ordenados) {
      const abrir = el('button', { type: 'button', className: 'nome-mapa' }, m.nome);
      abrir.addEventListener('click', () => void this.acoes.abrir(c.id, m.id));
      const info = el(
        'span',
        { className: 'dica' },
        `${quando(m.atualizadoEm)}${m.pendente ? ' · a enviar' : ''}`,
      );
      const apagar = el('button', { type: 'button', className: 'discreto' }, 'Apagar');
      apagar.disabled = this.semConexao;
      apagar.addEventListener('click', () => {
        if (!window.confirm(`Apagar o mapa "${m.nome}"? Não dá para desfazer.`)) return;
        void nuvem.apagarMapa(c.id, m.id).then(() => this.telaDeMapas(c));
      });
      lista.append(el('li', {}, abrir, info, apagar));
    }
    if (!ordenados.length)
      filhos.push(
        el(
          'p',
          { className: 'dica' },
          'Nenhum mapa ainda. Comece por uma imagem ou por um mapa em branco.',
        ),
      );
    filhos.push(lista);
    const novo = el(
      'button',
      { type: 'button', className: 'principal' },
      'Novo mapa a partir de imagem',
    );
    novo.addEventListener('click', () => this.acoes.novoDeImagem(c.id));
    const exemplo = el('button', { type: 'button' }, 'Mapa de exemplo');
    exemplo.addEventListener('click', () => this.acoes.novoExemplo(c.id));
    const branco = el('button', { type: 'button' }, 'Mapa em branco');
    branco.addEventListener('click', () => this.acoes.novoEmBranco(c.id));
    const doFow = el('button', { type: 'button' }, 'Importar do fog-of-war (.nevoa)');
    doFow.addEventListener('click', () => this.acoes.importarNevoa(c.id));
    const projeto = el('button', { type: 'button' }, 'Novo projeto para agente de IA');
    projeto.addEventListener('click', () => this.acoes.novoProjeto(c.id));
    const projetoExemplo = el(
      'button',
      { type: 'button' },
      'Projeto de IA com a imagem de exemplo',
    );
    projetoExemplo.addEventListener('click', () => this.acoes.projetoDeExemplo(c.id));
    filhos.push(
      el('div', { className: 'acoes' }, novo, branco, exemplo, doFow),
      el('div', { className: 'acoes' }, projeto, projetoExemplo),
      el(
        'p',
        { className: 'dica' },
        'Projeto de IA: você sobe a imagem do mapa 2D e confirma o grid; depois diz o código do projeto ao seu agente de IA (por exemplo, o Claude Code), que monta o mapa 3D pelas ferramentas do Fog.',
      ),
      el(
        'p',
        { className: 'dica' },
        'Também dá para arrastar uma imagem ou um .nevoa para esta janela. No fog-of-war, o botão Abrir em 3D traz o mapa direto para cá.',
      ),
    );
    this.desenhar(...filhos);
    this.acoes.campanhaPronta(c.id);
  }
}
