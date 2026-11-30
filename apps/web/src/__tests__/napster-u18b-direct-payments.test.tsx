/**
 * NAP-U18b — pagos directos del panel: clave de organizador, PUT completo y
 * montos. Sin red real; las llamadas al API se espían.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatMoney } from '@fiestapay/shared';
import type { Dashboard, FiestaEvent, Guest } from '../types';
import { I18nProvider } from '../i18n/I18nContext';
import { api } from '../api/client';
import { adminHeaderFor, rememberAdminKey } from '../api/admin-key';
import { DirectPaymentsPanel } from '../components/dashboard/DirectPaymentsPanel';

const EVENT: FiestaEvent = {
  id: 'evt-u18b',
  slug: 'comida-u18b',
  title: 'Comida del grupo',
  template: 'comida',
  meal: 'cena',
  description: 'Una comida entre amigos',
  startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
  endsAt: new Date(Date.now() + 4 * 86_400_000).toISOString(),
  location: 'Mi casa',
  includes: ['Bebidas'],
  agenda: [{ time: '19:00', title: 'Llegada' }],
  priceCents: 2500,
  capacity: 12,
  goalCents: null,
  minimumCents: null,
  confirmed: false,
  collectedCents: 0,
  confirmedPeople: 0,
  minimumReached: false,
  createdAt: new Date().toISOString(),
  organizerName: 'Jorge',
  theme: 'mesa',
  paymentProvider: 'none',
  paymentMethods: 'Transferencia',
  guestList: 'private',
};

const ANA: Guest = {
  id: 'g-ana',
  name: 'Ana',
  status: 'yes',
  companions: 2,
  paidCents: 0,
  dueCents: 7500,
  paidDeclaredAt: null,
  paidConfirmedAt: null,
};

function renderPanel(over: { totals?: Dashboard['directPaymentTotals'] } = {}) {
  const onShowToast = vi.fn();
  render(
    <I18nProvider>
      <DirectPaymentsPanel
        slug={EVENT.slug}
        event={EVENT}
        guests={[ANA]}
        totals={over.totals}
        onEvent={vi.fn()}
        onGuests={vi.fn()}
        onShowToast={onShowToast}
      />
    </I18nProvider>,
  );
  return { onShowToast };
}

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  localStorage.setItem('fp_locale', 'es');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('NAP-U18b pagos directos', () => {
  it('manda la clave en paid-confirm y guest-list, y no en /paid', () => {
    rememberAdminKey(EVENT.slug, 'clave-u18b');
    expect(adminHeaderFor(`/api/events/${EVENT.slug}/guests/g-ana/paid-confirm`, 'POST')).toBe('clave-u18b');
    expect(adminHeaderFor(`/api/events/${EVENT.slug}/guest-list`, 'GET')).toBe('clave-u18b');
    expect(adminHeaderFor(`/api/events/${EVENT.slug}/paid`, 'POST')).toBeNull();
    expect(adminHeaderFor(`/api/events/${EVENT.slug}/rsvp`, 'POST')).toBeNull();
  });

  it('el error al confirmar usa el título Pagos directos, no Moderación', async () => {
    vi.spyOn(api, 'confirmGuestPaid').mockRejectedValue(new Error('Clave de organizador inválida'));
    const { onShowToast } = renderPanel();
    fireEvent.click(screen.getByTestId(`direct-payment-toggle-${ANA.id}`));
    await waitFor(() =>
      expect(onShowToast).toHaveBeenCalledWith(
        'error',
        'Clave de organizador inválida',
        'Pagos directos',
      ),
    );
  });

  it('guardar envía el evento completo y no pierde el título', async () => {
    const update = vi.spyOn(api, 'updateEvent').mockResolvedValue({
      event: { ...EVENT, paymentMethods: 'Yape al 099', guestList: 'participants' },
    });
    renderPanel();
    fireEvent.change(screen.getByTestId('dashboard-payment-methods'), { target: { value: 'Yape al 099' } });
    fireEvent.click(screen.getByTestId('dashboard-guest-list-participants'));
    fireEvent.click(screen.getByTestId('dashboard-payments-save'));

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    const body = update.mock.calls[0]![1] as Record<string, unknown>;
    expect(body).toMatchObject({
      title: EVENT.title,
      template: EVENT.template,
      meal: EVENT.meal,
      description: EVENT.description,
      location: EVENT.location,
      priceCents: EVENT.priceCents,
      capacity: EVENT.capacity,
      goalCents: null,
      minimumCents: null,
      organizerName: EVENT.organizerName,
      theme: EVENT.theme,
      includes: EVENT.includes,
      agenda: EVENT.agenda,
      paymentMethods: 'Yape al 099',
      guestList: 'participants',
    });
    expect(typeof body.startsAt).toBe('string');
    expect(typeof body.endsAt).toBe('string');
  });

  it('muestra Recibido, Avisaron y Esperado, y el monto por invitado', () => {
    renderPanel({
      totals: {
        confirmedCents: 7500,
        declaredCents: 5000,
        expectedCents: 15000,
        confirmedCount: 1,
        declaredCount: 1,
        expectedPeople: 6,
      },
    });
    const money = screen.getByTestId('direct-payments-money-totals');
    expect(money.textContent).toContain(`Recibido: ${formatMoney(7500, 'es')}`);
    expect(money.textContent).toContain(`Avisaron: ${formatMoney(5000, 'es')}`);
    expect(money.textContent).toContain(`Esperado: ${formatMoney(15000, 'es')}`);
    expect(screen.getByTestId(`direct-payment-amount-${ANA.id}`).textContent).toContain(
      `Monto: ${formatMoney(7500, 'es')}`,
    );
  });
});
