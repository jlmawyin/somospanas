/**
 * NAP-U21 — rescate del borrador sin entrevista (IL4DC3), filtro del JSON de
 * tool en subtítulos/chat/transcript y título en la revisión con sugerencia
 * (ZNXSL8). Sin red real: fetch, SDK, sesión y socket se stubbean.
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
import { api, type AvatarCatalogItem } from '../api/client';
import { PortalLandingView } from '../views/PortalLandingView';
import { NapsterAvatar } from '../components/avatar/NapsterAvatar';
import { CreateInterviewPanel } from '../components/interview/CreateInterviewPanel';
import { createAvatarToolRouter } from '../components/avatar/toolRouter';
import { captionsToTranscript } from '../components/avatar/avatar-diagnostics';
import {
  GUIDE_DRAFT_EVENT,
  consumeGuideDraftProposal,
} from '../guide/showOnScreen';
import type { DraftEventProposal } from '../lib/draft-proposal';

vi.mock('@touchcastllc/napster-companion-api', () => ({
  NapsterCompanionApiSdk: { init: vi.fn() },
  DataChannelMessageType: { SEND_MESSAGE: 'send_message', FUNCTION_CALL_OUTPUT: 'send_function_output' },
}));

const initMock = vi.mocked(NapsterCompanionApiSdk.init);
type ServerEvent = Parameters<NonNullable<NapsterCompanionApiConfig['onData']>>[0];

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SESSION = {
  token: 'tok-u21-1',
  handle: '123e4567-e89b-12d3-a456-426614174021',
  visitor: 'public',
  lang: 'es',
  agent: 'default',
};
const SOCKET_URL = 'wss://napster.example.com/s?token=tok-u21-1';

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

/** Respuesta interna de Napster tal como llegó en IL4DC3 (línea 5). */
const JSON_TOOL = '{"instruction": "An answer\'s opening yes or no...", "results": [...]}';

class FakeSocket {
  static OPEN = 1;
  url: string;
  readyState = 0;
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(url: string) {
    this.url = url;
  }
  send(payload: string): void {
    this.sent.push(payload);
  }
  close(): void {
    this.closed = true;
    this.readyState = 3;
  }
  simulateOpen(): void {
    this.readyState = 1;
    this.onopen?.();
  }
  simulateMessage(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

function mountPortal() {
  return render(
    <I18nProvider>
      <PortalLandingView onNavigateRegister={vi.fn()} onNavigateLogin={vi.fn()} recoveryAvailable />
    </I18nProvider>,
  );
}

function mountPanel() {
  return render(
    <I18nProvider>
      <CreateInterviewPanel onDone={vi.fn()} onCancel={vi.fn()} onShowToast={vi.fn()} layout="page" />
    </I18nProvider>,
  );
}

function jumpToReview(location?: string): void {
  const proposal: DraftEventProposal = {
    template: 'comida',
    suggested: location ? ['location', 'visibility'] : ['visibility'],
    ...(location ? { location } : {}),
    visibility: 'public',
    step: 'visibility',
    source: 'rules',
    includes: [],
  };
  act(() => {
    document.dispatchEvent(new CustomEvent(GUIDE_DRAFT_EVENT, { detail: { proposal } }));
  });
}

describe('NAP-U21', () => {
  const fetchMock = vi.fn();
  const sockets: FakeSocket[] = [];
  let capturedConfig: NapsterCompanionApiConfig | null = null;
  const fakeInstance = {
    destroy: vi.fn(),
    sendCommand: vi.fn(),
  } as unknown as NapsterCompanionApiInstance;

  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    sockets.length = 0;
    capturedConfig = null;
    consumeGuideDraftProposal();
    localStorage.clear();
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    window.history.replaceState({}, '', '/');
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal(
      'WebSocket',
      class extends FakeSocket {
        constructor(url: string) {
          super(url);
          sockets.push(this);
        }
      },
    );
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
      return fakeInstance;
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
    window.history.replaceState({}, '', '/');
    consumeGuideDraftProposal();
  });

  async function startLiveSession(): Promise<void> {
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    await waitFor(() => expect(initMock).toHaveBeenCalledTimes(1));
    act(() => {
      capturedConfig?.onAvatarReady?.(true);
    });
    await screen.findByTestId('napster-avatar-end');
  }

  async function openReadyChat(): Promise<FakeSocket> {
    vi.mocked(api.createAvatarSession).mockResolvedValue({ ...SESSION, socketUrl: SOCKET_URL } as never);
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-read'));
    await screen.findByTestId('napster-avatar-text');
    const socket = sockets[0];
    act(() => {
      socket.simulateOpen();
    });
    await waitFor(() => expect(screen.getByTestId('napster-avatar-input')).toBeEnabled());
    return socket;
  }

  it('público sin entrevista: fill abre la creación en línea y llena el campo', async () => {
    mountPortal();
    fireEvent.click(screen.getByTestId('portal-hero-meet'));
    await screen.findByTestId('napster-avatar-live');
    expect(screen.queryByTestId('interview-panel')).toBeNull();

    const output = await createAvatarToolRouter({ visitor: 'public' }).route({
      call_id: 'u21-1',
      name: 'fill_event_draft',
      arguments: { title: 'Asado', step: 'template' },
    });
    expect(output).toEqual({ ok: true });
    expect(await screen.findByTestId('interview-panel')).toBeTruthy();
    expect(screen.getByTestId('interview-title')).toHaveValue('Asado');
    expect(window.location.pathname).toBe('/');
    expect(api.createAvatarSession).toHaveBeenCalledTimes(1);
  });

  it('invitado: fill sigue not_allowed y fuera de la portada también', async () => {
    const guest = await createAvatarToolRouter({ visitor: 'guest' }).route({
      call_id: 'u21-2',
      name: 'fill_event_draft',
      arguments: { title: 'Asado', step: 'template' },
    });
    expect(guest).toEqual({ ok: false, error: 'not_allowed' });
    // Portada ausente: el público tampoco rescata.
    const homeless = await createAvatarToolRouter({ visitor: 'public' }).route({
      call_id: 'u21-3',
      name: 'fill_event_draft',
      arguments: { title: 'Asado', step: 'template' },
    });
    expect(homeless).toEqual({ ok: false, error: 'not_allowed' });
    expect(consumeGuideDraftProposal()).toBeNull();
  });

  it('suggest rescata igual y sin panel a tiempo da unavailable', async () => {
    document.body.innerHTML = '<section data-testid="portal-landing"></section>';
    const tool = createAvatarToolRouter({
      visitor: 'public',
      openInlineCreate: () => {
        document.body.insertAdjacentHTML('beforeend', '<div data-testid="interview-panel"></div>');
        return true;
      },
    });
    const suggest = await tool.route({
      call_id: 'u21-4',
      name: 'suggest_avatars',
      arguments: { tag: 'comida' },
    });
    expect(suggest).toEqual({ ok: true });
    document.body.innerHTML = '<section data-testid="portal-landing"></section>';

    const hanging = createAvatarToolRouter({
      visitor: 'public',
      openInlineCreate: () => true,
    });
    const output = await hanging.route({
      call_id: 'u21-5',
      name: 'fill_event_draft',
      arguments: { title: 'Asado', step: 'template' },
    });
    expect(output).toEqual({ ok: false, error: 'unavailable' });
  }, 10000);

  it('video: el JSON de tool en un mensaje no pinta en subtítulos', async () => {
    await startLiveSession();
    const onData = capturedConfig?.onData;
    expect(onData).toBeTypeOf('function');
    act(() => {
      onData?.({
        event: 'message_received',
        data: { message: { action: 'completed', content: JSON_TOOL, role: 'assistant' } },
      } as unknown as ServerEvent);
      onData?.({
        event: 'response.audio_transcript.done',
        data: { transcript: JSON_TOOL },
      } as unknown as ServerEvent);
    });
    expect(screen.getByTestId('napster-avatar-live').textContent ?? '').not.toContain('instruction');
    act(() => {
      onData?.({
        event: 'message_received',
        data: { message: { action: 'completed', content: 'Vamos a crear tu reunión', role: 'assistant' } },
      } as unknown as ServerEvent);
      onData?.({
        event: 'response.audio_transcript.done',
        data: { transcript: 'Vamos a crear tu reunión' },
      } as unknown as ServerEvent);
    });
    expect(screen.getByTestId('napster-avatar-live')).toHaveTextContent('Vamos a crear tu reunión');
  });

  it('video: el JSON en deltas no deja resto en el mensaje siguiente', async () => {
    await startLiveSession();
    const onData = capturedConfig?.onData;
    expect(onData).toBeTypeOf('function');
    act(() => {
      onData?.({
        event: 'message_received',
        data: { message: { action: 'delta', content: '{"instruction": "An', role: 'assistant' } },
      } as unknown as ServerEvent);
      onData?.({
        event: 'message_received',
        data: { message: { action: 'delta', content: ' answer\'s opening", "results":', role: 'assistant' } },
      } as unknown as ServerEvent);
      onData?.({
        event: 'message_received',
        data: { message: { action: 'delta', content: ' [...]}', role: 'assistant' } },
      } as unknown as ServerEvent);
      onData?.({
        event: 'message_received',
        data: { message: { action: 'completed', content: JSON_TOOL, role: 'assistant' } },
      } as unknown as ServerEvent);
      onData?.({
        event: 'message_received',
        data: { message: { action: 'completed', content: '¿Cómo se llama?', role: 'assistant' } },
      } as unknown as ServerEvent);
      onData?.({
        event: 'response.audio_transcript.delta',
        data: { delta: '{"instruction": "Answer' },
      } as unknown as ServerEvent);
      onData?.({
        event: 'response.audio_transcript.done',
        data: { transcript: JSON_TOOL },
      } as unknown as ServerEvent);
      onData?.({
        event: 'response.audio_transcript.delta',
        data: { delta: '¿Cómo se llama?' },
      } as unknown as ServerEvent);
      onData?.({
        event: 'response.audio_transcript.done',
        data: { transcript: '¿Cómo se llama?' },
      } as unknown as ServerEvent);
    });
    const live = screen.getByTestId('napster-avatar-live').textContent ?? '';
    expect(live).toContain('¿Cómo se llama?');
    expect(live).not.toContain('instruction');
    expect(live).not.toContain('results');
  });

  it('texto y transcript: el JSON no pinta en el chat ni viaja en el reporte', async () => {
    const socket = await openReadyChat();
    act(() => {
      socket.simulateMessage({
        event: 'message_received',
        data: { message: { action: 'completed', content: JSON_TOOL, role: 'assistant' } },
      });
    });
    expect(screen.getByTestId('napster-avatar-text').textContent ?? '').not.toContain('instruction');
    const transcript = captionsToTranscript(
      [
        { id: 1, role: 'assistant', text: JSON_TOOL },
        { id: 2, role: 'assistant', text: '¿Cómo se llama?' },
      ],
      [],
    );
    expect(transcript).toEqual([{ role: 'guide', text: '¿Cómo se llama?' }]);
  });

  it('revisión sin título muestra el campo con sugerencia editable', async () => {
    mountPanel();
    jumpToReview('restaurante Master Buffet');
    expect(await screen.findByTestId('interview-review')).toBeTruthy();
    const field = screen.getByTestId('interview-review-title') as HTMLInputElement;
    expect(field.value).toBe('Comida en restaurante Master Buffet');
    fireEvent.change(field, { target: { value: 'Mi asado' } });
    expect(field.value).toBe('Mi asado');
  });

  it('publicar con título borrado enfoca el campo con el error', async () => {
    const createEvent = vi.spyOn(api, 'createEvent');
    mountPanel();
    jumpToReview('restaurante Master Buffet');
    const field = (await screen.findByTestId('interview-review-title')) as HTMLInputElement;
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.click(screen.getByTestId('interview-publish'));
    expect(document.activeElement).toBe(field);
    expect(screen.getByTestId('interview-review-title-error')).toHaveTextContent('Escribe un título.');
    expect(createEvent).not.toHaveBeenCalled();
  });

  it('en inglés: Meetup name con «Meal at …» y lo tocado no se pisa', async () => {
    localStorage.setItem('fp_locale', 'en');
    mountPanel();
    jumpToReview('Master Buffet');
    const field = (await screen.findByTestId('interview-review-title')) as HTMLInputElement;
    expect(field.value).toBe('Meal at Master Buffet');
    expect(screen.getByText('Meetup name')).toBeTruthy();
    cleanup();

    localStorage.setItem('fp_locale', 'es');
    mountPanel();
    fireEvent.change(screen.getByTestId('interview-title'), { target: { value: 'Mi asado' } });
    fireEvent.change(screen.getByTestId('interview-title'), { target: { value: '' } });
    jumpToReview('restaurante Master Buffet');
    const untouched = (await screen.findByTestId('interview-review-title')) as HTMLInputElement;
    expect(untouched.value).toBe('');
  });
});
