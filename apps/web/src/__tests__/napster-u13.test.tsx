/**
 * NAP-U13 — saludo cuando la cara se ve, espera viva a los 8 s, precarga sin
 * sesión y cuota en positivo. Sin red real: fetch, SDK y sesión se stubbean.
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
import { api } from '../api/client';
import { AVATAR_LONG_WAIT_MS, NapsterAvatar } from '../components/avatar/NapsterAvatar';
import { AVATAR_GREETING_TIMEOUT_MS } from '../components/avatar/useNapsterSession';
import {
  preloadAvatarAssets,
  resetAvatarPreloadForTests,
  scheduleAvatarPreload,
} from '../components/avatar/avatar-preload';
import { avatarCatalog } from '../i18n/messages/avatar';
import { interviewCatalog } from '../i18n/messages/interview';
import { inviteCatalog } from '../i18n/messages/invite';
import { dashboardCatalog } from '../i18n/messages/organizerDashboard';
import { paypalCatalog } from '../i18n/messages/paypal';

vi.mock('@touchcastllc/napster-companion-api', () => ({
  NapsterCompanionApiSdk: { init: vi.fn() },
  DataChannelMessageType: { SEND_MESSAGE: 'send_message', FUNCTION_CALL_OUTPUT: 'send_function_output' },
}));

vi.mock('../lib/app-host', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/app-host')>()),
  readAppHostContext: () => ({ kind: 'somospanas-root' as const, isSiteHost: false, slug: null }),
}));

const initMock = vi.mocked(NapsterCompanionApiSdk.init);

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const GREETING = 'Hola, soy Elena, ¿qué reunión quieres armar?';
const SESSION_BASE = {
  token: 'tok-u13-1',
  handle: '123e4567-e89b-12d3-a456-426614174000',
  visitor: 'public',
  lang: 'es',
  agent: 'default',
  avatar: { id: 'elena', firstName: 'Elena', previewUrl: 'https://ejemplo.test/elena.jpg' },
};
const SESSION_GREETING = { ...SESSION_BASE, greeting: GREETING };

describe('saludo diferido con greeting (NAP-U13 pieza 1)', () => {
  const fetchMock = vi.fn();
  const reports: unknown[] = [];
  const sendCommand = vi.fn();
  let capturedConfig: NapsterCompanionApiConfig | null = null;

  const mountCard = (props?: { inlineCreateOpen?: boolean }) =>
    render(
      <I18nProvider>
        <NapsterAvatar guideName="Elena" previewUrl="https://ejemplo.test/elena.jpg" {...props} />
      </I18nProvider>,
    );

  async function startCard(session: unknown = SESSION_GREETING) {
    vi.mocked(api.createAvatarSession).mockResolvedValue(session as never);
    mountCard();
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    await screen.findByTestId('napster-avatar-live');
  }

  function audioReady(): void {
    act(() => {
      capturedConfig?.onAvatarReady?.(true);
    });
  }

  function videoReady(): void {
    act(() => {
      capturedConfig?.onSessionStatusChange?.('readyVideo');
    });
  }

  function videoFailed(): void {
    act(() => {
      capturedConfig?.onData?.({ event: 'video_failed', data: {} } as never);
    });
  }

  function personSays(text: string): void {
    act(() => {
      capturedConfig?.onData?.({
        event: 'message_received',
        data: { message: { action: 'completed', content: text, role: 'user' } },
      } as never);
    });
  }

  function greetingSends(): unknown[][] {
    return sendCommand.mock.calls.filter(
      ([cmd]) =>
        (cmd as { data?: { text?: unknown } }).data?.text === GREETING,
    );
  }

  async function closeEvents(): Promise<Array<{ type: string; name?: string }>> {
    fireEvent.click(screen.getByTestId('napster-avatar-end'));
    await waitFor(() => expect(reports.length).toBeGreaterThanOrEqual(1));
    return reports.flatMap(
      (report) => (report as { events: Array<{ type: string; name?: string }> }).events,
    );
  }

  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    sendCommand.mockReset();
    reports.length = 0;
    capturedConfig = null;
    localStorage.clear();
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    window.history.replaceState({}, '', '/');
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/api/avatar-reports') {
        try {
          reports.push(JSON.parse(String(init?.body ?? '{}')));
        } catch {
          // El cuerpo siempre es JSON; si no, el test lo dirá.
        }
        return jsonResponse({ ok: true, ref: 'R-1' }, 200);
      }
      return jsonResponse({ error: 'sin mock' }, 500);
    });
    vi.spyOn(api, 'createAvatarSession').mockResolvedValue(SESSION_GREETING as never);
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
  });

  it('con greeting, readyVideo envía el saludo una sola vez', async () => {
    await startCard();
    audioReady();
    await screen.findByTestId('napster-avatar-end');
    expect(greetingSends()).toHaveLength(0);
    videoReady();
    await waitFor(() => expect(greetingSends()).toHaveLength(1));
    expect(greetingSends()[0]?.[0]).toEqual({
      type: 'send_message',
      data: { role: 'system', text: GREETING, trigger_response: true },
    });
    // Repetido no duplica.
    videoReady();
    act(() => {
      capturedConfig?.onData?.({
        event: 'avatar_state_changed',
        data: { state: 'ready', details: { mode: 'audio_video' } },
      } as never);
    });
    await act(async () => {});
    expect(greetingSends()).toHaveLength(1);
    const events = await closeEvents();
    expect(events).toContainEqual({ t: expect.any(Number), type: 'status', name: 'greeting.sent' });
  });

  it('video_failed lo envía', async () => {
    await startCard();
    audioReady();
    await screen.findByTestId('napster-avatar-end');
    videoFailed();
    await waitFor(() => expect(greetingSends()).toHaveLength(1));
    const events = await closeEvents();
    expect(events).toContainEqual({ t: expect.any(Number), type: 'status', name: 'greeting.sent' });
  });

  it('el temporizador de 40 s lo envía', async () => {
    expect(AVATAR_GREETING_TIMEOUT_MS).toBe(40_000);
    const original = window.setTimeout.bind(window);
    const pending: Array<() => void> = [];
    const spy = vi.spyOn(window, 'setTimeout').mockImplementation(((cb: unknown, ms?: unknown, ...rest: unknown[]) => {
      if (ms === AVATAR_GREETING_TIMEOUT_MS) {
        pending.push(cb as () => void);
        return 4242 as unknown as number;
      }
      return (original as (...args: unknown[]) => number)(cb, ms, ...rest);
    }) as unknown as typeof window.setTimeout);
    try {
      await startCard();
      audioReady();
      await screen.findByTestId('napster-avatar-end');
      expect(pending).toHaveLength(1);
      expect(greetingSends()).toHaveLength(0);
      act(() => {
        pending[0]?.();
      });
      await waitFor(() => expect(greetingSends()).toHaveLength(1));
      // El video tardío no duplica.
      videoReady();
      await act(async () => {});
      expect(greetingSends()).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('un mensaje previo de la persona lo cancela', async () => {
    await startCard();
    audioReady();
    await screen.findByTestId('napster-avatar-end');
    personSays('Hola, quiero un asado');
    videoReady();
    await act(async () => {});
    expect(greetingSends()).toHaveLength(0);
    const events = await closeEvents();
    expect(events).toContainEqual({ t: expect.any(Number), type: 'status', name: 'greeting.skipped' });
    expect(events.some((entry) => entry.name === 'greeting.sent')).toBe(false);
  });

  it('sin greeting no se envía nada', async () => {
    await startCard(SESSION_BASE);
    audioReady();
    await screen.findByTestId('napster-avatar-end');
    videoReady();
    videoFailed();
    await act(async () => {});
    expect(sendCommand).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ role: 'system', text: GREETING }) }),
    );
    const events = await closeEvents();
    expect(events.some((entry) => entry.name === 'greeting.sent')).toBe(false);
    expect(events.some((entry) => entry.name === 'greeting.skipped')).toBe(false);
  });
});

describe('espera viva a los 8 s (NAP-U13 pieza 2)', () => {
  const fetchMock = vi.fn();
  let capturedConfig: NapsterCompanionApiConfig | null = null;

  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    capturedConfig = null;
    localStorage.clear();
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    window.history.replaceState({}, '', '/');
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async () => jsonResponse({ error: 'sin mock' }, 500));
    vi.spyOn(api, 'createAvatarSession').mockResolvedValue(SESSION_BASE as never);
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
  });

  function mountCard(inlineCreateOpen?: boolean) {
    return render(
      <I18nProvider>
        {inlineCreateOpen === undefined ? null : <div data-testid="interview-panel" />}
        <NapsterAvatar
          guideName="Elena"
          previewUrl="https://ejemplo.test/elena.jpg"
          inlineCreateOpen={inlineCreateOpen}
        />
      </I18nProvider>,
    );
  }

  it('a los 8 s sin video aparece «se está preparando» y la foto respira', async () => {
    expect(AVATAR_LONG_WAIT_MS).toBe(8_000);
    const original = window.setTimeout.bind(window);
    const pending: Array<() => void> = [];
    const spy = vi.spyOn(window, 'setTimeout').mockImplementation(((cb: unknown, ms?: unknown, ...rest: unknown[]) => {
      if (ms === AVATAR_LONG_WAIT_MS) {
        pending.push(cb as () => void);
        return 4343 as unknown as number;
      }
      return (original as (...args: unknown[]) => number)(cb, ms, ...rest);
    }) as unknown as typeof window.setTimeout);
    try {
      mountCard(false);
      fireEvent.click(screen.getByTestId('napster-avatar-start'));
      await screen.findByTestId('napster-avatar-preview');
      expect(screen.getByText('Conectando con Elena…')).toBeTruthy();
      expect(screen.getByTestId('napster-avatar-preview').className).toContain('napster-preview-waiting');
      expect(pending).toHaveLength(1);
      act(() => {
        pending[0]?.();
      });
      expect(await screen.findByText(/Elena se está preparando/i)).toBeTruthy();
      expect(screen.getByText(/hasta 40 segundos/i)).toBeTruthy();
      expect(screen.queryByText('Conectando con Elena…')).toBeNull();
      // Con el video, la espera larga se apaga.
      act(() => {
        capturedConfig?.onSessionStatusChange?.('readyVideo');
      });
      await waitFor(() =>
        expect(screen.getByText('Conversando con tu guía por video y voz')).toBeTruthy(),
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('con creación abierta suma «mientras tanto»', async () => {
    const original = window.setTimeout.bind(window);
    const pending: Array<() => void> = [];
    const spy = vi.spyOn(window, 'setTimeout').mockImplementation(((cb: unknown, ms?: unknown, ...rest: unknown[]) => {
      if (ms === AVATAR_LONG_WAIT_MS) {
        pending.push(cb as () => void);
        return 4344 as unknown as number;
      }
      return (original as (...args: unknown[]) => number)(cb, ms, ...rest);
    }) as unknown as typeof window.setTimeout);
    try {
      mountCard(true);
      fireEvent.click(screen.getByTestId('napster-avatar-start'));
      await screen.findByTestId('napster-avatar-preview');
      act(() => {
        pending[0]?.();
      });
      expect(await screen.findByText(/Mientras tanto, puedes ir llenando tu invitación/i)).toBeTruthy();
    } finally {
      spy.mockRestore();
    }
  });

  it('los textos viven en el catálogo es/en', () => {
    expect(avatarCatalog.es.preparingWith('Elena')).toBe(
      'Elena se está preparando. La primera vez puede tardar hasta 40 segundos.',
    );
    expect(avatarCatalog.en.preparingWith('Elena')).toBe(
      'Elena is getting ready. The first time can take up to 40 seconds.',
    );
    expect(avatarCatalog.es.preparingMeanwhile).toBe('Mientras tanto, puedes ir llenando tu invitación.');
    expect(avatarCatalog.en.preparingMeanwhile).toBe('Meanwhile, you can start filling in your invitation.');
  });
});

describe('precarga sin sesión (NAP-U13 pieza 3)', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    resetAvatarPreloadForTests();
    localStorage.clear();
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    Element.prototype.scrollIntoView = vi.fn();
    vi.spyOn(api, 'createAvatarSession');
    initMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    resetAvatarPreloadForTests();
    localStorage.clear();
  });

  it('la precarga no llama a /api/avatar-session ni pide micrófono', async () => {
    const getUserMedia = vi.fn().mockResolvedValue({} as MediaStream);
    const mediaDevices = { getUserMedia };
    Object.defineProperty(window.navigator, 'mediaDevices', { value: mediaDevices, configurable: true });
    const idleCallbacks: Array<() => void> = [];
    const ric = vi.fn((cb: () => void) => {
      idleCallbacks.push(cb);
      return 1;
    });
    Object.defineProperty(window, 'requestIdleCallback', { value: ric, configurable: true });

    scheduleAvatarPreload(() => 'https://ejemplo.test/elena.jpg');
    expect(ric).toHaveBeenCalledTimes(1);
    act(() => {
      idleCallbacks[0]?.();
    });
    await waitFor(() =>
      expect(document.querySelector('link[data-avatar-preload="https://ejemplo.test/elena.jpg"]')).toBeTruthy(),
    );
    expect(api.createAvatarSession).not.toHaveBeenCalled();
    expect(initMock).not.toHaveBeenCalled();
    expect(getUserMedia).not.toHaveBeenCalled();

    // El hover repite sin duplicar ni sesionar.
    preloadAvatarAssets('https://ejemplo.test/elena.jpg');
    preloadAvatarAssets('https://ejemplo.test/elena.jpg');
    expect(document.querySelectorAll('link[data-avatar-preload]').length).toBe(1);
    expect(api.createAvatarSession).not.toHaveBeenCalled();
    expect(initMock).not.toHaveBeenCalled();
    Object.defineProperty(window, 'requestIdleCallback', { value: undefined, configurable: true });
  });
});

describe('cuota en positivo (NAP-U13 pieza 4)', () => {
  it('textos nuevos en es y en, sin «sin cobro en línea» ni «fuera del sitio»', () => {
    const dinero = '$25,00';
    const textos = [
      interviewCatalog.es.quotaNote,
      interviewCatalog.es.finalQuotaLine(dinero),
      interviewCatalog.en.quotaNote,
      interviewCatalog.en.finalQuotaLine(dinero),
      inviteCatalog.es.collectaSub,
      inviteCatalog.es.collectaNote,
      inviteCatalog.en.collectaSub,
      inviteCatalog.en.collectaNote,
      dashboardCatalog.es.colectaBody,
      dashboardCatalog.en.colectaBody,
      paypalCatalog.es.noOnlinePaymentTitle,
      paypalCatalog.es.noOnlinePaymentBody,
      paypalCatalog.en.noOnlinePaymentTitle,
      paypalCatalog.en.noOnlinePaymentBody,
    ];
    for (const texto of textos) {
      expect(texto).not.toMatch(/sin cobro en línea/i);
      expect(texto).not.toMatch(/fuera del sitio/i);
      expect(texto).not.toMatch(/outside the site/i);
      expect(texto).not.toMatch(/no online checkout/i);
      expect(texto).not.toMatch(/no aparece el botón de paypal/i);
      expect(texto).not.toMatch(/paypal button does not appear/i);
    }
    expect(interviewCatalog.es.quotaNote).toContain('directo al organizador');
    expect(interviewCatalog.es.quotaNote).toContain('Somos Panas no cobra comisión');
    expect(interviewCatalog.en.quotaNote).toContain('directly to the organizer');
    expect(interviewCatalog.en.quotaNote).toContain('Somos Panas charges no fee');
    expect(interviewCatalog.es.finalQuotaLine(dinero)).toBe(`Cuota de ${dinero} por persona, directo al organizador`);
    expect(interviewCatalog.en.finalQuotaLine(dinero)).toBe(`${dinero} per person, paid directly to the organizer`);
    expect(paypalCatalog.es.noOnlinePaymentBody).not.toMatch(/procesador de pagos/i);
    expect(paypalCatalog.en.noOnlinePaymentBody).not.toMatch(/payment processor/i);
  });
});
