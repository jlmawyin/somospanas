/**
 * NAP-U23 — subtítulos al ritmo de la voz, salida de tools con delay y turnos
 * propios en cola. Sin red real: SDK, sesión y fetch se stubbean.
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
import { NapsterAvatar } from '../components/avatar/NapsterAvatar';
import {
  AVATAR_CAPTION_FALLBACK_MS,
  AVATAR_OWN_TURN_MAX_MS,
} from '../components/avatar/useNapsterSession';

vi.mock('@touchcastllc/napster-companion-api', () => ({
  NapsterCompanionApiSdk: { init: vi.fn() },
  DataChannelMessageType: { SEND_MESSAGE: 'send_message', FUNCTION_CALL_OUTPUT: 'send_function_output' },
}));

const initMock = vi.mocked(NapsterCompanionApiSdk.init);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SESSION = {
  token: 'tok-u23',
  handle: '123e4567-e89b-12d3-a456-426614174000',
  visitor: 'public',
  lang: 'es',
  agent: 'default',
  avatar: { id: 'elena', firstName: 'Elena', previewUrl: 'https://ejemplo.test/elena.jpg' },
};

describe('NAP-U23 subtítulos y turnos', () => {
  const fetchMock = vi.fn();
  const sendCommand = vi.fn();
  let capturedConfig: NapsterCompanionApiConfig | null = null;
  let sessionApi: { notifyPublished: () => void } | null = null;

  function mount() {
    return render(
      <I18nProvider>
        <NapsterAvatar
          guideName="Elena"
          previewUrl="https://ejemplo.test/elena.jpg"
          onSessionApi={(apiState) => {
            sessionApi = apiState;
          }}
        />
      </I18nProvider>,
    );
  }

  async function startLive() {
    mount();
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    await waitFor(() => expect(capturedConfig).not.toBeNull());
    act(() => {
      capturedConfig?.onAvatarReady?.(true);
    });
    await waitFor(() => expect(sessionApi).not.toBeNull());
  }

  function data(event: string, payload: Record<string, unknown>) {
    act(() => {
      capturedConfig?.onData?.({ event, data: payload } as never);
    });
  }

  function captionText(): string {
    return screen.getByTestId('napster-avatar-live').textContent ?? '';
  }

  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    sendCommand.mockReset();
    capturedConfig = null;
    sessionApi = null;
    localStorage.clear();
    localStorage.setItem('fp_locale', 'es');
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    window.history.replaceState({}, '', '/');
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input) === '/api/avatar-reports') return jsonResponse({ ok: true, ref: 'R-1' });
      return jsonResponse({ error: 'sin mock' }, 500);
    });
    vi.spyOn(api, 'createAvatarSession').mockResolvedValue(SESSION as never);
    initMock.mockImplementation(async (getToken, config) => {
      capturedConfig = config ?? null;
      await getToken();
      return {
        destroy: vi.fn(),
        sendCommand,
        isAvatarSpeaking: false,
        isUserTalking: false,
      } as unknown as NapsterCompanionApiInstance;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  it('pinta los subtítulos con la transcripción de audio, no con el texto del modelo', async () => {
    await startLive();
    data('message_received', {
      message: { action: 'completed', content: 'Texto del modelo', role: 'assistant' },
    });
    expect(captionText()).not.toContain('Texto del modelo');

    data('response.audio_transcript.delta', { delta: 'Hola, ' });
    data('response.audio_transcript.delta', { delta: 'soy Elena' });
    data('response.audio_transcript.done', { transcript: 'Hola, soy Elena.' });
    expect(captionText()).toContain('Hola, soy Elena.');
    expect(captionText()).not.toContain('Texto del modelo');
  });

  it('usa el texto del modelo como respaldo a los 2,5 s si no hay transcripción', async () => {
    await startLive();
    vi.useFakeTimers();
    data('message_received', {
      message: { action: 'completed', content: 'Respaldo del modelo', role: 'assistant' },
    });
    expect(captionText()).not.toContain('Respaldo del modelo');
    act(() => {
      vi.advanceTimersByTime(AVATAR_CAPTION_FALLBACK_MS);
    });
    expect(captionText()).toContain('Respaldo del modelo');
  });

  it('nunca muestra el respaldo y la transcripción a la vez', async () => {
    await startLive();
    vi.useFakeTimers();
    data('message_received', {
      message: { action: 'completed', content: 'Respaldo del modelo', role: 'assistant' },
    });
    act(() => {
      vi.advanceTimersByTime(AVATAR_CAPTION_FALLBACK_MS);
    });
    data('response.audio_transcript.delta', { delta: 'Hola, soy Elena' });
    act(() => {
      vi.advanceTimersByTime(AVATAR_CAPTION_FALLBACK_MS);
    });
    expect(captionText()).toContain('Respaldo del modelo');
    expect(captionText()).not.toContain('Hola, soy Elena');
    expect(screen.getAllByText('Respaldo del modelo')).toHaveLength(1);
  });

  it('la salida de las tools lleva delay:true', async () => {
    await startLive();
    data('function_implicitly_called', {
      call_id: 'call-1',
      name: 'show_event_details',
      arguments: {},
    });
    await waitFor(() => {
      expect(sendCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'send_function_output',
          data: expect.objectContaining({ call_id: 'call-1', delay: true }),
        }),
      );
    });
  });

  it('«published» espera a que la guía calle y sale una sola vez', async () => {
    await startLive();
    data('talk_state_changed', { state: 'started' });
    act(() => sessionApi?.notifyPublished());
    const published = (): unknown[][] =>
      sendCommand.mock.calls.filter(([cmd]) => (cmd as { data?: { text?: unknown } }).data?.text === 'published');
    expect(published()).toHaveLength(0);
    data('talk_state_changed', { state: 'ended' });
    expect(published()).toHaveLength(1);
    act(() => sessionApi?.notifyPublished());
    expect(published()).toHaveLength(1);
  });

  it('«published» sale a los 8 s aunque la guía siga hablando', async () => {
    await startLive();
    vi.useFakeTimers();
    data('talk_state_changed', { state: 'started' });
    act(() => sessionApi?.notifyPublished());
    act(() => {
      vi.advanceTimersByTime(AVATAR_OWN_TURN_MAX_MS);
    });
    const published = sendCommand.mock.calls.filter(
      ([cmd]) => (cmd as { data?: { text?: unknown } }).data?.text === 'published',
    );
    expect(published).toHaveLength(1);
  });
});
