/**
 * Reglas de contenido de la avatar y preguntas frecuentes (NAP-S7).
 * Depende de: contenido/avatar.json, contenido/preguntas.json y contenido/conocimiento/**.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const RAIZ = join(import.meta.dirname, '..', '..');
const CONTENIDO = join(RAIZ, 'contenido');
const AVATAR = JSON.parse(readFileSync(join(CONTENIDO, 'avatar.json'), 'utf8'));
const PREGUNTAS = JSON.parse(readFileSync(join(CONTENIDO, 'preguntas.json'), 'utf8'));

/** Archivos de conocimiento publicados en `contenido/conocimiento`. */
function archivosConocimiento(): string[] {
  return readdirSync(join(CONTENIDO, 'conocimiento'))
    .filter((nombre) => nombre.endsWith('.md'))
    .map((nombre) => join(CONTENIDO, 'conocimiento', nombre));
}

describe('contenido de la avatar (NAP-S7)', () => {
  it('usa «panas» solo dentro de la marca Somos Panas', () => {
    const rutas = [
      join(CONTENIDO, 'avatar.json'),
      join(CONTENIDO, 'preguntas.json'),
      ...archivosConocimiento(),
    ];
    const infracciones = rutas.filter((ruta) => {
      const sinMarca = readFileSync(ruta, 'utf8').replace(/somos panas/gi, '');
      return /\bpanas\b/i.test(sinMarca);
    });
    expect(infracciones).toEqual([]);
  });

  it('las instrucciones de creador piden visibility, headcount, perPersonCents y recovery-email', () => {
    for (const lang of ['es', 'en'] as const) {
      const texto = AVATAR[lang].instructions as string;
      for (const campo of ['visibility', 'headcount', 'perPersonCents', "'recovery-email'"]) {
        expect(texto, `${lang}: falta ${campo}`).toContain(campo);
      }
      expect(texto).toContain('fill_event_draft');
      expect(texto).toContain('show_on_screen');
      expect(texto).not.toMatch(/¿Te parece bien\?|Does that look right\?/);
      expect(texto).not.toContain('ajustes de tu espacio');
      expect(texto).not.toContain('settings of your space');
    }
  });

  it('incluye las dos preguntas nuevas con respuesta en ambos idiomas', () => {
    for (const id of ['correo-recuperacion', 'reunion-publica-privada']) {
      const pregunta = PREGUNTAS.preguntas.find((item: { id: string }) => item.id === id) as
        | { pregunta: Record<string, string>; respuesta: Record<string, string> }
        | undefined;
      expect(pregunta, `falta la pregunta ${id}`).toBeDefined();
      for (const lang of ['es', 'en']) {
        expect(pregunta?.pregunta[lang]?.trim()).toBeTruthy();
        expect(pregunta?.respuesta[lang]?.trim()).toBeTruthy();
      }
    }
  });

  it('mantiene idénticas las copias públicas del conocimiento', () => {
    for (const nombre of ['somospanas.es.md', 'somospanas.en.md']) {
      const fuente = readFileSync(join(CONTENIDO, 'conocimiento', nombre), 'utf8');
      const copia = readFileSync(join(RAIZ, 'apps', 'web', 'public', 'conocimiento', nombre), 'utf8');
      expect(copia).toBe(fuente);
    }
  });
});
