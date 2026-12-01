/**
 * NAP-U22 — escena al centro en móvil, vigilante de cuadros congelados y
 * reintento del token de video (DANNGG). Sin red real: fetch, SDK, sesión,
 * socket y reloj del navegador se stubbean.
 */
import React, { useRef } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NapsterCompanionApiSdk,
  type NapsterCompanionApiConfig,
  type NapsterCompanionApiInstance,
} from '@touchcastllc/napster-companion-api';
import { I18nProvider } from '../i18n/I18nContext';
import { ApiError, api } from '../api/client';
import { NapsterAvatar } from '../components/avatar/NapsterAvatar';
import {
  createVideoStallTracker,
  useVideoStallGuard,
} from '../components/avatar/video-stall';
import { tokenErrorClass } from '../components/avatar/useNapsterSession';
import type { AvatarReportBody } from '../components/avatar/avatar-diagnostics';
import { GUIDE_DRAFT_EVENT } from '../guide/showOnScreen';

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
  token: 'tok-u22-1',
  handle: '123e4567-e89b-12d3-a456-426614174022',
  visitor: 'public',
  lang: 'es',
  agent: 'default',
};

/** viewport móvil: solo la consulta de ancho casa. */
function stubMobile(): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })),
  );
}

/** visualViewport simulado con altura ajustable y avisos de resize. */
function stubVisualViewport(height: number): {
  setHeight: (next: number) => void;
  cleanup: () => void;
} {
  const listeners = new Set<() => void>();
  const viewport = {
    height,
    width: 390,
    addEventListener: (type: string, listener: () => void) => {
      if (type === 'resize') listeners.add(listener);
    },
    removeEventListener: (type: string, listener: () => void) => {
      listeners.delete(listener);
    },
  };
  Object.defineProperty(window, 'visualViewport', { configurable: true, writable: true, value: viewport });
  return {
    setHeight: (next: number) => {
      viewport.height = next;
      listeners.forEach((listener) => listener());
    },
    cleanup: () => {
      try {
        delete (window as unknown as Record<string, unknown>).visualViewport;
      } catch {
        // Sin viewport no hay teclado que simular.
      }
    },
  };
}

class FakeObserver {
  static lastCallback: IntersectionObserverCallback | null = null;
  constructor(callback: IntersectionObserverCallback) {
    FakeObserver.lastCallback = callback;
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

function fireIntersecting(value: boolean): void {
  FakeObserver.lastCallback?.(
    [{ isIntersecting: value } as IntersectionObserverEntry],
    {} as IntersectionObserver,
  );
}

/** Rect mockeado para el ajuste de teclado (jsdom no maqueta). */
function fullRect(partial: Partial<DOMRect>): DOMRect {
  return {
    x: 0, y: 0, top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0,
    ...partial,
  } as unknown as DOMRect;
}

function Harness(props: {
  active: boolean;
  record: (name: string) => void;
  options?: { stallAfterMs?: number; overlayAfterMs?: number; tickMs?: number };
  onVideo?: (video: HTMLVideoElement) => void;
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  const stalled = useVideoStallGuard(props.active, ref, props.record, props.options);
  React.useEffect(() => {
    const container = ref.current;
    if (!container || container.querySelector('video')) return;
    const video = document.createElement('video');
    container.appendChild(video);
    props.onVideo?.(video);
  }, []);
  return (
    // Como en producción: el video vive en un contenedor sin hijos JSX y el
    // estado pinta al lado; si no, React borraría el video al reanudar.
    <div data-testid="stall-host">
      <div ref={ref} data-testid="stall-video" />
      {stalled ? 'stalled' : 'live'}
    </div>
  );
}

describe('NAP-U22', () => {
  const fetchMock = vi.fn();
  const sendBeacon = vi.fn();
  let capturedConfig: NapsterCompanionApiConfig | null = null;
  const fakeInstance = {
    destroy: vi.fn(),
    sendCommand: vi.fn(),
  } as unknown as NapsterCompanionApiInstance;

  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    FakeObserver.lastCallback = null;
    capturedConfig = null;
    localStorage.clear();
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    window.history.replaceState({}, '', '/');
    Element.prototype.scrollIntoView = vi.fn();
    Object.defineProperty(window.navigator, 'sendBeacon', { value: sendBeacon, configurable: true });
    sendBeacon.mockReturnValue(true);
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async () => jsonResponse({ ok: true }, 200));
    vi.spyOn(api, 'createAvatarSession').mockResolvedValue(SESSION as never);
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
  });

  async function startLiveSession(): Promise<void> {
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    await waitFor(() => expect(initMock).toHaveBeenCalledTimes(1));
    await screen.findByTestId('napster-avatar-end');
  }

  async function tokenErrorCodes(): Promise<string[]> {
    const codes: string[] = [];
    for (const [to, payload] of sendBeacon.mock.calls as Array<[string, Blob]>) {
      if (to !== '/api/avatar-reports') continue;
      try {
        // El Blob de jsdom no trae .text(); se lee con FileReader.
        const text = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsText(payload);
        });
        const body = JSON.parse(text) as AvatarReportBody;
        for (const event of body.events ?? []) {
          if (event.type === 'error' && event.name === 'token' && event.code) codes.push(event.code);
        }
      } catch {
        // Cuerpo ilegible: no aporta códigos.
      }
    }
    return codes;
  }

  it('móvil: al iniciar, la escena sube arriba una sola vez y queda grande', async () => {
    stubMobile();
    await startLiveSession();
    const card = screen.getByTestId('napster-avatar-live');
    expect(card.className).toContain('napster-spotlight');
    expect(card.className).not.toContain('napster-docked');
    expect(card.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(card.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' });
    // Mientras habla no hay más saltos: otro subtítulo no desplaza.
    const onData = capturedConfig?.onData;
    expect(onData).toBeTypeOf('function');
    onData?.({
      event: 'message_received',
      data: { message: { action: 'completed', content: 'Hola', role: 'assistant' } },
    } as never);
    onData?.({
      event: 'response.audio_transcript.done',
      data: { transcript: 'Hola' },
    } as never);
    await screen.findByText('Hola');
    expect(card.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('móvil: al desplazar, la escena queda fija y grande, no mini', async () => {
    stubMobile();
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    await startLiveSession();
    fireIntersecting(false);
    const card = await screen.findByTestId('napster-avatar-live');
    await waitFor(() => expect(card.className).toContain('napster-spotlight-fixed'));
    expect(card.className).not.toContain('napster-docked');
    fireIntersecting(true);
    await waitFor(() => expect(card.className).not.toContain('napster-spotlight-fixed'));
    expect(card.className).toContain('napster-spotlight');
  });

  it('móvil: con teclado, mini guía sin tapar el campo; al cerrar, grande', async () => {
    stubMobile();
    const viewport = stubVisualViewport(800);
    try {
      await startLiveSession();
      const card = screen.getByTestId('napster-avatar-live');
      card.getBoundingClientRect = vi.fn().mockReturnValue(fullRect({ bottom: 130 }));
      const field = document.createElement('input');
      field.scrollIntoView = vi.fn();
      // Tapado por la mini (50 < 130): colocación inmediata y corrección.
      field.getBoundingClientRect = vi.fn().mockReturnValue(fullRect({ top: 50, bottom: 100 }));
      document.body.appendChild(field);
      field.focus();
      fireEvent.focusIn(field);
      expect(card.className).toContain('napster-spotlight');
      viewport.setHeight(400);
      await waitFor(() => expect(card.className).toContain('napster-docked'));
      await waitFor(() => expect(field.scrollIntoView).toHaveBeenCalledTimes(2));
      expect(field.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'instant' });
      field.blur();
      fireEvent.focusOut(field);
      await waitFor(() => expect(card.className).not.toContain('napster-docked'));
      // Ya a la vista debajo de la mini: solo la colocación inmediata.
      const field2 = document.createElement('input');
      field2.scrollIntoView = vi.fn();
      field2.getBoundingClientRect = vi.fn().mockReturnValue(fullRect({ top: 200, bottom: 250 }));
      document.body.appendChild(field2);
      field2.focus();
      fireEvent.focusIn(field2);
      await waitFor(() => expect(card.className).toContain('napster-docked'));
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(field2.scrollIntoView).toHaveBeenCalledTimes(1);
      expect(field.scrollIntoView).toHaveBeenCalledTimes(2);
      viewport.setHeight(800);
      fireEvent.focusOut(field2);
      field2.blur();
      await waitFor(() => expect(card.className).toContain('napster-spotlight'));
      expect(card.className).not.toContain('napster-docked');
    } finally {
      viewport.cleanup();
    }
  });

  it('escritorio: sin cambios (sin escena móvil) también en inglés', async () => {
    await startLiveSession();
    expect(screen.getByTestId('napster-avatar-live').className).toBe('napster-card');
    cleanup();

    localStorage.setItem('fp_locale', 'en');
    stubMobile();
    await startLiveSession();
    expect(screen.getByTestId('napster-avatar-live').className).toContain('napster-spotlight');
  });

  it('vigilante: congela una vez, funde, reanuda con el más largo', () => {
    const tracker = createVideoStallTracker({ stallAfterMs: 1500, overlayAfterMs: 3000 });
    expect(tracker.check(100)).toBe('ok');
    tracker.noteFrame(1000);
    expect(tracker.check(2000)).toBe('ok');
    expect(tracker.check(2600)).toBe('play');
    expect(tracker.episodes).toBe(1);
    expect(tracker.check(2700)).toBe('waiting');
    expect(tracker.check(4100)).toBe('overlay');
    expect(tracker.noteFrame(5000)).toBe(true);
    expect(tracker.longestMs).toBe(4000);
    expect(tracker.check(5100)).toBe('ok');
    tracker.noteFrame(6000);
    expect(tracker.check(9000)).toBe('play');
    expect(tracker.episodes).toBe(2);
    expect(tracker.noteFrame(9500)).toBe(true);
    expect(tracker.longestMs).toBe(4000);
  });

  it('congelado: pide play, funde a la foto y reanuda con cuadros', async () => {
    const records: string[] = [];
    let liveVideo: HTMLVideoElement | null = null;
    let currentTime = 10;
    render(
      <I18nProvider>
        <Harness
          active
          record={(name) => records.push(name)}
          options={{ stallAfterMs: 40, overlayAfterMs: 80, tickMs: 10 }}
          onVideo={(video) => {
            liveVideo = video;
            Object.defineProperty(video, 'readyState', { configurable: true, value: 4 });
            Object.defineProperty(video, 'currentTime', { configurable: true, get: () => currentTime });
          }}
        />
      </I18nProvider>,
    );
    expect(liveVideo).not.toBeNull();
    // El montaje lo asigna en el callback; el expect de arriba lo garantiza.
    const video = liveVideo as unknown as HTMLVideoElement;
    const playSpy = vi.spyOn(video, 'play').mockResolvedValue(undefined);
    await waitFor(() => expect(screen.getByTestId('stall-host')).toHaveTextContent('stalled'), {
      timeout: 2000,
    });
    expect(playSpy).toHaveBeenCalled();
    expect(records).toContain('video.stall.1');
    expect(video.getAttribute('playsinline')).not.toBeNull();
    expect(video.getAttribute('autoplay')).not.toBeNull();
    currentTime = 11;
    await waitFor(() => expect(screen.getByTestId('stall-host')).toHaveTextContent('live'), {
      timeout: 2000,
    });
    expect(records.some((name) => name.startsWith('video.resume.'))).toBe(true);
    // Sin video no hay vigilancia ni registros.
    expect(records.every((name) => !name.includes('http'))).toBe(true);
  });

  it('video: el token de red reintenta una vez a los ~600 ms y sigue en vivo', async () => {
    const createSession = vi.mocked(api.createAvatarSession);
    let calls = 0;
    createSession.mockImplementation(async () => {
      calls += 1;
      if (calls === 1) throw new TypeError('Load failed');
      return SESSION as never;
    });
    const started = Date.now();
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    // El botón de terminar ya existe en «conectando»: se espera al reintento.
    await waitFor(() => expect(createSession).toHaveBeenCalledTimes(2), { timeout: 8000 });
    expect(Date.now() - started).toBeGreaterThanOrEqual(500);
    expect(screen.queryByTestId('napster-avatar-fallback')).toBeNull();
    expect(screen.queryByTestId('napster-avatar-text')).toBeNull();
  }, 15000);

  it('video: doble fallo registra network:TypeError y cae al recorrido', async () => {
    const spy = vi.mocked(api.createAvatarSession);
    spy.mockRejectedValue(new TypeError('Load failed'));
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    await screen.findByTestId('napster-avatar-fallback', undefined, { timeout: 8000 });
    // Video, reintento de red y el recorrido de texto que también lo intenta.
    expect(spy).toHaveBeenCalledTimes(3);
    expect(spy.mock.calls[0]?.[0]).not.toHaveProperty('mode');
    expect(spy.mock.calls[1]?.[0]).not.toHaveProperty('mode');
    expect(spy.mock.calls[2]?.[0]).toHaveProperty('mode', 'text');
    // El diagnóstico viaja al salir: el cierre vacía lo registrado.
    window.dispatchEvent(new Event('pagehide'));
    await waitFor(() => expect(sendBeacon).toHaveBeenCalled());
    expect(await tokenErrorCodes()).toContain('network:typeerror');
  }, 15000);

  it('la clase del error distingue timeout, abortos y HTTP', () => {
    expect(tokenErrorClass(new TypeError('x'))).toBe('network:TypeError');
    const abort = new DOMException('x', 'AbortError');
    expect(tokenErrorClass(abort)).toBe('network:AbortError');
    expect(tokenErrorClass(new ApiError('tarde', 408))).toBe('network:timeout');
    expect(tokenErrorClass(new Error('boom'))).toBe('network:Error');
    expect(tokenErrorClass({})).toBe('network:unknown');
  });

  it('texto: el token fallido no reintenta', async () => {
    const createSession = vi.mocked(api.createAvatarSession);
    createSession.mockRejectedValue(new Error('caído'));
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-read'));
    await screen.findByTestId('napster-avatar-fallback', undefined, { timeout: 8000 });
    expect(createSession).toHaveBeenCalledTimes(1);
  }, 15000);

  it('compacta: una tool visual achica la escena y a los 6 s vuelve sola', async () => {
    stubMobile();
    await startLiveSession();
    const card = screen.getByTestId('napster-avatar-live');
    expect(card.className).toContain('napster-spotlight');
    const onData = capturedConfig?.onData;
    expect(onData).toBeTypeOf('function');
    // report-problem abre el panel de reporte en la tarjeta y lo resalta.
    onData?.({
      event: 'function_implicitly_called',
      data: { call_id: 'u22b-1', name: 'show_on_screen', arguments: { target: 'report-problem' } },
    } as never);
    await waitFor(() => expect(card.className).toContain('napster-compact'));
    // Sin desaparecer: video y subtítulos siguen pintados.
    expect(screen.getByTestId('napster-avatar-video')).toBeInTheDocument();
    expect(screen.getByTestId('napster-avatar-captions')).toBeInTheDocument();
    await waitFor(() => expect(card.className).not.toContain('napster-compact'), { timeout: 9000 });
  }, 20000);

  it('compacta: el mensaje de la persona la devuelve a normal', async () => {
    stubMobile();
    await startLiveSession();
    const card = screen.getByTestId('napster-avatar-live');
    // El borrador también achica aunque llegue por evento (vía de fill).
    document.dispatchEvent(
      new CustomEvent(GUIDE_DRAFT_EVENT, {
        detail: {
          proposal: { template: 'casa', title: 'Cena', includes: [], suggested: ['title'], source: 'rules' },
        },
      }),
    );
    await waitFor(() => expect(card.className).toContain('napster-compact'));
    const onData = capturedConfig?.onData;
    expect(onData).toBeTypeOf('function');
    onData?.({
      event: 'message_received',
      data: { message: { action: 'completed', content: 'Ya la veo', role: 'user' } },
    } as never);
    await screen.findByText('Ya la veo');
    await waitFor(() => expect(card.className).not.toContain('napster-compact'));
  });

  it('compacta: la siguiente pregunta de la guía la devuelve a normal', async () => {
    stubMobile();
    await startLiveSession();
    const card = screen.getByTestId('napster-avatar-live');
    const onData = capturedConfig?.onData;
    expect(onData).toBeTypeOf('function');
    const tool = (callId: string): void => {
      onData?.({
        event: 'function_implicitly_called',
        data: { call_id: callId, name: 'show_on_screen', arguments: { target: 'report-problem' } },
      } as never);
    };
    // U23: la voz llega por audio_transcript; el primer delta restaura.
    tool('u22b-i1-1');
    await waitFor(() => expect(card.className).toContain('napster-compact'));
    onData?.({ event: 'response.audio_transcript.delta', data: { delta: '¿Qué fecha' } } as never);
    onData?.({ event: 'response.audio_transcript.done', data: { transcript: '¿Qué fecha quieres?' } } as never);
    await screen.findByText('¿Qué fecha quieres?');
    await waitFor(() => expect(card.className).not.toContain('napster-compact'));
    // Y talk_state started también restaura (lo primero que llegue).
    tool('u22b-i1-2');
    await waitFor(() => expect(card.className).toContain('napster-compact'));
    onData?.({ event: 'talk_state_changed', data: { state: 'started' } } as never);
    await waitFor(() => expect(card.className).not.toContain('napster-compact'));
    onData?.({ event: 'talk_state_changed', data: { state: 'ended' } } as never);
  });

});
