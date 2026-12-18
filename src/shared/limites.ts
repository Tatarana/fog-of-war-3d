/** Limites compartilhados entre o front e o Worker. */

/** Imagem do mapa: até 20 MB, como no `fog-of-war-cloud`. */
export const TAMANHO_MAX_IMAGEM = 20 * 1024 * 1024;

/** Névoa e memória são PNG de até 2048 px de lado. */
export const TAMANHO_MAX_CAMADA = 8 * 1024 * 1024;

/** Mapa (paredes, portas, miniaturas…) em JSON. O D1 aceita até ~2 MB por linha. */
export const TAMANHO_MAX_ESTADO = 1024 * 1024;
