/**
 * Avatar Napster (NAP-F3 portada pública, NAP-F4w invitado/creador y texto).
 * Depende de `useNapsterSession` (ciclo de vida), del catálogo
 * `i18n/messages/avatar` y del recorrido fijo `contenido/tutorial.json` como
 * último respaldo sin IA. Primero muestra bienvenida y consentimiento; el video
 * inline o el chat solo arrancan tras un clic. El visitante lo decide el
 * servidor; la vista solo aporta `eventSlug`/`eventTitle` cuando hay evento.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { AvatarLang } from '@fiestapay/shared';
import '@touchcastllc/napster-companion-api/styles';
import '../../styles/napster-avatar.css';
import tutorial from '../../../../../contenido/tutorial.json';
import { useI18n, useMessages } from '../../i18n/I18nContext';
import { avatarCatalog } from '../../i18n/messages/avatar';
import { legalCatalog } from '../../i18n/messages/legal';
import { AiLabel } from '../legal/AiLabel';
import { privacyHref } from '../../lib/privacidad';
import { readConsent, saveConsent } from './consent';
import { useNapsterSession, type NapsterSessionStatus } from './useNapsterSession';
import { useVideoStallGuard } from './video-stall';
import { AVATAR_FLASH_CLASS, createAvatarToolRouter, type AvatarToolRouter } from './toolRouter';
import { markCreateIntent } from './sessionIntent';
import { AVATAR_OPEN_EVENT, tryClaimAvatarOpen } from './avatar-open';
import { AVATAR_SUGGEST_EVENT } from './avatar-suggest';
import { isFullyOnScreen } from '../../guide/scroll-visibility';
import { GUIDE_DRAFT_EVENT, guidePrefersReducedMotion } from '../../guide/showOnScreen';
import {
  AVATAR_REPORT_OPEN_EVENT,
  captionsToTranscript,
  createAvatarDiagnostics,
  postAvatarReport,
  type AvatarDiagnostics,
} from './avatar-diagnostics';

type LocaleKey = 'es' | 'en';

/**
 * NAP-U1: foto de la avatar general, en un solo lugar. Se ve mientras se
 * conecta el video cuando la vista no trae `previewUrl` del catálogo.
 */
export const DEFAULT_AVATAR_PREVIEW_URL =
  'https://syntheticdatastorageprod-cdn-hpgkdta8a7eehggt.z02.azurefd.net/data/89c53581-368e-461f-8517-53d54179c638/df58628e-cdc0-4e64-b8c2-b1b0410c2587/0e943b3c-81a4-4a81-9005-08a7c51f2d72/9pBBKYn2wXaMCVuySi6hdKLwelPEfFiSaXuTUIHFaD3HIEjUA.jpg';

/** NAP-U13: a los 8 s sin video, la espera avisa que la guía se prepara. */
export const AVATAR_LONG_WAIT_MS = 8_000;

/** NAP-U22b: la escena compacta vuelve sola a normal a los 6 s de la tool. */
export const COMPACT_TOOL_MS = 6_000;

/** NAP-U22b: tools que muestran o llenan algo en pantalla (achican la escena). */
const COMPACT_TOOL_NAMES = [
  'fill_event_draft',
  'show_on_screen',
  'show_event_details',
  'suggest_avatars',
  'open_avatar_settings',
] as const;

interface CompactCaption {
  text: string;
  done: boolean;
}

/**
 * NAP-U22b-I1: huella de lo visible (largos, últimos textos y cierres). Con
 * U23 la guía habla por deltas que crecen in situ: el conteo solo no ve el
 * primer delta; el texto y el cierre sí.
 */
function captionSignature(caps: readonly CompactCaption[], texts: readonly CompactCaption[]): string {
  const last = caps[caps.length - 1];
  const lastText = texts[texts.length - 1];
  return (
    `${caps.length}|${last?.text ?? ''}|${last?.done === true ? '1' : '0'}|` +
    `${texts.length}|${lastText?.text ?? ''}|${lastText?.done === true ? '1' : '0'}`
  );
}

export interface NapsterAvatarProps {
  /** Slug del evento abierto; el servidor valida y decide `guest`. */
  eventSlug?: string;
  /** Título visible del evento, para el saludo «Te invitaron a …». */
  eventTitle?: string;
  /** NAP-U1: foto fija mientras se conecta el video (del catálogo). */
  previewUrl?: string;
  /** Intención fija de la vista (NAP-F4: el legado pide `intent:'create'`). */
  intent?: 'create';
  /**
   * NAP-F5b: capabilities.avatar de la vista. Con `false` la tarjeta muestra
   * el recorrido fijo sin tocar la red; sin dato se asume disponible.
   */
  avatarEnabled?: boolean;
  /**
   * NAP-F6w: la vista se entera del agente de la sesión ('custom' cuando el
   * evento tiene avatar con la foto del organizador).
   */
  onAgent?: (agent: string | null) => void;
  /** NAP-U3: avatar elegida del catálogo; viaja como `avatarId` en la sesión. */
  avatarId?: string;
  /**
   * NAP-U3: nombre de la avatar elegida para el título en reposo («Hola, soy
   * Elena») antes de que la sesión confirme el suyo.
   */
  guideName?: string;
  /**
   * NAP-U3: la entrevista recibe el estado y el aviso de publicación; con
   * cada cambio de estado vuelve a llegar. NAP-U5: suma el aviso de sistema
   * y si el chat ya abrió, para el resumen al reiniciar.
   */
  onSessionApi?: (api: {
    status: NapsterSessionStatus;
    textReady: boolean;
    notifyPublished: () => void;
    notifySystem: (message: string) => void;
  }) => void;
  /**
   * NAP-U3: cambiar de avatar con sesión en curso la reinicia. La vista
   * confirma antes y luego sube este contador.
   */
  restartToken?: number;
  /**
   * NAP-U5: saludo propio antes de empezar («Cuéntame de tu reunión…»); con
   * foto y globo. Sin saludo, la tarjeta conserva sus textos de portada.
   */
  idleGreeting?: string;
  /**
   * NAP-U13: la creación en línea está abierta; la espera larga suma la
   * invitación a ir llenando. Sin dato se detecta el panel en el DOM.
   */
  inlineCreateOpen?: boolean;
}

/** Sección del DOM → etiqueta de contexto en el idioma de la página. */
function sectionLabel(sectionId: string, texts: (typeof avatarCatalog)['es']): string | null {
  switch (sectionId) {
    case 'portal-section-hero':
      return texts.sectionHero;
    case 'portal-section-como-funciona':
      return texts.sectionHow;
    case 'portal-section-eventos-publicos':
      return texts.sectionEvents;
    case 'portal-section-donaciones':
      return texts.sectionDonations;
    case 'portal-section-compositor':
      return texts.sectionComposer;
    case 'portal-section-preguntas':
      return texts.sectionFaq;
    default:
      return null;
  }
}

export const NapsterAvatar: React.FC<NapsterAvatarProps> = ({
  eventSlug,
  eventTitle,
  previewUrl,
  intent,
  avatarEnabled = true,
  onAgent,
  avatarId,
  guideName,
  onSessionApi,
  restartToken = 0,
  idleGreeting,
  inlineCreateOpen,
}) => {
  const { locale } = useI18n();
  const texts = useMessages(avatarCatalog);
  const legal = useMessages(legalCatalog);
  const lang: AvatarLang = locale === 'en' ? 'en' : 'es';
  const page = lang as LocaleKey;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const captionsRef = useRef<HTMLOListElement | null>(null);
  // NAP-U16: la mini guía acoplada. El observador mira el lugar original; al
  // acoplar, el lugar reserva el alto para no mover el contenido (U15).
  const dockHostRef = useRef<HTMLDivElement | null>(null);
  const dockCardRef = useRef<HTMLElement | null>(null);
  const [docked, setDocked] = useState(false);
  // NAP-U22: en móvil la sesión es el centro (escena grande fija arriba); con
  // el teclado abierto se encoge a la mini guía para no tapar el campo.
  const [isMobileWidth, setIsMobileWidth] = useState(false);
  const [keyboardMini, setKeyboardMini] = useState(false);
  const keyboardMiniRef = useRef(false);
  const startScrolledRef = useRef(false);
  // NAP-U22b: una tool visual achica la escena sin hacerla desaparecer; vuelve
  // sola con el siguiente mensaje, con la voz o a los 6 s. El teclado manda.
  const [compactTool, setCompactTool] = useState(false);
  const compactTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const compactSigRef = useRef('');
  const compactNameRef = useRef<string | null>(null);
  const captionSigRef = useRef('');
  const [draft, setDraft] = useState('');
  // NAP-U19: sin marca guardada, el reposo pide consentimiento antes de
  // iniciar. NAP-U19.3: el consentimiento es un diálogo modal nativo
  // (centrado, sin scroll): la casilla arranca sin marcar y «Continuar» solo
  // inicia con el gesto; «Cancelar» o Escape lo cierran sin iniciar.
  const [hasConsent, setHasConsent] = useState(() => readConsent() !== null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [consentMode, setConsentMode] = useState<'video' | 'text'>('video');
  const [consentChecked, setConsentChecked] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const consentCheckRef = useRef<HTMLInputElement | null>(null);
  // NAP-U12: el video reproduce de verdad (evento playing o videoWidth > 0).
  // El estado `live` llega con el aviso del SDK, a veces antes del primer
  // cuadro; la foto se queda hasta que la cara se ve de verdad.
  const [videoPlaying, setVideoPlaying] = useState(false);
  // NAP-U13: a los 8 s sin video, la espera avisa que la guía se prepara.
  const [longWait, setLongWait] = useState(false);
  // NAP-U13: sin prop, la creación abierta se detecta por su panel en el DOM.
  const [createPanelDetected, setCreatePanelDetected] = useState(false);
  // NAP-U11: un solo diagnóstico por tarjeta, compartido por el router (cada
  // tool), la sesión (estados y errores) y el reporte manual.
  const diagRef = useRef<AvatarDiagnostics | null>(null);
  if (!diagRef.current) {
    diagRef.current = createAvatarDiagnostics({ lang, visitor: 'public' });
  }
  // NAP-U22b: achicar y restaurar la escena. La marca congela lo visible al
  // momento de la tool; solo algo posterior restaura (lo que acompaña a la
  // tool no cuenta).
  const disengageCompact = useCallback((): void => {
    if (compactTimerRef.current !== null) {
      clearTimeout(compactTimerRef.current);
      compactTimerRef.current = null;
    }
    compactNameRef.current = null;
    setCompactTool(false);
  }, []);
  const engageCompact = useCallback(
    (name: string): void => {
      if (!(COMPACT_TOOL_NAMES as readonly string[]).includes(name)) return;
      compactNameRef.current = name;
      compactSigRef.current = captionSigRef.current;
      if (compactTimerRef.current !== null) clearTimeout(compactTimerRef.current);
      compactTimerRef.current = setTimeout(() => {
        compactTimerRef.current = null;
        compactNameRef.current = null;
        setCompactTool(false);
      }, COMPACT_TOOL_MS);
      setCompactTool(true);
    },
    [],
  );
  const engageCompactRef = useRef(engageCompact);
  engageCompactRef.current = engageCompact;
  const disengageCompactRef = useRef(disengageCompact);
  disengageCompactRef.current = disengageCompact;
  const routerRef = useRef<AvatarToolRouter | null>(null);
  if (!routerRef.current) {
    routerRef.current = createAvatarToolRouter({
      visitor: 'public',
      inviteSlug: eventSlug,
      reportTool: (name, code, ms) => {
        diagRef.current?.recordTool(name, code, ms);
        // NAP-U22b: la tool visual que sí mostró algo achica la escena.
        if (code === 'ok') engageCompactRef.current(name);
      },
    });
  }
  const session = useNapsterSession({
    lang,
    containerRef,
    eventSlug,
    intent,
    avatarId,
    // NAP-U12b: el widget muestra esta cara en su círculo de carga.
    photoUrl: previewUrl ?? DEFAULT_AVATAR_PREVIEW_URL,
    restartToken,
    router: routerRef.current,
    diagnostics: diagRef.current,
  });
  // NAP-U11: confirmación en línea del reporte manual («¿Algo falló?»).
  const [reportOpen, setReportOpen] = useState(false);
  const [reportNote, setReportNote] = useState('');
  const [reportState, setReportState] = useState<{ status: 'idle' | 'sending' | 'sent' | 'failed'; ref?: string }>({
    status: 'idle',
  });
  const {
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
    notifyLocation,
  } = session;
  // NAP-U22b-I1: huella de lo visible para detectar el primer delta o mensaje.
  captionSigRef.current = captionSignature(captions, textMessages);
  // NAP-U19.3: abrir el diálogo fija el modo pendiente (video o texto) con la
  // casilla sin marcar; «Continuar» guarda la marca y arranca en el mismo
  // gesto; «Cancelar» cierra sin guardar ni iniciar.
  const openConsent = useCallback((mode: 'video' | 'text'): void => {
    setConsentMode(mode);
    setConsentChecked(false);
    setConsentOpen(true);
  }, []);
  const openConsentRef = useRef(openConsent);
  openConsentRef.current = openConsent;
  const confirmConsent = useCallback((): void => {
    saveConsent();
    setHasConsent(true);
    setConsentOpen(false);
    if (consentMode === 'text') session.readInstead();
    else session.start();
  }, [consentMode, session]);
  const cancelConsent = useCallback((): void => {
    setConsentChecked(false);
    setConsentOpen(false);
  }, []);
  const guestGreeting = eventTitle && !degradedToPublic ? eventTitle : null;
  // NAP-U11: mientras conecta, la foto con el nombre de la guía.
  const connectingName = firstName ?? guideName ?? null;
  const baseConnectingLabel = connectingName ? texts.connectingWith(connectingName) : texts.connecting;
  // NAP-U13: espera larga con el tope de 40 s y, si se crea, la invitación a ir llenando.
  const createOpen = inlineCreateOpen ?? createPanelDetected;
  const preparingBase = connectingName ? texts.preparingWith(connectingName) : texts.preparing;
  const preparingLabel = createOpen ? `${preparingBase} ${texts.preparingMeanwhile}` : preparingBase;
  const connectingLabel = longWait ? preparingLabel : baseConnectingLabel;
  // NAP-U11: el reporte manual solo se envía con este clic.
  const sendReport = async (): Promise<void> => {
    if (reportState.status === 'sending') return;
    setReportState({ status: 'sending' });
    try {
      const transcript = captionsToTranscript(captions, textMessages);
      const ref = await postAvatarReport(session.diagnostics.buildReport(transcript, reportNote));
      setReportState({ status: 'sent', ref });
    } catch {
      setReportState({ status: 'failed' });
    }
  };
  const closeReport = (): void => {
    setReportOpen(false);
    setReportState({ status: 'idle' });
  };
  const micLabel =
    mic === 'listening'
      ? texts.micListening
      : mic === 'processing'
        ? texts.micProcessing
        : mic === 'denied'
          ? texts.micDenied
          : mic === 'error'
            ? texts.micError
            : texts.micReady;

  // NAP-U1: el subtítulo en curso siempre queda visible (baja hasta el final).
  useEffect(() => {
    const list = captionsRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [captions]);

  // NAP-U16: qué tarjeta se puede acoplar (video o texto). En reposo y en el
  // recorrido fijo no hay sesión que mantener a la vista. `text` cubre también
  // «Conectando el chat…» (texto aún sin socket), el estado de la prueba
  // visual; no depende de `textReady`.
  const dockKey = status === 'text' ? 'text' : status === 'connecting' || status === 'live' ? 'live' : null;

  // NAP-U22: aspecto de la tarjeta con sesión. En móvil es el centro: escena
  // grande (en flujo, fija arriba al desplazar); con teclado, mini guía. En
  // escritorio la mini de U16 sigue igual.
  const spotlight = isMobileWidth && dockKey !== null && !keyboardMini;
  const spotlightFixed = spotlight && docked;
  const miniOn = keyboardMini || (docked && !isMobileWidth);
  // NAP-U22b: la tool visual achica la escena en móvil (el teclado manda; en
  // escritorio no cambia de tamaño, solo queda el resaltado).
  const compact = compactTool && isMobileWidth && dockKey !== null && !keyboardMini;
  let cardClassName = 'napster-card';
  if (miniOn) cardClassName = 'napster-card napster-docked';
  else if (spotlightFixed)
    cardClassName = `napster-card napster-spotlight napster-spotlight-fixed${compact ? ' napster-compact' : ''}`;
  else if (spotlight) cardClassName = `napster-card napster-spotlight${compact ? ' napster-compact' : ''}`;

  // NAP-U22: vigilante de cuadros; congelado funde a la foto hasta que vuelvan.
  const recordStall = useCallback((name: string): void => {
    try {
      diagRef.current?.recordStatus(name);
    } catch {
      // El diagnóstico nunca rompe la tarjeta.
    }
  }, []);
  const videoStalled = useVideoStallGuard(
    status === 'live' || status === 'connecting',
    containerRef,
    recordStall,
  );

  // NAP-U16: si la tarjeta sale de la vista con sesión activa, se acopla como
  // mini guía con el MISMO nodo (solo clases CSS: el SDK no se mueve ni se
  // reinicia). El lugar original reserva su alto: acoplar no desplaza (U15).
  // NAP-U22b2: con el teclado, la tarjeta sigue fija (mini) aunque su lugar
  // vuelva a la vista: la reserva se conserva y se re-mide al cambiar.
  useEffect(() => {
    const host = dockHostRef.current;
    if (!dockKey || !host || typeof IntersectionObserver !== 'function') {
      setDocked(false);
      return;
    }
    try {
      host.style.height = '';
    } catch {
      // Sin reserva legible, el observador la fija al acoplar.
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        // Con teclado la tarjeta sigue fija (mini): se reserva su alto aunque
        // su lugar esté a la vista; solo en flujo se limpia la reserva.
        if (entry.isIntersecting && !keyboardMini) {
          setDocked(false);
          try {
            host.style.height = '';
          } catch {
            // La reserva se limpia al volver; si falla, el flujo la absorbe.
          }
          return;
        }
        try {
          const card = dockCardRef.current;
          const height = card instanceof HTMLElement ? card.offsetHeight : 0;
          if (height > 0) host.style.height = `${height}px`;
        } catch {
          // Sin medida, la mini se acopla igual sobre el flujo.
        }
        setDocked(!entry.isIntersecting);
      },
      { threshold: 0 },
    );
    observer.observe(host);
    return () => {
      observer.disconnect();
      try {
        host.style.height = '';
      } catch {
        // La limpieza nunca rompe la tarjeta.
      }
    };
  }, [dockKey, keyboardMini]);

  /** NAP-U16: la persona toca la mini y vuelve a la tarjeta completa. */
  const backToCard = useCallback((): void => {
    const host = dockHostRef.current;
    if (!host) return;
    try {
      host.scrollIntoView({ block: 'nearest', behavior: guidePrefersReducedMotion() ? 'auto' : 'smooth' });
    } catch {
      // La vuelta es cortesía; la mini sigue a la vista.
    }
  }, []);

  /** NAP-U16: tocar la mini vuelve; los botones (micro, terminar) no vuelven. */
  const onDockedClick = (event: React.MouseEvent): void => {
    if (!docked && !keyboardMini) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.closest('button')) return;
    backToCard();
  };

  // NAP-U22: móvil es ancho < 900 px; en escritorio no cambia nada.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(max-width: 899.98px)');
    const sync = (): void => {
      try {
        setIsMobileWidth(query.matches);
      } catch {
        // Sin medida, la tarjeta conserva el diseño de escritorio.
      }
    };
    sync();
    try {
      query.addEventListener('change', sync);
      return () => {
        query.removeEventListener('change', sync);
      };
    } catch {
      return undefined;
    }
  }, []);

  // NAP-U22: al iniciar en móvil, la escena sube arriba de la ventana una
  // sola vez; mientras habla, la ventana no se mueve sola (U15).
  useEffect(() => {
    if (!dockKey || !isMobileWidth) {
      if (!dockKey) startScrolledRef.current = false;
      return;
    }
    if (startScrolledRef.current) return;
    startScrolledRef.current = true;
    try {
      dockCardRef.current?.scrollIntoView({
        block: 'start',
        behavior: guidePrefersReducedMotion() ? 'auto' : 'smooth',
      });
    } catch {
      // Llevar la escena arriba es cortesía de inicio; después no se mueve.
    }
  }, [dockKey, isMobileWidth]);

  // NAP-U22: con un campo enfocado y el teclado abierto (visualViewport más
  // bajo), la escena se encoge a la mini guía; al cerrarse vuelve a grande.
  useEffect(() => {
    if (!dockKey || !isMobileWidth) {
      keyboardMiniRef.current = false;
      setKeyboardMini(false);
      return;
    }
    const viewport = window.visualViewport ?? null;
    if (!viewport || typeof viewport.addEventListener !== 'function') return;
    const sync = (): void => {
      const shrunk = viewport.height < window.innerHeight * 0.75;
      const focused = document.activeElement;
      const editing =
        focused instanceof HTMLElement &&
        (focused.tagName === 'INPUT' ||
          focused.tagName === 'TEXTAREA' ||
          focused.tagName === 'SELECT' ||
          focused.isContentEditable);
      const is = shrunk && editing;
      const was = keyboardMiniRef.current;
      keyboardMiniRef.current = is;
      // NAP-U22b2: al encoger, colocación inmediata e instantánea (cancela el
      // scroll suave nativo, que con el cambio de layout dejaba el campo
      // fuera de la vista); el ajuste diferido corrige tras la mini. 'auto'
      // no vale: hereda el smooth global; 'instant' sí salta.
      if (is && !was && focused instanceof HTMLElement) {
        try {
          focused.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        } catch {
          // El navegador ya llevó el campo o el foco se movió.
        }
      }
      setKeyboardMini(is);
    };
    sync();
    viewport.addEventListener('resize', sync);
    document.addEventListener('focusin', sync);
    document.addEventListener('focusout', sync);
    return () => {
      viewport.removeEventListener('resize', sync);
      document.removeEventListener('focusin', sync);
      document.removeEventListener('focusout', sync);
    };
  }, [dockKey, isMobileWidth]);

  // NAP-U22b2: tras aplicar la mini, si el campo enfocado quedó tapado o
  // fuera de la vista (el cambio de reserva mueve el layout), un ajuste
  // instantáneo lo deja debajo de la mini. Segunda fase del desplazamiento
  // que inició la persona al enfocar; si ya está bien, no toca nada.
  const kbAdjustRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!keyboardMini || !isMobileWidth) {
      kbAdjustRef.current = null;
      return;
    }
    const focused = document.activeElement;
    if (!(focused instanceof HTMLElement) || kbAdjustRef.current === focused) return;
    kbAdjustRef.current = focused;
    const timer = window.setTimeout(() => {
      try {
        if (document.activeElement !== focused) return;
        const card = dockCardRef.current;
        const miniBottom = card instanceof HTMLElement ? card.getBoundingClientRect().bottom : 0;
        const rect = focused.getBoundingClientRect();
        if (rect.top >= miniBottom && rect.bottom <= window.innerHeight) return;
        focused.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      } catch {
        // El navegador ya llevó el campo o el foco se movió.
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [keyboardMini, isMobileWidth]);

  // NAP-U22b: el borrador y la sugerencia también achican aunque lleguen por
  // evento (es la misma señal de «la guía mostró algo», idempotente).
  useEffect(() => {
    const onDraft = (): void => {
      engageCompactRef.current('fill_event_draft');
    };
    const onSuggest = (): void => {
      engageCompactRef.current('suggest_avatars');
    };
    document.addEventListener(GUIDE_DRAFT_EVENT, onDraft);
    document.addEventListener(AVATAR_SUGGEST_EVENT, onSuggest);
    return () => {
      document.removeEventListener(GUIDE_DRAFT_EVENT, onDraft);
      document.removeEventListener(AVATAR_SUGGEST_EVENT, onSuggest);
      if (compactTimerRef.current !== null) {
        clearTimeout(compactTimerRef.current);
        compactTimerRef.current = null;
      }
    };
  }, []);

  // NAP-U22b-I1: la escena vuelve sola a normal con el primer subtítulo o
  // delta de voz de la guía posterior a la tool, con la guía hablando, con
  // la voz o mensaje de la persona, o al terminar la sesión (lo primero).
  useEffect(() => {
    if (!compactTool) return;
    if (
      !dockKey ||
      mic === 'listening' ||
      avatarSpeaking ||
      captionSignature(captions, textMessages) !== compactSigRef.current
    ) {
      disengageCompactRef.current();
    }
  }, [compactTool, dockKey, mic, avatarSpeaking, captions, textMessages]);

  // NAP-U22b: al achicar, lo afectado se ve completo debajo con su resaltado:
  // el router ya lo desplazó y resaltó; nearest solo ajusta si quedó tapado
  // por la escena (una vez, sin saltos mientras habla).
  useEffect(() => {
    if (!compactTool || !isMobileWidth) return;
    const timer = window.setTimeout(() => {
      try {
        const flashed = document.querySelector(`.${AVATAR_FLASH_CLASS}`);
        const fallback =
          compactNameRef.current === 'fill_event_draft'
            ? document.querySelector('[data-testid="interview-step-panel"]')
            : compactNameRef.current === 'suggest_avatars'
              ? document.querySelector('[data-testid="avatar-suggested"]')
              : null;
        const target = flashed ?? fallback;
        if (target instanceof HTMLElement) target.scrollIntoView({ block: 'nearest' });
      } catch {
        // El ajuste es cortesía; el resaltado ya quedó.
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [compactTool, isMobileWidth]);

  // NAP-U22 (labios congelados): acoplar/desacoplar es solo CSS (mismo nodo,
  // el video nunca se mueve), pero tras el cambio se reanuda el video por si
  // el compositor móvil lo pausó. El vigilante insiste si sigue congelado.
  useEffect(() => {
    if (status !== 'live' && status !== 'connecting') return;
    const container = containerRef.current;
    if (!container) return;
    let video: HTMLVideoElement | null = null;
    try {
      video = container.querySelector('video');
    } catch {
      // Sin video no hay nada que reanudar.
    }
    if (!video) return;
    try {
      const pending = video.play();
      if (pending && typeof pending.catch === 'function') pending.catch(() => undefined);
    } catch {
      // El vigilante de cuadros insiste si sigue congelado.
    }
  }, [docked, keyboardMini, status]);

  // NAP-U19.3: el estado abre/cierra el modal nativo (centrado por el
  // navegador, foco atrapado, Escape nativo) con foco inicial en la casilla.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (consentOpen && !dialog.open) {
      try {
        dialog.showModal();
      } catch {
        // Sin showModal (jsdom) el diálogo queda en el DOM para la prueba.
      }
      try {
        consentCheckRef.current?.focus();
      } catch {
        // El foco inicial es cortesía; el modal ya atrapa el teclado.
      }
    } else if (!consentOpen && dialog.open) {
      try {
        dialog.close();
      } catch {
        // Sin close el estado ya manda; el siguiente pintado lo refleja.
      }
    }
  }, [consentOpen]);

  // NAP-U19.3: Escape cierra el modal nativo; el estado se sincroniza aquí.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    const onClose = (): void => setConsentOpen(false);
    dialog.addEventListener('close', onClose);
    return () => {
      dialog.removeEventListener('close', onClose);
    };
  }, []);

  // NAP-U12: sin sesión no hay video que esperar; al reiniciar se espera otra vez.
  useEffect(() => {
    if (status === 'idle' || status === 'fallback') setVideoPlaying(false);
  }, [status]);
  useEffect(() => {
    setVideoPlaying(false);
  }, [restartToken]);
  // NAP-U13: a los 8 s del clic sin video, la espera avisa el tope de 40 s.
  useEffect(() => {
    const waiting =
      !videoFailed && (status === 'connecting' || (status === 'live' && !(videoPlaying || videoReady)));
    if (!waiting) {
      setLongWait(false);
      return;
    }
    const timer = window.setTimeout(() => setLongWait(true), AVATAR_LONG_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [status, videoPlaying, videoReady, videoFailed, restartToken]);
  // NAP-U13: sin prop, el panel de entrevista en el DOM abre el «mientras tanto».
  useEffect(() => {
    if (inlineCreateOpen !== undefined) return;
    const check = (): void => {
      try {
        setCreatePanelDetected(!!document.querySelector('[data-testid="interview-panel"]'));
      } catch {
        // Sin DOM legible no hay «mientras tanto».
      }
    };
    check();
    if (typeof MutationObserver !== 'function') return;
    const observer = new MutationObserver(check);
    try {
      observer.observe(document.body, { childList: true, subtree: true });
    } catch {
      return;
    }
    return () => {
      try {
        observer.disconnect();
      } catch {
        // La limpieza nunca rompe la tarjeta.
      }
    };
  }, [inlineCreateOpen]);

  // NAP-U12: marca el primer cuadro real del video del SDK (`playing`, que
  // no burbujea pero sí se captura, o `videoWidth > 0` por si el evento ya
  // pasó). El video lo monta el SDK tarde, así que también se observa el DOM.
  useEffect(() => {
    if (videoPlaying || (status !== 'connecting' && status !== 'live')) return;
    const container = containerRef.current;
    if (!container) return;
    let stopped = false;
    const mark = (): void => {
      if (!stopped) setVideoPlaying(true);
    };
    const onPlaying = (event: Event): void => {
      if (event.target instanceof HTMLVideoElement) mark();
    };
    const checkWidth = (): void => {
      if (stopped) return;
      try {
        const videos = container.querySelectorAll('video');
        for (const video of videos) {
          if (video.videoWidth > 0) {
            mark();
            return;
          }
        }
      } catch {
        // Sin video legible se sigue esperando al evento.
      }
    };
    container.addEventListener('playing', onPlaying, true);
    checkWidth();
    const timer = window.setInterval(checkWidth, 500);
    const observer =
      typeof MutationObserver === 'function' ? new MutationObserver(checkWidth) : null;
    try {
      observer?.observe(container, { childList: true, subtree: true });
    } catch {
      // Sin observador basta el evento y el sondeo.
    }
    return () => {
      stopped = true;
      container.removeEventListener('playing', onPlaying, true);
      window.clearInterval(timer);
      try {
        observer?.disconnect();
      } catch {
        // La limpieza nunca rompe la tarjeta.
      }
    };
  }, [status, restartToken, videoPlaying]);

  // NAP-F6w: informa del agente ('custom') para el saludo de la invitación.
  useEffect(() => {
    onAgent?.(agent);
  }, [agent, onAgent]);

  // NAP-U3: la entrevista guarda el estado y el aviso de publicación.
  const sessionApiRef = useRef(onSessionApi);
  sessionApiRef.current = onSessionApi;
  const notifyPublishedRef = useRef(session.notifyPublished);
  notifyPublishedRef.current = session.notifyPublished;
  // NAP-U5: el aviso de sistema sirve el resumen al reiniciar.
  const notifySystemRef = useRef(session.notifyLocation);
  notifySystemRef.current = session.notifyLocation;
  useEffect(() => {
    sessionApiRef.current?.({
      status,
      textReady,
      notifyPublished: () => notifyPublishedRef.current(),
      notifySystem: (message: string) => notifySystemRef.current(message),
    });
  }, [status, textReady]);


  // NAP-F3: con la sesión viva, cada cambio de sección visible avisa al agente
  // con send_message sistema y trigger_response:false (doc client-commands).
  useEffect(() => {
    if ((status !== 'live' && status !== 'text') || typeof IntersectionObserver === 'undefined') return;
    const sections = Array.from(document.querySelectorAll('[id^="portal-section-"]'));
    if (sections.length === 0) return;
    let current: string | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const id = entry.target.id;
          if (id === current) continue;
          current = id;
          const label = sectionLabel(id, texts);
          if (label) notifyLocation(texts.nowAt(label));
        }
      },
      { threshold: 0.3 },
    );
    for (const section of sections) observer.observe(section);
    const onHashChange = (): void => {
      const hash = window.location.hash.replace(/^#/, '');
      const label = hash ? sectionLabel(hash, texts) : null;
      if (label) notifyLocation(texts.nowAt(label));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      observer.disconnect();
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [status, notifyLocation, texts]);

  // NAP-F4w: si la persona pulsa «Crear un nuevo espacio» en la raíz, la
  // siguiente sesión se pide con intent:'create'. Delegación sin tocar la vista.
  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest('[data-testid="portal-create-space"]')) markCreateIntent();
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  // NAP-F5b: el aviso del formulario manual abre la avatar (video con su
  // intent) y lleva hasta la tarjeta.
  const statusRef = useRef(status);
  statusRef.current = status;
  const startRef = useRef(session.start);
  startRef.current = session.start;
  // NAP-U3: el reinicio por cambio de avatar lo hace el hook (restartToken
  // reabre la sesión en curso con la nueva elegida; en reposo no hace nada).
  useEffect(() => {
    const onOpen = (): void => {
      if (statusRef.current !== 'idle' && statusRef.current !== 'fallback') return;
      // NAP-U19.3: sin consentimiento no se pide token ni se inicia el SDK;
      // se abre el diálogo modal (centrado, sin scroll) y solo la primera
      // tarjeta del aviso.
      if (statusRef.current === 'idle' && readConsent() === null) {
        if (!tryClaimAvatarOpen()) return;
        try {
          openConsentRef.current('video');
        } catch {
          // Sin diálogo, la tarjeta conserva sus botones de inicio.
        }
        return;
      }
      // NAP-U1: con dos tarjetas montadas, solo la primera abre sesión.
      if (!tryClaimAvatarOpen()) return;
      startRef.current();
      try {
        // NAP-U15: un solo desplazamiento inicial, y solo si la tarjeta no
        // se ve entera; con 'nearest' la ventana apenas se mueve.
        const card = document.querySelector(
          '[data-testid="napster-avatar"],[data-testid="napster-avatar-fallback"]',
        );
        if (card instanceof HTMLElement && !isFullyOnScreen(card)) {
          card.scrollIntoView({ block: 'nearest' });
        }
      } catch {
        // El scroll es cortesía; la sesión ya arrancó.
      }
    };
    document.addEventListener(AVATAR_OPEN_EVENT, onOpen);
    return () => document.removeEventListener(AVATAR_OPEN_EVENT, onOpen);
  }, []);

  // NAP-U11: show_on_screen{report-problem} abre la confirmación en línea;
  // el envío siempre es un clic de la persona.
  useEffect(() => {
    const onReportOpen = (): void => setReportOpen(true);
    document.addEventListener(AVATAR_REPORT_OPEN_EVENT, onReportOpen);
    return () => document.removeEventListener(AVATAR_REPORT_OPEN_EVENT, onReportOpen);
  }, []);

  if (!avatarEnabled) {
    return (
      <section className="napster-card" data-testid="napster-avatar-fallback" aria-labelledby="napster-fallback">
        <h2 id="napster-fallback">{texts.unavailableTitle}</h2>
        <p>{texts.unavailableBody}</p>
        <ol className="napster-fallback-steps" data-testid="napster-avatar-tutorial">
          {tutorial.pasos.map((paso) => (
            <li key={paso.numero} data-testid={`napster-avatar-step-${paso.numero}`}>
              <p className="napster-step-num">{paso.numero}</p>
              <h3>{paso.titulo[page] ?? paso.titulo.es}</h3>
              <p>{paso.texto[page] ?? paso.texto.es}</p>
            </li>
          ))}
        </ol>
      </section>
    );
  }

  if (status === 'idle') {
    // NAP-U5: la entrevista trae su saludo propio con foto y globo; el resto
    // conserva el título y los textos de portada.
    const interviewLead = !guestGreeting && idleGreeting ? idleGreeting : null;
    const idleTitle = guestGreeting
      ? texts.invitedTitle(guestGreeting)
      : texts.welcomeTitle(firstName ?? guideName ?? undefined);
    // NAP-U19.3: sin marca guardada, los botones abren el diálogo modal de
    // consentimiento (sin token, SDK ni micrófono hasta «Continuar»).
    // NAP-U20: «Política de privacidad» dentro de la frase ES el enlace,
    // sin repetirlo (en inglés la frase lo escribe con mayúscula).
    if (!hasConsent) {
      const policyHref = privacyHref(lang === 'en' ? 'en' : 'es');
      const policyName = legal.demoNoticeLink;
      const policyAt = legal.consentText.toLowerCase().indexOf(policyName.toLowerCase());
      const consentLinked = policyAt >= 0;
      const policyLink = (
        <a href={policyHref} target="_blank" rel="noreferrer" data-testid="napster-consent-policy">
          {consentLinked ? legal.consentText.slice(policyAt, policyAt + policyName.length) : policyName}
        </a>
      );
      const consentBefore = consentLinked ? legal.consentText.slice(0, policyAt) : legal.consentText;
      const consentAfter = consentLinked ? legal.consentText.slice(policyAt + policyName.length) : '';
      return (
        <>
          <section className="napster-card" data-testid="napster-avatar" aria-labelledby="napster-welcome">
            <h2 id="napster-welcome">{idleTitle}</h2>
            <p>{guestGreeting ? texts.invitedText : texts.welcomeText}</p>
            <p className="napster-consent">{texts.consent}</p>
            <div className="napster-actions">
              <button
                type="button"
                className={`napster-btn${interviewLead ? ' napster-btn-gold' : ''}`}
                data-testid="napster-avatar-start"
                onClick={() => openConsent('video')}
              >
                {texts.startVideo}
              </button>
              <button
                type="button"
                className="napster-btn napster-btn-secondary"
                data-testid="napster-avatar-read"
                onClick={() => openConsent('text')}
              >
                {texts.preferReading}
              </button>
            </div>
            <AiLabel testid="napster-ai-label" />
          </section>
          <dialog
            ref={dialogRef}
            className="napster-consent-dialog"
            data-testid="napster-consent-dialog"
            aria-labelledby="napster-consent-title"
          >
            <h2 id="napster-consent-title">{legal.consentTitle}</h2>
            <div className="napster-consent-row">
              <input
                ref={consentCheckRef}
                id="napster-consent-check"
                type="checkbox"
                data-testid="napster-consent-check"
                checked={consentChecked}
                onChange={(event) => setConsentChecked(event.target.checked)}
              />
              <label htmlFor="napster-consent-check" data-testid="napster-consent-label">
                {consentLinked ? (
                  <>
                    {consentBefore}
                    {policyLink}
                    {consentAfter}
                  </>
                ) : (
                  <>
                    {legal.consentText} {policyLink}
                  </>
                )}
              </label>
            </div>
            <div className="napster-actions">
              <button
                type="button"
                className="napster-btn"
                data-testid="napster-consent-continue"
                disabled={!consentChecked}
                onClick={confirmConsent}
              >
                {legal.consentContinue}
              </button>
              <button
                type="button"
                className="napster-btn napster-btn-secondary"
                data-testid="napster-consent-cancel"
                onClick={cancelConsent}
              >
                {legal.consentCancel}
              </button>
            </div>
          </dialog>
        </>
      );
    }
    return (
      <section className="napster-card" data-testid="napster-avatar" aria-labelledby="napster-welcome">
        <h2 id="napster-welcome">{idleTitle}</h2>
        {interviewLead ? (
          <div className="napster-idle-lead">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt=""
                width={72}
                height={72}
                loading="lazy"
                data-testid="napster-avatar-idle-photo"
                className="napster-idle-photo"
                onError={(event) => {
                  event.currentTarget.style.display = 'none';
                }}
              />
            ) : null}
            <p className="napster-idle-bubble" data-testid="napster-avatar-idle-greeting">
              {interviewLead}
            </p>
          </div>
        ) : (
          <p>{guestGreeting ? texts.invitedText : texts.welcomeText}</p>
        )}
        <p className="napster-consent">{texts.consent}</p>
        <div className="napster-actions">
          <button
            type="button"
            className={`napster-btn${interviewLead ? ' napster-btn-gold' : ''}`}
            data-testid="napster-avatar-start"
            onClick={session.start}
          >
            {texts.startVideo}
          </button>
          <button
            type="button"
            className="napster-btn napster-btn-secondary"
            data-testid="napster-avatar-read"
            onClick={session.readInstead}
          >
            {texts.preferReading}
          </button>
        </div>
        <AiLabel testid="napster-ai-label" />
      </section>
    );
  }

  if (status === 'fallback') {
    const title = reason === 'reading' ? texts.readingTitle : texts.unavailableTitle;
    const body = reason === 'reading' ? null : texts.unavailableBody;
    return (
      <section className="napster-card" data-testid="napster-avatar-fallback" aria-labelledby="napster-fallback">
        <h2 id="napster-fallback">{title}</h2>
        {body ? <p>{body}</p> : null}
        <ol className="napster-fallback-steps" data-testid="napster-avatar-tutorial">
          {tutorial.pasos.map((paso) => (
            <li key={paso.numero} data-testid={`napster-avatar-step-${paso.numero}`}>
              <p className="napster-step-num">{paso.numero}</p>
              <h3>{paso.titulo[page] ?? paso.titulo.es}</h3>
              <p>{paso.texto[page] ?? paso.texto.es}</p>
            </li>
          ))}
        </ol>
        <div className="napster-actions">
          <button type="button" className="napster-btn" data-testid="napster-avatar-retry" onClick={session.start}>
            {texts.retryVideo}
          </button>
        </div>
      </section>
    );
  }

  if (status === 'text') {
    return (
      <div ref={dockHostRef} className="napster-dock-host" data-testid="napster-dock-host">
      <section
        ref={dockCardRef}
        className={cardClassName}
        data-testid="napster-avatar-text"
        aria-labelledby={miniOn ? undefined : 'napster-chat'}
        aria-label={miniOn ? texts.liveGuide : undefined}
        onClick={onDockedClick}
      >
        <h2 id="napster-chat">{texts.textTitle}</h2>
        <img
          src={sessionPhoto ?? previewUrl ?? DEFAULT_AVATAR_PREVIEW_URL}
          alt=""
          aria-hidden="true"
          data-testid="napster-mini-face"
          className="napster-mini-face"
        />
        <p className="napster-consent">{textReady ? texts.textHint : texts.textConnecting}</p>
        <ol className="napster-chat-list" aria-live="polite" data-testid="napster-avatar-messages">
          {textMessages.map((message) => (
            <li
              key={message.id}
              data-testid={`napster-avatar-message-${message.id}`}
              className={message.role === 'user' ? 'napster-chat-user' : 'napster-chat-assistant'}
            >
              <span className="napster-caption-role">
                {message.role === 'user' ? texts.youSaid : texts.avatarSays}:{' '}
              </span>
              {message.text}
            </li>
          ))}
        </ol>
        <form
          className="napster-chat-form"
          onSubmit={(event) => {
            event.preventDefault();
            session.sendText(draft);
            setDraft('');
          }}
        >
          <label className="napster-chat-label" htmlFor="napster-chat-input">
            {texts.textPlaceholder}
          </label>
          <input
            id="napster-chat-input"
            data-testid="napster-avatar-input"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={texts.textPlaceholder}
            autoComplete="off"
            disabled={!textReady}
          />
          <button
            type="submit"
            className="napster-btn"
            data-testid="napster-avatar-send"
            disabled={!textReady || draft.trim().length === 0}
          >
            {texts.textSend}
          </button>
        </form>
        <div className="napster-actions">
          <button type="button" className="napster-btn" data-testid="napster-avatar-end" onClick={session.stop}>
            {texts.endSession}
          </button>
        </div>
        <NapsterReportPanel
          open={reportOpen}
          note={reportNote}
          sendState={reportState}
          onOpen={() => setReportOpen(true)}
          onNote={setReportNote}
          onSend={() => void sendReport()}
          onCancel={closeReport}
        />
        <p className="napster-powered" data-testid="napster-powered">
          {texts.poweredBy}
        </p>
        <AiLabel testid="napster-ai-label" />
        <button
          type="button"
          className="napster-btn napster-btn-secondary napster-dock-back"
          data-testid="napster-dock-back"
          aria-label={texts.dockBackLabel}
          onClick={(event) => {
            event.stopPropagation();
            backToCard();
          }}
        >
          {texts.dockBack}
        </button>
      </section>
      </div>
    );
  }

  // NAP-U12: la foto y el «Conectando con…» se quedan hasta que el video
  // reproduce de verdad, aunque el estado ya sea `live`. NAP-U12b: la señal
  // `readyVideo` del SDK también cuenta como video; si el video falló, la
  // foto se queda pero la tarjeta ya habla en vivo y avisa que es solo voz.
  // La foto de la sesión (la del organizador con agente 'custom') viste la
  // capa al llegar; antes vale la del catálogo o la general.
  const videoVisible = videoPlaying || videoReady;
  const showPreview = (status === 'connecting' || status === 'live') && !videoVisible;
  const showConnecting = !videoFailed && (status === 'connecting' || (status === 'live' && !videoVisible));
  const showVoiceOnly = videoFailed && (status === 'connecting' || status === 'live');

  return (
    <div ref={dockHostRef} className="napster-dock-host" data-testid="napster-dock-host">
    <section
      ref={dockCardRef}
      className={cardClassName}
      data-testid="napster-avatar-live"
      aria-labelledby={miniOn ? undefined : 'napster-session'}
      aria-label={miniOn ? texts.liveGuide : undefined}
      onClick={onDockedClick}
    >
      <h2 id="napster-session" className="napster-status">
        {showConnecting ? connectingLabel : texts.liveLabel}
      </h2>
      <div className="napster-video-wrap">
        <div ref={containerRef} className="napster-video" data-testid="napster-avatar-video" />
        {showPreview ? (
          <img
            src={sessionPhoto ?? previewUrl ?? DEFAULT_AVATAR_PREVIEW_URL}
            alt={texts.previewAlt}
            data-testid="napster-avatar-preview"
            className={showConnecting ? 'napster-preview napster-preview-waiting' : 'napster-preview'}
          />
        ) : null}
        {videoStalled ? (
          <img
            src={sessionPhoto ?? previewUrl ?? DEFAULT_AVATAR_PREVIEW_URL}
            alt=""
            aria-hidden="true"
            data-testid="napster-stall-fallback"
            className="napster-stall-fallback"
          />
        ) : null}
      </div>
      {showVoiceOnly ? (
        <p className="napster-voice-note" data-testid="napster-voice-note">
          {texts.voiceOnly}
        </p>
      ) : null}
      {/* NAP-U15: la fila reserva su alto cuando el video ya se ve
          (visibility oculta sin desmontar); el paso a video no mueve nada. */}
      <div
        className={showConnecting ? 'napster-connecting' : 'napster-connecting napster-connecting-hidden'}
        aria-hidden={showConnecting ? undefined : true}
      >
        <div
          className="napster-progress"
          role="progressbar"
          aria-live="polite"
          aria-label={connectingLabel}
          data-testid="napster-avatar-progress"
        >
          <span className="napster-spinner" aria-hidden="true" />
        </div>
        <button
          type="button"
          className="napster-btn napster-btn-secondary"
          data-testid="napster-avatar-text-early"
          onClick={session.readInstead}
        >
          {texts.preferReading}
        </button>
      </div>
      <div className="napster-mic" aria-live="polite">
        <button
          type="button"
          className="napster-btn napster-btn-secondary"
          data-testid="napster-mic"
          disabled={status !== 'live'}
          aria-pressed={muted}
          onClick={session.toggleMute}
        >
          {micLabel}
        </button>
        {mic === 'denied' ? <p className="napster-mic-help">{texts.micDeniedHelp}</p> : null}
        {mic === 'denied' || mic === 'error' ? (
          <div className="napster-actions">
            <button type="button" className="napster-btn" data-testid="napster-mic-retry" onClick={session.micRetry}>
              {texts.micRetry}
            </button>
            {mic === 'denied' ? (
              <button
                type="button"
                className="napster-btn napster-btn-secondary"
                data-testid="napster-avatar-read-instead"
                onClick={session.readInstead}
              >
                {texts.preferReading}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="napster-actions">
        <button type="button" className="napster-btn" data-testid="napster-avatar-end" onClick={session.stop}>
          {texts.endSession}
        </button>
      </div>
      <NapsterReportPanel
        open={reportOpen}
        note={reportNote}
        sendState={reportState}
        onOpen={() => setReportOpen(true)}
        onNote={setReportNote}
        onSend={() => void sendReport()}
        onCancel={closeReport}
      />
      <div className="napster-captions">
        <h3>{texts.captionsTitle}</h3>
        <ol ref={captionsRef} aria-live="polite" data-testid="napster-avatar-captions">
          {captions.map((caption) => (
            <li key={caption.id} data-testid={`napster-avatar-caption-${caption.id}`}>
              <span className="napster-caption-role">
                {caption.role === 'user' ? texts.youSaid : texts.avatarSays}:{' '}
              </span>
              {caption.text}
            </li>
          ))}
        </ol>
      </div>
      <p className="napster-powered" data-testid="napster-powered">
        {texts.poweredBy}
      </p>
      <AiLabel testid="napster-ai-label" />
      <button
        type="button"
        className="napster-btn napster-btn-secondary napster-dock-back"
        data-testid="napster-dock-back"
        aria-label={texts.dockBackLabel}
        onClick={(event) => {
          event.stopPropagation();
          backToCard();
        }}
      >
        {texts.dockBack}
      </button>
    </section>
    </div>
  );
};

interface NapsterReportPanelProps {
  open: boolean;
  note: string;
  sendState: { status: 'idle' | 'sending' | 'sent' | 'failed'; ref?: string };
  onOpen: () => void;
  onNote: (value: string) => void;
  onSend: () => void;
  onCancel: () => void;
}

/**
 * Control discreto «¿Algo falló? Enviar reporte» (NAP-U11): vive en el panel
 * de la guía en video y en modo texto. Abre una confirmación en línea con el
 * aviso de 14 días, el campo opcional y los dos botones; el reporte solo se
 * envía con el clic en «Enviar reporte».
 */
const NapsterReportPanel: React.FC<NapsterReportPanelProps> = ({
  open,
  note,
  sendState,
  onOpen,
  onNote,
  onSend,
  onCancel,
}) => {
  const texts = useMessages(avatarCatalog);
  if (!open) {
    return (
      <div className="napster-report">
        <button
          type="button"
          className="napster-report-link"
          data-testid="napster-report-open"
          onClick={onOpen}
        >
          {texts.reportLink}
        </button>
      </div>
    );
  }
  if (sendState.status === 'sent' && sendState.ref) {
    return (
      <div className="napster-report" data-testid="napster-report-panel" role="status">
        <p className="napster-report-sent" data-testid="napster-report-sent">
          {texts.reportSent(sendState.ref)}
        </p>
        <div className="napster-actions">
          <button
            type="button"
            className="napster-btn napster-btn-secondary"
            data-testid="napster-report-cancel"
            onClick={onCancel}
          >
            {texts.reportCancel}
          </button>
        </div>
      </div>
    );
  }
  const sending = sendState.status === 'sending';
  return (
    <div className="napster-report" data-testid="napster-report-panel">
      <p className="napster-report-notice" data-testid="napster-report-notice">
        {texts.reportNotice}
      </p>
      <label className="napster-report-field" htmlFor="napster-report-note">
        <span>{texts.reportNoteLabel}</span>
        <input
          id="napster-report-note"
          data-testid="napster-report-note"
          value={note}
          maxLength={500}
          placeholder={texts.reportNotePlaceholder}
          autoComplete="off"
          disabled={sending}
          onChange={(event) => onNote(event.target.value)}
        />
      </label>
      {sendState.status === 'failed' ? (
        <p className="napster-report-error" role="alert" data-testid="napster-report-error">
          {texts.reportFailed}
        </p>
      ) : null}
      <div className="napster-actions">
        <button
          type="button"
          className="napster-btn"
          data-testid="napster-report-send"
          disabled={sending}
          onClick={onSend}
        >
          {sending ? texts.reportSending : texts.reportSend}
        </button>
        <button
          type="button"
          className="napster-btn napster-btn-secondary"
          data-testid="napster-report-cancel"
          onClick={onCancel}
        >
          {texts.reportCancel}
        </button>
      </div>
    </div>
  );
};
