/**
 * On-screen guide contract (Jorge, 10 Nov 2026): the agent may open a FiestaPay page and highlight
 * one element so the person sees it and presses it themselves. It never presses anything, never
 * pays, creates, confirms or changes data. The model only chooses ids from these closed lists;
 * paths and selectors live here, never in model output.
 */
import { UI_LABELS, type Locale } from './i18n.js';

/** Public pages the agent may open. */
export const UI_PAGES = ['landing', 'demo', 'create', 'recover', 'tutorial'] as const;
export type UiPage = (typeof UI_PAGES)[number];

export const UI_PAGE_PATHS: Record<UiPage, string> = {
  landing: '/',
  demo: '/demo',
  create: '/create',
  recover: '/recover',
  tutorial: '/tutorial',
};

type UiLabelKey = keyof (typeof UI_LABELS)['es'];

export interface UiTargetSpec {
  /** Page where the element is rendered; 'invite' means the current invitation only. */
  page: UiPage | 'any' | 'invite';
  /** Visible text of the element, from UI_LABELS (same words the guide quotes). */
  label: UiLabelKey;
  /** Navigation entries: choosing this target opens that page instead of highlighting. */
  opens?: UiPage;
}

/** Elements the agent may show. The web marks each one with `data-guide="<id>"`. */
export const UI_TARGETS = {
  judgesDemo: { page: 'any', label: 'judgesDemo', opens: 'demo' },
  createInvitation: { page: 'landing', label: 'createInvitation', opens: 'create' },
  newInvitation: { page: 'any', label: 'newInvitation', opens: 'create' },
  myInvitations: { page: 'any', label: 'myInvitations' },
  languageSelector: { page: 'any', label: 'languageSelector' },
  previewPanel: { page: 'demo', label: 'previewPanel' },
  paymentDemo: { page: 'demo', label: 'paymentDemo' },
  paypalAiPanel: { page: 'demo', label: 'paypalAiPanel' },
  privateDemo: { page: 'demo', label: 'privateDemo' },
  myDemos: { page: 'demo', label: 'myDemos' },
  resetDemos: { page: 'demo', label: 'resetDemos' },
  describeInvitation: { page: 'create', label: 'describeInvitation' },
  guidedTour: { page: 'demo', label: 'guidedTour' },
  productTutorial: { page: 'any', label: 'productTutorial', opens: 'tutorial' },
  tutorialDemo: { page: 'tutorial', label: 'tutorialDemo' },
  tutorialCreate: { page: 'tutorial', label: 'tutorialCreate' },
  tutorialShare: { page: 'tutorial', label: 'tutorialShare' },
  tutorialGuest: { page: 'tutorial', label: 'tutorialGuest' },
  tutorialOrganizer: { page: 'tutorial', label: 'tutorialOrganizer' },
  tutorialAccess: { page: 'tutorial', label: 'tutorialAccess' },
  aiBuildParty: { page: 'demo', label: 'aiBuildParty' },
  fillWithAi: { page: 'create', label: 'fillWithAi' },
  quoteReview: { page: 'invite', label: 'quoteReview' },
  generatePayment: { page: 'invite', label: 'generatePayment' },
  openPayPal: { page: 'invite', label: 'openPayPal' },
  /** NAP-13: tarjeta y controles de pago directo en la invitación nueva. */
  'payment-methods': { page: 'invite', label: 'paymentMethods' },
  'paid-button': { page: 'invite', label: 'paidButton' },
  'guest-list': { page: 'invite', label: 'guestList' },
} as const satisfies Record<string, UiTargetSpec>;

export type UiTarget = keyof typeof UI_TARGETS;
export const UI_TARGET_IDS = Object.keys(UI_TARGETS) as UiTarget[];

export const INVITE_UI_TARGETS = [
  'quoteReview',
  'generatePayment',
  'openPayPal',
  /** NAP-13: destinos de la invitación nueva con pago directo. */
  'payment-methods',
  'paid-button',
  'guest-list',
] as const satisfies readonly UiTarget[];

/** Guided tour of the judges demo, in order. */
export const DEMO_TOUR: readonly UiTarget[] = ['aiBuildParty', 'previewPanel', 'paymentDemo', 'paypalAiPanel'];

export const PRODUCT_TOUR = [
  'tutorialDemo',
  'tutorialCreate',
  'tutorialShare',
  'tutorialGuest',
  'tutorialOrganizer',
  'tutorialAccess',
] as const satisfies readonly UiTarget[];

export type ProductTutorialTopic = (typeof PRODUCT_TOUR)[number];

export const PRODUCT_TUTORIAL_HINTS: Record<Locale, Record<ProductTutorialTopic, string>> = {
  es: {
    tutorialDemo: 'Prueba la IA, el panel de ejemplo y PayPal Sandbox con datos ficticios.',
    tutorialCreate: 'Describe tu plan, revisa el borrador y el diseño, y publica cuando esté listo.',
    tutorialShare: 'Comparte el QR de invitados. Guarda aparte el QR privado de organización.',
    tutorialGuest: 'Primero confirma la asistencia. Revisa la cuota y aprueba el pago en PayPal Sandbox.',
    tutorialOrganizer: 'Abre Mis invitaciones para gestionar invitados, cobros y borradores de recordatorios.',
    tutorialAccess: 'Usa el enlace privado guardado o solicita otro con tu correo de recuperación verificado.',
  },
  en: {
    tutorialDemo: 'Try AI, the sample dashboard, and PayPal Sandbox with fictional data.',
    tutorialCreate: 'Describe your plan, review the draft and design, and publish when it is ready.',
    tutorialShare: 'Share the guest QR code. Keep the private organizer QR code somewhere safe.',
    tutorialGuest: 'RSVP first. Review the share and approve the payment in PayPal Sandbox.',
    tutorialOrganizer: 'Open My invitations to manage guests, payments, and reminder drafts.',
    tutorialAccess: 'Use your saved private link or request a new one with your verified recovery email.',
  },
};

/** Label text → target, for clickable labels inside text answers. Exact match after trimming. */
export function targetForLabel(locale: Locale, text: string): UiTarget | null {
  const wanted = text.trim();
  for (const id of UI_TARGET_IDS) {
    if (UI_LABELS[locale][UI_TARGETS[id].label] === wanted) return id;
  }
  return null;
}

export const SHOW_ON_SCREEN_TOOL = 'show_on_screen';

/** Arguments the browser accepts; anything else is rejected without acting. */
export interface ShowOnScreenArgs {
  page?: UiPage;
  target?: UiTarget;
  /** Short hint next to the highlight, ≤ 60 characters, in the person's language. */
  caption?: string;
  /**
   * Only with target 'fillWithAi': the party as the person described it (plain text, 3–400
   * characters). The browser writes it into the one-sentence field without running the AI;
   * the person presses "Fill with AI".
   */
  sentence?: string;
}

/** What the browser answers to the model after acting (or refusing). */
export interface ShowOnScreenResult {
  ok: boolean;
  page?: UiPage;
  target?: UiTarget;
  reason?: 'invalid_args' | 'unavailable_here' | 'disabled';
}

/**
 * NAP-F2: ids de la portada raíz que la avatar puede resaltar (SP-10).
 * No incluye controles de PayPal ni la demo; esos siguen en UI_TARGETS.
 */
export const ROOT_UI_TARGETS = [
  'tutorial',
  'crear-espacio',
  'crear-reunion',
  'eventos-publicos',
  'donaciones',
  'registro',
  'sesion',
] as const;

/**
 * NAP-U8: ids de /create que la avatar puede resaltar. La tarjeta de correo
 * de recuperación se marca con `data-guide="recovery-email"`; la web hace
 * scroll y la resalta, y nunca escribe el correo.
 */
export const CREATE_UI_TARGETS = ['recovery-email'] as const;
export type CreateUiTarget = (typeof CREATE_UI_TARGETS)[number];

/**
 * NAP-U11: ids de la guía válidos en todas las páginas con guía (portada,
 * /create, invitación y panel). `report-problem` abre y resalta el control
 * de reporte del panel de la guía; nunca envía (el envío es un clic).
 */
export const GUIDE_UI_TARGETS = ['report-problem'] as const;
export type GuideUiTarget = (typeof GUIDE_UI_TARGETS)[number];
