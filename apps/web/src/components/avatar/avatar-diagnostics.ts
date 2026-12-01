/**
 * Historial de diagnóstico de la guía Napster (NAP-U11). Registra en memoria
 * los cambios de estado con tiempos, los errores con código y cada tool con
 * su resultado y duración. Nunca guarda los argumentos de las tools, el token
 * ni la conversación: el transcript vive en `useNapsterSession` (captions y
 * mensajes de texto) y solo viaja en el reporte manual, con el clic.
 *
 * Envíos automáticos sin contenido (kind 'diagnostic'): al primer error de
 * cada tipo y al cerrar o salir de la página (sendBeacon si existe). Como
 * máximo 5 por sesión; un fallo de envío nunca rompe la sesión ni se muestra.
 */
import type { AvatarLang, AvatarVisitor } from '@fiestapay/shared';
import { APP_VERSION_LABEL } from '../../version';

export const AVATAR_REPORTS_URL = '/api/avatar-reports';
/** Tope del cuerpo según el contrato con el servidor (DSH). */
export const AVATAR_REPORT_MAX_BYTES = 64 * 1024;
/** Tope de envíos automáticos por sesión; el reporte manual no cuenta. */
export const AVATAR_DIAGNOSTIC_MAX_SENDS = 5;
const MAX_EVENTS = 200;
const MAX_TRANSCRIPT = 100;
const MAX_TEXT = 500;
const MAX_PAGE = 100;
const MAX_AGENT = 40;

export type AvatarReportKind = 'diagnostic' | 'report';
export type AvatarDiagnosticEventType = 'status' | 'tool' | 'error';

export interface AvatarDiagnosticEvent {
  t: number;
  type: AvatarDiagnosticEventType;
  name: string;
  code?: string;
  ms?: number;
}

export interface AvatarReportLine {
  role: 'guide' | 'person';
  text: string;
}

export interface AvatarReportBody {
  kind: AvatarReportKind;
  visitor: AvatarVisitor | null;
  page: string;
  lang: AvatarLang;
  agent?: string;
  events: AvatarDiagnosticEvent[];
  transcript?: AvatarReportLine[];
  note?: string;
}

/** La tool `show_on_screen{report-problem}` lo despacha; la tarjeta lo escucha y abre la confirmación. */
export const AVATAR_REPORT_OPEN_EVENT = 'napster:report-open' as const;

/** Pide a la tarjeta montada que abra la confirmación de reporte (nunca envía). */
export function openAvatarReportPanel(): void {
  try {
    document.dispatchEvent(new CustomEvent(AVATAR_REPORT_OPEN_EVENT));
  } catch {
    // Sin tarjeta montada el aviso no hace nada.
  }
}

export class AvatarReportError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'AvatarReportError';
    this.status = status;
  }
}

const TOKEN_OK = /^[a-z0-9_.:-]{1,40}$/;

/** Deja un nombre o código dentro de `/^[a-z0-9_.:-]{1,40}$/`; lo ajeno cae al respaldo. */
export function cleanReportToken(value: string, fallback: string): string {
  const clean = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.:-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  if (clean.length > 0 && TOKEN_OK.test(clean)) return clean;
  return TOKEN_OK.test(fallback) ? fallback : 'session';
}

/** Solo la ruta, empieza con '/', máximo 100. */
export function cleanReportPage(path: string): string {
  const trimmed = path.trim().slice(0, MAX_PAGE);
  if (trimmed.startsWith('/')) return trimmed;
  return `/${trimmed}`.slice(0, MAX_PAGE);
}

interface CaptionLike {
  id: number;
  role: 'user' | 'assistant';
  text: string;
}

/**
 * Junta los dos buffers del hook en el transcript del reporte: por id (el
 * hook los numera con el mismo contador), la guía y la persona recortadas a
 * 500 y como mucho las 100 últimas líneas. No toca la red ni el DOM.
 */
export function captionsToTranscript(
  captions: readonly CaptionLike[],
  textMessages: readonly CaptionLike[],
): AvatarReportLine[] {
  const merged = [...captions, ...textMessages].sort((a, b) => a.id - b.id);
  const lines: AvatarReportLine[] = [];
  for (const caption of merged) {
    const text = caption.text.trim().slice(0, MAX_TEXT);
    if (text.length === 0) continue;
    // NAP-U21: el JSON de tool nunca viaja en el reporte aunque llegue al buffer.
    if (text.startsWith('{"') || text.startsWith('"{')) continue;
    lines.push({ role: caption.role === 'user' ? 'person' : 'guide', text });
  }
  return lines.slice(-MAX_TRANSCRIPT);
}

function clippedEvents(events: readonly AvatarDiagnosticEvent[]): AvatarDiagnosticEvent[] {
  return events.slice(-MAX_EVENTS).map((event) => ({
    t: Number.isSafeInteger(event.t) && event.t >= 0 ? event.t : 0,
    type: event.type,
    name: cleanReportToken(event.name, 'session'),
    ...(event.code !== undefined ? { code: cleanReportToken(event.code, 'error') } : {}),
    ...(event.ms !== undefined && Number.isSafeInteger(event.ms) && event.ms >= 0 ? { ms: event.ms } : {}),
  }));
}

/**
 * Arma el cuerpo dentro de todos los límites del contrato (listas, textos y
 * 64 KB). El transcript y la nota solo viajan con kind 'report'; si el cuerpo
 * sigue grande se recortan primero las líneas viejas y luego los eventos.
 */
export function buildAvatarReportBody(input: {
  kind: AvatarReportKind;
  visitor: AvatarVisitor | null;
  page: string;
  lang: AvatarLang;
  agent?: string | null;
  events: readonly AvatarDiagnosticEvent[];
  transcript?: readonly AvatarReportLine[];
  note?: string;
}): AvatarReportBody {
  let events = clippedEvents(input.events);
  let transcript =
    input.kind === 'report'
      ? (input.transcript ?? [])
          .map((line) => ({ role: line.role, text: line.text.slice(0, MAX_TEXT) }))
          .filter((line) => line.text.length > 0)
          .slice(-MAX_TRANSCRIPT)
      : undefined;
  const note =
    input.kind === 'report' && input.note && input.note.trim().length > 0
      ? input.note.trim().slice(0, MAX_TEXT)
      : undefined;
  const agent = input.agent && input.agent.trim().length > 0 ? input.agent.trim().slice(0, MAX_AGENT) : undefined;

  const body = (): AvatarReportBody => ({
    kind: input.kind,
    visitor: input.visitor,
    page: cleanReportPage(input.page),
    lang: input.lang,
    ...(agent !== undefined ? { agent } : {}),
    events,
    ...(transcript !== undefined ? { transcript } : {}),
    ...(note !== undefined ? { note } : {}),
  });
  // Recortes progresivos hasta entrar en 64 KB; los topes ya acotan el bucle.
  while (JSON.stringify(body()).length > AVATAR_REPORT_MAX_BYTES && transcript !== undefined && transcript.length > 0) {
    transcript = transcript.slice(-Math.max(0, transcript.length - 10));
  }
  while (JSON.stringify(body()).length > AVATAR_REPORT_MAX_BYTES && events.length > 50) {
    events = events.slice(-Math.max(50, events.length - 20));
  }
  return body();
}

const REF_OK = /^[A-Z0-9]{6}$/;

/**
 * Envía un reporte o diagnóstico y devuelve su referencia. Cualquier fallo
 * (red, 400, 404 apagada, 413, 429 o cuerpo inválido) lanza AvatarReportError;
 * la llamada decide si lo muestra (reporte manual) o lo traga (diagnóstico).
 */
export async function postAvatarReport(body: AvatarReportBody): Promise<string> {
  let res: Response;
  try {
    res = await fetch(AVATAR_REPORTS_URL, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AvatarReportError('No se pudo enviar el reporte', 0);
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  const ref =
    res.ok && data && typeof data === 'object'
      ? (data as Record<string, unknown>).ref
      : undefined;
  if (res.ok && typeof ref === 'string' && REF_OK.test(ref)) return ref;
  throw new AvatarReportError('No se pudo enviar el reporte', res.status);
}

/**
 * Envío best-effort al cerrar o salir (NAP-U11): sendBeacon primero y fetch
 * con keepalive si no hay beacon o lo rechaza. Nunca lanza ni avisa.
 */
export function queueAvatarReport(body: AvatarReportBody): void {
  const payload = JSON.stringify(body);
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob =
        typeof Blob === 'function' ? new Blob([payload], { type: 'application/json' }) : payload;
      if (navigator.sendBeacon(AVATAR_REPORTS_URL, blob)) return;
    }
  } catch {
    // Sin beacon: se intenta el fetch con keepalive.
  }
  try {
    const pending = fetch(AVATAR_REPORTS_URL, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    });
    if (pending && typeof pending.catch === 'function') pending.catch(() => undefined);
  } catch {
    // El diagnóstico nunca rompe la salida de la página.
  }
}

export interface AvatarDiagnosticsOptions {
  lang: AvatarLang;
  visitor?: AvatarVisitor | null;
  page?: string;
  agent?: string | null;
  /** Reloj inyectable; las pruebas fijan los tiempos. */
  now?: () => number;
}

export interface AvatarDiagnostics {
  /** Marca que la sesión arrancó (clic); sin arranque el cierre no envía. Rearma el cierre. */
  markStarted: () => void;
  /** Arma el cuerpo del reporte manual con el contexto actual y la página de ahora. */
  buildReport: (transcript: readonly AvatarReportLine[], note?: string) => AvatarReportBody;
  setVisitor: (visitor: AvatarVisitor | null) => void;
  setAgent: (agent: string | null) => void;
  setLang: (lang: AvatarLang) => void;
  recordStatus: (name: string) => void;
  /** Registra un error y, la primera vez de cada código, envía un diagnóstico. */
  recordError: (code: string, name?: string) => void;
  /** Registra una tool: nombre, 'ok' o código de error, y duración en ms. */
  recordTool: (name: string, code: string, ms: number) => void;
  /** Copia recortada de los eventos para el reporte manual. */
  snapshotEvents: () => AvatarDiagnosticEvent[];
  /** Envíos automáticos hechos; las pruebas vigilan el tope de 5. */
  sentCount: () => number;
  /** Espera los envíos automáticos en vuelo (solo pruebas). */
  flush: () => Promise<void>;
  /** Registra el cierre y envía los tiempos; idempotente y silencioso. */
  close: () => void;
}

function currentPage(): string {
  try {
    return cleanReportPage(window.location.pathname || '/');
  } catch {
    return '/';
  }
}

export function createAvatarDiagnostics(options: AvatarDiagnosticsOptions): AvatarDiagnostics {
  const now = options.now ?? Date.now;
  const startedAt = now();
  let lang = options.lang;
  let visitor: AvatarVisitor | null = options.visitor ?? null;
  let agent = options.agent ?? null;
  const page = options.page !== undefined ? cleanReportPage(options.page) : currentPage();
  const events: AvatarDiagnosticEvent[] = [
    // NAP-U18: la versión viaja como primer estado del diagnóstico y del reporte.
    { t: 0, type: 'status', name: cleanReportToken(`version:${APP_VERSION_LABEL}`, 'version') },
  ];
  const errorKindsSent = new Set<string>();
  const pending: Promise<void>[] = [];
  let started = false;
  let closed = false;
  let sends = 0;

  const elapsed = (): number => {
    const ms = now() - startedAt;
    return Number.isFinite(ms) && ms >= 0 ? Math.round(ms) : 0;
  };

  const diagnosticBody = (): AvatarReportBody =>
    buildAvatarReportBody({ kind: 'diagnostic', visitor, page, lang, agent, events });

  const fireAuto = (): void => {
    if (sends >= AVATAR_DIAGNOSTIC_MAX_SENDS) return;
    sends += 1;
    const attempt = postAvatarReport(diagnosticBody()).then(
      () => undefined,
      () => undefined,
    );
    pending.push(attempt);
  };

  return {
    markStarted: () => {
      started = true;
      closed = false;
    },
    buildReport: (transcript, note) =>
      buildAvatarReportBody({
        kind: 'report',
        visitor,
        page: currentPage(),
        lang,
        agent,
        events,
        transcript,
        note,
      }),
    setVisitor: (next) => {
      visitor = next;
    },
    setAgent: (next) => {
      agent = next;
    },
    setLang: (next) => {
      lang = next;
    },
    recordStatus: (name) => {
      events.push({ t: elapsed(), type: 'status', name: cleanReportToken(name, 'session') });
    },
    recordError: (code, name = 'session') => {
      const cleanCode = cleanReportToken(code, 'error');
      events.push({ t: elapsed(), type: 'error', name: cleanReportToken(name, 'session'), code: cleanCode });
      // Al primer error de cada tipo, diagnóstico automático sin contenido.
      if (!errorKindsSent.has(cleanCode)) {
        errorKindsSent.add(cleanCode);
        fireAuto();
      }
    },
    recordTool: (name, code, ms) => {
      events.push({
        t: elapsed(),
        type: 'tool',
        name: cleanReportToken(name, 'tool'),
        code: cleanReportToken(code, 'error'),
        ms: Number.isSafeInteger(ms) && ms >= 0 ? ms : 0,
      });
    },
    snapshotEvents: () => clippedEvents(events),
    sentCount: () => sends,
    flush: async () => {
      await Promise.all(pending.splice(0));
    },
    close: () => {
      if (closed || !started) return;
      closed = true;
      events.push({ t: elapsed(), type: 'status', name: 'closed' });
      if (sends >= AVATAR_DIAGNOSTIC_MAX_SENDS) return;
      sends += 1;
      queueAvatarReport(diagnosticBody());
    },
  };
}
