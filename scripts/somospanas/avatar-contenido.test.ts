/**
 * Reglas de contenido de la avatar y preguntas frecuentes (NAP-S7, ampliadas en NAP-S9).
 * Depende de: contenido/avatar.json, contenido/tutorial.json, contenido/preguntas.json y
 * contenido/conocimiento/**.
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
  it('no usa «pana» ni «panas» genérico, solo la marca Somos Panas', () => {
    const rutas = [
      join(CONTENIDO, 'avatar.json'),
      join(CONTENIDO, 'preguntas.json'),
      join(CONTENIDO, 'tutorial.json'),
      ...archivosConocimiento(),
    ];
    const infracciones = rutas.filter((ruta) => {
      const sinMarca = readFileSync(ruta, 'utf8').replace(/somos[ -]panas/gi, '');
      return /\bpana(?:s)?\b/i.test(sinMarca);
    });
    expect(infracciones).toEqual([]);
  });

  it('el saludo público presenta el sitio, las reuniones abiertas y termina en pregunta', () => {
    for (const lang of ['es', 'en'] as const) {
      const saludo = AVATAR[lang].initialSpeech.public as string;
      expect(saludo).toMatch(lang === 'es' ? /presentación completa, sin acortarla/i : /complete introduction, without shortening it/i);
      expect(saludo).toMatch(lang === 'es' ? /organizar/i : /organize/i);
      expect(saludo).toMatch(lang === 'es' ? /invitaci[oó]n|enlace/i : /invitation|link/i);
      expect(saludo).toMatch(lang === 'es' ? /reuniones abiertas/i : /open meetups/i);
      const final = saludo.trim().replace(/[»”"]+$/, '').trim();
      expect(final).toMatch(/\?$/);
    }
  });

  it('la regla pública responde con el conocimiento y ofrece eventos o crear una reunión', () => {
    for (const lang of ['es', 'en'] as const) {
      const texto = AVATAR[lang].instructions as string;
      expect(texto).toMatch(
        lang === 'es' ? /responde dudas con el conocimiento/i : /answer questions with the knowledge/i,
      );
      expect(texto).toContain('list_open_events');
      expect(texto).toContain('start_new_space');
    }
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

  it('responde «¿Qué es Somos Panas?» con la presentación del sitio', () => {
    const faq = PREGUNTAS.preguntas.find((item: { id: string }) => item.id === 'que-es-somos-panas') as
      | { pregunta: Record<string, string>; respuesta: Record<string, string> }
      | undefined;
    expect(faq?.pregunta.es).toBe('¿Qué es Somos Panas?');
    expect(faq?.pregunta.en).toBe('What is Somos Panas?');
    for (const lang of ['es', 'en'] as const) {
      expect(faq?.respuesta[lang]).toMatch(lang === 'es' ? /reuniones entre amigos/i : /meetups among friends/i);
      expect(faq?.respuesta[lang]).toMatch(/QR/);
      expect(faq?.respuesta[lang]).toMatch(lang === 'es' ? /sin cobro en línea/i : /no online checkout/i);
    }
  });

  it('la regla pública llama a start_new_space y resalta el botón de crear', () => {
    for (const lang of ['es', 'en'] as const) {
      const texto = AVATAR[lang].instructions as string;
      expect(texto).toContain('start_new_space');
      expect(texto).toMatch(lang === 'es' ? /Crea tu reunión/ : /Create your meetup/);
      expect(texto).toMatch(
        lang === 'es'
          ? /Nunca digas que crear no está disponible salvo que la tool devuelva error/
          : /Never say creation is unavailable unless the tool returns an error/,
      );
    }
  });

  it('la regla de errores invita a enviar el reporte y nunca dice que se envió', () => {
    for (const lang of ['es', 'en'] as const) {
      const texto = AVATAR[lang].instructions as string;
      expect(texto).toContain("'report-problem'");
      expect(texto).toMatch(lang === 'es' ? /Enviar reporte/ : /Send report/);
      expect(texto).toMatch(lang === 'es' ? /14 días/ : /14 days/);
      expect(texto).toMatch(lang === 'es' ? /nunca digas que el reporte se envió/i : /never say the report was sent/i);
    }
  });

  it('responde «¿Cómo aviso si algo falla?» con el control y los 14 días', () => {
    const faq = PREGUNTAS.preguntas.find((item: { id: string }) => item.id === 'reportar-problema') as
      | { pregunta: Record<string, string>; respuesta: Record<string, string> }
      | undefined;
    expect(faq?.pregunta.es).toBe('¿Cómo aviso si algo falla?');
    expect(faq?.pregunta.en).toBe('How do I report a problem?');
    for (const lang of ['es', 'en'] as const) {
      expect(faq?.respuesta[lang]).toMatch(lang === 'es' ? /¿Algo falló\? Enviar reporte/ : /Something failed\? Send report/);
      expect(faq?.respuesta[lang]).toMatch(lang === 'es' ? /14 días/ : /14 days/);
      expect(faq?.respuesta[lang]).toMatch(lang === 'es' ? /conversación de esa sesión/ : /session's conversation/);
    }
  });

  it('el conocimiento explica cómo reportar un fallo y los 14 días', () => {
    const fuenteEs = readFileSync(join(CONTENIDO, 'conocimiento', 'somospanas.es.md'), 'utf8');
    const fuenteEn = readFileSync(join(CONTENIDO, 'conocimiento', 'somospanas.en.md'), 'utf8');
    expect(fuenteEs).toMatch(/## Si algo falla[\s\S]*¿Algo falló\? Enviar reporte[\s\S]*14 días/);
    expect(fuenteEn).toMatch(/## If something fails[\s\S]*Something failed\? Send report[\s\S]*14 days/);
  });

  it('abre el conocimiento con un apartado «Qué es Somos Panas»', () => {
    const fuenteEs = readFileSync(join(CONTENIDO, 'conocimiento', 'somospanas.es.md'), 'utf8');
    const fuenteEn = readFileSync(join(CONTENIDO, 'conocimiento', 'somospanas.en.md'), 'utf8');
    expect(fuenteEs).toMatch(/^# .+\n\n## Qué es Somos Panas\n/);
    expect(fuenteEn).toMatch(/^# .+\n\n## What is Somos Panas\n/);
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
