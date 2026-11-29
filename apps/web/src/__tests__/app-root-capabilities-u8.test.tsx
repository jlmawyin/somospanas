/**
 * NAP-U8 — en la raíz se piden capabilities (sin eventos de organizador) para
 * que la tarjeta de correo de /create permita escribir. Sin red real.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NapsterCompanionApiSdk,
  type NapsterCompanionApiInstance,
} from '@touchcastllc/napster-companion-api';
import { I18nProvider } from '../i18n/I18nContext';
import { App } from '../App';

vi.mock('../lib/app-host', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/app-host')>()),
  readAppHostContext: () => ({ kind: 'somospanas-root' as const, isSiteHost: false, slug: null }),
}));

vi.mock('@touchcastllc/napster-companion-api', () => ({
  NapsterCompanionApiSdk: { init: vi.fn() },
  DataChannelMessageType: { SEND_MESSAGE: 'send_message', FUNCTION_CALL_OUTPUT: 'send_function_output' },
}));

const initMock = vi.mocked(NapsterCompanionApiSdk.init);

const AVATARS = {
  avatars: [
    { id: 'elena', firstName: 'Elena', displayName: 'Elena Navarro', gender: 'female', previewUrl: 'https://img/e.jpg', loopUrl: null, tags: ['fiesta'], default: true },
  ],
};

const EVENT = {
  id: 'evt-1',
  slug: 'asado-sabado',
  title: 'Asado del sábado',
  template: 'comida',
  meal: 'cena',
  description: '',
  startsAt: '2026-12-12T18:00:00.000Z',
  endsAt: '2026-12-12T21:00:00.000Z',
  location: 'Mi casa',
  includes: [],
  agenda: [],
  priceCents: 2500,
  capacity: 10,
  goalCents: null,
  minimumCents: null,
  confirmed: false,
  collectedCents: 0,
  confirmedPeople: 0,
  minimumReached: false,
  createdAt: '2026-11-28T00:00:00.000Z',
  subdomain: 'asado-sabado',
  publicUrl: 'https://asado-sabado.somospanas.com',
  paymentProvider: 'none',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('App en raíz pide capabilities para el correo (NAP-U8)', () => {
  const fetchMock = vi.fn();
  const calls: Array<{ url: string; method: string }> = [];

  beforeEach(() => {
    cleanup();
    localStorage.setItem('fp_locale', 'es');
    window.history.pushState({}, '', '/create');
    calls.length = 0;
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ url, method });
      if (url === '/api/capabilities') {
        return json({ paypal: false, paypalClientId: null, sandbox: true, avatar: true, email: true });
      }
      if (url === '/api/avatars') return json(AVATARS);
      if (url === '/api/events' && method === 'POST') return json({ event: EVENT, adminKey: 'clave-1' });
      if (url === `/api/events/${EVENT.slug}/recovery`) {
        return json({ email: true, contact: { state: 'none', masked: null } });
      }
      if (url === `/api/events/${EVENT.slug}/avatar`) {
        return json({ status: 'none', firstName: null, ready: false });
      }
      if (url === '/api/portal/events') return json({ events: [] });
      return json({ error: 'sin mock' }, 500);
    });
    vi.stubGlobal('fetch', fetchMock);
    Element.prototype.scrollIntoView = vi.fn();
    initMock.mockImplementation(async (getToken) => {
      await getToken().catch(() => undefined);
      return { destroy: vi.fn(), sendCommand: vi.fn() } as unknown as NapsterCompanionApiInstance;
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    window.history.pushState({}, '', '/');
  });

  it('con email:true la tarjeta de correo permite escribir y no pide eventos', async () => {
    render(
      <I18nProvider>
        <App />
      </I18nProvider>,
    );
    await screen.findByTestId('avatar-pick-elena');
    await waitFor(() => expect(calls.some((call) => call.url === '/api/capabilities')).toBe(true));
    expect(calls.some((call) => call.url === '/api/events' && call.method === 'GET')).toBe(false);

    fireEvent.change(screen.getByTestId('interview-title'), { target: { value: 'Asado del sábado' } });
    fireEvent.click(screen.getByTestId('interview-step-4'));
    fireEvent.change(screen.getByTestId('interview-location'), { target: { value: 'Mi casa' } });
    fireEvent.click(screen.getByTestId('interview-step-5'));
    fireEvent.change(screen.getByTestId('interview-capacity'), { target: { value: '10' } });
    fireEvent.click(screen.getByTestId('interview-step-6'));
    fireEvent.change(screen.getByTestId('interview-price'), { target: { value: '25' } });
    fireEvent.click(screen.getByTestId('interview-step-7'));
    fireEvent.click(screen.getByTestId('interview-publish'));
    await screen.findByTestId('interview-final');

    const input = screen.getByLabelText('Correo del organizador');
    expect(input).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'yo@example.com' } });
    expect(input).toHaveValue('yo@example.com');
    expect(screen.queryByText(/no está disponible/i)).toBeNull();
    expect(calls.some((call) => call.url === '/api/events' && call.method === 'GET')).toBe(false);
  });
});
