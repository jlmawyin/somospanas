/**
 * Router de tools implícitas de la avatar Napster (NAP-F3 público, NAP-F4w
 * invitado y creador). Depende del contrato `packages/shared/src/avatar-tools.ts`
 * (nombres, JSON Schema y listas por visitante) y de `guide/showOnScreen.ts`
 * para resaltados y borradores. La app ejecuta cada tool y responde con
 * `send_function_output`; el modelo nunca aporta URLs ni selectores. Toda tool
 * desconocida o de otro visitante responde `{ok:false, error:'not_allowed'}`
 * sin efectos. S18: start_new_space y fill_event_draft toleran claves extra y
 * campos opcionales inválidos (los descartan) en vez de tumbar la acción.
 */
import {
  AVATAR_DRAFT_STEPS,
  AVATAR_SHOW_ON_SCREEN_TARGETS,
  AVATAR_TAG_IDS,
  AVATAR_TOOLS_BY_VISITOR,
  UI_TARGET_IDS,
  normalizeSiteSlugInput,
  validateSiteSlug,
  type AvatarDraftStep,
  type AvatarTag,
  type AvatarVisitor,
} from '@fiestapay/shared';
import { setAvatarSuggestion } from './avatar-suggest';
import { openPortalCreate } from './portal-create';
import { openAvatarReportPanel } from './avatar-diagnostics';
import type { DraftEventProposal } from '../../lib/draft-proposal';
import { guidePrefersReducedMotion, setGuideDraftProposal, showOnScreen } from '../../guide/showOnScreen';
import { api, type PortalListedEvent } from '../../api/client';
import { readAppHostContext } from '../../lib/app-host';
import { consumeAvatarReminderDraft, setAvatarReminderDraft } from './reminderPrefill';
import { markCreateIntent } from './sessionIntent';

/** Llamada implícita tal como llega en `function_implicitly_called`. */
export interface AvatarFunctionCall {
  call_id?: unknown;
  name?: unknown;
  arguments?: unknown;
}

/** Salida JSON que viaja en `send_function_output`. */
export type AvatarToolOutput = Record<string, unknown>;

/** Presupuesto por tool: 9 s, dentro del plazo de 10 s de Napster. */
export const AVATAR_TOOL_TIMEOUT_MS = 9_000;
/** NAP-U21: espera del panel tras abrir la creación en línea (3 s). */
export const INLINE_CREATE_WAIT_MS = 3_000;
/** NAP-U21: sondeo del panel montado mientras se espera. */
const INLINE_CREATE_POLL_MS = 50;

/** Clase del resaltado propio en `napster-avatar.css` (ver comentario NAP-F3). */
export const AVATAR_FLASH_CLASS = 'napster-guide-flash';
const FLASH_MS = 2500;

const SHOW_ON_SCREEN_TARGETS = AVATAR_SHOW_ON_SCREEN_TARGETS as readonly string[];
const LEGACY_UI_TARGETS = UI_TARGET_IDS as readonly string[];

/**
 * NAP-U18: con la creación en línea montada, el visitante público recibe solo
 * las tools de escritura del formulario que U12 abrió. No se habilitan
 * `draft_reminder` ni `open_avatar_settings`, que no pertenecen a la portada.
 */
const INLINE_CREATE_TOOLS = ['fill_event_draft', 'suggest_avatars'] as const;

/**
 * Ids raíz de la portada → sección del DOM. NAP-F3: `showOnScreen`/`GuideOverlay`
 * solo aceptan `UI_TARGETS`; los ids raíz de la portada (contrato NAP-F2) se
 * resuelven aquí con scroll a la sección y resaltado propio, sin tocar esos
 * archivos. `registro`/`sesion` viven en el hero (botones de cuenta).
 */
const ROOT_SECTION_BY_TARGET: Record<string, string> = {
  tutorial: 'portal-section-como-funciona',
  'crear-espacio': 'portal-section-compositor',
  'eventos-publicos': 'portal-section-eventos-publicos',
  donaciones: 'portal-section-donaciones',
  registro: 'portal-section-hero',
  sesion: 'portal-section-hero',
};

export interface AvatarToolRouterDeps {
  visitor: AvatarVisitor;
  /** Fuente de eventos; por defecto `GET /api/portal/events`. Inyectable en pruebas. */
  fetchEvents?: () => Promise<{ events: PortalListedEvent[] }>;
  /** Navegación; por defecto `location.assign`. Inyectable en pruebas. */
  navigate?: (url: string) => void;
  /** Navegación interna SPA; por defecto pushState + popstate. Inyectable en pruebas. */
  navigateTo?: (path: string) => void;
  /** Resaltado legado; por defecto `showOnScreen`. Inyectable en pruebas. */
  highlight?: typeof showOnScreen;
  /** Slug del evento abierto, para amarrar los resaltados de invitado. */
  inviteSlug?: string;
  /** Presupuesto por tool; las pruebas lo acortan. */
  timeoutMs?: number;
  /**
   * NAP-U11: informa cada tool al diagnóstico (nombre, 'ok' o código de
   * error, duración en ms). Nunca recibe los argumentos.
   */
  reportTool?: (name: string, code: string, ms: number) => void;
  /**
   * S18: estado adicional cuando una tool descartó claves o campos inválidos.
   * Recibe el estado fijo y el nombre de la tool, nunca los valores.
   */
  reportStatus?: (name: string, tool?: string) => void;
  /**
   * NAP-U12: abre la creación en línea de la portada; por defecto avisa con
   * el evento cuando la portada está montada. Inyectable en pruebas.
   */
  openInlineCreate?: () => boolean;
  /**
   * NAP-U12: dice si la entrevista (de /create o en línea) está montada; por
   * defecto busca su marcador en el DOM. Inyectable en pruebas.
   */
  isInlineCreateMounted?: () => boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function notAllowed(): AvatarToolOutput {
  return { ok: false, error: 'not_allowed' };
}

/**
 * Valida los argumentos contra el JSON Schema del contrato (NAP-F3: sin claves
 * extra en ninguna tool). Entrada: argumentos ya parseados. Salida: args limpios.
 */
function validateToolArgs(
  name: string,
  raw: unknown,
):
  | { ok: true; args: Record<string, unknown>; ignored?: boolean; supplied?: number }
  | { ok: false } {
  const args = raw === undefined ? {} : raw;
  if (!isRecord(args)) return { ok: false };
  switch (name) {
    case 'list_open_events': {
      return Object.keys(args).length === 0 ? { ok: true, args } : { ok: false };
    }
    case 'open_event': {
      const keys = Object.keys(args);
      if (keys.length !== 1 || !('ref' in args)) return { ok: false };
      const ref = args.ref;
      if (typeof ref !== 'number' || !Number.isInteger(ref) || ref < 1 || ref > 5) {
        return { ok: false };
      }
      return { ok: true, args };
    }
    case 'start_new_space': {
      // S18 (V9M6SN): los datos de arranque son pistas opcionales. Una clave
      // extra o un slug/name inválido se descarta; nunca tumba la acción ni
      // devuelve not_allowed por argumentos.
      const clean: Record<string, unknown> = {};
      let ignored = false;
      for (const [key, value] of Object.entries(args)) {
        if (key === 'title') {
          // Pista de título para la creación en línea; no rellena el compositor.
          if (
            typeof value === 'string' &&
            value.trim().length >= 1 &&
            value.trim().length <= 120
          ) {
            clean.title = value;
          } else ignored = true;
        } else if (key === 'slug') {
          if (typeof value === 'string' && /^[a-z0-9-]{3,40}$/.test(value)) clean.slug = value;
          else ignored = true;
        } else if (key === 'name') {
          if (typeof value === 'string' && value.length >= 1 && value.length <= 80) clean.name = value;
          else ignored = true;
        } else {
          ignored = true;
        }
      }
      return { ok: true, args: clean, ignored, supplied: Object.keys(args).length };
    }
    case 'show_on_screen': {
      for (const key of Object.keys(args)) {
        if (key !== 'target' && key !== 'caption') return { ok: false };
      }
      if (typeof args.target !== 'string' || !SHOW_ON_SCREEN_TARGETS.includes(args.target)) {
        return { ok: false };
      }
      if (args.caption !== undefined) {
        if (typeof args.caption !== 'string' || args.caption.length > 60) return { ok: false };
      }
      return { ok: true, args };
    }
    case 'fill_event_draft': {
      // S18 (V9M6SN): claves desconocidas y campos opcionales inválidos se
      // descartan uno por uno; el resto del borrador sí se aplica. Solo si no
      // queda ningún campo usable la tool responde invalid_args.
      const clean: Record<string, unknown> = {};
      let ignored = false;
      for (const [key, value] of Object.entries(args)) {
        switch (key) {
          case 'title':
            if (
              typeof value === 'string' &&
              value.length >= 1 &&
              value.length <= 120 &&
              value.trim().length > 0
            ) {
              clean.title = value;
            } else ignored = true;
            break;
          case 'template':
            if (value === 'comida' || value === 'casa' || value === 'viaje' || value === 'evento') {
              clean.template = value;
            } else ignored = true;
            break;
          case 'startsAt':
            if (
              typeof value === 'string' &&
              /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) &&
              isRealDate(value.slice(0, 10)) &&
              isRealTime(value.slice(11, 16))
            ) {
              clean.startsAt = value;
            } else ignored = true;
            break;
          case 'place':
            if (typeof value === 'string' && value.trim().length > 0 && value.length <= 160) {
              clean.place = value;
            } else ignored = true;
            break;
          case 'description':
            if (typeof value === 'string' && value.trim().length > 0 && value.length <= 500) {
              clean.description = value;
            } else ignored = true;
            break;
          case 'step':
            if (
              typeof value === 'string' &&
              AVATAR_DRAFT_STEPS.includes(value as (typeof AVATAR_DRAFT_STEPS)[number])
            ) {
              clean.step = value;
            } else ignored = true;
            break;
          case 'headcount':
            if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 500) {
              clean.headcount = value;
            } else ignored = true;
            break;
          case 'perPersonCents':
            if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 1) {
              clean.perPersonCents = value;
            } else ignored = true;
            break;
          case 'visibility':
            if (value === 'public' || value === 'private') clean.visibility = value;
            else ignored = true;
            break;
          case 'paymentMethods':
            if (typeof value === 'string' && value.trim().length > 0 && value.length <= 500) {
              clean.paymentMethods = value;
            } else ignored = true;
            break;
          case 'guestList':
            if (value === 'private' || value === 'participants') clean.guestList = value;
            else ignored = true;
            break;
          default:
            ignored = true;
        }
      }
      return { ok: true, args: clean, ignored, supplied: Object.keys(args).length };
    }
    case 'draft_reminder': {
      const keys = Object.keys(args);
      if (keys.length !== 1 || !('text' in args)) return { ok: false };
      if (typeof args.text !== 'string' || args.text.length < 1 || args.text.length > 500) {
        return { ok: false };
      }
      return { ok: true, args };
    }
    case 'suggest_avatars': {
      // NAP-U5: solo {tag}, validado contra la lista cerrada AVATAR_TAGS.
      const keys = Object.keys(args);
      if (keys.length !== 1 || !('tag' in args)) return { ok: false };
      if (typeof args.tag !== 'string' || !AVATAR_TAG_IDS.includes(args.tag as AvatarTag)) {
        return { ok: false };
      }
      return { ok: true, args };
    }
    case 'show_event_details':
    case 'open_avatar_settings': {
      return Object.keys(args).length === 0 ? { ok: true, args } : { ok: false };
    }
    default:
      return { ok: false };
  }
}

function smoothScroll(): ScrollBehavior {
  try {
    return guidePrefersReducedMotion() ? 'auto' : 'smooth';
  } catch {
    return 'auto';
  }
}

/** Resaltado temporal de una sección de la portada (ids raíz, ver mapa NAP-F3). */
function flashSection(sectionId: string): boolean {
  try {
    const element = document.getElementById(sectionId);
    if (!(element instanceof HTMLElement)) return false;
    element.scrollIntoView({ block: 'start', behavior: smoothScroll() });
    element.classList.add(AVATAR_FLASH_CLASS);
    window.setTimeout(() => {
      try {
        element.classList.remove(AVATAR_FLASH_CLASS);
      } catch {
        // El resaltado es decorativo; su limpieza nunca falla la tool.
      }
    }, FLASH_MS);
    return true;
  } catch {
    return false;
  }
}

/**
 * Escribe en un input controlado por React (NAP-F3: el setter nativo más el
 * evento `input` sí actualizan el estado; asignar `.value` solo no lo haría).
 */
function setPortalInput(id: string, value: string): boolean {
  try {
    const element = document.getElementById(id);
    if (!(element instanceof HTMLInputElement)) return false;
    const setter =
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set ??
      Object.getOwnPropertyDescriptor(element, 'value')?.set;
    setter?.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  } catch {
    return false;
  }
}

function withToolTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('tool_timeout')), timeoutMs);
  });
  return Promise.race([
    work.finally(() => {
      if (timer !== undefined) clearTimeout(timer);
    }),
    timeout,
  ]);
}

/**
 * Navegación SPA sin tocar App.tsx (NAP-F4w): pushState más un popstate
 * sintético, que el router de App ya escucha. No navega si ya está en la ruta.
 */
function defaultNavigateTo(path: string): void {
  try {
    if (window.location.pathname === path) return;
    window.history.pushState({}, '', path);
    // El router de App solo escucha el nombre del evento; PopStateEvent con
    // respaldo a Event por si el entorno no lo implementa.
    const EventCtor: new (type: string) => Event =
      typeof PopStateEvent === 'function' ? PopStateEvent : Event;
    window.dispatchEvent(new EventCtor('popstate'));
  } catch {
    // Sin historial no hay navegación; la tool informa no disponible.
    throw new Error('navigate_failed');
  }
}

/** Fecha de calendario real YYYY-MM-DD (el patrón del contrato no basta). */
function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Hora real HH:MM de 24 h. */
function isRealTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/**
 * NAP-U12: abre la creación en línea avisando a la portada montada; falso
 * sin portada (la tool informa no disponible en vez de abrir nada a ciegas).
 */
function defaultOpenInlineCreate(): boolean {
  try {
    if (!document.querySelector('[data-testid="portal-landing"]')) return false;
    openPortalCreate();
    return true;
  } catch {
    return false;
  }
}

/**
 * NAP-U12: la entrevista está montada cuando su panel marca el DOM, sea en
 * /create (`create-interview`) o en línea en la portada (`interview-panel`);
 * el borrador le llega por evento sin navegar.
 */
function defaultIsInlineCreateMounted(): boolean {
  try {
    return (
      document.querySelector(
        '[data-testid="interview-panel"],[data-testid="create-interview"],[data-testid="create-interview-done"]',
      ) instanceof HTMLElement
    );
  } catch {
    return false;
  }
}

/**
 * NAP-U18: la creación está abierta, no terminada. El panel de cierre
 * (`create-interview-done`) ya no habilita tools de escritura.
 */
function defaultCreationModeMounted(): boolean {
  try {
    return (
      document.querySelector(
        '[data-testid="interview-panel"],[data-testid="create-interview"]',
      ) instanceof HTMLElement
    );
  } catch {
    return false;
  }
}

/** Lleva a un selector existente y lo resalta; falso si no está en la página. */
function flashSelector(selector: string): boolean {
  try {
    const element = document.querySelector(selector);
    if (!(element instanceof HTMLElement)) return false;
    element.scrollIntoView({ block: 'start', behavior: smoothScroll() });
    element.classList.add(AVATAR_FLASH_CLASS);
    window.setTimeout(() => {
      try {
        element.classList.remove(AVATAR_FLASH_CLASS);
      } catch {
        // Decorativo; su limpieza nunca falla la tool.
      }
    }, FLASH_MS);
    return true;
  } catch {
    return false;
  }
}

/**
 * Crea el router de tools para un visitante. Guarda la última lista de eventos
 * (refs 1..5 con la URL que dio el servidor) para validar `open_event`. El
 * visitante real lo fija la sesión con `setVisitor` desde la respuesta del
 * servidor, nunca desde la vista (NAP-F4w).
 */
export function createAvatarToolRouter(deps: AvatarToolRouterDeps) {
  let visitor: AvatarVisitor = deps.visitor;
  const timeoutMs = deps.timeoutMs ?? AVATAR_TOOL_TIMEOUT_MS;
  let lastList: { ref: number; url: string }[] = [];

  function visitorTools(): readonly string[] {
    return AVATAR_TOOLS_BY_VISITOR[visitor] as readonly string[];
  }

  /** NAP-U18: la entrevista en línea montada abre las tools de creación al público. */
  function inlineCreateOpen(): boolean {
    if (visitor !== 'public') return false;
    try {
      return (deps.isInlineCreateMounted ?? defaultCreationModeMounted)();
    } catch {
      return false;
    }
  }

  function allowedTools(): readonly string[] {
    if (!inlineCreateOpen()) return visitorTools();
    return [...visitorTools(), ...INLINE_CREATE_TOOLS.filter((tool) => !visitorTools().includes(tool))];
  }

  /**
   * Fija el visitante decidido por el servidor. Si cambia, la última lista se
   * descarta: los refs de otro contexto no deben abrirse aquí.
   */
  function setVisitor(next: AvatarVisitor): void {
    if (next !== visitor) lastList = [];
    visitor = next;
  }

  async function listOpenEvents(): Promise<AvatarToolOutput> {
    const res = await (deps.fetchEvents ?? api.getPortalEvents)();
    const top = res.events.slice(0, 5);
    lastList = top.map((event, index) => ({ ref: index + 1, url: event.url }));
    return {
      events: top.map((event, index) => ({
        ref: index + 1,
        title: event.title,
        startsAt: event.startsAt,
        place: event.location,
        siteName: event.siteName,
      })),
    };
  }

  async function openEvent(args: Record<string, unknown>): Promise<AvatarToolOutput> {
    const entry = lastList.find((item) => item.ref === args.ref);
    if (!entry) return notAllowed();
    // NAP-F3: la URL sale de la lista del servidor, nunca del modelo.
    const navigate =
      deps.navigate ??
      ((url: string) => {
        window.location.assign(url);
      });
    navigate(entry.url);
    return { ok: true, ref: entry.ref };
  }

  async function startNewSpace(args: Record<string, unknown>): Promise<AvatarToolOutput> {
    // S18: title o name son pistas de título para la creación en línea. Se
    // entregan por el mismo pending que fill_event_draft usa para title; la
    // entrevista no pisa lo que la persona ya escribió (aplica touched).
    const draftTitle = (['title', 'name'] as const)
      .map((key) => args[key])
      .find(
        (value): value is string =>
          typeof value === 'string' && value.trim().length >= 1 && value.trim().length <= 120,
      )
      ?.trim();
    // Lleva al compositor de subdominio y lo resalta; la persona pulsa «Crear».
    // NAP-F3: esta tool jamás llama a POST /api/sites.
    // NAP-F4w: el compositor solo existe en la raíz; fuera de ella no aplica.
    let compositor: HTMLElement | null;
    try {
      const found = document.getElementById('portal-section-compositor');
      compositor = found instanceof HTMLElement ? found : null;
    } catch {
      compositor = null;
    }
    if (!compositor) {
      // NAP-U12: la portada ya no trae el compositor; en la raíz se abre la
      // creación en línea en la misma página, sin navegar ni reiniciar la
      // sesión. La vista avisa a la guía con el texto fijo del catálogo.
      let onRoot: boolean;
      try {
        onRoot = window.location.pathname === '/';
      } catch {
        onRoot = false;
      }
      if (onRoot) {
        const open = deps.openInlineCreate ?? defaultOpenInlineCreate;
        if (open()) {
          if (draftTitle !== undefined) {
            setGuideDraftProposal({
              template: 'evento',
              title: draftTitle.slice(0, 120),
              suggested: ['title'],
              includes: [],
              source: 'rules',
            });
          }
          return { ok: true };
        }
      }
      return { ok: false, error: 'unavailable' };
    }
    flashSection('portal-section-compositor');
    markCreateIntent();
    if (typeof args.slug === 'string') {
      const slug = normalizeSiteSlugInput(args.slug);
      if (validateSiteSlug(slug) === 'ok') setPortalInput('portal-slug', slug);
    }
    if (typeof args.name === 'string') {
      const name = args.name.trim();
      if (name.length > 0) setPortalInput('portal-display-name', name.slice(0, 80));
    }
    return { ok: true };
  }

  async function showOnScreenTool(args: Record<string, unknown>): Promise<AvatarToolOutput> {
    const target = args.target as string;
    const caption = typeof args.caption === 'string' && args.caption.trim().length > 0
      ? args.caption.trim().slice(0, 60)
      : undefined;
    if (LEGACY_UI_TARGETS.includes(target)) {
      const highlight = deps.highlight ?? showOnScreen;
      const callArgs = { target, ...(caption ? { caption } : {}) };
      // NAP-F4w: en página de evento, el resaltado de invitado se amarra al slug.
      const result =
        deps.inviteSlug !== undefined
          ? await highlight(callArgs, { inviteSlug: deps.inviteSlug })
          : await highlight(callArgs);
      if (result.ok) return { ok: true, target };
      if (result.reason === 'unavailable_here') return { ok: false, error: 'unavailable' };
      return notAllowed();
    }
    // NAP-U8: la tarjeta de correo de /create: scroll y resaltado; nunca se
    // escribe el correo.
    if (target === 'recovery-email') {
      return flashSelector('[data-guide="recovery-email"]')
        ? { ok: true, target }
        : { ok: false, error: 'unavailable' };
    }
    // NAP-U11: el botón dorado de la portada; scroll y flash, sin pulsar.
    if (target === 'crear-reunion') {
      return flashSelector('[data-testid="portal-hero-create"]')
        ? { ok: true, target }
        : { ok: false, error: 'unavailable' };
    }
    // NAP-U11: abre la confirmación de reporte y la resalta en cualquier
    // página con guía; nunca envía (el envío es un clic de la persona). La
    // confirmación monta un tick después del aviso, así que se la espera.
    if (target === 'report-problem') {
      openAvatarReportPanel();
      for (let i = 0; i < 5; i++) {
        if (flashSelector('[data-testid="napster-report-panel"]')) return { ok: true, target };
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return flashSelector('[data-testid="napster-report-open"]')
        ? { ok: true, target }
        : { ok: false, error: 'unavailable' };
    }
    const sectionId = ROOT_SECTION_BY_TARGET[target];
    if (!sectionId) return notAllowed();
    return flashSection(sectionId) ? { ok: true, target } : { ok: false, error: 'unavailable' };
  }

  /**
   * Rellena el formulario de crear evento sin enviarlo (NAP-F4w, creador).
   * Reutiliza el pending de un solo uso de `guide/showOnScreen`: si el
   * formulario ya está montado lo aplica por evento; si no, viaja a /create y
   * el formulario lo consume al montar. La persona revisa y publica.
   * NAP-U8: cada paso manda solo su campo; la propuesta trae solo lo válido y
   * el formulario lo fusiona sin borrar lo ya lleno. Un cupo, cuota o
   * visibilidad inválidos se ignoran sin romper el resto.
   * NAP-U12: con la entrevista montada (de /create o en línea en la
   * portada) no navega; el borrador le llega por evento en la misma página.
   */
  async function fillEventDraft(
    args: Record<string, unknown>,
    supplied = Object.keys(args).length,
  ): Promise<AvatarToolOutput> {
    // S18: si todo lo que llegó se descartó y no queda ningún campo usable,
    // la tool responde invalid_args (nunca not_allowed por argumentos).
    if (Object.keys(args).length === 0 && supplied > 0) {
      return { ok: false, error: 'invalid_args' };
    }
    const suggested: DraftEventProposal['suggested'] = [];
    const template =
      args.template === 'comida' || args.template === 'casa' || args.template === 'viaje' || args.template === 'evento'
        ? args.template
        : 'evento';
    if (args.template !== undefined) suggested.push('template');
    let title: string | undefined;
    if (typeof args.title === 'string') {
      const clean = args.title.trim().slice(0, 120);
      if (clean.length > 0) {
        title = clean;
        suggested.push('title');
      }
    }
    let date: string | undefined;
    let startTime: string | undefined;
    if (typeof args.startsAt === 'string') {
      const day = args.startsAt.slice(0, 10);
      const hour = args.startsAt.slice(11, 16);
      if (isRealDate(day) && isRealTime(hour)) {
        date = day;
        startTime = hour;
        suggested.push('date', 'startTime');
      }
    }
    const place = typeof args.place === 'string' && args.place.trim().length > 0
      ? args.place.trim().slice(0, 160)
      : undefined;
    if (place) suggested.push('location');
    const description =
      typeof args.description === 'string' && args.description.trim().length > 0
        ? args.description.trim().slice(0, 500)
        : undefined;
    const headcount =
      typeof args.headcount === 'number' &&
      Number.isInteger(args.headcount) &&
      args.headcount >= 1 &&
      args.headcount <= 500
        ? args.headcount
        : undefined;
    if (headcount !== undefined) suggested.push('headcount');
    const perPersonCents =
      typeof args.perPersonCents === 'number' &&
      Number.isSafeInteger(args.perPersonCents) &&
      args.perPersonCents >= 1
        ? args.perPersonCents
        : undefined;
    // El formulario marca la cuota con 'budgetCents' (puerta histórica).
    if (perPersonCents !== undefined) suggested.push('budgetCents');
    const visibility = args.visibility === 'public' || args.visibility === 'private' ? args.visibility : undefined;
    if (visibility !== undefined) suggested.push('visibility');
    // NAP-13: texto plano ≤500; un valor inválido se ignora sin romper el resto.
    const paymentMethods =
      typeof args.paymentMethods === 'string' && args.paymentMethods.trim().length > 0
        ? args.paymentMethods.trim().slice(0, 500)
        : undefined;
    if (paymentMethods !== undefined) suggested.push('paymentMethods');
    const guestList =
      args.guestList === 'private' || args.guestList === 'participants' ? args.guestList : undefined;
    if (guestList !== undefined) suggested.push('guestList');
    const proposal: DraftEventProposal & { description?: string } = {
      template,
      ...(title !== undefined ? { title } : {}),
      ...(date !== undefined ? { date } : {}),
      ...(startTime !== undefined ? { startTime } : {}),
      ...(place ? { location: place } : {}),
      ...(description ? { description } : {}),
      ...(headcount !== undefined ? { headcount } : {}),
      ...(perPersonCents !== undefined ? { perPersonCents } : {}),
      ...(visibility !== undefined ? { visibility } : {}),
      ...(paymentMethods !== undefined ? { paymentMethods } : {}),
      ...(guestList !== undefined ? { guestList } : {}),
      includes: [],
      suggested,
      source: 'rules',
      // NAP-U3: el paso viaja validado; la entrevista lo activa y resalta.
      ...(typeof args.step === 'string' ? { step: args.step as AvatarDraftStep } : {}),
    };
    setGuideDraftProposal(proposal);
    const mounted = deps.isInlineCreateMounted ?? defaultIsInlineCreateMounted;
    if (mounted()) return { ok: true };
    const navigateTo = deps.navigateTo ?? defaultNavigateTo;
    try {
      navigateTo('/create');
    } catch {
      return { ok: false, error: 'unavailable' };
    }
    return { ok: true };
  }

  /**
   * Deja el recordatorio en el campo general de la vista del organizador
   * (NAP-F4w, creador). El organizador lo copia o lo abre en WhatsApp; la tool
   * jamás envía nada. Sin la sección en la página no aplica y no deja pending.
   */
  async function draftReminder(args: Record<string, unknown>): Promise<AvatarToolOutput> {
    const section =
      typeof document === 'undefined' ? null : document.querySelector('.reminder-drafts');
    if (!(section instanceof HTMLElement)) {
      consumeAvatarReminderDraft();
      return { ok: false, error: 'unavailable' };
    }
    setAvatarReminderDraft(args.text as string);
    flashSelector('.reminder-drafts');
    return { ok: true };
  }

  /** Lleva a los detalles logísticos de la invitación abierta (NAP-F4w). */
  async function showEventDetails(): Promise<AvatarToolOutput> {
    return flashSelector('.invite-facts') ? { ok: true } : { ok: false, error: 'unavailable' };
  }

  /**
   * Lleva y resalta la sección «Tu avatar con tu foto» del panel (NAP-F6w,
   * creador). Si no está montada, cae a la configuración del sitio (NAP-F4w).
   */
  async function openAvatarSettings(): Promise<AvatarToolOutput> {
    if (flashSection('event-avatar-section')) return { ok: true };
    let isSiteHost: boolean;
    try {
      isSiteHost = readAppHostContext().isSiteHost;
    } catch {
      isSiteHost = false;
    }
    if (!isSiteHost) return { ok: false, error: 'unavailable' };
    const navigateTo = deps.navigateTo ?? defaultNavigateTo;
    try {
      navigateTo('/settings');
    } catch {
      return { ok: false, error: 'unavailable' };
    }
    return { ok: true };
  }

  /**
   * Enruta una llamada implícita y devuelve la salida para `send_function_output`.
   * Acepta `arguments` como objeto o como JSON en texto; todo lo demás se rechaza.
   */
  /**
   * Resalta las avatares de una etiqueta para que la persona elija (NAP-U5,
   * creador). La entrevista escucha el aviso y muestra las sugeridas; la
   * tool jamás elige por ella.
   */
  async function suggestAvatars(args: Record<string, unknown>): Promise<AvatarToolOutput> {
    setAvatarSuggestion(args.tag as AvatarTag);
    return { ok: true };
  }

  async function route(call: AvatarFunctionCall): Promise<AvatarToolOutput> {
    // NAP-U11: cada intento se informa al diagnóstico con su duración; los
    // argumentos nunca salen de aquí.
    const startedAt = Date.now();
    const output = await run(call);
    const report = deps.reportTool;
    if (report) {
      try {
        const name = typeof call.name === 'string' && call.name.length > 0 ? call.name : 'unknown';
        const code =
          output.ok === false ? (typeof output.error === 'string' ? output.error : 'failed') : 'ok';
        report(name, code, Math.max(0, Date.now() - startedAt));
      } catch {
        // Informar nunca rompe la tool.
      }
    }
    return output;
  }

  /** NAP-U21 (IL4DC3): espera el panel de creación hasta 3 s. */
  async function waitInlineCreateMounted(): Promise<boolean> {
    const deadline = Date.now() + INLINE_CREATE_WAIT_MS;
    for (;;) {
      try {
        if (inlineCreateOpen()) return true;
      } catch {
        // Sigue esperando; el cierre decide.
      }
      if (Date.now() >= deadline) return false;
      await new Promise((resolve) => setTimeout(resolve, INLINE_CREATE_POLL_MS));
    }
  }

  async function run(call: AvatarFunctionCall): Promise<AvatarToolOutput> {
    const name = typeof call.name === 'string' ? call.name : '';
    let rawArgs: unknown = call.arguments;
    if (typeof rawArgs === 'string') {
      try {
        rawArgs = JSON.parse(rawArgs) as unknown;
      } catch {
        return notAllowed();
      }
    }
    // NAP-U21: validar antes del permiso no cambia nada: ambos rechazos son
    // {ok:false, error:'not_allowed'}; así el rescate no abre con args malos.
    const validated = validateToolArgs(name, rawArgs);
    if (!validated.ok) return notAllowed();
    // NAP-U18: el modo de creación en línea se calcula en cada llamada; al
    // desmontarse la entrevista, las tools vuelven a quedar en not_allowed.
    // NAP-U21 (IL4DC3): el público en la portada sin entrevista abierta ya no
    // pierde el borrador: fill_event_draft y suggest_avatars abren la
    // creación en línea y esperan el panel unos segundos. Fuera de la
    // portada (invitado, panel) sigue not_allowed.
    if (!allowedTools().includes(name)) {
      if (visitor !== 'public' || (name !== 'fill_event_draft' && name !== 'suggest_avatars')) {
        return notAllowed();
      }
      const open = deps.openInlineCreate ?? defaultOpenInlineCreate;
      let opened: boolean;
      try {
        opened = open();
      } catch {
        opened = false;
      }
      // Fuera de la portada sigue not_allowed; abierta sin panel a tiempo, unavailable.
      if (!opened) return notAllowed();
      if (!(await waitInlineCreateMounted())) return { ok: false, error: 'unavailable' };
    }
    // S18: estado de diagnóstico cuando hubo claves o campos descartados,
    // con el nombre de la tool y sin ningún valor de los argumentos.
    if (validated.ignored) {
      try {
        deps.reportStatus?.('tool.args_ignored', name);
      } catch {
        // Informar nunca rompe la tool.
      }
    }
    try {
      const work =
        name === 'list_open_events'
          ? listOpenEvents()
          : name === 'open_event'
            ? openEvent(validated.args)
            : name === 'start_new_space'
              ? startNewSpace(validated.args)
              : name === 'fill_event_draft'
                ? fillEventDraft(
                    validated.args,
                    validated.supplied ?? Object.keys(validated.args).length,
                  )
                : name === 'draft_reminder'
                  ? draftReminder(validated.args)
                  : name === 'show_event_details'
                    ? showEventDetails()
                    : name === 'open_avatar_settings'
                      ? openAvatarSettings()
                      : name === 'suggest_avatars'
                        ? suggestAvatars(validated.args)
                        : showOnScreenTool(validated.args);
      return await withToolTimeout(work, timeoutMs);
    } catch {
      return { ok: false, error: 'failed' };
    }
  }

  return { route, setVisitor };
}

export type AvatarToolRouter = ReturnType<typeof createAvatarToolRouter>;
