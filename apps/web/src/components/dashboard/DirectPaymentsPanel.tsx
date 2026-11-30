/**
 * Pagos directos del panel (NAP-13): solo en reuniones con proveedor 'none'.
 * Por invitado, «Avisó que pagó» (solo el organizador lo ve) y «Pago
 * confirmado», con el botón para marcar o quitar la confirmación
 * (POST paid-confirm). Totales de avisos y confirmados, más la edición de
 * los medios de pago y de reservada/participativa (PUT /api/events/:slug).
 */
import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { PAYMENT_METHODS_MAX, defaultThemeFor, type GuestListMode } from '@fiestapay/shared';
import type { Dashboard, EventInput, FiestaEvent, Guest } from '../../types';
import { api } from '../../api/client';
import { useI18n, useMessages } from '../../i18n/I18nContext';
import { dashboardCatalog } from '../../i18n/messages/organizerDashboard';
import { createEventCatalog } from '../../i18n/messages/organizerCreate';
import {
  buildEventInput,
  dollars,
  plusHours,
  toLocalInput,
  type EventFormFields,
} from '../events/event-form-model';

interface DirectPaymentsPanelProps {
  slug: string;
  event: FiestaEvent;
  guests: Guest[];
  /** NAP-U18b: montos en centavos calculados por el servidor; solo reuniones `none`. */
  totals?: Dashboard['directPaymentTotals'];
  onEvent: (event: FiestaEvent) => void;
  onGuests: (guests: Guest[]) => void;
  /** NAP-U18b: recarga el dashboard para que los montos del servidor se actualicen. */
  onRefresh?: () => void;
  onShowToast: (type: 'success' | 'error' | 'info' | 'warning', message: string, title?: string) => void;
}

export const DirectPaymentsPanel: React.FC<DirectPaymentsPanelProps> = ({
  slug,
  event,
  guests,
  totals,
  onEvent,
  onGuests,
  onRefresh,
  onShowToast,
}) => {
  const m = useMessages(dashboardCatalog);
  const formMessages = useMessages(createEventCatalog);
  const { formatMoney } = useI18n();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [payText, setPayText] = useState(event.paymentMethods ?? '');
  const [mode, setMode] = useState<GuestListMode>(event.guestList ?? 'private');
  const [saving, setSaving] = useState(false);

  const rows = guests.filter((guest) => !guest.removedAt);
  const declared = rows.filter((guest) => guest.paidDeclaredAt && !guest.paidConfirmedAt).length;
  const confirmed = rows.filter((guest) => guest.paidConfirmedAt).length;

  /**
   * NAP-U18b: el PUT exige el evento completo. Se reutiliza el mismo constructor
   * de la edición del panel y solo se sustituyen los dos campos de pagos.
   */
  const buildFullInput = (): EventInput | null => {
    const startsAt = toLocalInput(new Date(event.startsAt));
    const fields: EventFormFields = {
      template: event.template,
      title: event.title,
      description: event.description,
      organizerName: event.organizerName ?? '',
      theme: event.theme ?? defaultThemeFor(event.template).key,
      meal: event.meal,
      startsAt,
      endsAt: event.endsAt ? toLocalInput(new Date(event.endsAt)) : plusHours(startsAt, 4),
      location: event.location,
      includes: event.includes,
      priceDollars: dollars(event.priceCents),
      capacity: event.capacity === null ? '' : String(event.capacity),
      goalDollars: dollars(event.goalCents),
      minimumDollars: dollars(event.minimumCents),
      agenda: event.agenda,
      accessCode: '',
      accessTouched: false,
      deadlineLocal: event.fundingDeadlineAt ? toLocalInput(new Date(event.fundingDeadlineAt)) : '',
      deadlineTouched: false,
    };
    const built = buildEventInput(
      fields,
      { isEdit: true, isLegacy: event.fundingStatus === 'legacy' },
      formMessages,
    );
    return built.ok ? built.payload : null;
  };

  const togglePaid = async (guest: Guest): Promise<void> => {
    if (busyId) return;
    setBusyId(guest.id);
    try {
      const res = await api.confirmGuestPaid(slug, guest.id, !guest.paidConfirmedAt);
      onGuests(guests.map((item) => (item.id === guest.id ? res.guest : item)));
      onRefresh?.();
    } catch (err: unknown) {
      onShowToast('error', err instanceof Error && err.message ? err.message : m.paidConfirmFail, m.directPaymentsTitle);
    } finally {
      setBusyId(null);
    }
  };

  const saveSettings = async (): Promise<void> => {
    if (saving) return;
    const full = buildFullInput();
    if (!full) {
      onShowToast('error', m.paidConfirmFail, m.directPaymentsTitle);
      return;
    }
    setSaving(true);
    try {
      const clean = payText.trim();
      const res = await api.updateEvent(slug, {
        ...full,
        paymentMethods: clean ? clean.slice(0, PAYMENT_METHODS_MAX) : null,
        guestList: mode,
      });
      onEvent(res.event);
      onShowToast('success', m.savedMsg, m.directPaymentsTitle);
    } catch (err: unknown) {
      onShowToast('error', err instanceof Error && err.message ? err.message : m.paidConfirmFail, m.directPaymentsTitle);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="panel" aria-label={m.directPaymentsTitle} data-testid="dashboard-direct-payments">
      <h2 style={{ fontSize: '1.15rem', marginBottom: '0.35rem' }}>{m.directPaymentsTitle}</h2>
      <p style={{ fontSize: '0.875rem', color: 'var(--color-ink-muted)', margin: '0 0 0.75rem' }}>
        {m.directPaymentsSub}
      </p>
      <p data-testid="direct-payments-totals" style={{ fontSize: '0.875rem', fontWeight: 700, margin: '0 0 0.75rem' }}>
        {m.paidTotals(declared, confirmed)}
      </p>
      {totals ? (
        <p
          data-testid="direct-payments-money-totals"
          style={{ fontSize: '0.875rem', fontWeight: 700, margin: '0 0 0.75rem' }}
        >
          {m.paidMoneyTotals(
            formatMoney(totals.confirmedCents),
            formatMoney(totals.declaredCents),
            formatMoney(totals.expectedCents),
          )}
        </p>
      ) : null}
      <ul style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', listStyle: 'none', padding: 0, margin: '0 0 1rem' }}>
        {rows.map((guest) => {
          const isConfirmed = Boolean(guest.paidConfirmedAt);
          const isDeclared = Boolean(guest.paidDeclaredAt);
          return (
            <li
              key={guest.id}
              data-testid={`direct-payment-guest-${guest.id}`}
              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.875rem' }}
            >
              <strong>{guest.name}</strong>
              <span
                data-testid={`direct-payment-amount-${guest.id}`}
                style={{ color: 'var(--color-ink-muted)' }}
              >
                {m.guestAmount(formatMoney(event.priceCents * (1 + guest.companions)))}
              </span>
              {isDeclared && !isConfirmed ? (
                <span className="badge badge-yellow">{m.paidDeclaredBadge}</span>
              ) : null}
              {isConfirmed ? (
                <span className="badge badge-teal">
                  <Check size={12} aria-hidden="true" />
                  <span>{m.paidConfirmedBadge}</span>
                </span>
              ) : null}
              <button
                type="button"
                className="btn btn-secondary"
                data-testid={`direct-payment-toggle-${guest.id}`}
                disabled={busyId === guest.id}
                onClick={() => void togglePaid(guest)}
                style={{ fontSize: '0.8rem', padding: '0.3rem 0.6rem' }}
              >
                {busyId === guest.id ? m.paidConfirming : isConfirmed ? m.paidUnconfirmBtn : m.paidConfirmBtn}
              </button>
            </li>
          );
        })}
      </ul>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <div>
          <h3 style={{ fontSize: '1rem', marginBottom: '0.35rem' }}>{m.payMethodsTitle}</h3>
          <label className="form-label" htmlFor="dashboard-payment-methods">
            {m.payMethodsLabel}
          </label>
          <textarea
            id="dashboard-payment-methods"
            className="form-input"
            data-testid="dashboard-payment-methods"
            value={payText}
            maxLength={PAYMENT_METHODS_MAX}
            rows={3}
            placeholder={m.payMethodsPlaceholder}
            onChange={(event) => setPayText(event.target.value)}
          />
        </div>
        <div role="radiogroup" aria-label={m.guestListTitle}>
          <span className="form-label" style={{ display: 'block', marginBottom: '0.35rem' }}>
            {m.guestListTitle}
          </span>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'private'}
              data-testid="dashboard-guest-list-private"
              className="btn btn-secondary"
              onClick={() => setMode('private')}
            >
              {m.guestListPrivate}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'participants'}
              data-testid="dashboard-guest-list-participants"
              className="btn btn-secondary"
              onClick={() => setMode('participants')}
            >
              {m.guestListParticipants}
            </button>
          </div>
          <p style={{ fontSize: '0.8rem', color: 'var(--color-ink-muted)', margin: '0.35rem 0 0' }}>
            {mode === 'participants' ? m.guestListParticipantsNote : m.guestListPrivateNote}
          </p>
        </div>
        <div>
          <button
            type="button"
            className="btn btn-primary"
            data-testid="dashboard-payments-save"
            disabled={saving}
            onClick={() => void saveSettings()}
          >
            {saving ? m.paymentsSaving : m.paymentsSave}
          </button>
        </div>
      </div>
    </section>
  );
};
