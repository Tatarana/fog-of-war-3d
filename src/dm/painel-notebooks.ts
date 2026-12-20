/**
 * Painel "Notebooks de jogador" (etapa 4): parear um notebook pelo código que ele mostra, ver quem está
 * conectado e desconectar. A conexão em si fica em `ao-vivo.ts`.
 */
import type { SalaAoVivo } from './ao-vivo';
import { ErroNuvem, nuvem, type TelaPareada } from './nuvem';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Elemento #${id} não encontrado.`);
  return el as T;
};

export interface ContextoNotebooks {
  sala: SalaAoVivo;
  campanha(): string | null;
  status(texto: string): void;
}

export class PainelNotebooks {
  private telas: TelaPareada[] = [];
  private campanhaListada: string | null = null;

  constructor(private readonly ctx: ContextoNotebooks) {
    $('endereco-notebook').textContent = `${location.origin}/jogador.html?rede`;
    $('parear-notebook').addEventListener('click', () => void this.parear());
    $('codigo-notebook').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') $('nome-notebook').focus();
    });
    $('nome-notebook').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') void this.parear();
    });
  }

  /** Chamado ao abrir um mapa: lista os notebooks da campanha. */
  async atualizarLista(forcar = false): Promise<void> {
    const c = this.ctx.campanha();
    if (!c || (!forcar && c === this.campanhaListada)) return this.desenhar();
    this.campanhaListada = c;
    try {
      this.telas = (await nuvem.telas(c)).telas;
    } catch {
      this.telas = [];
    }
    this.desenhar();
  }

  /** Redesenha o estado da conexão e a lista. */
  desenhar(): void {
    const s = this.ctx.sala;
    const n = s.telas;
    $('estado-notebooks').textContent = !this.ctx.campanha()
      ? 'Abra um mapa de uma campanha para conectar notebooks.'
      : !s.conectada
        ? 'Sem conexão com a sala ao vivo. Tentando de novo…'
        : n === 0
          ? 'Nenhum notebook conectado.'
          : n === 1
            ? '1 notebook conectado.'
            : `${n} notebooks conectados.`;
    const lista = $('lista-notebooks');
    lista.replaceChildren(
      ...this.telas.map((t) => {
        const li = document.createElement('li');
        const nome = document.createElement('span');
        nome.textContent = t.nome;
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = 'Desconectar';
        b.title = 'Desconecta na hora; para voltar, o notebook precisa ser pareado de novo.';
        b.addEventListener('click', () => void this.desconectar(t));
        li.append(nome, b);
        return li;
      }),
    );
  }

  private async parear(): Promise<void> {
    const c = this.ctx.campanha();
    if (!c) return;
    const codigo = $<HTMLInputElement>('codigo-notebook').value.replace(/\D/g, '');
    const nome = $<HTMLInputElement>('nome-notebook').value.trim() || 'Notebook';
    if (codigo.length !== 6) {
      this.ctx.status('O código tem 6 dígitos: veja na tela do notebook.');
      $('codigo-notebook').focus();
      return;
    }
    try {
      const t = await nuvem.parearTela(c, codigo, nome);
      $<HTMLInputElement>('codigo-notebook').value = '';
      $<HTMLInputElement>('nome-notebook').value = '';
      this.ctx.status(`Notebook "${t.nome}" pareado. Ele conecta sozinho em alguns segundos.`);
      await this.atualizarLista(true);
    } catch (e) {
      this.ctx.status(e instanceof ErroNuvem ? e.message : 'Não deu para parear o notebook.');
    }
  }

  private async desconectar(t: TelaPareada): Promise<void> {
    const c = this.ctx.campanha();
    if (!c) return;
    if (!window.confirm(`Desconectar "${t.nome}"? Para voltar, ele precisa ser pareado de novo.`))
      return;
    try {
      await nuvem.desconectarTela(c, t.id);
      this.ctx.status(`Notebook "${t.nome}" desconectado.`);
    } catch (e) {
      this.ctx.status(e instanceof ErroNuvem ? e.message : 'Não deu para desconectar.');
    }
    await this.atualizarLista(true);
  }
}
