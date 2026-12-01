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
      expect(faq?.respuesta[lang]).toMatch(
        lang === 'es' ? /directo al organizador/i : /directly to the organizer/i,
      );
      expect(faq?.respuesta[lang]).not.toMatch(
        lang === 'es' ? /sin cobro en línea|fuera del sitio/i : /no online checkout|outside the site/i,
      );
    }
  });

  it("'public' crea en la misma pantalla con start_new_space", () => {
    for (const lang of ['es', 'en'] as const) {
      const texto = AVATAR[lang].instructions as string;
      expect(texto).toContain('start_new_space');
      expect(texto).toMatch(lang === 'es' ? /misma pantalla/i : /same screen/i);
      expect(texto).toMatch(lang === 'es' ? /sin cambiar de página/i : /without changing pages/i);
      expect(texto).toMatch(lang === 'es' ? /aviso de sistema/i : /system notice/i);
      expect(texto).toMatch(
        lang === 'es' ? /empieza de inmediato por el tipo de reunión/i : /start immediately with the meetup type/i,
      );
      expect(texto).not.toMatch(lang === 'es' ? /pídele que lo pulse/i : /ask them to press it/i);
    }
  });

  it('la regla de varios datos llena todo en una sola llamada', () => {
    for (const lang of ['es', 'en'] as const) {
      const texto = AVATAR[lang].instructions as string;
      expect(texto).toMatch(lang === 'es' ? /varios datos en una sola respuesta/i : /several details in one answer/i);
      expect(texto).toMatch(
        lang === 'es' ? /una sola llamada a fill_event_draft/i : /single fill_event_draft call/i,
      );
      expect(texto).toMatch(lang === 'es' ? /primer paso que falte/i : /first missing step/i);
      expect(texto).toMatch(lang === 'es' ? /nunca los ya llenados/i : /never the ones already filled/i);
      expect(texto).toMatch(lang === 'es' ? /pregunta solo lo que falte/i : /ask only for what is missing/i);
      expect(texto).toMatch(
        lang === 'es'
          ? /confirma en una frase corta y sigue, sin pedir permiso/i
          : /confirm in one short sentence and continue without asking permission/i,
      );
    }
  });

  it('el saludo de creador pide la reunión en una frase como instrucción', () => {
    for (const lang of ['es', 'en'] as const) {
      const saludo = AVATAR[lang].initialSpeech.creator as string;
      const texto = AVATAR[lang].instructions as string;
      expect(saludo).toContain('{avatar}');
      expect(saludo).toMatch(lang === 'es' ? /primera intervención es exactamente esta/i : /first turn is exactly this/i);
      expect(saludo).toMatch(lang === 'es' ? /sin acortarla/i : /without shortening it/i);
      expect(saludo).toMatch(lang === 'es' ? /en una frase/i : /in one sentence/i);
      expect(saludo).toMatch(lang === 'es' ? /cuota por persona/i : /per-person share/i);
      expect(saludo).toMatch(lang === 'es' ? /revisas y publicas/i : /review and publish/i);
      expect(saludo).not.toMatch(lang === 'es' ? /correo de recuperación/i : /recovery email/i);
      expect(saludo).not.toMatch(lang === 'es' ? /nunca publico/i : /never publish/i);
      expect(saludo).toMatch(lang === 'es' ? /si la sesión trae un evento/i : /if the session includes an event/i);
      expect(texto).toMatch(lang === 'es' ? /correo de recuperación/i : /recovery email/i);
      expect(texto).toMatch(lang === 'es' ? /nunca publiques tú/i : /never publish yourself/i);
    }
  });

  it('ya no conserva la regla vieja de no reenviar campos de pasos anteriores', () => {
    for (const lang of ['es', 'en'] as const) {
      const texto = AVATAR[lang].instructions as string;
      expect(texto).not.toMatch(
        lang === 'es' ? /sin reenviar los campos de pasos anteriores/i : /without resending fields from earlier steps/i,
      );
      expect(texto).not.toMatch(
        lang === 'es' ? /solo con el campo de ese paso[^.]*sin reenviar/i : /with only that step's field[^.]*without resending/i,
      );
    }
  });

  it('la FAQ y el conocimiento explican crear desde la portada en una frase', () => {
    const faq = PREGUNTAS.preguntas.find((item: { id: string }) => item.id === 'crear-reunion-frase') as
      | { pregunta: Record<string, string>; respuesta: Record<string, string> }
      | undefined;
    expect(faq).toBeDefined();
    for (const lang of ['es', 'en'] as const) {
      expect(faq?.pregunta[lang]?.trim()).toBeTruthy();
      expect(faq?.respuesta[lang]).toMatch(lang === 'es' ? /portada/i : /homepage/i);
      expect(faq?.respuesta[lang]).toMatch(lang === 'es' ? /misma pantalla/i : /same screen/i);
      expect(faq?.respuesta[lang]).toMatch(lang === 'es' ? /una frase/i : /one sentence/i);
      expect(faq?.respuesta[lang]).toMatch(lang === 'es' ? /Publicar/ : /Publish/);
    }
    const fuenteEs = readFileSync(join(CONTENIDO, 'conocimiento', 'somospanas.es.md'), 'utf8');
    const fuenteEn = readFileSync(join(CONTENIDO, 'conocimiento', 'somospanas.en.md'), 'utf8');
    expect(fuenteEs).toMatch(/## Cómo se crea una reunión[\s\S]*misma pantalla[\s\S]*una frase/i);
    expect(fuenteEn).toMatch(/## How a meetup is created[\s\S]*same screen[\s\S]*one sentence/i);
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

  it('NAP-S12: el saludo público y las instrucciones usan la cuota en positivo', () => {
    for (const lang of ['es', 'en'] as const) {
      const saludo = AVATAR[lang].initialSpeech.public as string;
      const prohibidos = lang === 'es'
        ? [/sin cobro en línea/i, /fuera del sitio/i, /PayPal/i]
        : [/no online checkout/i, /outside the site/i, /PayPal/i];
      for (const prohibido of prohibidos) expect(saludo).not.toMatch(prohibido);
      expect(saludo).toMatch(lang === 'es' ? /directo al organizador/i : /directly to the organizer/i);

      const invitado = AVATAR[lang].initialSpeech.guest as string;
      expect(invitado).not.toMatch(lang === 'es' ? /no hay cobro en línea/i : /no online checkout/i);
      expect(invitado).toMatch(lang === 'es' ? /directo al organizador/i : /directly to the organizer/i);

      const texto = AVATAR[lang].instructions as string;
      expect(texto).toMatch(
        lang === 'es'
          ? /Tu saludo inicial puede llegarte como mensaje de sistema cuando tu video ya se ve en pantalla/i
          : /Your initial greeting may arrive as a system message once your video is already visible on screen/i,
      );
      expect(texto).toMatch(
        lang === 'es'
          ? /Si la persona ya te habló antes, respóndele primero y no repitas la presentación/i
          : /If the person has already spoken to you, answer them first and do not repeat the introduction/i,
      );
      expect(texto).toMatch(lang === 'es' ? /explica primero cómo sí se paga/i : /first explain how payment works/i);
      expect(texto).toMatch(
        lang === 'es' ? /cada invitado paga su cuota directo al organizador/i : /each guest pays their share directly to the organizer/i,
      );
      expect(texto).toMatch(
        lang === 'es' ? /Nunca empieces la respuesta con lo que no hay/i : /Never start the answer with what is not available/i,
      );
      expect(texto).toMatch(
        lang === 'es' ? /no cobra, no guarda el dinero ni hace reembolsos/i : /never charges, never holds the money, and does not issue refunds/i,
      );
      expect(texto).toMatch(lang === 'es' ? /host legado histórico/i : /historical legacy host/i);
    }
  });

  it('NAP-S12: la FAQ de la cuota empieza con el mensaje positivo', () => {
    const faq = PREGUNTAS.preguntas.find((item: { id: string }) => item.id === 'colecta-reunion-nueva') as
      | { pregunta: Record<string, string>; respuesta: Record<string, string> }
      | undefined;
    expect(faq).toBeDefined();
    for (const lang of ['es', 'en'] as const) {
      expect(faq?.respuesta[lang]).toMatch(
        lang === 'es'
          ? /^Cada invitado paga su cuota directo al organizador/
          : /^Each guest pays their share directly to the organizer/,
      );
      expect(faq?.respuesta[lang]).not.toMatch(
        lang === 'es' ? /no hay PayPal|sin cobro en línea/i : /no PayPal|no online checkout/i,
      );
    }
  });

  it('NAP-S12: el conocimiento cuenta la cuota en positivo', () => {
    for (const lang of ['es', 'en'] as const) {
      const fuente = readFileSync(join(CONTENIDO, 'conocimiento', `somospanas.${lang}.md`), 'utf8');
      expect(fuente).toMatch(lang === 'es' ? /directo al organizador/i : /directly to the organizer/i);
      expect(fuente).not.toMatch(lang === 'es' ? /sin cobro en línea|fuera del sitio/i : /no online checkout|outside the site/i);
    }
  });

  it('NAP-13: la entrevista pide medios de pago y lista participativa', () => {
    for (const lang of ['es', 'en'] as const) {
      const texto = AVATAR[lang].instructions as string;
      expect(texto).toContain('paymentMethods');
      expect(texto).toContain('guestList');
      expect(texto).toContain('payment-methods');
      expect(texto).toContain('paid-button');
      expect(texto).toContain('guest-list');
      expect(texto).toMatch(lang === 'es' ? /cómo le pagan/i : /how they will be paid/i);
      expect(texto).toMatch(lang === 'es' ? /es opcional/i : /it is optional/i);
      expect(texto).toMatch(
        lang === 'es' ? /participativa.*reservada/i : /participatory.*private/i,
      );
      expect(texto).toMatch(lang === 'es' ? /«Ya pagué»/ : /“I already paid”/);
    }
  });

  it('NAP-13: la FAQ y el conocimiento explican «Ya pagué» y la lista', () => {
    const cuota = PREGUNTAS.preguntas.find((item: { id: string }) => item.id === 'colecta-reunion-nueva') as
      | { respuesta: Record<string, string> }
      | undefined;
    for (const lang of ['es', 'en'] as const) {
      expect(cuota?.respuesta[lang]).toMatch(lang === 'es' ? /«Ya pagué»/ : /“I already paid”/);
      expect(cuota?.respuesta[lang]).toMatch(lang === 'es' ? /contacto verificado/i : /verified contact/i);
      expect(cuota?.respuesta[lang]).toMatch(lang === 'es' ? /pago confirmado/i : /payment confirmed/i);
    }

    const lista = PREGUNTAS.preguntas.find((item: { id: string }) => item.id === 'lista-participativa') as
      | { respuesta: Record<string, string> }
      | undefined;
    expect(lista).toBeDefined();
    for (const lang of ['es', 'en'] as const) {
      expect(lista?.respuesta[lang]).toMatch(lang === 'es' ? /participativa/i : /participatory/i);
      expect(lista?.respuesta[lang]).toMatch(lang === 'es' ? /reservada/i : /private/i);
      expect(lista?.respuesta[lang]).toMatch(lang === 'es' ? /pago confirmado/i : /payment confirmed/i);
    }

    const fuenteEs = readFileSync(join(CONTENIDO, 'conocimiento', 'somospanas.es.md'), 'utf8');
    const fuenteEn = readFileSync(join(CONTENIDO, 'conocimiento', 'somospanas.en.md'), 'utf8');
    expect(fuenteEs).toMatch(/## Aportes y pagos hoy[\s\S]*Cómo pagar[\s\S]*«Ya pagué»/);
    expect(fuenteEn).toMatch(/## Contributions and payments today[\s\S]*How to pay[\s\S]*“I already paid”/);
    expect(fuenteEs).toMatch(/## Lista de invitados: reservada o participativa/);
    expect(fuenteEn).toMatch(/## Guest list: private or participatory/);
  });

  it('NAP-S15: la guía resume privacidad y apunta a la política del pie', () => {
    const faq = PREGUNTAS.preguntas.find((item: { id: string }) => item.id === 'que-hacen-con-mis-datos') as
      | { pregunta: Record<string, string>; respuesta: Record<string, string> }
      | undefined;
    expect(faq).toBeDefined();
    for (const lang of ['es', 'en'] as const) {
      expect(faq?.respuesta[lang]).toMatch(lang === 'es' ? /72 horas/i : /72 hours/i);
      expect(faq?.respuesta[lang]).toMatch(/Napster/);
      expect(faq?.respuesta[lang]).toMatch(
        lang === 'es' ? /fuera de Ecuador/i : /outside Ecuador/i,
      );
      expect(faq?.respuesta[lang]).toMatch(lang === 'es' ? /sin publicidad|No hay publicidad/i : /no advertising/i);
      expect(faq?.respuesta[lang]).toContain(lang === 'es' ? '«Borrar mis datos»' : '“Delete my data”');
      expect(faq?.respuesta[lang]).toMatch(lang === 'es' ? /Política de privacidad/i : /Privacy Policy/i);

      const texto = AVATAR[lang].instructions as string;
      expect(texto).toMatch(lang === 'es' ? /Política de privacidad del pie/i : /Privacy Policy in the footer/i);
      expect(texto).toMatch(lang === 'es' ? /datos sensibles/i : /sensitive data/i);
      expect(texto).toMatch(lang === 'es' ? /fotos de terceros/i : /photos of third parties/i);
    }

    const fuenteEs = readFileSync(join(CONTENIDO, 'conocimiento', 'somospanas.es.md'), 'utf8');
    const fuenteEn = readFileSync(join(CONTENIDO, 'conocimiento', 'somospanas.en.md'), 'utf8');
    expect(fuenteEs).toMatch(/## Privacidad y tus datos[\s\S]*72 horas[\s\S]*Borrar mis datos/i);
    expect(fuenteEn).toMatch(/## Privacy and your data[\s\S]*72 hours[\s\S]*Delete my data/i);
  });

  it('NAP-S16: propone título, no promete el correo antes de publicar y responde el idioma', () => {
    for (const lang of ['es', 'en'] as const) {
      const texto = AVATAR[lang].instructions as string;
      expect(texto).toMatch(
        lang === 'es'
          ? /En el paso del tipo, propone un nombre corto[\s\S]*title[\s\S]*step 'template'/i
          : /At the type step, propose a short name[\s\S]*title[\s\S]*step 'template'/i,
      );
      expect(texto).toMatch(
        lang === 'es'
          ? /Antes de invitar a pulsar «Publicar»[\s\S]*fill_event_draft[\s\S]*title/i
          : /Before inviting them to press “Publish”[\s\S]*fill_event_draft[\s\S]*title/i,
      );
      expect(texto).toMatch(
        lang === 'es'
          ? /Antes de publicar, solo menciona que el correo de recuperación \(opcional\) aparece después de publicar/i
          : /Before publishing, only mention that the recovery email \(optional\) appears after publishing/i,
      );
      expect(texto).toMatch(lang === 'es' ? /nunca intentes resaltarlo/i : /never try to highlight it/i);

      const mark = lang === 'es' ? 'Cuando recibas el mensaje system' : 'When you receive the system message';
      const antesDePublicar = texto.slice(0, texto.indexOf(mark));
      expect(antesDePublicar).not.toContain("show_on_screen 'recovery-email'");
      expect(texto.slice(texto.indexOf(mark))).toContain("show_on_screen 'recovery-email'");

      expect(texto).toMatch(lang === 'es' ? /idioma de la página/i : /page language/i);
      expect(texto).toMatch(lang === 'es' ? /selector «Idioma»/i : /“Language” selector/i);
      expect(texto).toMatch(lang === 'es' ? /responde en el idioma de la página/i : /speak in the page language/i);
      expect(texto).not.toMatch(/solo puedo hablar|only speak/i);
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
