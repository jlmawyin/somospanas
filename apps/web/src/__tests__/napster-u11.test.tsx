/**
 * NAP-U11 — crear desde la portada, arranque con foto y nombre, historial de
 * diagnóstico y reporte manual de fallos. Sin red real: fetch, beacon, SDK y
 * WebSocket se stubbean.
 */
import React, { act } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NapsterCompanionApiSdk,
  type NapsterCompanionApiConfig,
  type NapsterCompanionApiInstance,
} from '@touchcastllc/napster-companion-api';

type ServerEvent = Parameters<NonNullable<NapsterCompanionApiConfig['onData']>>[0];
import { I18nProvider } from '../i18n/I18nContext';
import { api, type AvatarCatalogItem } from '../api/client';
import { NapsterAvatar } from '../components/avatar/NapsterAvatar';
import { PORTAL_CREATE_OPEN_EVENT } from '../components/avatar/portal-create';
import { createAvatarToolRouter } from '../components/avatar/toolRouter';
import {
  AVATAR_DIAGNOSTIC_MAX_SENDS,
  buildAvatarReportBody,
  createAvatarDiagnostics,
  type AvatarReportBody,
} from '../components/avatar/avatar-diagnostics';
import { PortalLandingView } from '../views/PortalLandingView';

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
  token: 'tok-u11-secreto',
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

const fakeInstance = {
  destroy: vi.fn(),
  sendCommand: vi.fn(),
} as unknown as NapsterCompanionApiInstance;

describe('crear desde la portada (NAP-U11 pieza 1)', () => {
  const navigate = vi.fn();

  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    navigate.mockReset();
    Element.prototype.scrollIntoView = vi.fn();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    cleanup();
    window.history.replaceState({}, '', '/');
  });

  function router() {
    return createAvatarToolRouter({ visitor: 'public', navigate });
  }

  it('start_new_space en la portada abre la creación en línea y devuelve ok (NAP-U12)', async () => {
    document.body.innerHTML =
      '<div data-testid="portal-landing"><button type="button" data-testid="portal-hero-create">Crea tu reunión</button></div>';
    const seen: string[] = [];
    const onOpen = (): void => {
      seen.push('open');
    };
    document.addEventListener(PORTAL_CREATE_OPEN_EVENT, onOpen);
    try {
      const output = await router().route({ call_id: 'u11-1', name: 'start_new_space', arguments: {} });
      expect(output).toEqual({ ok: true });
      expect(seen).toEqual(['open']);
      expect(navigate).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener(PORTAL_CREATE_OPEN_EVENT, onOpen);
    }
  });

  it('start_new_space fuera de la raíz sigue no disponible', async () => {
    window.history.replaceState({}, '', '/create');
    document.body.innerHTML = '<button type="button" data-testid="portal-hero-create">Crea tu reunión</button>';
    const output = await router().route({ call_id: 'u11-2', name: 'start_new_space', arguments: {} });
    expect(output).toEqual({ ok: false, error: 'unavailable' });
    expect(navigate).not.toHaveBeenCalled();
  });

  it("show_on_screen 'crear-reunion' resalta el dorado sin navegar", async () => {
    document.body.innerHTML = '<button type="button" data-testid="portal-hero-create">Crea tu reunión</button>';
    const output = await router().route({
      call_id: 'u11-3',
      name: 'show_on_screen',
      arguments: { target: 'crear-reunion' },
    });
    expect(output).toEqual({ ok: true, target: 'crear-reunion' });
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe('diagnóstico en memoria (NAP-U11 pieza 3)', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockResolvedValue(jsonResponse({ ok: true, ref: 'ABC123' }, 200));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('el router informa nombre, código y duración sin los argumentos', async () => {
    document.body.innerHTML = [
      '<section id="portal-section-compositor">',
      '<input id="portal-slug" value="" />',
      '<input id="portal-display-name" value="" />',
      '</section>',
    ].join('');
    Element.prototype.scrollIntoView = vi.fn();
    const seen: Array<{ name: string; code: string; ms: number }> = [];
    const tool = createAvatarToolRouter({
      visitor: 'creator',
      navigateTo: () => undefined,
      reportTool: (name, code, ms) => seen.push({ name, code, ms }),
    });
    const output = await tool.route({
      call_id: 'u11-4',
      name: 'fill_event_draft',
      arguments: { title: 'Cumple secreto XJ9' },
    });
    expect(output).toEqual({ ok: true });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.name).toBe('fill_event_draft');
    expect(seen[0]?.code).toBe('ok');
    expect(seen[0]?.ms).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(seen)).not.toContain('XJ9');
  });

  it('el diagnóstico automático no lleva transcript, nota, args ni token, y topa en 5 envíos', async () => {
    const diagnostics = createAvatarDiagnostics({ lang: 'es', now: () => 1000 });
    diagnostics.markStarted();
    diagnostics.recordStatus('connecting');
    diagnostics.recordTool('list_open_events', 'ok', 12);
    for (const code of ['403', '409', '429', 'network', 'sdk', 'otro']) {
      diagnostics.recordError(code, 'token');
    }
    // El segundo error del mismo tipo no reenvía.
    diagnostics.recordError('403', 'token');
    await diagnostics.flush();
    expect(AVATAR_DIAGNOSTIC_MAX_SENDS).toBe(5);
    expect(diagnostics.sentCount()).toBe(5);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    for (const [, init] of fetchMock.mock.calls as Array<[string, RequestInit]>) {
      const body = JSON.parse(init.body as string) as AvatarReportBody;
      expect(body.kind).toBe('diagnostic');
      expect(body).not.toHaveProperty('transcript');
      expect(body).not.toHaveProperty('note');
      expect(body.events.length).toBeLessThanOrEqual(200);
    }
    const primero = JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string) as AvatarReportBody;
    expect(primero.events).toContainEqual({ t: 0, type: 'status', name: 'connecting' });
    expect(primero.events).toContainEqual({ t: 0, type: 'tool', name: 'list_open_events', code: 'ok', ms: 12 });
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain('tok-u11');
  });

  it('un fallo de envío automático no rompe ni avisa', async () => {
    fetchMock.mockRejectedValue(new Error('red caída'));
    const diagnostics = createAvatarDiagnostics({ lang: 'es' });
    diagnostics.markStarted();
    expect(() => diagnostics.recordError('network', 'text')).not.toThrow();
    await diagnostics.flush();
    expect(diagnostics.sentCount()).toBe(1);
  });

  it('el cuerpo respeta los límites del contrato y entra en 64 KB', () => {
    const events = Array.from({ length: 250 }, (_, i) => ({
      t: i,
      type: 'status' as const,
      name: 'connecting',
    }));
    const transcript = Array.from({ length: 120 }, (_, i) => ({
      role: (i % 2 === 0 ? 'guide' : 'person') as 'guide' | 'person',
      text: 'x'.repeat(600),
    }));
    const body = buildAvatarReportBody({
      kind: 'report',
      visitor: 'public',
      page: '/create',
      lang: 'es',
      agent: 'default',
      events,
      transcript,
      note: `  ${'n'.repeat(600)}  `,
    });
    expect(body.events).toHaveLength(200);
    expect(body.transcript).toHaveLength(100);
    expect(body.transcript?.every((line) => line.text.length <= 500)).toBe(true);
    expect(body.note?.length).toBe(500);
    expect(JSON.stringify(body).length).toBeLessThanOrEqual(64 * 1024);
    const diagnostic = buildAvatarReportBody({
      kind: 'diagnostic',
      visitor: null,
      page: 'sin-barra-muy-larga-' + 'p'.repeat(200),
      lang: 'en',
      events,
      transcript,
      note: 'no debe viajar',
    });
    expect(diagnostic).not.toHaveProperty('transcript');
    expect(diagnostic).not.toHaveProperty('note');
    expect(diagnostic.page.startsWith('/')).toBe(true);
    expect(diagnostic.page.length).toBeLessThanOrEqual(100);
  });
});

describe('tarjeta con diagnóstico y reporte (NAP-U11 piezas 2 y 4)', () => {
  const fetchMock = vi.fn();
  const sendBeacon = vi.fn();
  const reportBodies: AvatarReportBody[] = [];
  let capturedConfig: NapsterCompanionApiConfig | null = null;
  let reportStatus = 200;
  let reportPayload: unknown = { ok: true, ref: 'ABC123' };

  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    sendBeacon.mockReset();
    reportBodies.length = 0;
    capturedConfig = null;
    reportStatus = 200;
    reportPayload = { ok: true, ref: 'ABC123' };
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    vi.stubGlobal('fetch', fetchMock);
    Object.defineProperty(window.navigator, 'sendBeacon', { value: sendBeacon, configurable: true });
    sendBeacon.mockReturnValue(true);
    Element.prototype.scrollIntoView = vi.fn();
    window.history.replaceState({}, '', '/');
    fetchMock.mockImplementation(async (url: unknown, init?: RequestInit) => {
      if (url === '/api/avatar-reports') {
        reportBodies.push(JSON.parse(init?.body as string) as AvatarReportBody);
        return jsonResponse(reportPayload, reportStatus);
      }
      if (url === '/api/avatar-session') return jsonResponse(SESSION, 200);
      if (url === '/api/portal/events') return jsonResponse({ events: [] }, 200);
      return jsonResponse({}, 404);
    });
    initMock.mockImplementation(async (getToken, config) => {
      capturedConfig = config ?? null;
      await getToken();
      return fakeInstance;
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
    window.history.replaceState({}, '', '/');
    Object.defineProperty(window.navigator, 'sendBeacon', { value: undefined, configurable: true });
  });

  async function startLive(node: React.ReactNode = <NapsterAvatar />): Promise<void> {
    render(<I18nProvider>{node}</I18nProvider>);
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    await screen.findByTestId('napster-avatar-video');
    act(() => {
      capturedConfig?.onAvatarReady?.(true);
    });
    await waitFor(() => expect(screen.getByTestId('napster-avatar-live')).toBeTruthy());
  }

  function say(role: 'user' | 'assistant', content: string): void {
    act(() => {
      capturedConfig?.onData?.({
        event: 'message_received',
        data: { message: { action: 'completed', content, role } },
      } as unknown as ServerEvent);
      if (role === 'assistant') {
        capturedConfig?.onData?.({
          event: 'response.audio_transcript.done',
          data: { transcript: content },
        } as unknown as ServerEvent);
      }
    });
  }

  it('mientras conecta se ve la foto, el nombre y el progreso accesible', async () => {
    render(
      <I18nProvider>
        <NapsterAvatar guideName="Elena" previewUrl="https://ejemplo.test/elena.jpg" />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    const preview = (await screen.findByTestId('napster-avatar-preview')) as HTMLImageElement;
    expect(preview.getAttribute('src')).toBe('https://ejemplo.test/elena.jpg');
    expect(screen.getByTestId('napster-avatar-live')).toBeTruthy();
    expect(screen.getByText('Conectando con Elena…')).toBeTruthy();
    const progress = screen.getByTestId('napster-avatar-progress');
    expect(progress.getAttribute('role')).toBe('progressbar');
    expect(progress.getAttribute('aria-live')).toBe('polite');
    // El modo texto se ofrece antes de que llegue el video.
    expect(screen.getByTestId('napster-avatar-text-early')).toHaveTextContent('Prefiero leer');
  });

  it('la portada conecta con la foto y el nombre del catálogo', async () => {
    vi.spyOn(api, 'getAvatars').mockResolvedValue({ avatars: [ELENA_CATALOGO] });
    render(
      <I18nProvider>
        <PortalLandingView onNavigateRegister={vi.fn()} onNavigateLogin={vi.fn()} onNavigateCreate={vi.fn()} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('portal-hero-meet'));
    const preview = (await screen.findByTestId('napster-avatar-preview')) as HTMLImageElement;
    expect(preview.getAttribute('src')).toBe('https://ejemplo.test/elena.jpg');
    expect(screen.getByText('Conectando con Elena…')).toBeTruthy();
    expect(screen.getByTestId('napster-avatar-progress').getAttribute('aria-live')).toBe('polite');
  });

  it('el reporte solo se envía con el clic y respeta los límites', async () => {
    await startLive();
    say('assistant', 'Bienvenida a Somos Panas');
    say('user', 'y'.repeat(600));
    expect(reportBodies).toHaveLength(0);
    fireEvent.click(screen.getByTestId('napster-report-open'));
    expect(await screen.findByTestId('napster-report-panel')).toBeTruthy();
    expect(screen.getByTestId('napster-report-notice')).toHaveTextContent('Se borra en 14 días');
    expect(screen.getByTestId('napster-report-send')).toHaveTextContent('Enviar reporte');
    expect(screen.getByTestId('napster-report-cancel')).toHaveTextContent('Cancelar');
    // Abrir la confirmación no envía nada.
    expect(reportBodies).toHaveLength(0);
    fireEvent.change(screen.getByTestId('napster-report-note'), { target: { value: `n`.repeat(600) } });
    fireEvent.click(screen.getByTestId('napster-report-send'));
    expect(await screen.findByTestId('napster-report-sent')).toHaveTextContent('Reporte enviado. Código: ABC123');
    expect(reportBodies).toHaveLength(1);
    const body = reportBodies[0]!;
    expect(body.kind).toBe('report');
    expect(body.visitor).toBe('public');
    expect(body.page).toBe('/');
    expect(body.lang).toBe('es');
    expect(body.note?.length).toBe(500);
    expect(body.transcript?.length).toBe(2);
    expect(body.transcript?.[0]).toEqual({ role: 'guide', text: 'Bienvenida a Somos Panas' });
    expect(body.transcript?.[1]?.role).toBe('person');
    expect(body.transcript?.[1]?.text.length).toBe(500);
    expect(body.events.length).toBeGreaterThan(0);
    expect(JSON.stringify(body)).not.toContain('tok-u11');
  });

  it.each([404, 429])('el reporte con %s muestra el mensaje de fallo', async (status) => {
    reportStatus = status;
    reportPayload = status === 404 ? {} : { error: 'avatar_rate_limited' };
    await startLive();
    fireEvent.click(screen.getByTestId('napster-report-open'));
    await screen.findByTestId('napster-report-panel');
    fireEvent.click(screen.getByTestId('napster-report-send'));
    expect(await screen.findByTestId('napster-report-error')).toHaveTextContent(
      'No se pudo enviar; intenta de nuevo',
    );
  });

  it("show_on_screen 'report-problem' abre y resalta sin enviar nada", async () => {
    await startLive();
    expect(reportBodies).toHaveLength(0);
    const tool = createAvatarToolRouter({ visitor: 'public' });
    const output = await tool.route({
      call_id: 'u11-5',
      name: 'show_on_screen',
      arguments: { target: 'report-problem' },
    });
    expect(output).toEqual({ ok: true, target: 'report-problem' });
    expect(reportBodies).toHaveLength(0);
    const panel = await screen.findByTestId('napster-report-panel');
    expect(panel.className).toContain('napster-guide-flash');
  });

  it('al terminar se envían los tiempos con sendBeacon', async () => {
    await startLive();
    fireEvent.click(screen.getByTestId('napster-avatar-end'));
    await screen.findByTestId('napster-avatar-start');
    const reportCalls = sendBeacon.mock.calls.filter(
      ([url]) => url === '/api/avatar-reports',
    ) as Array<[string, Blob]>;
    expect(reportCalls).toHaveLength(1);
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(reportCalls[0]![1]);
    });
    const body = JSON.parse(text) as AvatarReportBody;
    expect(body.kind).toBe('diagnostic');
    expect(body).not.toHaveProperty('transcript');
    expect(body.events.map((event) => event.name)).toContain('closed');
  });

  it('un 403 al pedir el token envía un diagnóstico sin contenido', async () => {
    fetchMock.mockImplementation(async (url: unknown, init?: RequestInit) => {
      if (url === '/api/avatar-reports') {
        reportBodies.push(JSON.parse(init?.body as string) as AvatarReportBody);
        return jsonResponse({ ok: true, ref: 'ABC123' }, 200);
      }
      if (url === '/api/avatar-session') return jsonResponse({ error: 'avatar_disabled' }, 403);
      return jsonResponse({}, 404);
    });
    initMock.mockImplementation(async (getToken, config) => {
      capturedConfig = config ?? null;
      try {
        await getToken();
      } catch (error) {
        (config as NapsterCompanionApiConfig | undefined)?.onError?.(error as Error);
        throw error;
      }
      return fakeInstance;
    });
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    await waitFor(() => expect(reportBodies.length).toBeGreaterThanOrEqual(1));
    const primero = reportBodies[0]!;
    expect(primero.kind).toBe('diagnostic');
    expect(primero).not.toHaveProperty('transcript');
    expect(primero).not.toHaveProperty('note');
    expect(primero.events).toContainEqual(
      expect.objectContaining({ type: 'error', name: 'token', code: '403' }),
    );
    expect(JSON.stringify(primero)).not.toContain('tok-u11');
  });

  it('en inglés conecta con el nombre y ofrece el reporte', async () => {
    localStorage.setItem('fp_locale', 'en');
    render(
      <I18nProvider>
        <NapsterAvatar guideName="Elena" previewUrl="https://ejemplo.test/elena.jpg" />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    await screen.findByTestId('napster-avatar-preview');
    expect(screen.getByText('Connecting with Elena…')).toBeTruthy();
    act(() => {
      capturedConfig?.onAvatarReady?.(true);
    });
    await waitFor(() => expect(screen.getByTestId('napster-report-open')).toBeTruthy());
    expect(screen.getByTestId('napster-report-open')).toHaveTextContent('Something wrong? Send a report');
    fireEvent.click(screen.getByTestId('napster-report-open'));
    expect(await screen.findByTestId('napster-report-notice')).toHaveTextContent('deleted after 14 days');
  });
});
