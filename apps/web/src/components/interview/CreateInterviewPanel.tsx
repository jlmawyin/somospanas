/**
 * Panel de entrevista de creación (NAP-U3, NAP-U12): la persona arma su
 * reunión conversando con la guía. El formulario se llena por pasos
 * (tipo, fecha, hora, lugar, cuántos van, cuota, visibilidad, revisar) y
 * solo la persona publica con el botón dorado; al publicar, el panel final
 * muestra la invitación, la dirección propia, los dos QR, el correo opcional
 * y cómo compartirla. `fill_event_draft` con step llena los campos y la
 * entrevista avanza sola; la persona corrige a mano cuando quiere.
 * NAP-U12: componente reutilizable sin avatar ni selector. /create lo usa en
 * maqueta `page` (con la avatar al lado y «Elige quién te acompaña») y la
 * portada en maqueta `inline` (junto a la guía por defecto, sin selector).
 */
import React, { useEffect, useRef, useState } from 'react';
import { PAYMENT_METHODS_MAX, type AvatarDraftStep, type GuestListMode, type TemplateKind, type ThemeKey } from '@fiestapay/shared';
import { api, type CreateEventInput, type EventVisibility } from '../../api/client';
import { rememberAdminKey } from '../../api/admin-key';
import { preferredSubdomainFromLocation } from '../../api/host-info';
import type { FiestaEvent } from '../../types';
import { useI18n, useMessages } from '../../i18n/I18nContext';
import { interviewCatalog } from '../../i18n/messages/interview';
import { createEventCatalog } from '../../i18n/messages/organizerCreate';
import {
  GUIDE_DRAFT_EVENT,
  consumeGuideDraftProposal,
  type GuideDraftDetail,
} from '../../guide/showOnScreen';
import { isDraftEventProposal, type DraftEventProposal } from '../../lib/draft-proposal';
import {
  buildEventInput,
  mealForHour,
  pad,
  plusHours,
  type EventFormFields,
} from '../events/event-form-model';
import {
  buildInviteShareText,
  defaultThemeFor,
  formatEventRange,
} from '../../lib/event-presentation';
import { TemplateIcon } from '../events/template-icons';
import { SignatureInvitationCard } from '../invite/SignatureInvitationCard';
import { RecoveryEmailCard } from '../dashboard/RecoveryEmailCard';
import { EventQrCards } from '../share/EventQrCards';
import { ShareButtons } from '../share/ShareButtons';
import { HostAvatar } from '../avatar/HostAvatar';
import { EventAvatarSection } from '../avatar/EventAvatarSection';
import '../../styles/create-interview.css';

export interface CreateInterviewPanelProps {
  onDone: (slug: string) => void;
  onCancel: () => void;
  onShowToast: (type: 'success' | 'error' | 'info' | 'warning', message: string, title?: string) => void;
  recoveryAvailable?: boolean;
  /**
   * NAP-U12: maqueta `page` (la de /create: cabezal, selector, rejilla con
   * la avatar) o `inline` (solo cabezal y formulario/final, para la portada).
   */
  layout: 'page' | 'inline';
  /** NAP-U12: avatar de la guía para el payload (la elegida o la default). */
  avatarId?: string | null;
  /** NAP-U12: la vista celebra la publicación con la sesión (`published`). */
  notifyPublished?: () => void;
  /**
   * NAP-U12: la vista lee el resumen del borrador para la nueva guía al
   * reiniciar (NAP-U5); el panel lo asigna en cada render.
   */
  draftSummaryRef?: React.MutableRefObject<(() => string | null) | null>;
  /** NAP-U12: columna de la avatar, solo en maqueta `page`. */
  avatar?: React.ReactNode;
  /** NAP-U12: selector «Elige quién te acompaña», solo en `page`. */
  picker?: React.ReactNode;
}

type InterviewStep = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const STEP_ORDER: InterviewStep[] = [1, 2, 3, 4, 5, 6, 7];

/** Paso que activa cada `step` de `fill_event_draft` (contrato NAP-S1; NAP-U9: `visibility` vive en la revisión; NAP-13: `paymentMethods` y `guestList` también). */
const STEP_BY_DRAFT: Record<AvatarDraftStep, InterviewStep> = {
  template: 1,
  date: 2,
  startTime: 3,
  location: 4,
  headcount: 5,
  perPersonCents: 6,
  paymentMethods: 7,
  visibility: 7,
  guestList: 7,
};

/** NAP-U12: paso al que aporta cada clave `suggested` del borrador. */
const STEP_BY_SUGGESTED: Record<string, InterviewStep> = {
  title: 1,
  date: 2,
  startTime: 3,
  location: 4,
  headcount: 5,
  budgetCents: 6,
  paymentMethods: 7,
  visibility: 7,
  guestList: 7,
};

const TEMPLATES: TemplateKind[] = ['comida', 'casa', 'viaje', 'evento'];

const DRAFT_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DRAFT_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const ADDRESS_OK = /^[a-z0-9-]{3,40}$/;

/** Fecha local YYYY-MM-DD dentro de `days` días; nada de años fijos. */
function datePlusDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const isRealDate = (value: string): boolean =>
  DRAFT_DATE.test(value) && !Number.isNaN(new Date(`${value}T12:00`).getTime());

/** Valores que deciden si un paso está pendiente (NAP-U12: autoavance). */
interface StepValues {
  title: string;
  date: string;
  time: string;
  location: string;
  capacity: string;
  priceDollars: string;
}

export const CreateInterviewPanel: React.FC<CreateInterviewPanelProps> = ({
  onDone,
  onCancel,
  onShowToast,
  recoveryAvailable = false,
  layout,
  avatarId = null,
  notifyPublished,
  draftSummaryRef,
  avatar,
  picker,
}) => {
  const { formatMoney } = useI18n();
  const m = useMessages(interviewCatalog);
  const c = useMessages(createEventCatalog);

  const [template, setTemplate] = useState<TemplateKind>('comida');
  const [title, setTitle] = useState('');
  const [organizerName, setOrganizerName] = useState('');
  const [date, setDate] = useState(() => datePlusDays(7));
  const [time, setTime] = useState('18:00');
  const [location, setLocation] = useState('');
  const [capacity, setCapacity] = useState('');
  const [priceDollars, setPriceDollars] = useState('');
  // NAP-U5: pedir una dirección libre desde su subdominio la trae pedida.
  const [address, setAddress] = useState(() => preferredSubdomainFromLocation() ?? '');
  // NAP-U9: privada por defecto; la avatar la llena y la persona la cambia a mano.
  const [visibility, setVisibility] = useState<EventVisibility>('private');
  // NAP-13: medios de pago opcionales (texto plano ≤500) y lista reservada por defecto.
  const [paymentMethods, setPaymentMethods] = useState('');
  const [guestList, setGuestList] = useState<GuestListMode>('private');
  const [activeStep, setActiveStep] = useState<InterviewStep>(1);
  const [stepError, setStepError] = useState<string | null>(null);
  /** NAP-U21: la revisión trae su campo de título cuando llega vacío. */
  const [reviewTitleOpen, setReviewTitleOpen] = useState(false);
  const reviewTitleRef = useRef<HTMLInputElement | null>(null);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [published, setPublished] = useState<{
    event: FiestaEvent;
    adminKey: string | null;
    visibility: EventVisibility;
  } | null>(null);
  /** Campos que la persona tocó: la avatar no los pisa al rellenar. */
  const touchedRef = useRef<Set<string>>(new Set());
  /** Doble clic publica una sola vez; el estado llega tarde al segundo clic. */
  const inFlightRef = useRef(false);
  /** Un resultado tardío tras desmontar no navega ni avisa. */
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const stepLabel = (step: InterviewStep): string => {
    switch (step) {
      case 1:
        return m.stepType;
      case 2:
        return m.stepDate;
      case 3:
        return m.stepTime;
      case 4:
        return m.stepPlace;
      case 5:
        return m.stepHeadcount;
      case 6:
        return m.stepQuota;
      case 7:
        return m.stepReview;
    }
  };

  const templateLabel = (kind: TemplateKind): string => {
    switch (kind) {
      case 'comida':
        return c.templateComida;
      case 'casa':
        return c.templateCasa;
      case 'viaje':
        return c.templateViaje;
      case 'evento':
        return c.templateEvento;
    }
  };

  const touch = (key: string): void => {
    touchedRef.current.add(key);
  };

  /** Valida un paso sobre unos valores dados (el estado o el borrador aplicado). */
  const validateStepValues = (step: InterviewStep, values: StepValues): string | null => {
    switch (step) {
      case 1:
        return values.title.trim() ? null : c.errTitle;
      case 2:
        return isRealDate(values.date) ? null : c.errStartFuture;
      case 3:
        return DRAFT_TIME.test(values.time) ? null : c.errStartFuture;
      case 4:
        return values.location.trim() ? null : c.errLocation;
      case 5: {
        const people = Number.parseInt(values.capacity, 10);
        return Number.isInteger(people) && people >= 1 ? null : c.errCapacity;
      }
      case 6: {
        const price = parseFloat(values.priceDollars);
        return Number.isFinite(price) && price > 0 ? null : c.errPrice;
      }
      case 7:
        return null;
    }
  };

  const currentValues = (): StepValues => ({ title, date, time, location, capacity, priceDollars });

  const validateStep = (step: InterviewStep): string | null => validateStepValues(step, currentValues());

  /** Primer paso pendiente en unos valores; null cuando solo falta revisar. */
  const firstMissing = (values: StepValues): InterviewStep | null => {
    for (const step of STEP_ORDER) {
      if (step === 7) return null;
      if (validateStepValues(step, values) !== null) return step;
    }
    return null;
  };

  /**
   * Aplica un borrador de la avatar sin publicar: solo los campos sugeridos
   * con valor usable que la persona no tocó. La corrección a mano nunca se
   * pierde. NAP-U12: un paso solo activa el paso que la avatar reporta; si
   * llegan varios campos de pasos posteriores, la entrevista avanza sola al
   * primer paso que falte para no pedir «Seguir» sobre pasos ya llenos.
   */
  const applyProposal = (proposal: DraftEventProposal): void => {
    const wants = new Set(proposal.suggested ?? []);
    const touched = touchedRef.current;
    const next: StepValues = currentValues();
    if (wants.has('title') && proposal.title?.trim() && !touched.has('title')) {
      next.title = (proposal.title as string).trim().slice(0, 120);
      setTitle(next.title);
    }
    if (wants.has('date') && proposal.date && isRealDate(proposal.date) && !touched.has('date')) {
      next.date = proposal.date;
      setDate(next.date);
    }
    if (
      wants.has('startTime') &&
      proposal.startTime &&
      DRAFT_TIME.test(proposal.startTime) &&
      !touched.has('time')
    ) {
      next.time = proposal.startTime;
      setTime(next.time);
    }
    if (wants.has('location') && proposal.location?.trim() && !touched.has('location')) {
      next.location = proposal.location.trim().slice(0, 160);
      setLocation(next.location);
    }
    if (
      wants.has('headcount') &&
      Number.isInteger(proposal.headcount) &&
      (proposal.headcount ?? 0) >= 1 &&
      (proposal.headcount ?? 0) <= 500 &&
      !touched.has('capacity')
    ) {
      next.capacity = String(proposal.headcount);
      setCapacity(next.capacity);
    }
    if (
      wants.has('budgetCents') &&
      Number.isSafeInteger(proposal.perPersonCents) &&
      (proposal.perPersonCents ?? 0) > 0 &&
      !touched.has('price')
    ) {
      next.priceDollars = ((proposal.perPersonCents as number) / 100).toFixed(2);
      setPriceDollars(next.priceDollars);
    }
    // NAP-U9: la avatar pregunta privada o pública; si la persona ya eligió a mano, no se pisa.
    if (
      wants.has('visibility') &&
      (proposal.visibility === 'public' || proposal.visibility === 'private') &&
      !touched.has('visibility')
    ) {
      setVisibility(proposal.visibility);
    }
    // NAP-13: medios de pago y lista; lo escrito a mano nunca se pisa.
    if (
      wants.has('paymentMethods') &&
      typeof proposal.paymentMethods === 'string' &&
      proposal.paymentMethods.trim().length > 0 &&
      !touched.has('paymentMethods')
    ) {
      setPaymentMethods(proposal.paymentMethods.trim().slice(0, PAYMENT_METHODS_MAX));
    }
    if (
      wants.has('guestList') &&
      (proposal.guestList === 'private' || proposal.guestList === 'participants') &&
      !touched.has('guestList')
    ) {
      setGuestList(proposal.guestList);
    }
    if (proposal.step && STEP_BY_DRAFT[proposal.step]) {
      const indicated = STEP_BY_DRAFT[proposal.step];
      const arrivedLater = [...wants].some((key) => (STEP_BY_SUGGESTED[key] ?? 0) > indicated);
      const target = arrivedLater ? (firstMissing(next) ?? 7) : indicated;
      setActiveStep(target);
      setStepError(null);
      setDraftNotice(m.draftFilled(stepLabel(target)));
    }
  };

  const applyProposalRef = useRef(applyProposal);
  applyProposalRef.current = applyProposal;
  useEffect(() => {
    const pending = consumeGuideDraftProposal();
    if (isDraftEventProposal(pending)) applyProposalRef.current(pending);
    const onDraft = (event: Event): void => {
      const proposal = (event as CustomEvent<GuideDraftDetail>).detail?.proposal;
      consumeGuideDraftProposal();
      if (isDraftEventProposal(proposal)) applyProposalRef.current(proposal);
    };
    document.addEventListener(GUIDE_DRAFT_EVENT, onDraft);
    return () => document.removeEventListener(GUIDE_DRAFT_EVENT, onDraft);
  }, []);

  // NAP-U21 (ZNXSL8): al llegar a la revisión sin título se abre el campo
  // ahí mismo y, si la persona no escribió ni tocó, se prellena con una
  // sugerencia editable desde el tipo y el lugar. Lo tocado nunca se pisa.
  const reviewArrivalRef = useRef({
    title,
    typeLabel: templateLabel(template),
    location,
    suggest: m.reviewTitleSuggest,
  });
  reviewArrivalRef.current = {
    title,
    typeLabel: templateLabel(template),
    location,
    suggest: m.reviewTitleSuggest,
  };
  useEffect(() => {
    if (activeStep !== 7) return;
    const arrival = reviewArrivalRef.current;
    if (arrival.title.trim()) return;
    setReviewTitleOpen(true);
    if (touchedRef.current.has('title')) return;
    const place = arrival.location.trim();
    if (!place) return;
    setTitle(arrival.suggest(arrival.typeLabel, place).slice(0, 120));
  }, [activeStep]);

  const startsAtLocal = `${date}T${time}`;
  const endsAtLocal = plusHours(startsAtLocal, 3);

  const goNext = (): void => {
    const error = validateStep(activeStep);
    if (error) {
      setStepError(error);
      return;
    }
    setStepError(null);
    setActiveStep((Math.min(activeStep + 1, 7) as InterviewStep));
  };

  const goBack = (): void => {
    setStepError(null);
    setActiveStep((Math.max(activeStep - 1, 1) as InterviewStep));
  };

  const fullFields = (): EventFormFields => ({
    template,
    title,
    description: '',
    organizerName,
    theme: defaultThemeFor(template).key,
    meal: mealForHour(Number.parseInt(time.slice(0, 2), 10) || 18),
    startsAt: startsAtLocal,
    endsAt: endsAtLocal,
    location,
    includes: [],
    priceDollars,
    capacity,
    goalDollars: '',
    minimumDollars: '',
    agenda: [],
    accessCode: '',
    accessTouched: false,
    deadlineLocal: '',
    deadlineTouched: false,
  });

  /**
   * La única vía de publicación: clic explícito de la persona, validación
   * fresca y aviso «published» a la sesión para que la avatar celebre. La
   * avatar nunca publica.
   */
  const handlePublish = async (): Promise<void> => {
    if (busy || inFlightRef.current) return;
    const cleanAddress = address.trim().toLowerCase();
    if (cleanAddress && !ADDRESS_OK.test(cleanAddress)) {
      setStepError(m.addressInvalid);
      return;
    }
    // NAP-U21: publicar sin título enfoca el campo de la revisión con el
    // error junto a él, en vez de dejar el aviso solo abajo.
    if (!title.trim()) {
      setReviewTitleOpen(true);
      setStepError(c.errTitle);
      reviewTitleRef.current?.focus();
      return;
    }
    const built = buildEventInput(fullFields(), { isEdit: false, isLegacy: false }, c);
    if (!built.ok) {
      setStepError(built.message);
      return;
    }
    setStepError(null);
    setBusy(true);
    inFlightRef.current = true;
    try {
      const cleanPaymentMethods = paymentMethods.trim();
      const payload: CreateEventInput = {
        ...built.payload,
        // NAP-U9: la elección viaja; pública nunca lleva código (el servidor responde 400 si lo trae).
        visibility,
        // NAP-13: vacío se guarda como null; reservada por defecto.
        paymentMethods: cleanPaymentMethods ? cleanPaymentMethods.slice(0, PAYMENT_METHODS_MAX) : null,
        guestList,
        ...(cleanAddress ? { preferredSubdomain: cleanAddress } : {}),
        ...(avatarId ? { avatarId } : {}),
      };
      if (payload.visibility === 'public') delete payload.accessCode;
      // NAP-U5: la elegida viaja como anfitriona que recibe a los invitados.
      const res = await api.createEvent(payload);
      // La clave se guarda siempre (también tras desmontar); lo visible no.
      if (res.adminKey) rememberAdminKey(res.event.slug, res.adminKey);
      if (!mountedRef.current) return;
      onShowToast('success', c.toastCreated(res.event.title), c.toastCreatedTitle);
      if (!res.adminKey) {
        // Sin clave de organizador no hay panel: directo a la invitación.
        onDone(res.event.slug);
        return;
      }
      // El eco del servidor manda; si aún no lo trae, vale lo enviado.
      const savedVisibility: EventVisibility =
        res.visibility ?? res.event.visibility ?? visibility;
      notifyPublished?.();
      setPublished({ event: res.event, adminKey: res.adminKey, visibility: savedVisibility });
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      const message = err instanceof Error && err.message ? err.message : c.toastCreateFail;
      onShowToast('error', message, c.toastCreateFailTitle);
      setStepError(message);
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setBusy(false);
    }
  };

  /**
   * Resumen breve de lo ya llenado para la nueva avatar (NAP-U5). El
   * borrador queda en el formulario; el resumen viaja como system cuando la
   * nueva sesión está lista, para que continúe donde iba la anterior.
   */
  const buildDraftSummary = (): string | null => {
    // Solo lo que la persona o la avatar llenaron; los defaults no cuentan.
    const touched = touchedRef.current;
    const parts: string[] = [];
    if (title.trim()) parts.push(`«${title.trim().slice(0, 80)}»`);
    if (touched.has('template')) parts.push(templateLabel(template));
    if (touched.has('date') && isRealDate(date)) parts.push(date);
    if (touched.has('time') && DRAFT_TIME.test(time)) parts.push(time);
    if (location.trim()) parts.push(location.trim().slice(0, 80));
    const people = Number.parseInt(capacity, 10);
    if (Number.isInteger(people) && people >= 1) parts.push(String(people));
    const price = parseFloat(priceDollars);
    if (Number.isFinite(price) && price > 0) parts.push(formatMoney(Math.round(price * 100)));
    if (parts.length === 0) return null;
    return `${m.resumeIntro}: ${parts.join('; ')}.`;
  };

  if (draftSummaryRef) draftSummaryRef.current = buildDraftSummary;

  const renderStepFields = (): React.ReactNode => {
    switch (activeStep) {
      case 1:
        return (
          <div className="interview-fields">
            <div className="interview-templates" role="group" aria-label={m.stepType}>
              {TEMPLATES.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className={`interview-template ${template === kind ? 'interview-template-active' : ''}`}
                  aria-pressed={template === kind}
                  data-testid={`interview-template-${kind}`}
                  onClick={() => {
                    setTemplate(kind);
                    touch('template');
                  }}
                >
                  <TemplateIcon template={kind} />
                  <span>{templateLabel(kind)}</span>
                </button>
              ))}
            </div>
            <label className="form-label" htmlFor="interview-title">
              {m.titleLabel}
            </label>
            <input
              id="interview-title"
              className="form-input"
              data-testid="interview-title"
              value={title}
              maxLength={120}
              placeholder={m.titlePlaceholder}
              onChange={(event) => {
                setTitle(event.target.value);
                touch('title');
              }}
            />
            <label className="form-label" htmlFor="interview-organizer">
              {m.organizerLabel}
            </label>
            <input
              id="interview-organizer"
              className="form-input"
              data-testid="interview-organizer"
              value={organizerName}
              maxLength={80}
              placeholder={m.organizerPlaceholder}
              onChange={(event) => setOrganizerName(event.target.value)}
            />
          </div>
        );
      case 2:
        return (
          <div className="interview-fields">
            <label className="form-label" htmlFor="interview-date">
              {m.dateLabel}
            </label>
            <input
              id="interview-date"
              className="form-input"
              data-testid="interview-date"
              type="date"
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                touch('date');
              }}
            />
          </div>
        );
      case 3:
        return (
          <div className="interview-fields">
            <label className="form-label" htmlFor="interview-time">
              {m.timeLabel}
            </label>
            <input
              id="interview-time"
              className="form-input"
              data-testid="interview-time"
              type="time"
              value={time}
              onChange={(event) => {
                setTime(event.target.value);
                touch('time');
              }}
            />
          </div>
        );
      case 4:
        return (
          <div className="interview-fields">
            <label className="form-label" htmlFor="interview-location">
              {m.placeLabel}
            </label>
            <input
              id="interview-location"
              className="form-input"
              data-testid="interview-location"
              value={location}
              maxLength={160}
              placeholder={m.placePlaceholder}
              onChange={(event) => {
                setLocation(event.target.value);
                touch('location');
              }}
            />
          </div>
        );
      case 5:
        return (
          <div className="interview-fields">
            <label className="form-label" htmlFor="interview-capacity">
              {m.headcountLabel}
            </label>
            <input
              id="interview-capacity"
              className="form-input"
              data-testid="interview-capacity"
              type="number"
              min={1}
              max={500}
              inputMode="numeric"
              value={capacity}
              onChange={(event) => {
                setCapacity(event.target.value);
                touch('capacity');
              }}
            />
          </div>
        );
      case 6:
        return (
          <div className="interview-fields">
            <label className="form-label" htmlFor="interview-price">
              {m.quotaLabel}
            </label>
            <input
              id="interview-price"
              className="form-input"
              data-testid="interview-price"
              type="number"
              min="0.01"
              step="0.01"
              inputMode="decimal"
              value={priceDollars}
              onChange={(event) => {
                setPriceDollars(event.target.value);
                touch('price');
              }}
            />
            <p className="interview-quota-note">{m.quotaNote}</p>
          </div>
        );
      case 7: {
        const rows: Array<[string, string]> = [
          [m.stepType, `${templateLabel(template)} — ${title.trim() || m.reviewEmpty}`],
          [m.stepDate, isRealDate(date) ? date : m.reviewEmpty],
          [m.stepTime, DRAFT_TIME.test(time) ? time : m.reviewEmpty],
          [m.stepPlace, location.trim() || m.reviewEmpty],
          [m.stepHeadcount, capacity.trim() || m.reviewEmpty],
          [
            m.stepQuota,
            Number.isFinite(parseFloat(priceDollars)) && parseFloat(priceDollars) > 0
              ? formatMoney(Math.round(parseFloat(priceDollars) * 100))
              : m.reviewEmpty,
          ],
          [m.reviewPaymentMethods, paymentMethods.trim() || m.reviewEmpty],
          [m.reviewVisibility, visibility === 'public' ? m.visibilityPublic : m.visibilityPrivate],
          [m.reviewGuestList, guestList === 'participants' ? m.guestListParticipants : m.guestListPrivate],
        ];
        return (
          <div className="interview-fields">
            <dl className="interview-review" data-testid="interview-review">
              {rows.map(([label, value]) => (
                <div key={label} className="interview-review-row">
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {reviewTitleOpen ? (
              <div className="interview-review-title">
                <label className="form-label" htmlFor="interview-review-title">
                  {m.reviewTitleLabel}
                </label>
                <input
                  id="interview-review-title"
                  ref={reviewTitleRef}
                  className="form-input"
                  data-testid="interview-review-title"
                  value={title}
                  maxLength={120}
                  onChange={(event) => {
                    setTitle(event.target.value);
                    touch('title');
                  }}
                />
                {stepError === c.errTitle ? (
                  <p className="interview-error" role="alert" data-testid="interview-review-title-error">
                    {stepError}
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="interview-visibility" role="radiogroup" aria-labelledby="interview-visibility-label">
              <span className="form-label" id="interview-visibility-label">
                {m.visibilityTitle}
              </span>
              <div className="interview-templates">
                <button
                  type="button"
                  role="radio"
                  aria-checked={visibility === 'private'}
                  data-testid="interview-visibility-private"
                  className={`interview-template interview-visibility-option ${visibility === 'private' ? 'interview-template-active' : ''}`}
                  onClick={() => {
                    setVisibility('private');
                    touch('visibility');
                  }}
                >
                  <span>{m.visibilityPrivate}</span>
                  <span className="interview-visibility-note">{m.visibilityPrivateNote}</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={visibility === 'public'}
                  data-testid="interview-visibility-public"
                  className={`interview-template interview-visibility-option ${visibility === 'public' ? 'interview-template-active' : ''}`}
                  onClick={() => {
                    setVisibility('public');
                    touch('visibility');
                  }}
                >
                  <span>{m.visibilityPublic}</span>
                  <span className="interview-visibility-note">{m.visibilityPublicNote}</span>
                </button>
              </div>
            </div>
            <div className="interview-payment-methods">
              <label className="form-label" htmlFor="interview-payment-methods">
                {m.payMethodsLabel}
              </label>
              <textarea
                id="interview-payment-methods"
                className="form-input"
                data-testid="interview-payment-methods"
                value={paymentMethods}
                maxLength={PAYMENT_METHODS_MAX}
                rows={3}
                placeholder={m.payMethodsPlaceholder}
                onChange={(event) => {
                  setPaymentMethods(event.target.value);
                  touch('paymentMethods');
                }}
              />
              <p className="interview-hint">{m.payMethodsNote}</p>
            </div>
            <div className="interview-visibility" role="radiogroup" aria-labelledby="interview-guest-list-label">
              <span className="form-label" id="interview-guest-list-label">
                {m.guestListTitle}
              </span>
              <div className="interview-templates">
                <button
                  type="button"
                  role="radio"
                  aria-checked={guestList === 'private'}
                  data-testid="interview-guest-list-private"
                  className={`interview-template interview-visibility-option ${guestList === 'private' ? 'interview-template-active' : ''}`}
                  onClick={() => {
                    setGuestList('private');
                    touch('guestList');
                  }}
                >
                  <span>{m.guestListPrivate}</span>
                  <span className="interview-visibility-note">{m.guestListPrivateNote}</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={guestList === 'participants'}
                  data-testid="interview-guest-list-participants"
                  className={`interview-template interview-visibility-option ${guestList === 'participants' ? 'interview-template-active' : ''}`}
                  onClick={() => {
                    setGuestList('participants');
                    touch('guestList');
                  }}
                >
                  <span>{m.guestListParticipants}</span>
                  <span className="interview-visibility-note">{m.guestListParticipantsNote}</span>
                </button>
              </div>
            </div>
            <label className="form-label" htmlFor="interview-address">
              {m.addressLabel}
            </label>
            <input
              id="interview-address"
              className="form-input"
              data-testid="interview-address"
              value={address}
              maxLength={40}
              placeholder={m.addressPlaceholder}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setAddress(event.target.value)}
            />
            <p className="interview-hint">{m.addressHint}</p>
            {address.trim() ? (
              <p className="interview-address-willbe" data-testid="interview-address-willbe">
                {m.addressWillBe(address.trim().toLowerCase())}. {m.addressTakenNote}
              </p>
            ) : null}
            <button
              type="button"
              className="btn btn-primary interview-publish"
              data-testid="interview-publish"
              disabled={busy}
              onClick={() => void handlePublish()}
            >
              {busy ? m.publishing : m.publish}
            </button>
          </div>
        );
      }
    }
  };

  const formOrFinal = published ? (
    <PublishedPanel
      event={published.event}
      adminKey={published.adminKey}
      visibility={published.visibility}
      recoveryAvailable={recoveryAvailable}
      onDone={onDone}
    />
  ) : (
    <div className="interview-form">
      <ol className="interview-steps" data-testid="interview-steps">
        {STEP_ORDER.map((step) => (
          <li key={step}>
            <button
              type="button"
              className={`interview-step-dot ${step === activeStep ? 'interview-step-active' : ''}`}
              aria-current={step === activeStep ? 'step' : undefined}
              data-testid={`interview-step-${step}`}
              onClick={() => {
                setStepError(null);
                setActiveStep(step);
              }}
            >
              <span className="interview-step-num">{step}</span>
              <span className="interview-step-text">{stepLabel(step)}</span>
            </button>
          </li>
        ))}
      </ol>
      {draftNotice ? (
        <p className="interview-draft-notice" role="status" data-testid="interview-draft-notice">
          {draftNotice}
        </p>
      ) : null}
      <section
        key={activeStep}
        className="interview-step"
        aria-label={stepLabel(activeStep)}
        data-testid="interview-step-panel"
      >
        <h2>{stepLabel(activeStep)}</h2>
        {renderStepFields()}
      </section>
      {stepError ? (
        <p className="interview-error" role="alert" data-testid="interview-step-error">
          {stepError}
        </p>
      ) : null}
      {busy ? (
        <p className="interview-creating" role="status" aria-live="polite" data-testid="interview-creating">
          {c.viewCreating}
        </p>
      ) : null}
      <div className="interview-nav">
        <button
          type="button"
          className="btn btn-secondary"
          data-testid="interview-back"
          disabled={busy || activeStep === 1}
          onClick={goBack}
        >
          {m.back}
        </button>
        {activeStep === 1 ? (
          <button type="button" className="btn btn-secondary" data-testid="interview-cancel" onClick={onCancel}>
            {c.cancel}
          </button>
        ) : null}
        {activeStep < 7 ? (
          <button
            type="button"
            className="btn btn-primary"
            data-testid="interview-next"
            disabled={busy}
            onClick={goNext}
          >
            {m.next}
          </button>
        ) : null}
      </div>
    </div>
  );

  const head = (
    <header className="interview-head">
      <h1>{published ? m.finalTitle : m.pageTitle}</h1>
      <p>{published ? m.finalLead : m.pageLead}</p>
    </header>
  );

  // La avatar nunca se desmonta: la conversación sigue en la pantalla final.
  if (layout === 'inline') {
    return (
      <div className="interview interview-panel" data-testid="interview-panel">
        {head}
        {formOrFinal}
      </div>
    );
  }

  return (
    <div className="interview" data-testid={published ? 'create-interview-done' : 'create-interview'}>
      {head}
      {published ? null : picker}
      <div className="interview-grid">
        <div className="interview-avatar">{avatar}</div>
        {formOrFinal}
      </div>
    </div>
  );
};

/**
 * Panel final tras publicar (NAP-U3): a la derecha de la avatar, que sigue
 * conversando. Vista previa de la invitación, dirección propia, QR de
 * invitados, QR de administrador distinto con su aviso, correo opcional de
 * recuperación, foto propia y cómo compartirla.
 * NAP-U5: la previa usa la tarjeta real en modo colecta y muestra quién
 * recibe a los invitados, con opción de cambiarla.
 */
const PublishedPanel: React.FC<{
  event: FiestaEvent;
  adminKey: string | null;
  visibility: EventVisibility;
  recoveryAvailable: boolean;
  onDone: (slug: string) => void;
}> = ({ event: initialEvent, adminKey, visibility, recoveryAvailable, onDone }) => {
  const { locale } = useI18n();
  const m = useMessages(interviewCatalog);
  const [event, setEvent] = useState(initialEvent);
  const [photoStatus, setPhotoStatus] = useState<string | null>(null);
  const origin = window.location.origin;
  const guestUrl = event.publicUrl ?? `${origin}/e/${encodeURIComponent(event.slug)}`;
  const adminUrl = adminKey ? `${origin}/e/${encodeURIComponent(event.slug)}/admin?k=${encodeURIComponent(adminKey)}` : null;
  const themeKey: ThemeKey = defaultThemeFor(event.template).key;
  const dateLine = formatEventRange(event.startsAt, event.endsAt, undefined, locale);
  const shareText = buildInviteShareText(
    {
      template: event.template,
      theme: themeKey,
      title: event.title,
      location: event.location,
      startsAt: event.startsAt,
      endsAt: event.endsAt ?? event.startsAt,
      priceCents: event.priceCents,
      inviteUrl: guestUrl,
      organizerName: event.organizerName,
    },
    locale,
  );

  return (
    <div className="interview-final" data-testid="interview-final">
      <section aria-label={m.finalPreviewTitle} data-testid="interview-final-preview">
        <h2>{m.finalPreviewTitle}</h2>
        <SignatureInvitationCard
          template={event.template}
          theme={themeKey}
          title={event.title}
          organizerName={event.organizerName ?? ''}
          description={event.description}
          location={event.location}
          startsAt={event.startsAt}
          endsAt={event.endsAt ?? event.startsAt}
          priceCents={event.priceCents}
          capacity={event.capacity ?? 0}
          includes={event.includes}
          meal={event.meal}
          locale={locale}
          compact
          collecta
        />
      </section>
      <HostAvatar
        slug={event.slug}
        currentId={event.avatarId ?? null}
        photoStatus={photoStatus}
        onChanged={(avatarId) => setEvent((prev) => ({ ...prev, avatarId }))}
      />
      <section aria-label={m.finalAddressTitle} data-testid="interview-final-address">
        <h2>{m.finalAddressTitle}</h2>
        <p className="interview-address" data-testid="interview-public-url">
          {guestUrl}
        </p>
      </section>
      <section aria-label={m.finalVisibilityTitle} data-testid="interview-final-visibility">
        <h2>{m.finalVisibilityTitle}</h2>
        <p className="interview-hint" data-testid="interview-final-visibility-text">
          {visibility === 'public' ? m.finalVisibilityPublic : m.finalVisibilityPrivate}
        </p>
      </section>
      <EventQrCards guestUrl={guestUrl} adminUrl={adminUrl} />
      <ShareButtons title={event.title} dateLine={dateLine} place={event.location} url={guestUrl} shareText={shareText} />
      <section aria-label={m.finalEmailTitle} data-testid="interview-final-email">
        <h2>{m.finalEmailTitle}</h2>
        <RecoveryEmailCard slug={event.slug} available={recoveryAvailable} />
      </section>
      <section aria-label={m.finalPhotoTitle} data-testid="interview-final-photo">
        <h2>{m.finalPhotoTitle}</h2>
        <EventAvatarSection slug={event.slug} onStatus={setPhotoStatus} />
      </section>
      <button type="button" className="btn btn-primary" data-testid="interview-go-dashboard" onClick={() => onDone(event.slug)}>
        {m.finalGoDashboard}
      </button>
    </div>
  );
};
