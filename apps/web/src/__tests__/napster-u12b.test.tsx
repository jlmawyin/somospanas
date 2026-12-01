/**
 * NAP-U12b — cara en el widget (`agent.photoUrl`), audio y video por
 * separado en el diagnóstico, nota de solo-voz y enlace visible bajo el QR
 * de invitados. Sin red real: fetch, SDK y sesión se stubbean.
 */
import React, { act } from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NapsterCompanionApiSdk,
  type NapsterCompanionApiConfig,
  type NapsterCompanionApiInstance,
} from '@touchcastllc/napster-companion-api';
import { I18nProvider } from '../i18n/I18nContext';
import { api } from '../api/client';
import { DEFAULT_AVATAR_PREVIEW_URL, NapsterAvatar } from '../components/avatar/NapsterAvatar';
import { EventQrCards } from '../components/share/EventQrCards';
import { drawShareImage } from '../components/share/share-image';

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
  token: 'tok-u12b-1',
  handle: '123e4567-e89b-12d3-a456-426614174000',
  visitor: 'public',
  lang: 'es',
  agent: 'default',
  avatar: { id: 'elena', firstName: 'Elena', previewUrl: 'https://ejemplo.test/elena.jpg' },
};

const FOTO_PROPIA = 'https://ejemplo.test/prop.jpg';
const FOTO_SESION = 'https://ejemplo.test/sesion.jpg';
const URL_PROPIA = 'https://asado.somospanas.com/e/asado';
const URL_ADMIN = 'https://somospanas.com/e/asado/admin?k=clave-1';

describe('foto en el widget y medios por separado (NAP-U12b)', () => {
  const fetchMock = vi.fn();
  const reports: unknown[] = [];
  let capturedConfig: NapsterCompanionApiConfig | null = null;

  const mountCard = (previewUrl?: string) =>
    render(
      <I18nProvider>
        <NapsterAvatar previewUrl={previewUrl} guideName="Elena" />
      </I18nProvider>,
    );

  async function startCard(previewUrl?: string) {
    mountCard(previewUrl);
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    await screen.findByTestId('napster-avatar-live');
  }

  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    fetchMock.mockReset();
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
  });

  it('photoUrl de la elegida llega a init', async () => {
    await startCard(FOTO_PROPIA);
    expect(initMock).toHaveBeenCalledTimes(1);
    expect(initMock.mock.calls[0]?.[1]).toMatchObject({ agent: { photoUrl: FOTO_PROPIA } });
  });

  it('sin foto del catálogo, init lleva la general', async () => {
    await startCard(undefined);
    expect(initMock.mock.calls[0]?.[1]).toMatchObject({ agent: { photoUrl: DEFAULT_AVATAR_PREVIEW_URL } });
  });

  it('la foto de la sesión viste la capa al llegar', async () => {
    vi.mocked(api.createAvatarSession).mockResolvedValue({
      ...SESSION,
      agent: 'custom',
      avatar: { id: 'custom', firstName: 'Ana', previewUrl: FOTO_SESION },
    } as never);
    await startCard(FOTO_PROPIA);
    const preview = (await screen.findByTestId('napster-avatar-preview')) as HTMLImageElement;
    expect(preview.getAttribute('src')).toBe(FOTO_SESION);
  });

  it('audio y video quedan por separado en el diagnóstico', async () => {
    await startCard(FOTO_PROPIA);
    act(() => {
      capturedConfig?.onData?.({ event: 'avatar_state_changed', data: { state: 'ready' } } as never);
    });
    await screen.findByTestId('napster-avatar-end');
    act(() => {
      capturedConfig?.onData?.({
        event: 'avatar_state_changed',
        data: { state: 'ready', details: { mode: 'audio_video' } },
      } as never);
    });
    fireEvent.click(screen.getByTestId('napster-avatar-end'));
    await waitFor(() => expect(reports.length).toBe(1));
    const events = (reports[0] as { events: Array<{ t: number; type: string; name?: string }> }).events;
    expect(events).toContainEqual({ t: expect.any(Number), type: 'status', name: 'readyaudio' });
    expect(events).toContainEqual({ t: expect.any(Number), type: 'status', name: 'readyvideo' });
    const audioAt = events.findIndex((entry) => entry.name === 'readyaudio');
    const videoAt = events.findIndex((entry) => entry.name === 'readyvideo');
    expect(audioAt).toBeGreaterThanOrEqual(0);
    expect(videoAt).toBeGreaterThan(audioAt);
    // Con video listo la foto ya cumplió: sale sin esperar el playing.
    expect(screen.queryByTestId('napster-avatar-preview')).toBeNull();
  });

  it('onAvatarReady registra solo el audio y la foto sigue', async () => {
    await startCard(FOTO_PROPIA);
    act(() => {
      capturedConfig?.onAvatarReady?.(true);
    });
    await screen.findByTestId('napster-avatar-end');
    expect(screen.getByTestId('napster-avatar-preview')).toBeTruthy();
    expect(screen.getByText('Conectando con Elena…')).toBeTruthy();
    fireEvent.click(screen.getByTestId('napster-avatar-end'));
    await waitFor(() => expect(reports.length).toBe(1));
    const events = (reports[0] as { events: Array<{ type: string; name?: string }> }).events;
    expect(events).toContainEqual({ t: expect.any(Number), type: 'status', name: 'readyaudio' });
    expect(events.some((entry) => entry.name === 'readyvideo')).toBe(false);
  });

  it('readyVideo del SDK muestra el video sin playing', async () => {
    await startCard(FOTO_PROPIA);
    act(() => {
      capturedConfig?.onAvatarReady?.(true);
    });
    await screen.findByTestId('napster-avatar-end');
    expect(screen.getByTestId('napster-avatar-preview')).toBeTruthy();
    act(() => {
      capturedConfig?.onSessionStatusChange?.('readyVideo');
    });
    await waitFor(() => expect(screen.queryByTestId('napster-avatar-preview')).toBeNull());
    expect(screen.getByText('Conversando con tu guía por video y voz')).toBeTruthy();
  });

  it('video_failed deja la foto, avisa solo-voz y se registra', async () => {
    await startCard(FOTO_PROPIA);
    act(() => {
      capturedConfig?.onAvatarReady?.(true);
    });
    await screen.findByTestId('napster-avatar-end');
    act(() => {
      capturedConfig?.onData?.({ event: 'video_failed', data: {} } as never);
    });
    expect(await screen.findByTestId('napster-voice-note')).toHaveTextContent('Solo voz por ahora');
    // La conversación sigue en vivo, con la foto como respaldo.
    expect(screen.getByTestId('napster-avatar-preview')).toBeTruthy();
    expect(screen.getByText('Conversando con tu guía por video y voz')).toBeTruthy();
    expect(screen.queryByText('Conectando con Elena…')).toBeNull();
    fireEvent.click(screen.getByTestId('napster-avatar-end'));
    await waitFor(() => expect(reports.length).toBeGreaterThanOrEqual(1));
    // El error viaja en el reporte automático y en el de cierre.
    const events = reports.flatMap(
      (report) => (report as { events: Array<{ type: string; name?: string; code?: string }> }).events,
    );
    expect(events).toContainEqual({
      t: expect.any(Number),
      type: 'error',
      name: 'video',
      code: 'video_failed',
    });
  });

  it('la nota de solo-voz también sale en inglés', async () => {
    localStorage.setItem('fp_locale', 'en');
    await startCard(FOTO_PROPIA);
    act(() => {
      capturedConfig?.onAvatarReady?.(true);
    });
    await screen.findByTestId('napster-avatar-end');
    act(() => {
      capturedConfig?.onData?.({ event: 'video_failed', data: {} } as never);
    });
    expect(await screen.findByTestId('napster-voice-note')).toHaveTextContent('Voice only for now');
  });
});

describe('enlace visible bajo el QR (NAP-U12b)', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  const mountQrs = (adminUrl: string | null = URL_ADMIN) =>
    render(
      <I18nProvider>
        <EventQrCards guestUrl={URL_PROPIA} adminUrl={adminUrl} />
      </I18nProvider>,
    );

  it('el QR de invitados muestra el enlace con botón Copiar', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true });
    mountQrs();
    const link = screen.getByTestId('share-guest-link') as HTMLAnchorElement;
    expect(link).toHaveTextContent(URL_PROPIA);
    expect(link.getAttribute('href')).toBe(URL_PROPIA);
    expect(screen.queryByTestId('share-guest-copied')).toBeNull();
    fireEvent.click(screen.getByTestId('share-guest-copy'));
    expect(writeText).toHaveBeenCalledWith(URL_PROPIA);
    await waitFor(() => expect(screen.getByTestId('share-guest-copied')).toHaveTextContent('Copiado'));
    expect(screen.getByTestId('share-guest-copied')).toHaveAttribute('role', 'status');
  });

  it('el enlace de administrador nunca aparece como texto', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true });
    mountQrs();
    const admin = screen.getByTestId('share-admin-qr');
    expect(admin.textContent ?? '').not.toContain(URL_ADMIN);
    expect(admin.textContent ?? '').not.toContain('clave-1');
    expect(screen.getByTestId('share-admin-warning')).toHaveTextContent(
      'No compartas este QR: abre tu panel de organizador',
    );
    fireEvent.click(screen.getByTestId('share-admin-copy'));
    expect(writeText).toHaveBeenCalledWith(URL_ADMIN);
    await waitFor(() => expect(screen.getByTestId('share-admin-copied')).toHaveTextContent('Copiado'));
  });

  it('sin clave no hay copia de administrador', () => {
    mountQrs(null);
    expect(screen.getByTestId('share-guest-link')).toBeTruthy();
    expect(screen.queryByTestId('share-admin-qr')).toBeNull();
    expect(screen.queryByTestId('share-admin-copy')).toBeNull();
  });

  it('los botones también salen en inglés', () => {
    localStorage.setItem('fp_locale', 'en');
    mountQrs();
    expect(screen.getByTestId('share-guest-copy')).toHaveTextContent('Copy');
    expect(screen.getByTestId('share-admin-copy')).toHaveTextContent('Copy organizer link');
  });

  it('las imágenes descargables llevan el enlace bajo el QR', () => {
    for (const variant of ['square', 'story'] as const) {
      const texts: string[] = [];
      const ctx = new Proxy(
        {},
        {
          get(_target, prop) {
            if (prop === 'measureText') return () => ({ width: 10 });
            if (prop === 'fillText')
              return (...args: unknown[]) => {
                texts.push(String(args[0]));
              };
            if (typeof prop === 'string') return () => undefined;
            return undefined;
          },
          set() {
            return true;
          },
        },
      );
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ctx,
      } as unknown as HTMLCanvasElement;
      drawShareImage(
        canvas,
        {
          title: 'Asado del sábado',
          dateLine: 'sábado 18:00',
          place: 'Mi casa',
          url: URL_PROPIA,
          qr: {} as HTMLCanvasElement,
        },
        variant,
      );
      expect(texts).toContain('asado.somospanas.com/e/asado');
    }
  });
});

describe('la capa de foto no intercepta clics (NAP-U12b)', () => {
  it('.napster-preview lleva pointer-events none tras su z-index', () => {
    const cssPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'styles', 'napster-avatar.css');
    const css = readFileSync(cssPath, 'utf8');
    const rule = /\.napster-preview\s*{([^}]*)}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('z-index: 30');
    // Los controles y permisos del SDK (z 99/9999) siguen clicables encima.
    expect(rule).toContain('pointer-events: none');
  });
});
