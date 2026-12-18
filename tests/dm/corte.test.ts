import { describe, expect, it } from 'vitest';
import { escondeFoco, naFrente } from '../../src/dm/corte';
import { AZIMUTE_INICIAL, ELEVACAO_CIMA, ELEVACAO_ISOMETRICA } from '../../src/dm/camera';

const alvo = { x: 10, y: 10 };

describe('naFrente', () => {
  it('com a câmera no sudeste, a parede ao sul do centro é da frente; a do norte, não', () => {
    expect(naFrente({ x: 10, y: 14 }, alvo, AZIMUTE_INICIAL, ELEVACAO_ISOMETRICA)).toBe(true);
    expect(naFrente({ x: 10, y: 6 }, alvo, AZIMUTE_INICIAL, ELEVACAO_ISOMETRICA)).toBe(false);
  });

  it('girar a câmera 180° troca a frente e o fundo', () => {
    const az = AZIMUTE_INICIAL + Math.PI;
    expect(naFrente({ x: 10, y: 14 }, alvo, az, ELEVACAO_ISOMETRICA)).toBe(false);
    expect(naFrente({ x: 10, y: 6 }, alvo, az, ELEVACAO_ISOMETRICA)).toBe(true);
  });

  it('a parede que passa pelo centro fica inteira', () => {
    expect(naFrente({ x: 10.2, y: 10.2 }, alvo, AZIMUTE_INICIAL, ELEVACAO_ISOMETRICA)).toBe(false);
  });

  it('na vista de cima, nada é cortado', () => {
    expect(naFrente({ x: 10, y: 14 }, alvo, AZIMUTE_INICIAL, ELEVACAO_CIMA)).toBe(false);
  });
});

describe('escondeFoco', () => {
  const az = AZIMUTE_INICIAL; // câmera no sudeste
  const mini = [{ x: 5.5, y: 4.5 }];

  it('a parede sul de um corredor, logo à frente da miniatura, é rebaixada', () => {
    expect(escondeFoco({ x: 3, y: 5 }, { x: 8, y: 5 }, mini, az, ELEVACAO_ISOMETRICA)).toBe(true);
  });

  it('a parede norte, atrás da miniatura, continua inteira', () => {
    expect(escondeFoco({ x: 3, y: 4 }, { x: 8, y: 4 }, mini, az, ELEVACAO_ISOMETRICA)).toBe(false);
  });

  it('parede à frente mas longe, ou fora da faixa da miniatura, não conta', () => {
    expect(escondeFoco({ x: 3, y: 9 }, { x: 8, y: 9 }, mini, az, ELEVACAO_ISOMETRICA)).toBe(false);
    expect(escondeFoco({ x: 12, y: 2 }, { x: 12, y: 3 }, mini, az, ELEVACAO_ISOMETRICA)).toBe(
      false,
    );
  });

  it('na vista de cima, nada é cortado', () => {
    expect(escondeFoco({ x: 3, y: 5 }, { x: 8, y: 5 }, mini, az, ELEVACAO_CIMA)).toBe(false);
  });
});
