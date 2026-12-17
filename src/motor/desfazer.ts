/**
 * Histórico de desfazer e refazer. Adaptado da pilha do `fog-of-war-cloud`, que só desfazia: as ferramentas
 * do mestre também precisam refazer (docs/arquitetura.md §7). Guarda cópias independentes do estado.
 */

/** O mapa vetorial é pequeno; 100 passos custam pouca memória. */
export const LIMITE_DESFAZER = 100;

export class Historico<T> {
  private readonly passados: T[] = [];
  private readonly futuros: T[] = [];

  constructor(private readonly limite = LIMITE_DESFAZER) {}

  get podeDesfazer(): boolean {
    return this.passados.length > 0;
  }

  get podeRefazer(): boolean {
    return this.futuros.length > 0;
  }

  /** Guarda o estado de ANTES de uma alteração. Qualquer alteração nova apaga o que havia para refazer. */
  registrar(antes: T): void {
    this.passados.push(structuredClone(antes));
    if (this.passados.length > this.limite) this.passados.shift();
    this.futuros.length = 0;
  }

  /** Recebe o estado atual e devolve o anterior, ou `undefined` se não há o que desfazer. */
  desfazer(atual: T): T | undefined {
    const anterior = this.passados.pop();
    if (anterior === undefined) return undefined;
    this.futuros.push(structuredClone(atual));
    return anterior;
  }

  /** Recebe o estado atual e devolve o que foi desfeito, ou `undefined` se não há o que refazer. */
  refazer(atual: T): T | undefined {
    const proximo = this.futuros.pop();
    if (proximo === undefined) return undefined;
    this.passados.push(structuredClone(atual));
    return proximo;
  }

  limpar(): void {
    this.passados.length = 0;
    this.futuros.length = 0;
  }
}
