/**
 * NAP-U12 — crear en la portada sin cambiar de página: la entrevista en
 * línea junto a la guía con una sola sesión, foto hasta el primer cuadro
 * real del video y autoavance al primer paso pendiente. Sin red real: fetch,
 * SDK y sesión se stubbean.
 */
import React, { act } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NapsterCompanionApiSdk,
  type NapsterCompanionApiConfig,
  type NapsterCompanionApiInstance,
} from '@touchcastllc/napster-companion-api';
import { I18nProvider } from '../i18n/I18nContext';
import { avatarCatalog } from '../i18n/messages/avatar';
import { api, type AvatarCatalogItem } from '../api/client';
import { PortalLandingView } from '../views/PortalLandingView';
import { consumeCreateIntent } from '../components/avatar/sessionIntent';
import { consumeGuideDraftProposal } from '../guide/showOnScreen';
import { createAvatarToolRouter } from '../components/avatar/toolRouter';

vi.mock('../lib/app-host', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/app-host')>()),
  readAppHostContext: () => ({ kind: 'somospanas-root' as const, isSiteHost: false, slug: null }),
}));

vi.mock('@touchcastllc/napster-companion-api', () => ({
  NapsterCompanionApiSdk: { init: vi.fn() },
  DataChannelMessageType: { SEND_MESSAGE: 'send_message', FUNCTION_CALL_OUTPUT: 'send_function_output' },
}));

const initMock = vi.mocked(NapsterCompanionApiSdk.init);

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SESSION = {
  token: 'tok-u12-1',
  handle: '123e4567-e89b-12d3-a456-426614174000',
  visitor: 'public',
  lang: 'es',
  agent: 'default',
  avatar: { id: 'elena', firstName: 'Elena', previewUrl: 'https://ejemplo.test/elena.jpg' },
};

const ELENA_CATALOGO: AvatarCatalogItem = {
  id: 'elena',
  firstName: 'Elena',
  displayName: 'Elena',
  gender: 'female',
  previewUrl: 'https://ejemplo.test/elena.jpg',
  loopUrl: null,
  tags: [],
  default: true,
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

function mountPortal() {
  return render(
    <I18nProvider>
      <PortalLandingView onNavigateRegister={vi.fn()} onNavigateLogin={vi.fn()} recoveryAvailable />
    </I18nProvider>,
  );
}

describe('creación en línea en la portada (NAP-U12)', () => {
  const fetchMock = vi.fn();
  const posts: Array<{ url: string; body: unknown }> = [];
  const sendCommand = vi.fn();
  let capturedConfig: NapsterCompanionApiConfig | null = null;

  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    sendCommand.mockReset();
    posts.length = 0;
    capturedConfig = null;
    consumeCreateIntent();
    consumeGuideDraftProposal();
    localStorage.clear();
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    window.history.replaceState({}, '', '/');
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url === '/api/avatars') return jsonResponse({ avatars: [ELENA_CATALOGO] }, 200);
      if (url === '/api/portal/events') return jsonResponse({ events: [] }, 200);
      if (url === '/api/events' && method === 'POST') {
        posts.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
        return jsonResponse({ event: EVENT, adminKey: 'clave-1' }, 200);
      }
      if (url === `/api/events/${EVENT.slug}/recovery`) {
        return jsonResponse({ contact: { state: 'none', masked: null } }, 200);
      }
      if (url === `/api/events/${EVENT.slug}/avatar`) {
        return jsonResponse({ status: 'none', firstName: null, ready: false }, 200);
      }
      return jsonResponse({ error: 'sin mock' }, 500);
    });
    vi.spyOn(api, 'createAvatarSession').mockResolvedValue(SESSION as never);
    initMock.mockImplementation(async (getToken, config) => {
      capturedConfig = config ?? null;
      await getToken();
      return { destroy: vi.fn(), sendCommand } as unknown as NapsterCompanionApiInstance;
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    window.history.replaceState({}, '', '/');
    consumeCreateIntent();
    consumeGuideDraftProposal();
  });

  function markLive(): void {
    act(() => {
      capturedConfig?.onAvatarReady?.(true);
    });
  }

  it('crear abre la entrevista en línea sin navegar y con una sola sesión', async () => {
    mountPortal();
    const hrefBefore = window.location.href;
    fireEvent.click(screen.getByTestId('portal-hero-create'));

    expect(await screen.findByTestId('interview-panel')).toBeTruthy();
    expect(await screen.findByTestId('napster-avatar-live')).toBeTruthy();
    // Sin cambio de ruta ni recarga: la misma página refleja el hash.
    expect(window.location.pathname).toBe('/');
    expect(window.location.hash).toBe('#crear');
    expect(window.location.href).toBe(`${hrefBefore.split('#')[0]}#crear`);
    expect(api.createAvatarSession).toHaveBeenCalledTimes(1);
    expect(initMock).toHaveBeenCalledTimes(1);
    // Sin selector: la portada usa la guía por defecto.
    expect(screen.queryByText('Elige quién te acompaña')).toBeNull();
  });

  it('«Crea tu reunión» pide la sesión en modo creador', async () => {
    mountPortal();
    fireEvent.click(screen.getByTestId('portal-hero-create'));
    await screen.findByTestId('interview-panel');
    await waitFor(() => expect(api.createAvatarSession).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.createAvatarSession).mock.calls[0]?.[0]).toEqual({
      lang: 'es',
      intent: 'create',
    });
  });

  it('start_new_space abre la creación y manda el aviso de sistema sin reiniciar', async () => {
    mountPortal();
    fireEvent.click(screen.getByTestId('portal-hero-meet'));
    await screen.findByTestId('napster-avatar-live');
    markLive();
    const live = screen.getByTestId('napster-avatar-live');

    const output = await createAvatarToolRouter({ visitor: 'public' }).route({
      call_id: 'u12-1',
      name: 'start_new_space',
      arguments: {},
    });
    expect(output).toEqual({ ok: true });
    expect(await screen.findByTestId('interview-panel')).toBeTruthy();
    // La misma tarjeta y la misma sesión: nada se desmontó ni se pidió otra vez.
    expect(screen.getByTestId('napster-avatar-live')).toBe(live);
    expect(api.createAvatarSession).toHaveBeenCalledTimes(1);
    expect(initMock).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe('/');
    expect(sendCommand).toHaveBeenCalledWith({
      type: 'send_message',
      data: { role: 'system', text: avatarCatalog.es.createInlineNotice, trigger_response: false },
    });
  });

  it('el aviso de sistema también sale en inglés', async () => {
    localStorage.setItem('fp_locale', 'en');
    mountPortal();
    fireEvent.click(screen.getByTestId('portal-hero-meet'));
    await screen.findByTestId('napster-avatar-live');
    markLive();

    const output = await createAvatarToolRouter({ visitor: 'public' }).route({
      call_id: 'u12-2',
      name: 'start_new_space',
      arguments: {},
    });
    expect(output).toEqual({ ok: true });
    await screen.findByTestId('interview-panel');
    expect(sendCommand).toHaveBeenCalledWith({
      type: 'send_message',
      data: { role: 'system', text: avatarCatalog.en.createInlineNotice, trigger_response: false },
    });
  });

  it('con sesión activa, el dorado no reinicia y manda el mismo aviso', async () => {
    mountPortal();
    fireEvent.click(screen.getByTestId('portal-hero-meet'));
    await screen.findByTestId('napster-avatar-live');
    markLive();
    const live = screen.getByTestId('napster-avatar-live');

    fireEvent.click(screen.getByTestId('portal-hero-create'));
    expect(await screen.findByTestId('interview-panel')).toBeTruthy();
    expect(screen.getByTestId('napster-avatar-live')).toBe(live);
    expect(api.createAvatarSession).toHaveBeenCalledTimes(1);
    expect(sendCommand).toHaveBeenCalledWith({
      type: 'send_message',
      data: { role: 'system', text: avatarCatalog.es.createInlineNotice, trigger_response: false },
    });
  });

  it('fill_event_draft llena en línea y salta al primer paso pendiente sin navegar', async () => {
    mountPortal();
    fireEvent.click(screen.getByTestId('portal-hero-create'));
    await screen.findByTestId('interview-panel');
    fireEvent.change(screen.getByTestId('interview-title'), { target: { value: 'Asado' } });
    const hrefBefore = window.location.href;

    const output = await createAvatarToolRouter({ visitor: 'public' }).route({
      call_id: 'u12-3',
      name: 'fill_event_draft',
      arguments: { place: 'Mi casa', headcount: 10, step: 'location' },
    });
    expect(output).toEqual({ ok: true });
    expect(window.location.pathname).toBe('/');
    expect(window.location.href).toBe(hrefBefore);

    // Lugar y cupo quedaron llenos y el paso activo es la cuota (paso 6,
    // primero pendiente); la persona no pulsa «Seguir» por lo ya lleno.
    expect(await screen.findByTestId('interview-draft-notice')).toHaveTextContent('Cuota');
    expect(screen.getByTestId('interview-step-6')).toHaveAttribute('aria-current', 'step');
    fireEvent.click(screen.getByTestId('interview-step-4'));
    expect(screen.getByTestId('interview-location')).toHaveValue('Mi casa');
    fireEvent.click(screen.getByTestId('interview-step-5'));
    expect(screen.getByTestId('interview-capacity')).toHaveValue(10);
    fireEvent.click(screen.getByTestId('interview-step-1'));
    expect(screen.getByTestId('interview-title')).toHaveValue('Asado');
  });

  it('varios campos a la vez llenan todo y caen en revisar', async () => {
    mountPortal();
    fireEvent.click(screen.getByTestId('portal-hero-create'));
    await screen.findByTestId('interview-panel');

    const output = await createAvatarToolRouter({ visitor: 'creator' }).route({
      call_id: 'u12-4',
      name: 'fill_event_draft',
      arguments: {
        title: 'Asado del sábado',
        startsAt: '2026-12-12T18:00',
        place: 'Mi casa',
        headcount: 10,
        perPersonCents: 2500,
        step: 'template',
      },
    });
    expect(output).toEqual({ ok: true });
    expect(window.location.pathname).toBe('/');
    expect(await screen.findByTestId('interview-draft-notice')).toHaveTextContent('Revisar');
    expect(screen.getByTestId('interview-step-7')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByTestId('interview-review')).toHaveTextContent('Asado del sábado');
    expect(screen.getByTestId('interview-review')).toHaveTextContent('Mi casa');
  });

  it('publicar en línea envía visibilidad y muestra el panel final', async () => {
    mountPortal();
    fireEvent.click(screen.getByTestId('portal-hero-create'));
    await screen.findByTestId('napster-avatar-live');
    markLive();

    fireEvent.change(screen.getByTestId('interview-title'), { target: { value: 'Asado del sábado' } });
    fireEvent.click(screen.getByTestId('interview-step-4'));
    fireEvent.change(screen.getByTestId('interview-location'), { target: { value: 'Mi casa' } });
    fireEvent.click(screen.getByTestId('interview-step-5'));
    fireEvent.change(screen.getByTestId('interview-capacity'), { target: { value: '10' } });
    fireEvent.click(screen.getByTestId('interview-step-6'));
    fireEvent.change(screen.getByTestId('interview-price'), { target: { value: '25' } });
    fireEvent.click(screen.getByTestId('interview-step-7'));
    fireEvent.click(screen.getByTestId('interview-visibility-public'));
    fireEvent.click(screen.getByTestId('interview-publish'));

    expect(await screen.findByTestId('interview-final')).toBeTruthy();
    expect(posts.find((post) => post.url === '/api/events')?.body).toMatchObject({
      visibility: 'public',
      avatarId: 'elena',
    });
    // La guía celebra y el final trae QR, privacidad y correo como en /create.
    await waitFor(() => expect(sendCommand).toHaveBeenCalledWith({
      type: 'send_message',
      data: { role: 'system', text: 'published', trigger_response: true },
    }));
    expect(screen.getByTestId('share-guest-qr').querySelector('svg')).toBeTruthy();
    expect(screen.getByTestId('interview-final-visibility')).toHaveTextContent(
      'Pública: aparece en el directorio de somospanas.com.',
    );
    expect(screen.getByTestId('interview-final-email')).toBeTruthy();
    const shown = await createAvatarToolRouter({ visitor: 'public' }).route({
      call_id: 'u12-5',
      name: 'show_on_screen',
      arguments: { target: 'recovery-email' },
    });
    expect(shown).toEqual({ ok: true, target: 'recovery-email' });
  });

  it('cancelar cierra la línea y devuelve el héroe con la guía intacta', async () => {
    mountPortal();
    fireEvent.click(screen.getByTestId('portal-hero-create'));
    await screen.findByTestId('interview-panel');
    await screen.findByTestId('napster-avatar-live');
    const live = screen.getByTestId('napster-avatar-live');

    fireEvent.click(screen.getByTestId('interview-cancel'));
    expect(screen.queryByTestId('interview-panel')).toBeNull();
    expect(screen.getByTestId('portal-hero-create')).toBeTruthy();
    expect(window.location.hash).toBe('');
    expect(screen.getByTestId('napster-avatar-live')).toBe(live);
    expect(api.createAvatarSession).toHaveBeenCalledTimes(1);
  });
});

describe('foto hasta el primer cuadro real (NAP-U12)', () => {
  const fetchMock = vi.fn();
  let capturedConfig: NapsterCompanionApiConfig | null = null;

  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    capturedConfig = null;
    consumeCreateIntent();
    localStorage.clear();
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    window.history.replaceState({}, '', '/');
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/avatars') return jsonResponse({ avatars: [ELENA_CATALOGO] }, 200);
      if (url === '/api/portal/events') return jsonResponse({ events: [] }, 200);
      return jsonResponse({ error: 'sin mock' }, 500);
    });
    vi.spyOn(api, 'createAvatarSession').mockResolvedValue(SESSION as never);
    initMock.mockImplementation(async (getToken, config) => {
      capturedConfig = config ?? null;
      await getToken();
      return { destroy: vi.fn(), sendCommand: vi.fn() } as unknown as NapsterCompanionApiInstance;
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    window.history.replaceState({}, '', '/');
    consumeCreateIntent();
  });

  it('en la portada la foto se ve antes de playing y el video después', async () => {
    mountPortal();
    fireEvent.click(screen.getByTestId('portal-hero-meet'));

    const preview = (await screen.findByTestId('napster-avatar-preview')) as HTMLImageElement;
    expect(preview.getAttribute('src')).toBe('https://ejemplo.test/elena.jpg');
    expect(screen.getByText('Conectando con Elena…')).toBeTruthy();

    // El aviso de lista llega antes del primer cuadro: la foto sigue.
    act(() => {
      capturedConfig?.onAvatarReady?.(true);
    });
    await screen.findByTestId('napster-avatar-end');
    expect(screen.getByTestId('napster-avatar-preview')).toBeTruthy();
    expect(screen.getByText('Conectando con Elena…')).toBeTruthy();

    // El primer cuadro real quita la foto y muestra el video en vivo.
    const video = document.createElement('video');
    screen.getByTestId('napster-avatar-video').appendChild(video);
    fireEvent(video, new Event('playing'));
    await waitFor(() => expect(screen.queryByTestId('napster-avatar-preview')).toBeNull());
    expect(screen.getByText('Conversando con tu guía por video y voz')).toBeTruthy();
  });
});
