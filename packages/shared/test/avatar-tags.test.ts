/**
 * NAP-13: recomendación de la avatar anfitriona para una reunión.
 * Depende solo de `avatar-tags.ts`; cubre las cuatro ramas del contrato.
 */
import { describe, expect, it } from 'vitest';
import { recommendAvatarId } from '../src/avatar-tags.js';

const AVATARES = [
  { id: 'elena', tags: ['fiesta'], default: true },
  { id: 'mateo', tags: ['comida'], napsterTags: ['asado'] },
  { id: 'lucia', tags: [], napsterTags: ['playa'] },
];

describe('recommendAvatarId (NAP-13)', () => {
  it('prefiere la primera con las etiquetas de Jorge', () => {
    expect(recommendAvatarId(AVATARES, 'comida')).toBe('mateo');
  });

  it('si no hay etiqueta propia, usa la primera con napsterTags', () => {
    expect(recommendAvatarId(AVATARES, 'playa')).toBe('lucia');
  });

  it('si ninguna etiqueta coincide, devuelve la default', () => {
    expect(recommendAvatarId(AVATARES, 'karaoke')).toBe('elena');
  });

  it('sin default ni coincidencias, devuelve la primera; sin avatares, null', () => {
    expect(recommendAvatarId([{ id: 'sin-default', tags: [] }, { id: 'otra', tags: [] }], 'karaoke')).toBe(
      'sin-default',
    );
    expect(recommendAvatarId([], 'fiesta')).toBeNull();
  });
});
