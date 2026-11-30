import type { ThemeKey } from './presentation.js';
import type { PaymentProviderId } from './payments.js';
import type { GuestListMode } from './guest-list.js';

export type { ThemeKey, ThemeDefinition, TemplateInviteCopy, ContrastPair, MealKind } from './presentation.js';
export {
  TEMPLATE_THEMES,
  TEMPLATE_INVITE_COPY,
  TEMPLATE_INVITE_COPY_EN,
  templateInviteCopy,
  TEMPLATE_LABELS_EN,
  templateLabel,
  MEAL_LABELS,
  mealLabel,
  THEMES,
  THEME_LABELS_EN,
  THEME_PHRASES_EN,
  themeLabel,
  themePhrase,
  ORGANIZER_NAME_MAX,
  themesForTemplate,
  defaultThemeFor,
  themeBelongs,
  resolveTheme,
  normalizeOrganizerName,
  suggestTheme,
  relativeLuminance,
  contrastRatio,
  themeContrastPairs,
} from './presentation.js';
export * from './i18n.js';
export * from './payments.js';
export * from './server-errors.js';
export * from './avatar-session.js';
export * from './guest-list.js';
export * from './avatar-tools.js';
export * from './avatar-tags.js';
export {
  SITE_SLUG_PATTERN,
  RESERVED_SITE_SLUGS,
  NON_CREATABLE_SITE_SLUGS,
  MUESTRA_SITE_SLUG,
  normalizeSiteSlugInput,
  validateSiteSlug,
  type SiteSlugValidation,
} from './site-slug.js';

export type TemplateKind = 'comida' | 'casa' | 'viaje' | 'evento';export type RsvpStatus = 'yes' | 'no' | 'maybe';
export interface AgendaItem { time: string; title: string; speaker?: string }
export interface EventInput {
  title: string; template: TemplateKind; meal: 'desayuno' | 'almuerzo' | 'cena';
  description: string; startsAt: string; endsAt: string; location: string; includes: string[];
  priceCents: number; capacity: number; goalCents: number | null; minimumCents: number | null;
  agenda: AgendaItem[];
  /** Public display name. Optional. Omitted on update keeps the stored name. */
  organizerName?: string | null;
  /** Palette key for this template. Omitted uses the template default. */
  theme?: ThemeKey;
  /** Write-only. The server stores a hash and never returns the code. */
  accessCode?: string | null;
  /** NAP-S8: visibilidad al crear; ausente equivale a 'private'. Un evento public no admite código. */
  visibility?: 'private' | 'public';
  /** NAP-S3: avatar del catálogo elegida para recibir a los invitados. */
  avatarId?: string | null;
  /** NAP-13: medios de pago en texto plano; null si el organizador no los escribió. */
  paymentMethods?: string | null;
  /** NAP-13: lista reservada (por defecto al crear) o participativa. */
  guestList?: GuestListMode;
  /** NAP-S2: etiqueta pedida para la dirección propia; el servidor aplica sufijo si está tomada. */
  preferredSubdomain?: string;
  /**
   * Omitted on update keeps the stored deadline, including a legacy NULL.
   * Omitted on create with a minimum defaults to startsAt. Explicit null on
   * create with a minimum also defaults to startsAt. No minimum means no deadline.
   */
  fundingDeadlineAt?: string | null;
}
/** legacy: pre-funding row, exempt from automatic refunds. inactive: no automatic funding. */
export type FundingStatus = 'legacy' | 'inactive' | 'open' | 'funded' | 'failed';
/**
 * Refund progress for one event. pending and needsReview are not money returned.
 * outstanding is captured minus verified refunds, gross, before processor fees.
 */
export interface RefundSummary {
  refundedCents: number;
  pendingCents: number;
  needsReviewCents: number;
  outstandingCents: number;
}
export interface FiestaEvent {
  id: string; slug: string; title: string; template: TemplateKind; meal: 'desayuno' | 'almuerzo' | 'cena';
  description: string; startsAt: string; endsAt?: string; location: string; includes: string[];
  agenda: AgendaItem[]; priceCents: number; capacity: number | null; goalCents: number | null;
  minimumCents: number | null; confirmed: boolean; collectedCents: number; confirmedPeople: number;
  minimumReached: boolean; createdAt: string; closed?: boolean; accessRestricted?: boolean;
  /** ISO-8601, or null when automatic funding is not armed. */
  fundingDeadlineAt?: string | null;
  fundingStatus?: FundingStatus;
  /**
   * People in parties whose verified net covers the full current fixed quota
   * (current price times holder and companions). A positive remainder below that
   * quota counts as nobody in the party: seats are not guessed. Not RSVP.
   */
  paidPeople?: number;
  refundSummary?: RefundSummary;
  /** Net verified cents used at the irreversible decision. Null until then. */
  fundingBasisCents?: number | null;
  /** Public name of who organizes. Null on rows saved before this field existed. */
  organizerName?: string | null;
  /** Resolved theme key. Legacy rows are presented with the template default. */
  theme?: ThemeKey;
  /** True for judge-demo events (events.is_demo). Absent means false. */
  isDemo?: boolean;
  /** Procesador del sitio dueño del evento; el invitado no confía solo en el Host (SP8-D-2). */
  paymentProvider?: PaymentProviderId;
  /** NAP-S2: etiqueta de la dirección propia; null en eventos históricos. */
  subdomain?: string | null;
  /** NAP-S2: URL pública construida por el servidor, nunca desde el Host del cliente. */
  publicUrl?: string | null;
  /** NAP-S3: avatar del catálogo que recibe a los invitados; null usa la default. */
  avatarId?: string | null;
  /** NAP-S8: visibilidad pública o privada de la reunión. */
  visibility?: 'private' | 'public';
  /** NAP-13: medios de pago en texto plano; null si no se escribieron. El servidor siempre los envía. */
  paymentMethods?: string | null;
  /** NAP-13: lista reservada o participativa. El servidor siempre la envía. */
  guestList?: GuestListMode;
}
export interface Guest {
  id: string;
  name: string;
  status: RsvpStatus;
  companions: number;
  paidCents: number;
  dueCents: number;
  /** Set only when this session is blocked. Omitted means the caller did not receive a moderation flag. */
  blockedAt?: string | null;
  /** Set only when the guest was logically removed. The row, orders and ledger stay. */
  removedAt?: string | null;
  /** True when a create, capture or refund lease is still unverified, so the seat was kept. */
  paymentPending?: boolean;
  /** NAP-13: primera vez que el invitado avisó que pagó. No es un pago verificado. */
  paidDeclaredAt?: string | null;
  /** NAP-13: el organizador confirmó que recibió el pago. */
  paidConfirmedAt?: string | null;
}
/** Ecuador domestic standard checkout estimate. Not a settled PayPal fee and not a guest surcharge. */
export const PAYPAL_EC_DOMESTIC_RATE_BPS = 540;
export const PAYPAL_EC_DOMESTIC_FIXED_CENTS = 30;
export const FEE_ESTIMATE_PROVENANCE = 'paypal-ec-business-fees-2026-09-28-domestic-standard';
export interface FeeEstimate {
  estimate: true;
  feeCents: number;
  netCents: number;
  rateBps: typeof PAYPAL_EC_DOMESTIC_RATE_BPS;
  fixedCents: typeof PAYPAL_EC_DOMESTIC_FIXED_CENTS;
  currency: 'USD';
  absorber: 'organizer';
  provenance: typeof FEE_ESTIMATE_PROVENANCE;
}
/**
 * Organizer-absorbed estimate for a guest amount that is already due.
 * Variable part rounds half up in integer cents. Zero due estimates zero.
 * The fixed component still applies to a positive amount, so a tiny charge
 * can estimate a negative net. Throws when the rate product plus the half-up
 * offset of 5000 would leave safe integers.
 */
export function estimateOrganizerFee(amountCents: number): FeeEstimate {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) throw new Error('Centavos invalidos');
  const empty: FeeEstimate = {
    estimate: true,
    feeCents: 0,
    netCents: 0,
    rateBps: PAYPAL_EC_DOMESTIC_RATE_BPS,
    fixedCents: PAYPAL_EC_DOMESTIC_FIXED_CENTS,
    currency: 'USD',
    absorber: 'organizer',
    provenance: FEE_ESTIMATE_PROVENANCE,
  };
  if (amountCents === 0) return empty;
  const roundingOffset = 5_000;
  if (amountCents > Math.floor((Number.MAX_SAFE_INTEGER - roundingOffset) / PAYPAL_EC_DOMESTIC_RATE_BPS)) {
    throw new Error('Importe fuera de rango para estimar la comision');
  }
  const variable = Math.floor((amountCents * PAYPAL_EC_DOMESTIC_RATE_BPS + roundingOffset) / 10_000);
  const feeCents = variable + PAYPAL_EC_DOMESTIC_FIXED_CENTS;
  const netCents = amountCents - feeCents;
  if (!Number.isSafeInteger(feeCents) || !Number.isSafeInteger(netCents)) {
    throw new Error('Comision fuera de rango');
  }
  return { ...empty, feeCents, netCents };
}
export interface Quote { id: string; guestId: string; people: number; unitCents: number; totalCents: number; paidCents: number; amountCents: number; summary: string; expiresAt: string; feeEstimate?: FeeEstimate }
export interface OrderResult { orderId: string; status: string; approveUrl?: string }
export interface Capabilities {
  paypal: boolean;
  paypalClientId: string | null;
  sandbox: true;
  /** Procesador del sitio según `Host` o tenant; la web oculta PayPal cuando es `none`. */
  paymentProvider?: PaymentProviderId;
  /** Napster habilitado y con los agentes es/en configurados. */
  avatar: boolean;
  /** True only when the server has SMTP configured. Never implies a message was accepted or delivered. */
  email: boolean;
}
/** NAP-S2: la SPA decide con `GET /api/host-info` qué mostrar; nunca recibe ids internos. */
export type HostInfo =
  | { kind: 'root' }
  | { kind: 'legacy' }
  | { kind: 'site'; slug: string }
  | { kind: 'event'; slug: string; subdomain: string }
  | { kind: 'free'; label: string }
  | { kind: 'reserved'; label: string };
export type RecoveryContactState = 'none' | 'pending' | 'verified';
export interface RecoveryContactStatus { state: RecoveryContactState; masked: string | null }
export interface RecoveryStatus { email: boolean; contact: RecoveryContactStatus }
/** `accepted` means the outbound SMTP server accepted the message, not that it reached an inbox. `unchanged` means the verified mailbox was already this one. */
export interface RecoveryContactUpdate { contact: RecoveryContactStatus; delivery: 'accepted' | 'unchanged' }
/** Same body for every public request. This is not an SMTP acceptance and not inbox delivery. */
export interface RecoveryRequestResult { status: 'accepted' }
export interface RecoveryConsumeVerified { purpose: 'verify'; slug: string; verified: true }
export interface RecoveryConsumeRecovered { purpose: 'recover'; slug: string; adminKey: string }
export type RecoveryConsumeResult = RecoveryConsumeVerified | RecoveryConsumeRecovered;
/** adminKey is returned once, on create. Later reads omit it. */
export interface CreatedEvent { event: FiestaEvent; adminKey: string | null }
/** Visible chat text. Ids are the server row ids, never a client clock. */
export interface ChatTranscriptMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
}
export interface ChatTranscript {
  messages: ChatTranscriptMessage[];
  /** Older page cursor. Absent when this page reaches the start of the transcript. */
  nextBefore?: string;
}
export interface ModerationGuest {
  id: string;
  name: string;
  status: RsvpStatus;
  companions: number;
  paidCents: number;
  dueCents: number;
  blockedAt: string | null;
  removedAt: string | null;
  paymentPending: boolean;
}
export interface ModerationActionResult {
  outcome: 'blocked' | 'unblocked' | 'removed';
  guest: ModerationGuest;
  message: string;
}
/** Opaque conversation id. Not a session cookie and not a browser id. */
export interface ModerationConversation {
  id: string;
  guestId: string | null;
  guestName: string | null;
}
export interface ModerationMessage extends ChatTranscriptMessage {
  conversationId: string;
}
export interface ModerationMessagePage {
  messages: ModerationMessage[];
  nextBefore?: string;
}
export interface PaymentActivityItem {
  id: string;
  kind: 'capture' | 'refund';
  guestName: string;
  amountCents: number;
  captureId: string;
  createdAt: string;
}
export interface PayPalNotificationItem {
  type: 'CHECKOUT.ORDER.COMPLETED' | 'PAYMENT.CAPTURE.COMPLETED' | 'PAYMENT.CAPTURE.REFUNDED';
  receivedAt: string;
}
export interface PaymentListItem { orderId: string; guestName: string; amountCents: number; status: string; createdAt: string }
/**
 * Organizer-only grid totals, summed on the server in integer cents from the same rows as `guests`.
 * `people` counts confirmed attendees (1 + companions per "yes" guest). The web never re-adds amounts.
 */
export interface GuestTotals { people: number; paidCents: number; dueCents: number }
/**
 * NAP-U18b: montos de pagos directos del panel, en centavos enteros.
 * `confirmedCents` son pagos confirmados; `declaredCents`, avisos sin confirmar;
 * `expectedCents`, todos los invitados con status 'yes'.
 */
export interface DirectPaymentTotals {
  confirmedCents: number;
  declaredCents: number;
  expectedCents: number;
  confirmedCount: number;
  declaredCount: number;
  expectedPeople: number;
}
export interface Dashboard { event: FiestaEvent; guests: Guest[]; guestTotals?: GuestTotals; directPaymentTotals?: DirectPaymentTotals; payments?: PaymentListItem[]; paymentActivity?: PaymentActivityItem[]; paypalNotifications?: PayPalNotificationItem[]; audit: { action: string; createdAt: string }[] }
export const TEMPLATE_LABELS: Record<TemplateKind,string> = {comida:'Comida',casa:'Fiesta en casa',viaje:'Viaje conjunto',evento:'Evento'};
export function usd(cents: number): string { return new Intl.NumberFormat('es-EC',{style:'currency',currency:'USD'}).format(cents/100); }
export function fixedQuote(priceCents: number, people: number, paidCents=0) {
  if(!Number.isSafeInteger(priceCents)||priceCents<1||!Number.isSafeInteger(people)||people<1||people>100||!Number.isSafeInteger(paidCents)||paidCents<0) throw new Error('Invalid quote');
  const totalCents=priceCents*people;
  if(!Number.isSafeInteger(totalCents)) throw new Error('Invalid total');
  return {totalCents,amountCents:Math.max(0,totalCents-paidCents)};
}
export * from './ui-guide.js';
