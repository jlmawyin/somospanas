/**
 * Tarjeta «Cómo pagar» de la invitación (NAP-13): solo en reuniones con
 * proveedor 'none' tras unirse con 'yes'. El texto del organizador se pinta
 * tal cual (saltos de línea preservados), sin HTML ni enlaces automáticos;
 * la guía nunca lee en voz alta los números, solo resalta esta tarjeta con
 * show_on_screen 'payment-methods'. El botón «Ya pagué» avisa al organizador
 * (POST /api/events/:slug/paid); la guía jamás lo pulsa.
 */
import React, { useState } from 'react';
import type { Guest } from '../../types';
import { api } from '../../api/client';
import { useMessages } from '../../i18n/I18nContext';
import { inviteCatalog } from '../../i18n/messages/invite';

interface DirectPaymentCardProps {
  slug: string;
  /** Texto plano del organizador; null cuando no lo escribió. */
  paymentMethods: string | null | undefined;
  guest: Guest;
  /** La tarjeta se muestra pero el botón se desactiva (inscripciones cerradas). */
  disabled?: boolean;
  onPaid: (guest: Guest) => void;
  onShowToast: (type: 'success' | 'error' | 'info' | 'warning', message: string, title?: string) => void;
}

export const DirectPaymentCard: React.FC<DirectPaymentCardProps> = ({
  slug,
  paymentMethods,
  guest,
  disabled = false,
  onPaid,
  onShowToast,
}) => {
  const m = useMessages(inviteCatalog);
  const [busy, setBusy] = useState(false);
  const confirmed = Boolean(guest.paidConfirmedAt);
  const declared = Boolean(guest.paidDeclaredAt);
  const text = paymentMethods?.trim() ? paymentMethods.trim() : null;

  const handlePaid = async (): Promise<void> => {
    if (busy || declared || confirmed) return;
    setBusy(true);
    try {
      const res = await api.declarePaid(slug);
      onPaid(res.guest);
    } catch (err: unknown) {
      onShowToast('error', err instanceof Error && err.message ? err.message : m.paidFail, m.paidFailTitle);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="panel"
      aria-label={m.payMethodsTitle}
      data-guide="payment-methods"
      data-testid="direct-payment-card"
      style={{ marginTop: '1rem' }}
    >
      <h3 style={{ fontSize: '1rem', marginBottom: '0.5rem', color: 'var(--color-ink)' }}>
        {m.payMethodsTitle}
      </h3>
      {text ? (
        <p data-testid="direct-payment-text" style={{ whiteSpace: 'pre-line', fontSize: '0.9rem', color: 'var(--color-ink)' }}>
          {text}
        </p>
      ) : (
        <p data-testid="direct-payment-text" style={{ fontSize: '0.9rem', color: 'var(--color-ink-muted)' }}>
          {m.payMethodsEmpty}
        </p>
      )}
      {confirmed ? (
        <p role="status" data-testid="direct-payment-confirmed" style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--color-teal)', marginTop: '0.75rem' }}>
          {m.paidConfirmed}
        </p>
      ) : declared ? (
        <p role="status" data-testid="direct-payment-declared" style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--color-ink)', marginTop: '0.75rem' }}>
          {m.paidDeclared}
        </p>
      ) : (
        <button
          type="button"
          className="btn btn-primary"
          data-guide="paid-button"
          data-testid="direct-payment-paid"
          disabled={busy || disabled}
          onClick={() => void handlePaid()}
          style={{ marginTop: '0.75rem' }}
        >
          {busy ? m.paidPaying : m.paidButton}
        </button>
      )}
    </section>
  );
};
