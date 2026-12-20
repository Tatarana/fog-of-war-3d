/**
 * Janela "Foto da miniatura" (etapa 5): o mestre escolhe a foto, ajusta quanto do fundo sai e confirma. O
 * recorte é feito aqui no navegador (`recorte-foto.ts`); a foto pronta sai como WebP (ou PNG).
 */
import { carregarFoto, codificarFoto, mascaraDaFigura, recortar } from './recorte-foto';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Elemento #${id} não encontrado.`);
  return el as T;
};

/** Escolher um arquivo de imagem no computador. */
function escolherArquivo(): Promise<File | null> {
  const input = $<HTMLInputElement>('arquivo-foto');
  input.value = '';
  return new Promise((ok) => {
    input.onchange = () => ok(input.files?.[0] ?? null);
    input.oncancel = () => ok(null);
    input.click();
  });
}

/** Abre o seletor de arquivo e a janela de recorte. Devolve a foto pronta ou `null`. */
export async function escolherFotoDaMiniatura(arquivo?: Blob): Promise<Blob | null> {
  const origem = arquivo ?? (await escolherArquivo());
  if (!origem) return null;
  const dialogo = $<HTMLDialogElement>('dialogo-foto');
  const previa = $<HTMLCanvasElement>('previa-foto');
  const tolerancia = $<HTMLInputElement>('tolerancia-foto');
  const aviso = $('aviso-foto');
  const usar = $<HTMLButtonElement>('usar-foto');
  let foto;
  try {
    foto = await carregarFoto(origem);
  } catch {
    window.alert('Não deu para abrir esta imagem. Tente uma foto em JPEG ou PNG.');
    return null;
  }
  tolerancia.value = foto.jaRecortada ? '0' : '45';
  let atual: OffscreenCanvas | null = null;
  const refazer = (): void => {
    atual = recortar(foto.dados, mascaraDaFigura(foto.dados, Number(tolerancia.value)));
    usar.disabled = !atual;
    aviso.textContent = !atual
      ? 'Sobrou nada da figura: diminua "Tirar o fundo".'
      : foto.jaRecortada
        ? 'A imagem já vem recortada (com fundo transparente).'
        : 'Se a figura perdeu pedaços, diminua; se sobrou fundo, aumente.';
    if (!atual) return;
    previa.width = atual.width;
    previa.height = atual.height;
    const ctx = previa.getContext('2d');
    ctx?.clearRect(0, 0, previa.width, previa.height);
    ctx?.drawImage(atual, 0, 0);
  };
  refazer();
  tolerancia.oninput = refazer;
  dialogo.showModal();
  const confirmou = await new Promise<boolean>((ok) => {
    $('cancelar-foto').onclick = () => ok(false);
    usar.onclick = () => ok(true);
    dialogo.oncancel = () => ok(false);
  });
  dialogo.close();
  const pronta = atual as OffscreenCanvas | null;
  return confirmou && pronta ? codificarFoto(pronta) : null;
}
