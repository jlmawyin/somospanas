/**
 * Pagos directos del panel (NAP-13): solo en reuniones con proveedor 'none'.
 * Por invitado, «Avisó que pagó» (solo el organizador lo ve) y «Pago
 * confirmado», con el botón para marcar o quitar la confirmación
 * (POST paid-confirm). Totales de avisos y confirmados, más la edición de
 * los medios de pago y de reservada/participativa (PUT /api/events/:slug).
 */
import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { PAYMENT_METHODS_MAX, type GuestListMode } from '@fiestapay/shared';
import type { FiestaEvent, Guest } from '../../types';
import { api } from '../../api/client';
import { useMessages } from '../../i18n/I18nContext';
import { dashboardCatalog } from '../../i18n/messages/organizerDashboard';

interface DirectPaymentsPanelProps {
  slug: string;
  event: FiestaEvent;
  guests: Guest[];
  onEvent: (event: FiestaEvent) => void;
  onGuests: (guests: Guest[]) => void;
  onShowToast: (type: 'success' | 'error' | 'info' | 'warning', message: string, title?: string) => void;
}

export const DirectPaymentsPanel: React.FC<DirectPaymentsPanelProps> = ({
  slug,
  event,
  guests,
  onEvent,
  onGuests,
  onShowToast,
}) => {
  const m = useMessages(dashboardCatalog);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [payText, setPayText] = useState(event.paymentMethods ?? '');
  const [mode, setMode] = useState<GuestListMode>(event.guestList ?? 'private');
  const [saving, setSaving] = useState(false);

  const rows = guests.filter((guest) => !guest.removedAt);
  const declared = rows.filter((guest) => guest.paidDeclaredAt).length;
  const confirmed = rows.filter((guest) => guest.paidConfirmedAt).length;

  const togglePaid = async (guest: Guest): Promise<void> => {
    if (busyId) return;
    setBusyId(guest.id);
    try {
      const res = await api.confirmGuestPaid(slug, guest.id, !guest.paidConfirmedAt);
      onGuests(guests.map((item) => (item.id === guest.id ? res.guest : item)));
    } catch (err: unknown) {
      onShowToast('error', err instanceof Error && err.message ? err.message : m.paidConfirmFail, m.moderationTitle);
    } finally {
      setBusyId(null);
    }
  };

  const saveSettings = async (): Promise<void> => {
    if (saving) return;
    setSaving(true);
    try {
      const clean = payText.trim();
      const res = await api.updateEvent(slug, {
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
