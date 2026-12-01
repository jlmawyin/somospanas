/**
 * Sesión de avatar Napster (NAP-F3 video, NAP-F4w invitado/creador y texto).
 * Depende del SDK `@touchcastllc/napster-companion-api`, de
 * `api.createAvatarSession`/`queueAvatarSessionEnd` y del router de tools. El
 * micrófono y la red solo se tocan tras un clic; sin clic no hay `init`,
 * `getToken` ni socket. Cadena de respaldo: video → chat de texto Napster por
 * WebSocket → recorrido fijo de lectura. El visitante y las tools salen del
 * servidor (`visitor`), nunca de la vista.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  DataChannelMessageType,
  NapsterCompanionApiSdk,
  type NapsterCompanionApiConfig,
  type NapsterCompanionApiInstance,
} from '@touchcastllc/napster-companion-api';
import type { AvatarLang, AvatarSessionResponse, AvatarVisitor } from '@fiestapay/shared';
import { ApiError, AvatarSessionError, api } from '../../api/client';
import { createAvatarToolRouter, type AvatarToolRouter } from './toolRouter';
import { clearCreateIntent, consumeCreateIntent, peekCreateIntent } from './sessionIntent';
import { installSdkNoScrollFocus } from './sdk-focus-guard';
import { createAvatarDiagnostics, type AvatarDiagnostics } from './avatar-diagnostics';

export type NapsterSessionStatus = 'idle' | 'connecting' | 'live' | 'text' | 'fallback';
// NAP-F4w: el 409 de video abre el chat de texto; el recorrido fijo solo
// distingue lectura voluntaria (`reading`) de video+texto caídos (`unavailable`).
export type NapsterFallbackReason = 'unavailable' | 'reading';

export interface NapsterCaption {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  done: boolean;
}

/** Tope de espera en 429: Retry-After con máximo de 5 s y un solo reintento. */
export const AVATAR_RETRY_MAX_MS = 5_000;
/** NAP-U13: si el video tarda, el saludo sale a los 40 s del audio. */
export const AVATAR_GREETING_TIMEOUT_MS = 40_000;
/** NAP-U23: si no llega transcripción de audio, el texto del modelo se pinta a los 2,5 s. */
export const AVATAR_CAPTION_FALLBACK_MS = 2_500;
/** NAP-U23: un turno propio espera como máximo 8 s a que la guía termine de hablar. */
export const AVATAR_OWN_TURN_MAX_MS = 8_000;
const MAX_CAPTIONS = 50;

/**
 * NAP-U13: la sesión de video trae `greeting` (NAP-S12); el esquema de
 * packages/shared aún no lo trae, así que se lee con un tipo local que
 * compila antes y después del cambio de DSH.
 */
type AvatarSessionWithGreeting = AvatarSessionResponse & { greeting?: unknown };

function sessionGreeting(session: AvatarSessionResponse): string | null {
  const candidate = (session as AvatarSessionWithGreeting).greeting;
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 2000) : null;
}

/**
 * Evento de servidor tal como lo entrega `onData` (NAP-F3: el SDK no exporta
 * `EventMessage` desde su índice, así que se deriva del tipo del callback).
 * El socket de texto usa la misma envoltura `{event, data}` (doc websockets).
 */
type NapsterServerEvent = Parameters<NonNullable<NapsterCompanionApiConfig['onData']>>[0];

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Espera ante 429 en milisegundos (NAP-F3: Retry-After con tope de 5 s).
 * Exportada para probarla sin temporizadores.
 */
export function retryDelayMs(retryAfterSec?: number): number {
  const secs = typeof retryAfterSec === 'number' && Number.isFinite(retryAfterSec) ? retryAfterSec : 1;
  return Math.min(Math.max(secs, 0), AVATAR_RETRY_MAX_MS / 1000) * 1000;
}

/**
 * NAP-U1: el SDK no trae ids de mensaje (`EventMessage.message` solo trae
 * action/content/role), así que la deduplicación es del lado del cliente.
 */
function looksLikeJson(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return false;
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}

/**
 * NAP-U21 (IL4DC3): las respuestas internas de Napster (FAQs) llegan como
 * mensaje de la guía en JSON de tool. Prefijo tras trim, no parseo: en
 * deltas ningún trozo parcial parsea y el resto se pegaría al siguiente.
 */
function looksLikeJsonStart(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.startsWith('{"') || trimmed.startsWith('"{');
}

/**
 * NAP-U21: traga un mensaje JSON de tool entero aunque venga en deltas. El
 * trozo que abre el JSON lo marca; los deltas siguientes del mismo rol se
 * tragan hasta el cierre, para que no quede un resto pegado al mensaje
 * siguiente. Otro rol lo desmarca (la persona siempre pinta).
 */
function createJsonSkip(): {
  swallow: (role: NapsterCaption['role'], text: string, delta: boolean) => boolean;
  reset: () => void;
} {
  let skipRole: NapsterCaption['role'] | null = null;
  return {
    swallow(role, text, delta) {
      if (looksLikeJsonStart(text)) {
        // Completo cierra el salto; parcial lo abre hasta el cierre.
        skipRole = delta ? role : null;
        return true;
      }
      if (skipRole !== null) {
        if (role !== skipRole) {
          skipRole = null;
          return false;
        }
        if (!delta) skipRole = null;
        return true;
      }
      return false;
    },
    reset() {
      skipRole = null;
    },
  };
}

/**
 * NAP-U8: los parciales de voz parten palabras («el» + «12 de…» se pegan como
 * «el12») mientras el final trae el espaciado correcto. La comparación ignora
 * los espacios para no pegar el final tras lo acumulado.
 */
function withoutSpacing(text: string): string {
  return text.replace(/\s+/g, '');
}

/**
 * Agrega un mensaje humano acotando el historial. Se ignoran los vacíos, el
 * JSON (salidas de función como {"events": []}) y los duplicados consecutivos
 * idénticos (eco del usuario, doble `completed`). Un `completed` con el texto
 * completo sustituye lo acumulado; si trae solo el resto, se suma.
 */
function appendCleanMessage(
  prev: NapsterCaption[],
  id: number,
  role: NapsterCaption['role'],
  text: string,
  delta: boolean,
): NapsterCaption[] {
  if (text.trim().length === 0 || looksLikeJson(text)) return prev;
  const last = prev[prev.length - 1];
  if (last && !last.done && last.role === role) {
    const next = [...prev];
    if (text === last.text) {
      // Mismo contenido reenviado: el delta se ignora, el final lo cierra.
      if (delta) return prev;
      next[next.length - 1] = { ...last, done: true };
      return next;
    }
    const resend =
      text.includes(last.text) ||
      last.text.includes(text) ||
      withoutSpacing(text).includes(withoutSpacing(last.text)) ||
      withoutSpacing(last.text).includes(withoutSpacing(text));
    if (!delta && resend) {
      // El final trae el texto completo: sustituye, no suma. En empate gana
      // la versión final.
      next[next.length - 1] = {
        ...last,
        text: text.length >= last.text.length ? text : last.text,
        done: true,
      };
      return next;
    }
    next[next.length - 1] = { ...last, text: last.text + text, done: !delta };
    return next;
  }
  if (!delta && last && last.done && last.role === role && last.text === text) return prev;
  return [...prev, { id, role, text, done: !delta }].slice(-MAX_CAPTIONS);
}

/**
 * NAP-U11: código de diagnóstico para un fallo al pedir el token (403, 409,
 * 429 o red). El token en sí nunca se guarda.
 */
function tokenErrorCode(error: unknown): string {
  if (error instanceof AvatarSessionError) {
    if (error.status === 403 || error.status === 409 || error.status === 429) return String(error.status);
  }
  return 'network';
}

/** NAP-U22: espera antes del único reintento del token de video. */
export const TOKEN_NETWORK_RETRY_MS = 600;

/**
 * NAP-U22 (DANNGG): clase real del fallo al pedir el token, sin datos
 * sensibles (solo el nombre de la clase: `network:TypeError`,
 * `network:AbortError`, `network:timeout`). Los HTTP 403/409/429 conservan
 * su código exacto.
 */
export function tokenErrorClass(error: unknown): string {
  const base = tokenErrorCode(error);
  if (base !== 'network') return base;
  if (error instanceof ApiError && error.status === 408) return 'network:timeout';
  const name = tokenErrorName(error);
  return name ? `network:${name}` : 'network:unknown';
}

/**
 * NAP-U22: nombre de la clase del error, solo letras (DOMException no es
 * Error: los abortos del navegador llegan por esa rama).
 */
function tokenErrorName(error: unknown): string | null {
  let raw: unknown;
  if (error instanceof Error) raw = error.name;
  else if (typeof DOMException !== 'undefined' && error instanceof DOMException) raw = error.name;
  else return null;
  if (typeof raw !== 'string' || raw.length === 0) return null;
  const clean = raw.replace(/[^A-Za-z]/g, '').slice(0, 24);
  return clean.length > 0 ? clean : null;
}

/**
 * NAP-U22 (DANNGG): el token de video reintenta una vez los fallos sin
 * respuesta HTTP (el pedido ni salió del celular: TypeError, AbortError,
 * timeout). Con respuesta del servidor (429, 403, 404, 503…) vale el manejo
 * actual: el 429 ya reintenta dentro del intento.
 */
function isTokenRetryable(error: unknown): boolean {
  return !(error instanceof AvatarSessionError);
}

/** NAP-U1: estados del botón del micrófono en el video. */
export type NapsterMicState = 'ready' | 'listening' | 'processing' | 'denied' | 'error';

export interface UseNapsterSessionOptions {
  lang: AvatarLang;
  visitor?: AvatarVisitor;
  containerRef: RefObject<HTMLDivElement | null>;
  /** Slug del evento abierto; el servidor valida y decide `guest`. */
  eventSlug?: string;
  /**
   * Intención fija de la vista (NAP-F4: crear reunión en el legado pide
   * `intent:'create'` en cada intento, sin depender de la bandera de un uso).
   */
  intent?: 'create';
  /** NAP-U3: avatar elegida del catálogo; viaja como `avatarId` en la sesión. */
  avatarId?: string;
  /**
   * NAP-U12b: foto de la guía para el widget (`agent.photoUrl` en init: la
   * elegida del catálogo, la default en la portada o la general). El círculo
   * de carga del SDK muestra la cara desde el primer instante.
   */
  photoUrl?: string;
  /**
   * NAP-U3: cambiar de avatar con sesión en curso la reinicia. La vista
   * confirma antes y luego sube este contador; en reposo no hace nada.
   */
  restartToken?: number;
  /** Router compartido (video y texto preservan la última lista). */
  router?: AvatarToolRouter;
  /**
   * NAP-U11: diagnóstico compartido con el router y el panel de reporte. Sin
   * él, el hook crea uno propio.
   */
  diagnostics?: AvatarDiagnostics;
}

export interface UseNapsterSession {
  status: NapsterSessionStatus;
  reason: NapsterFallbackReason;
  captions: NapsterCaption[];
  textMessages: NapsterCaption[];
  textReady: boolean;
  /** Verdadero cuando un 404 degradó el saludo de invitado a público. */
  degradedToPublic: boolean;
  /** NAP-F6w: agente de la sesión ('custom' → avatar con foto del organizador). */
  agent: string | null;
  /** NAP-U1: nombre de la avatar si la sesión lo trae (`avatar.firstName`). */
  firstName: string | null;
  /**
   * NAP-U12b: foto que trae la sesión (`avatar.previewUrl`, la del
   * organizador con agente 'custom'); la capa propia la usa al llegar.
   */
  sessionPhoto: string | null;
  /** NAP-U12b: el video está listo (audio+video o `readyVideo` del SDK). */
  videoReady: boolean;
  /** NAP-U12b: el video falló; la sesión sigue solo con voz. */
  videoFailed: boolean;
  /** NAP-U1: estado del botón del micrófono (video). */
  mic: NapsterMicState;
  /** NAP-U23: la guía está hablando (talk_state_changed started). */
  avatarSpeaking: boolean;
  /** NAP-U1: micrófono silenciado por la persona (muteMic del SDK). */
  muted: boolean;
  /** NAP-U1: silencia o reactiva el micrófono del video. */
  toggleMute: () => void;
  /** NAP-U1: reintenta la sesión de video (denegado o error). */
  micRetry: () => void;
  /** Solo el clic en «Conversar» lo llama; sin clic no hay sesión. */
  start: () => void;
  /** Terminar visible: destruye el widget o el socket y cierra el handle. */
  stop: () => void;
  /** «Prefiero leer»: chat de texto con la misma avatar (NAP-F4w). */
  readInstead: () => void;
  /** Punto de extensión del modo texto (NAP-F4w: ya abre el chat). */
  startTextMode: () => void;
  /** Envía un mensaje de texto (solo con el socket abierto). */
  sendText: (text: string) => void;
  /** Avisa al agente de un cambio de sección (solo con sesión lista). */
  notifyLocation: (message: string) => void;
  /**
   * NAP-U3: avisa a la sesión de que la reunión se publicó (sistema
   * «published» con respuesta, video o texto; sin sesión lista no hace nada).
   */
  notifyPublished: () => void;
  /** NAP-U11: historial de diagnóstico de esta tarjeta (estados, errores, tools). */
  diagnostics: AvatarDiagnostics;
}

export function useNapsterSession(options: UseNapsterSessionOptions): UseNapsterSession {
  const visitor = options.visitor ?? 'public';
  const [requested, setRequested] = useState(false);
  const [textRequested, setTextRequested] = useState(false);
  const [status, setStatus] = useState<NapsterSessionStatus>('idle');
  const [reason, setReason] = useState<NapsterFallbackReason>('unavailable');
  const [captions, setCaptions] = useState<NapsterCaption[]>([]);
  const [textMessages, setTextMessages] = useState<NapsterCaption[]>([]);
  const [textReady, setTextReady] = useState(false);
  const [degradedToPublic, setDegradedToPublic] = useState(false);
  /** NAP-F6w: 'custom' cuando el evento tiene avatar con la foto del organizador. */
  const [agent, setAgent] = useState<string | null>(null);
  /** NAP-U1: nombre opcional de la avatar para el título. */
  const [firstName, setFirstName] = useState<string | null>(null);
  /** NAP-U12b: foto de la sesión, video listo y video fallido (ver arriba). */
  const [sessionPhoto, setSessionPhoto] = useState<string | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  /** NAP-U1: estado del micrófono; denegado y error quedan fijos hasta reintentar. */
  const [mic, setMic] = useState<NapsterMicState>('ready');
  const [muted, setMuted] = useState(false);

  const langRef = useRef(options.lang);
  langRef.current = options.lang;
  const eventSlugRef = useRef(options.eventSlug);
  eventSlugRef.current = options.eventSlug;
  const intentPropRef = useRef(options.intent);
  intentPropRef.current = options.intent;
  const avatarIdRef = useRef(options.avatarId);
  avatarIdRef.current = options.avatarId;
  const photoUrlRef = useRef(options.photoUrl);
  photoUrlRef.current = options.photoUrl;
  // NAP-U12b: cada señal de medio se registra una sola vez por sesión.
  const audioReadyRef = useRef(false);
  const videoReadyRef = useRef(false);
  const videoFailedRef = useRef(false);
  // NAP-U13: saludo diferido de la sesión de video (`greeting`); una sola vez.
  const greetingRef = useRef<string | null>(null);
  const greetingSettledRef = useRef(false);
  const greetingTimerRef = useRef<number | null>(null);
  // NAP-U23: turnos propios en cola mientras la guía habla.
  const avatarSpeakingRef = useRef(false);
  // NAP-U22b-I1: la vista reacciona cuando la guía empieza a hablar.
  const [avatarSpeaking, setAvatarSpeakingState] = useState(false);
  const ownTurnQueueRef = useRef<Array<{ run: () => void; timer: number | null }>>([]);
  const publishedSentRef = useRef(false);
  const degradedRef = useRef(false);
  const requestedRef = useRef(false);
  const textRequestedRef = useRef(false);
  const instanceRef = useRef<NapsterCompanionApiInstance | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const handleRef = useRef<string | null>(null);
  const readyRef = useRef(false);
  const textReadyRef = useRef(false);
  const mintErrorRef = useRef<AvatarSessionError | null>(null);
  // NAP-U22: el token de video reintenta una sola vez por pedido.
  const tokenRetriedRef = useRef(false);
  const captionIdRef = useRef(0);
  // NAP-U21: tragadores de JSON de tool, uno por buffer (subtítulos y chat).
  const captionJsonSkipRef = useRef(createJsonSkip());
  const textJsonSkipRef = useRef(createJsonSkip());
  // NAP-U1: espejos para decidir dentro de callbacks y del sondeo del micrófono.
  const micRef = useRef<NapsterMicState>('ready');
  const mutedRef = useRef(false);
  const streamingRef = useRef(false);
  const [videoAttempt, setVideoAttempt] = useState(0);
  const ownRouterRef = useRef<AvatarToolRouter | null>(null);
  if (!ownRouterRef.current) ownRouterRef.current = createAvatarToolRouter({ visitor });
  const router = options.router ?? ownRouterRef.current;
  const ownDiagRef = useRef<AvatarDiagnostics | null>(null);
  if (!ownDiagRef.current && !options.diagnostics) {
    ownDiagRef.current = createAvatarDiagnostics({ lang: options.lang, visitor });
  }
  const diagnostics = options.diagnostics ?? (ownDiagRef.current as AvatarDiagnostics);
  diagnostics.setLang(options.lang);

  const setMicState = useCallback((next: NapsterMicState): void => {
    micRef.current = next;
    setMic(next);
  }, []);

  const resetMic = useCallback((): void => {
    streamingRef.current = false;
    mutedRef.current = false;
    setMuted(false);
    setMicState('ready');
  }, [setMicState]);

  /** NAP-U13: limpia el temporizador de 40 s sin tocar el saludo guardado. */
  const clearGreetingTimer = useCallback((): void => {
    if (greetingTimerRef.current !== null) {
      try {
        window.clearTimeout(greetingTimerRef.current);
      } catch {
        // Sin temporizador, el video o su fallo siguen enviando el saludo.
      }
      greetingTimerRef.current = null;
    }
  }, []);

  /** NAP-U13: el saludo pendiente vuelve a cero con cada intento de video. */
  const resetGreetingState = useCallback((): void => {
    clearGreetingTimer();
    greetingRef.current = null;
    greetingSettledRef.current = false;
  }, [clearGreetingTimer]);

  /** NAP-U12b: el estado de medios vuelve a cero con cada intento de video. */
  const resetVideoState = useCallback((): void => {
    audioReadyRef.current = false;
    videoReadyRef.current = false;
    videoFailedRef.current = false;
    publishedSentRef.current = false;
    resetGreetingState();
    setVideoReady(false);
    setVideoFailed(false);
  }, [resetGreetingState]);

  /**
   * NAP-U12b: el audio está listo (`onAvatarReady`, `ready` solo-audio o
   * `readyAudio` del SDK). Se registra una sola vez, con su tiempo.
   */
  const recordAudioReady = useCallback((): void => {
    if (audioReadyRef.current) return;
    audioReadyRef.current = true;
    diagnostics.recordStatus('readyAudio');
  }, [diagnostics]);

  /**
   * NAP-U12b: el video está listo (`ready` audio+video o `readyVideo` del
   * SDK). Si llegó todo junto, el audio queda registrado primero. Una vez.
   */
  const recordVideoReady = useCallback((): void => {
    if (!audioReadyRef.current) {
      audioReadyRef.current = true;
      diagnostics.recordStatus('readyAudio');
    }
    if (videoReadyRef.current) return;
    videoReadyRef.current = true;
    diagnostics.recordStatus('readyVideo');
  }, [diagnostics]);

  /**
   * NAP-U12b: el video falló y la sesión sigue solo con voz. Se registra una
   * sola vez, con su tiempo.
   */
  const recordVideoFailed = useCallback((): void => {
    if (videoFailedRef.current) return;
    videoFailedRef.current = true;
    diagnostics.recordError('video_failed', 'video');
  }, [diagnostics]);

  /** NAP-U1: silencia o reactiva el micrófono del video (muteMic del SDK). */
  const toggleMute = useCallback((): void => {
    const instance = instanceRef.current as unknown as {
      muteMic?: () => void;
      unmuteMic?: () => void;
    } | null;
    if (!instance) return;
    try {
      if (mutedRef.current) instance.unmuteMic?.();
      else instance.muteMic?.();
    } catch {
      // Si el SDK no responde, el botón conserva su estado anterior.
      return;
    }
    mutedRef.current = !mutedRef.current;
    setMuted(mutedRef.current);
  }, []);

  /** NAP-U1: reintenta la sesión de video tras denegado o error. */
  const micRetry = useCallback((): void => {
    resetMic();
    resetVideoState();
    diagnostics.markStarted();
    diagnostics.recordStatus('connecting');
    if (!requestedRef.current) {
      requestedRef.current = true;
      textRequestedRef.current = false;
      setTextRequested(false);
      setStatus('connecting');
      setRequested(true);
      return;
    }
    setStatus('connecting');
    setVideoAttempt((n) => n + 1);
  }, [resetMic, resetVideoState, diagnostics]);

  /**
   * NAP-U3: el servidor ya trae `avatar.{id, firstName, previewUrl}` y el
   * cliente lo acepta (zod de avatar en `api/client.ts`); lectura tipada.
   * NAP-U12b: la foto de la sesión (la del organizador con agente 'custom')
   * viste la capa propia al llegar.
   */
  const applySessionIdentity = useCallback(
    (session: AvatarSessionResponse): void => {
      setAgent(typeof session.agent === 'string' ? session.agent : null);
      const name = session.avatar?.firstName;
      setFirstName(typeof name === 'string' && name.trim().length > 0 ? name.trim().slice(0, 60) : null);
      const photo = session.avatar?.previewUrl;
      setSessionPhoto(
        typeof photo === 'string' && photo.trim().length > 0 ? photo.trim().slice(0, 2000) : null,
      );
      diagnostics.setVisitor(session.visitor);
      diagnostics.setAgent(typeof session.agent === 'string' ? session.agent : null);
    },
    [diagnostics],
  );

  const sendCommand = useCallback(
    (command: Parameters<NapsterCompanionApiInstance['sendCommand']>[0]): void => {
      try {
        instanceRef.current?.sendCommand(command);
      } catch {
        // Un comando perdido sobre una sesión moribunda no rompe la tarjeta.
      }
    },
    [],
  );

  /** NAP-U23: ejecuta ya los turnos propios que esperaban a que la guía callara. */
  const flushOwnTurns = useCallback((): void => {
    const pending = ownTurnQueueRef.current.splice(0);
    for (const entry of pending) {
      if (entry.timer !== null) {
        try {
          window.clearTimeout(entry.timer);
        } catch {
          // Sin temporizador, la entrada ya está fuera de la cola.
        }
      }
      try {
        entry.run();
      } catch {
        // Un turno propio perdido no rompe la sesión.
      }
    }
  }, []);

  /** NAP-U23: turno propio; si la guía habla, espera al silencio o a 8 s. */
  const enqueueOwnTurn = useCallback(
    (run: () => void): void => {
      if (!avatarSpeakingRef.current) {
        run();
        return;
      }
      const entry: { run: () => void; timer: number | null } = { run, timer: null };
      try {
        entry.timer = window.setTimeout(() => {
          const index = ownTurnQueueRef.current.indexOf(entry);
          if (index >= 0) ownTurnQueueRef.current.splice(index, 1);
          entry.timer = null;
          try {
            run();
          } catch {
            // Un turno propio perdido no rompe la sesión.
          }
        }, AVATAR_OWN_TURN_MAX_MS);
      } catch {
        // Sin temporizador, el silencio de la guía sigue vaciando la cola.
      }
      ownTurnQueueRef.current.push(entry);
    },
    [],
  );

  const setAvatarSpeaking = useCallback(
    (speaking: boolean): void => {
      avatarSpeakingRef.current = speaking;
      setAvatarSpeakingState(speaking);
      if (!speaking) flushOwnTurns();
    },
    [flushOwnTurns],
  );

  const clearOwnTurns = useCallback((): void => {
    const pending = ownTurnQueueRef.current.splice(0);
    for (const entry of pending) {
      if (entry.timer !== null) {
        try {
          window.clearTimeout(entry.timer);
        } catch {
          // La sesión se está cerrando; nada que limpiar.
        }
      }
    }
    avatarSpeakingRef.current = false;
    setAvatarSpeakingState(false);
  }, []);

  /** Envía JSON por el socket de texto (doc channels/websockets). */
  const sendSocket = useCallback((payload: Record<string, unknown>): void => {
    try {
      const socket = socketRef.current;
      if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
    } catch {
      // Un mensaje perdido sobre un socket moribundo no rompe el chat.
    }
  }, []);

  const notifyLocation = useCallback(
    (message: string): void => {
      // NAP-F3: contexto best-effort, solo tras avatar lista (doc client-commands).
      if (readyRef.current && instanceRef.current) {
        sendCommand({
          type: DataChannelMessageType.SEND_MESSAGE,
          data: { role: 'system', text: message, trigger_response: false },
        });
        return;
      }
      // NAP-F4w: el mismo contexto viaja por el socket en modo texto.
      if (textReadyRef.current && socketRef.current) {
        sendSocket({ type: 'send_message', data: { role: 'system', text: message, trigger_response: false } });
      }
    },
    [sendCommand, sendSocket],
  );

  const notifyPublished = useCallback((): void => {
    // NAP-U3: «published» con respuesta para que la avatar celebre y recuerde
    // el QR de administrador; best-effort como el contexto de sección.
    if (publishedSentRef.current) return;
    if (readyRef.current && instanceRef.current) {
      publishedSentRef.current = true;
      // NAP-U23: no pisa el turno de voz en curso; sale al callar o a los 8 s.
      enqueueOwnTurn(() =>
        sendCommand({
          type: DataChannelMessageType.SEND_MESSAGE,
          data: { role: 'system', text: 'published', trigger_response: true },
        }),
      );
      return;
    }
    if (textReadyRef.current && socketRef.current) {
      publishedSentRef.current = true;
      sendSocket({ type: 'send_message', data: { role: 'system', text: 'published', trigger_response: true } });
    }
  }, [enqueueOwnTurn, sendCommand, sendSocket]);

  /**
   * NAP-U13: envía el saludo diferido una sola vez, con el mismo canal de
   * notifySystem (mensaje role system) pero con respuesta para que la guía lo
   * diga cuando la cara ya se ve. Sin `greeting` no hace nada nuevo.
   */
  const trySendGreeting = useCallback((): void => {
    const greeting = greetingRef.current;
    if (!greeting || greetingSettledRef.current) return;
    greetingSettledRef.current = true;
    clearGreetingTimer();
    // NAP-U23: espera a que la guía calle; si ya habla, no la interrumpe.
    enqueueOwnTurn(() => {
      if (!greetingRef.current) return;
      sendCommand({
        type: DataChannelMessageType.SEND_MESSAGE,
        data: { role: 'system', text: greetingRef.current, trigger_response: true },
      });
      diagnostics.recordStatus('greeting.sent');
    });
  }, [clearGreetingTimer, diagnostics, enqueueOwnTurn, sendCommand]);

  /** NAP-U13: un mensaje de la persona antes del saludo lo cancela. */
  const skipGreetingForPerson = useCallback((): void => {
    if (!greetingRef.current || greetingSettledRef.current) return;
    greetingSettledRef.current = true;
    greetingRef.current = null;
    clearGreetingTimer();
    diagnostics.recordStatus('greeting.skipped');
  }, [diagnostics, clearGreetingTimer]);

  /** NAP-U13: a los 40 s del audio sin video, el saludo sale igual. */
  const scheduleGreetingTimer = useCallback((): void => {
    if (!greetingRef.current || greetingSettledRef.current) return;
    if (greetingTimerRef.current !== null) return;
    try {
      greetingTimerRef.current = window.setTimeout(() => {
        greetingTimerRef.current = null;
        trySendGreeting();
      }, AVATAR_GREETING_TIMEOUT_MS);
    } catch {
      // Sin temporizador, el video o su fallo siguen enviando el saludo.
    }
  }, [trySendGreeting]);

  const pushCaption = useCallback((message: unknown): void => {
    if (!message || typeof message !== 'object') return;
    const record = message as { action?: unknown; content?: unknown; role?: unknown };
    if (typeof record.content !== 'string' || record.content.length === 0) return;
    // NAP-U1: solo voces humanas; sistema y salidas internas no se muestran.
    if (record.role !== undefined && record.role !== 'user' && record.role !== 'assistant') return;
    const role: NapsterCaption['role'] = record.role === 'user' ? 'user' : 'assistant';
    const delta = record.action === 'delta';
    const text = record.content;
    // NAP-U21: el JSON de tool no pinta ni en deltas.
    if (captionJsonSkipRef.current.swallow(role, text, delta)) return;
    captionIdRef.current += 1;
    const id = captionIdRef.current;
    setCaptions((prev) => appendCleanMessage(prev, id, role, text, delta));
  }, []);

  const pushTextMessage = useCallback(
    (role: NapsterCaption['role'], text: string, delta: boolean): void => {
      if (text.length === 0) return;
      // NAP-U21: el JSON de tool no pinta ni en deltas.
      if (textJsonSkipRef.current.swallow(role, text, delta)) return;
      captionIdRef.current += 1;
      const id = captionIdRef.current;
      setTextMessages((prev) => appendCleanMessage(prev, id, role, text, delta));
    },
    [],
  );

  /**
   * Pide una sesión al servidor (NAP-F4w): con reintento 429 y, si el evento
   * no existe o no es visible, degradación silenciosa a saludo público. El
   * visitante de la respuesta fija las tools del router. NAP-U22 (DANNGG):
   * el token de video reintenta una vez tras 600 ms ante un fallo de red.
   */
  const mintSession = useCallback(
    async (mode?: 'text'): Promise<AvatarSessionResponse> => {
      mintErrorRef.current = null;
      tokenRetriedRef.current = false;
      diagnostics.recordStatus('token.requested');
      const attempt = async (withSlug: boolean): Promise<AvatarSessionResponse> => {
        const slug = withSlug && !degradedRef.current ? eventSlugRef.current : undefined;
        // NAP-F4: la vista puede fijar intent; si no, vale la bandera de un uso.
        // La bandera siempre se ojea/consume para no arrastrarla a otra vista.
        const flag = mode === 'text' ? consumeCreateIntent() : peekCreateIntent();
        const intent = intentPropRef.current ?? flag;
        // NAP-U3: la avatar elegida viaja en cada intento, incluido el 429.
        const choice = avatarIdRef.current?.trim() ? { avatarId: avatarIdRef.current.trim() } : {};
        try {
          try {
            return await api.createAvatarSession({
              lang: langRef.current,
              ...(intent ? { intent: 'create' as const } : {}),
              ...(slug ? { eventSlug: slug } : {}),
              ...choice,
              ...(mode ? { mode } : {}),
            });
          } catch (error) {
            if (!(error instanceof AvatarSessionError) || error.code !== 'avatar_rate_limited') {
              throw error;
            }
            diagnostics.recordStatus('token.retry');
            await sleep(retryDelayMs(error.retryAfterSec));
            return await api.createAvatarSession({
              lang: langRef.current,
              ...(intent ? { intent: 'create' as const } : {}),
              ...(slug ? { eventSlug: slug } : {}),
              ...choice,
              ...(mode ? { mode } : {}),
            });
          }
        } catch (error) {
          if (error instanceof AvatarSessionError) mintErrorRef.current = error;
          throw error;
        }
      };
      const onSession = (session: AvatarSessionResponse): void => {
        if (mode !== 'text') clearCreateIntent();
        router.setVisitor(session.visitor);
        applySessionIdentity(session);
        // NAP-U13: el saludo diferido solo vale en video; en texto no hay nada nuevo.
        if (mode !== 'text') {
          clearGreetingTimer();
          greetingRef.current = sessionGreeting(session);
          greetingSettledRef.current = false;
          if (greetingRef.current && audioReadyRef.current) scheduleGreetingTimer();
        }
        diagnostics.recordStatus('token.received');
      };
      try {
        const session = await attempt(true);
        onSession(session);
        return session;
      } catch (error) {
        // NAP-U22 (DANNGG): el video reintenta el token una vez tras 600 ms
        // ante un fallo de red (el pedido a veces ni sale del celular).
        let failure: unknown = error;
        if (mode !== 'text' && !tokenRetriedRef.current && isTokenRetryable(error)) {
          tokenRetriedRef.current = true;
          diagnostics.recordStatus('token.retry.network');
          await sleep(TOKEN_NETWORK_RETRY_MS);
          try {
            const session = await attempt(true);
            onSession(session);
            return session;
          } catch (retryError) {
            failure = retryError;
          }
        }
        // NAP-F4w: 404 con slug → se cae al saludo público sin revelar nada.
        if (
          failure instanceof AvatarSessionError &&
          failure.code === 'event_not_found' &&
          eventSlugRef.current &&
          !degradedRef.current
        ) {
          degradedRef.current = true;
          setDegradedToPublic(true);
          diagnostics.recordStatus('degraded.public');
          const session = await attempt(false);
          onSession(session);
          return session;
        }
        diagnostics.recordError(tokenErrorClass(failure), 'token');
        throw failure;
      }
    },
    [router, applySessionIdentity, diagnostics, clearGreetingTimer, scheduleGreetingTimer],
  );

  const start = useCallback((): void => {
    if (requestedRef.current) return;
    requestedRef.current = true;
    textRequestedRef.current = false;
    setTextRequested(false);
    degradedRef.current = false;
    setDegradedToPublic(false);
    setCaptions([]);
    captionJsonSkipRef.current.reset();
    setAgent(null);
    setFirstName(null);
    setSessionPhoto(null);
    resetMic();
    resetVideoState();
    diagnostics.markStarted();
    diagnostics.recordStatus('connecting');
    setStatus('connecting');
    setRequested(true);
  }, [resetMic, resetVideoState, diagnostics]);

  const stop = useCallback((): void => {
    requestedRef.current = false;
    textRequestedRef.current = false;
    setRequested(false);
    setTextRequested(false);
    setTextReady(false);
    setAgent(null);
    // NAP-U1: el nombre se conserva para la bienvenida de vuelta.
    resetMic();
    resetVideoState();
    setStatus('idle');
  }, [resetMic, resetVideoState]);

  /** NAP-F4w: «Prefiero leer» abre el chat de texto con la misma avatar. */
  const startTextMode = useCallback((): void => {
    if (textRequestedRef.current) return;
    requestedRef.current = false;
    textRequestedRef.current = true;
    setRequested(false);
    setTextMessages([]);
    textJsonSkipRef.current.reset();
    setTextReady(false);
    resetMic();
    // NAP-U13: en modo texto no hay saludo diferido.
    resetGreetingState();
    diagnostics.markStarted();
    diagnostics.recordStatus('text.started');
    setStatus('text');
    setTextRequested(true);
  }, [resetMic, resetGreetingState, diagnostics]);

  const readInstead = startTextMode;

  const sendText = useCallback(
    (text: string): void => {
      const trimmed = text.trim();
      if (trimmed.length === 0 || !textReadyRef.current) return;
      // Doc channels/websockets (text sessions): el usuario envía send_message.
      sendSocket({ type: 'send_message', data: { role: 'user', text: trimmed, trigger_response: true } });
      pushTextMessage('user', trimmed, false);
    },
    [pushTextMessage, sendSocket],
  );

  useEffect(() => {
    if (!requested) return;
    // NAP-U3: al reiniciar por cambio de avatar se vuelve a «conectando».
    setStatus('connecting');
    const container = options.containerRef.current;
    if (!container) {
      // Sin contenedor inline no hay video; respaldo sin tocar la red.
      requestedRef.current = false;
      setRequested(false);
      setReason('unavailable');
      setStatus('fallback');
      return;
    }
    let cancelled = false;
    // NAP-U15: los focus() del SDK (permiso de micro, cambios de estado) no
    // desplazan la página; el foco se sigue moviendo (lectores de pantalla).
    const uninstallFocusGuard = installSdkNoScrollFocus(container);

    const toFallback = (next: NapsterFallbackReason): void => {
      if (cancelled) return;
      requestedRef.current = false;
      setRequested(false);
      setReason(next);
      setStatus('fallback');
    };

    /** NAP-F4w: video caído → chat de texto con la misma avatar. */
    const toText = (): void => {
      if (cancelled) return;
      requestedRef.current = false;
      textRequestedRef.current = true;
      setRequested(false);
      setTextMessages([]);
      textJsonSkipRef.current.reset();
      setTextReady(false);
      diagnostics.recordStatus('text.started');
      setStatus('text');
      setTextRequested(true);
    };

    const toFallbackFromMintError = (): void => {
      const code = mintErrorRef.current?.code;
      // NAP-F4w: 409, micro denegado y fallos WebRTC/SDK abren el chat; 503 y
      // errores de petición van directo al recorrido fijo.
      if (code === 'avatar_busy' || mintErrorRef.current === null) toText();
      else toFallback('unavailable');
    };

    const markLive = (): void => {
      if (cancelled) return;
      readyRef.current = true;
      recordAudioReady();
      // NAP-U13: con saludo pendiente, el reloj de 40 s arranca con el audio.
      scheduleGreetingTimer();
      setStatus('live');
    };

    const markVideoLive = (): void => {
      if (cancelled) return;
      readyRef.current = true;
      recordVideoReady();
      // NAP-U13: la cara ya se ve; el saludo sale una sola vez.
      trySendGreeting();
      setVideoReady(true);
      setStatus('live');
    };

    /**
     * El SDK la llama tras resolver el permiso de micrófono, así el token
     * efímero (~5 s de vida) siempre es fresco. NAP-F3: en 429 espera
     * Retry-After (máx. 5 s) y reintenta una sola vez.
     */
    const getToken = async (): Promise<string> => {
      const session = await mintSession();
      handleRef.current = session.handle;
      return session.token;
    };

    const handleToolCall = async (data: Record<string, unknown> | undefined): Promise<void> => {
      const callId = typeof data?.call_id === 'string' ? data.call_id : '';
      if (!callId || !instanceRef.current) return;
      const output = await router.route({
        call_id: data?.call_id,
        name: data?.name,
        arguments: data?.arguments,
      });
      sendCommand({
        type: DataChannelMessageType.FUNCTION_CALL_OUTPUT,
        // NAP-U23: el puente del SDK espera a que la guía termine su turno.
        data: { call_id: callId, output, delay: true },
      });
    };

    // NAP-U23: en video los subtítulos siguen la transcripción de la voz; el
    // texto del modelo solo es respaldo si a los 2,5 s no llegó transcripción.
    const assistantCaption: {
      closed: boolean;
      audioSeen: boolean;
      fallbackUsed: boolean;
      text: string;
      timer: number | null;
    } = { closed: true, audioSeen: false, fallbackUsed: false, text: '', timer: null };

    const clearAssistantFallback = (): void => {
      if (assistantCaption.timer !== null) {
        try {
          window.clearTimeout(assistantCaption.timer);
        } catch {
          // El temporizador ya no existe.
        }
        assistantCaption.timer = null;
      }
    };

    const beginAssistantResponse = (): void => {
      if (!assistantCaption.closed) return;
      clearAssistantFallback();
      assistantCaption.closed = false;
      assistantCaption.audioSeen = false;
      assistantCaption.fallbackUsed = false;
      assistantCaption.text = '';
    };

    const pushAssistantFallback = (): void => {
      assistantCaption.timer = null;
      if (assistantCaption.audioSeen || assistantCaption.fallbackUsed) return;
      if (assistantCaption.text.trim().length === 0) return;
      assistantCaption.fallbackUsed = true;
      pushCaption({ role: 'assistant', action: 'completed', content: assistantCaption.text });
    };

    const rememberAssistantMessage = (message: {
      action?: unknown;
      content?: unknown;
    }): void => {
      if (typeof message.content !== 'string' || message.content.length === 0) return;
      beginAssistantResponse();
      if (assistantCaption.audioSeen || assistantCaption.fallbackUsed) return;
      if (message.action === 'delta') assistantCaption.text += message.content;
      else assistantCaption.text = message.content;
      if (assistantCaption.timer === null) {
        try {
          assistantCaption.timer = window.setTimeout(pushAssistantFallback, AVATAR_CAPTION_FALLBACK_MS);
        } catch {
          // Sin temporizador, el siguiente mensaje completo sigue siendo respaldo.
        }
      }
    };

    const transcriptField = (data: Record<string, unknown>, keys: readonly string[]): string | null => {
      for (const key of keys) {
        if (typeof data[key] === 'string' && (data[key] as string).length > 0) return data[key] as string;
      }
      const message = data.message as { content?: unknown } | undefined;
      return typeof message?.content === 'string' && message.content.length > 0 ? message.content : null;
    };

    const pushAudioTranscript = (text: string, delta: boolean): void => {
      beginAssistantResponse();
      if (assistantCaption.fallbackUsed) return;
      assistantCaption.audioSeen = true;
      clearAssistantFallback();
      pushCaption({ role: 'assistant', action: delta ? 'delta' : 'completed', content: text });
    };

    const onData = (event: NapsterServerEvent): void => {
      if (cancelled) return;
      const data = (event?.data ?? {}) as Record<string, unknown>;
      switch (event?.event) {
        case 'message_received': {
          const incoming = data.message as { action?: unknown; content?: unknown; role?: unknown } | null;
          if (incoming?.role === 'user') {
            pushCaption(data.message);
          } else if (
            incoming &&
            typeof incoming === 'object' &&
            (incoming.role === 'assistant' || incoming.role === undefined)
          ) {
            // NAP-U23: no se pinta aún; espera la transcripción de la voz.
            rememberAssistantMessage(incoming);
          }
          // NAP-U1: el habla de la avatar marca «procesando» hasta el final.
          // NAP-U13: si la persona habla antes del saludo, el saludo se cancela.
          if (
            !!incoming &&
            typeof incoming === 'object' &&
            incoming.role === 'user' &&
            typeof incoming.content === 'string' &&
            incoming.content.trim().length > 0
          ) {
            skipGreetingForPerson();
          }
          const isAssistantVoice =
            !!incoming &&
            typeof incoming === 'object' &&
            typeof incoming.content === 'string' &&
            incoming.content.length > 0 &&
            (incoming.role === 'assistant' || incoming.role === undefined);
          if (isAssistantVoice && micRef.current !== 'denied' && micRef.current !== 'error') {
            if (incoming.action === 'delta') {
              streamingRef.current = true;
              setMicState('processing');
            } else {
              streamingRef.current = false;
              if (micRef.current === 'processing') setMicState('ready');
            }
          }
          break;
        }
        case 'function_implicitly_called':
          void handleToolCall(data);
          break;
        case 'avatar_state_changed': {
          // NAP-U12b: con video diferido el `ready` llega dos veces: primero
          // `audio_only` (conversar ya funciona) y luego `audio_video`.
          if (data.state !== 'ready') break;
          const details = data.details as { mode?: unknown } | undefined;
          if (details?.mode === 'audio_video') markVideoLive();
          else markLive();
          break;
        }
        case 'video_failed':
          // NAP-U12b: sin video la sesión sigue solo con voz; la foto se
          // queda y la tarjeta muestra la nota discreta.
          if (!cancelled) {
            recordVideoFailed();
            // NAP-U13: sin cara a la vista, el saludo sale igual una vez.
            trySendGreeting();
            setVideoFailed(true);
          }
          break;
        case 'talk_state_changed': {
          const state = typeof data.state === 'string' ? data.state : '';
          if (state === 'started') setAvatarSpeaking(true);
          else if (state === 'ended' || state === 'canceled') setAvatarSpeaking(false);
          break;
        }
        case 'response.audio_transcript.delta': {
          const text = transcriptField(data, ['delta', 'text']);
          if (text) pushAudioTranscript(text, true);
          break;
        }
        case 'response.audio_transcript.done': {
          const text = transcriptField(data, ['transcript', 'text']);
          if (text) pushAudioTranscript(text, false);
          break;
        }
        case 'response.done':
          // NAP-U23: cierra la respuesta; un posible respaldo pendiente aún sale.
          assistantCaption.closed = true;
          break;
        case 'session_expired':
          toText();
          break;
        case 'no_credits_left':
          diagnostics.recordError('sdk', 'video');
          toFallback('unavailable');
          break;
        default:
          break;
      }
    };

    // Patrón React de la doc oficial: un microtask deja que la limpieza de
    // StrictMode (setup→cleanup→setup) cancele el primer intento antes de init,
    // así el doble montaje jamás crea dos sesiones ni pide dos tokens.
    // NAP-U11: `begun` evita que esa limpieza cancele el diagnóstico.
    let begun = false;
    queueMicrotask(() => {
      if (cancelled) return;
      begun = true;
      const photoUrl = photoUrlRef.current?.trim() ? photoUrlRef.current.trim() : undefined;
      NapsterCompanionApiSdk.init(getToken, {
        layout: { type: 'inline', mountContainer: container },
        // NAP-U12b: con la foto, el círculo de carga del widget muestra la
        // cara; la capa propia queda solo como respaldo (NAP-U12).
        ...(photoUrl ? { agent: { photoUrl } } : {}),
        onData,
        // NAP-U12b: se dispara con el audio, no con el video.
        onAvatarReady: (ready) => {
          if (ready !== false) markLive();
        },
        onSessionStatusChange: (sessionStatus) => {
          // NAP-U1: sin permiso se muestra el estado denegado con ayuda y
          // reintento; la persona elige «Prefiero leer» si quiere solo texto.
          if (sessionStatus === 'permissionBlocked' || sessionStatus === 'permissionDismissed') {
            if (!cancelled) setMicState('denied');
          }
          // NAP-U12b: el SDK avisa cada medio por separado.
          if (sessionStatus === 'readyAudio') markLive();
          if (sessionStatus === 'readyVideo') markVideoLive();
        },
        onError: () => {
          // NAP-U1: un fallo con la sesión viva se muestra en el micrófono
          // con reintento; antes de vivir se conserva la navegación anterior.
          if (!cancelled) diagnostics.recordError('sdk', 'video');
          if (!cancelled && readyRef.current) {
            setMicState('error');
            return;
          }
          toFallbackFromMintError();
        },
      }).then(
        (created) => {
          if (cancelled) {
            try {
              created.destroy();
            } catch {
              // La instancia huérfana ya se limpia; nada más que hacer.
            }
            return;
          }
          instanceRef.current = created;
        },
        () => {
          if (!cancelled) diagnostics.recordError('sdk', 'video');
          toFallbackFromMintError();
        },
      );
    });

    // Única vía de cierre del video: al terminar, al fallar, al desmontar o en
    // pagehide (este último pasa por stop/onPageHide pero ejecuta el mismo código).
    return () => {
      cancelled = true;
      clearAssistantFallback();
      clearOwnTurns();
      uninstallFocusGuard();
      readyRef.current = false;
      clearGreetingTimer();
      // NAP-U11: al pasar a texto la sesión sigue; el cierre final lo manda el chat.
      if (begun && !textRequestedRef.current) diagnostics.close();
      const instance = instanceRef.current;
      instanceRef.current = null;
      try {
        instance?.destroy();
      } catch {
        // destroy() es idempotente en la práctica; un segundo llamado no falla.
      }
      const handle = handleRef.current;
      handleRef.current = null;
      if (handle) api.queueAvatarSessionEnd(handle);
    };
    // NAP-F3: la sesión vive por `requested`; idioma y contenedor viajan por
    // refs para que un cambio de idioma no reinicie la llamada en curso.
    // NAP-U1: `videoAttempt` reabre la sesión en el reintento del micrófono.
    // NAP-U3: `restartToken` la reabre con la nueva avatar elegida.
  }, [requested, videoAttempt, options.restartToken ?? 0]);

  useEffect(() => {
    if (!textRequested) return;
    // NAP-U3: al reiniciar por cambio de avatar el chat arranca limpio.
    setTextMessages([]);
    textJsonSkipRef.current.reset();
    setTextReady(false);
    let cancelled = false;
    let opened = false;

    const toFallback = (): void => {
      if (cancelled) return;
      textRequestedRef.current = false;
      setTextRequested(false);
      setTextReady(false);
      setReason('unavailable');
      setStatus('fallback');
    };

    const handleToolCall = async (
      socket: WebSocket,
      data: Record<string, unknown>,
    ): Promise<void> => {
      const callId = typeof data.call_id === 'string' ? data.call_id : '';
      if (!callId) return;
      const output = await router.route({
        call_id: data.call_id,
        name: data.name,
        arguments: data.arguments,
      });
      if (cancelled) return;
      // Doc executing-tools: en WebSocket los mensajes son idénticos; el
      // cliente los escribe al socket.
      try {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'send_function_output', data: { call_id: callId, output } }));
        }
      } catch {
        // La respuesta perdida cierra el turno; el chat sigue.
      }
    };

    const onSocketMessage = (socket: WebSocket, raw: unknown): void => {
      if (cancelled || typeof raw !== 'string') return;
      let envelope: { event?: unknown; data?: unknown };
      try {
        envelope = JSON.parse(raw) as { event?: unknown; data?: unknown };
      } catch {
        return;
      }
      const data = (envelope.data ?? {}) as Record<string, unknown>;
      switch (envelope.event) {
        case 'message_received': {
          const message = data.message as { action?: unknown; content?: unknown; role?: unknown } | undefined;
          // NAP-U1: solo voces humanas; sistema y salidas internas no se muestran.
          if (message?.role !== undefined && message.role !== 'user' && message.role !== 'assistant') break;
          if (typeof message?.content === 'string' && message.content.length > 0) {
            pushTextMessage(message.role === 'user' ? 'user' : 'assistant', message.content, message.action === 'delta');
          }
          break;
        }
        case 'function_implicitly_called':
          void handleToolCall(socket, data);
          break;
        case 'session_expired':
        case 'no_credits_left':
          toFallback();
          break;
        default:
          break;
      }
    };

    // NAP-U11: igual que en el video, la limpieza de StrictMode no cierra.
    let begun = false;
    void (async () => {
      begun = true;
      let session: AvatarSessionResponse;
      try {
        session = await mintSession('text');
      } catch {
        toFallback();
        return;
      }
      if (cancelled) {
        api.queueAvatarSessionEnd(session.handle);
        return;
      }
      // Sin socketUrl (servidor sin contrato de texto) no hay chat.
      if (!session.socketUrl) {
        api.queueAvatarSessionEnd(session.handle);
        diagnostics.recordError('network', 'text');
        toFallback();
        return;
      }
      handleRef.current = session.handle;
      let socket: WebSocket;
      try {
        // Doc channels/websockets: el token ya va en la URL; sin cabeceras.
        socket = new WebSocket(session.socketUrl);
      } catch {
        diagnostics.recordError('network', 'text');
        toFallback();
        return;
      }
      if (cancelled) {
        try {
          socket.close();
        } catch {
          // El cierre huérfano no informa a nadie.
        }
        return;
      }
      socketRef.current = socket;
      socket.onopen = () => {
        if (cancelled) return;
        opened = true;
        textReadyRef.current = true;
        diagnostics.recordStatus('text.ready');
        setTextReady(true);
      };
      socket.onmessage = (event: MessageEvent) => onSocketMessage(socket, event.data);
      socket.onerror = () => {
        // El cierre propio también dispara close; toFallback es idempotente.
        if (!opened) {
          diagnostics.recordError('network', 'text');
          toFallback();
        }
      };
      socket.onclose = () => {
        textReadyRef.current = false;
        setTextReady(false);
        toFallback();
      };
    })();

    return () => {
      cancelled = true;
      textReadyRef.current = false;
      // NAP-U11: al volver al video la sesión sigue; el cierre final lo manda el video.
      if (begun && !requestedRef.current) diagnostics.close();
      const socket = socketRef.current;
      socketRef.current = null;
      try {
        socket?.close();
      } catch {
        // Cerrar dos veces no falla.
      }
      const handle = handleRef.current;
      handleRef.current = null;
      if (handle) api.queueAvatarSessionEnd(handle);
    };
    // NAP-F4w: el chat vive por `textRequested`, igual que el video por `requested`.
    // NAP-U3: `restartToken` lo reabre con la nueva avatar elegida.
  }, [textRequested, options.restartToken ?? 0]);

  // NAP-U1: el SDK no expone un evento «escuchando»; solo trae banderas para
  // sondear (`isUserTalking`/`isAvatarSpeaking` de la instancia). Se aproximan
  // por sondeo cada medio segundo mientras el video está vivo; denegado y
  // error quedan fijos hasta reintentar o terminar.
  useEffect(() => {
    if (status !== 'live') return undefined;
    const timer = window.setInterval(() => {
      if (micRef.current === 'denied' || micRef.current === 'error') return;
      const instance = instanceRef.current as unknown as {
        isUserTalking?: unknown;
        isAvatarSpeaking?: unknown;
      } | null;
      if (instance?.isUserTalking === true) {
        setMicState('listening');
      } else if (instance?.isAvatarSpeaking === true || streamingRef.current) {
        setMicState('processing');
      } else if (micRef.current !== 'ready') {
        setMicState('ready');
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [status, setMicState]);

  const diagnosticsRef = useRef(diagnostics);
  diagnosticsRef.current = diagnostics;
  useEffect(() => {
    const onPageHide = (): void => {
      diagnosticsRef.current.close();
      const instance = instanceRef.current;
      instanceRef.current = null;
      try {
        instance?.destroy();
      } catch {
        // Salir de la página nunca queda bloqueado por el widget.
      }
      const socket = socketRef.current;
      socketRef.current = null;
      try {
        socket?.close();
      } catch {
        // Salir de la página nunca queda bloqueado por el chat.
      }
      const handle = handleRef.current;
      handleRef.current = null;
      if (handle) api.queueAvatarSessionEnd(handle);
      requestedRef.current = false;
      textRequestedRef.current = false;
      setRequested(false);
      setTextRequested(false);
      setStatus('idle');
    };
    window.addEventListener('pagehide', onPageHide);
    return () => window.removeEventListener('pagehide', onPageHide);
  }, []);

  return {
    status,
    reason,
    captions,
    textMessages,
    textReady,
    degradedToPublic,
    agent,
    firstName,
    sessionPhoto,
    videoReady,
    videoFailed,
    mic,
    avatarSpeaking,
    muted,
    toggleMute,
    micRetry,
    start,
    stop,
    readInstead,
    startTextMode,
    sendText,
    notifyLocation,
    notifyPublished,
    diagnostics,
  };
}
