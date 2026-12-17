import {
  ALTURA_PAREDE_PADRAO,
  criarMapa,
  type Mapa,
  type Parede,
  type Ponto,
} from '../../src/motor';

/**
 * A "Cripta de Teste" do `fog-of-war-cloud` (fictícia), convertida para quadrados (o grid de lá tinha 50 px):
 * salão 2..12 × 2..12, porta em x = 12 (y 6..8) ligando a uma câmara 12..18 × 5..9.
 */
export function cripta(portaAberta = false): Mapa {
  const parede = (a: Ponto, b: Ponto, i: number): Parede => ({
    id: `p${i}`,
    a,
    b,
    altura: ALTURA_PAREDE_PADRAO,
    material: 'pedra',
    andar: 0,
  });
  const segmentos: [Ponto, Ponto][] = [
    [
      [2, 2],
      [12, 2],
    ],
    [
      [12, 2],
      [12, 6],
    ],
    [
      [12, 8],
      [12, 12],
    ],
    [
      [12, 12],
      [2, 12],
    ],
    [
      [2, 12],
      [2, 2],
    ],
    [
      [12, 5],
      [18, 5],
    ],
    [
      [18, 5],
      [18, 9],
    ],
    [
      [18, 9],
      [12, 9],
    ],
  ];
  return {
    ...criarMapa('Cripta de Teste'),
    largura: 20,
    altura: 14,
    paredes: segmentos.map(([a, b], i) => parede(a, b, i)),
    portas: [
      {
        id: 'porta',
        a: [12, 6],
        b: [12, 8],
        tipo: 'madeira',
        aberta: portaAberta,
        trancada: false,
        secreta: false,
        andar: 0,
      },
    ],
  };
}
