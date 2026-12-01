/**
 * NAP-U16 — la guía siempre visible: mini guía acoplada con el mismo nodo
 * del SDK al salir de la vista, guía antes del formulario en celular,
 * columna sticky en pantallas anchas y destinos visibles bajo la mini guía.
 * Sin red real: API, SDK, socket e IntersectionObserver mockeados.
 */
import React from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NapsterCompanionApiSdk,
  type NapsterCompanionApiInstance,
} from '@touchcastllc/napster-companion-api';
import { I18nProvider } from '../i18n/I18nContext';
import { api } from '../api/client';
import { NapsterAvatar } from '../components/avatar/NapsterAvatar';
import { PortalLandingView } from '../views/PortalLandingView';
import { PublicInviteView } from '../views/PublicInviteView';
import { CreateInterviewPanel } from '../components/interview/CreateInterviewPanel';
import type { Capabilities, FiestaEvent, Guest } from '../types';

vi.mock('@touchcastllc/napster-companion-api', () => ({
  NapsterCompanionApiSdk: { init: vi.fn() },
  DataChannelMessageType: { SEND_MESSAGE: 'send_message', FUNCTION_CALL_OUTPUT: 'send_function_output' },
}));

const initMock = vi.mocked(NapsterCompanionApiSdk.init);

const SESION = {
  token: 'tok-u16',
  handle: '123e4567-e89b-12d3-a456-426614174002',
  visitor: 'public',
  lang: 'es',
  agent: 'default',
};
const SOCKET_URL = 'wss://napster.example.com/s?token=tok-u16';

const fakeInstance = {
  destroy: vi.fn(),
  sendCommand: vi.fn(),
} as unknown as NapsterCompanionApiInstance;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** IntersectionObserver falso con disparo manual. */
let ioInstances = 0;
let ioCallback: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
class FakeObserver {
  constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
    ioInstances += 1;
    ioCallback = callback;
  }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

function dockOut(): void {
  act(() => {
    ioCallback?.([{ isIntersecting: false }]);
  });
}

function dockIn(): void {
  act(() => {
    ioCallback?.([{ isIntersecting: true }]);
  });
}

/** WebSocket falso con apertura y mensajes manuales. */
class FakeSocket {
  static OPEN = 1;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(public url: string) {}
  send(): void {}
  close(): void {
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

function css(rel: string): string {
  return readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'styles', rel), 'utf8');
}

describe('mini guía acoplada con el mismo nodo (NAP-U16 pieza 1)', () => {
  const fetchMock = vi.fn();
  const sockets: FakeSocket[] = [];

  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    sockets.length = 0;
    ioInstances = 0;
    ioCallback = null;
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    vi.stubGlobal(
      'WebSocket',
      class extends FakeSocket {
        constructor(url: string) {
          super(url);
          sockets.push(this);
        }
      },
    );
    Element.prototype.scrollIntoView = vi.fn();
    window.history.replaceState({}, '', '/');
    fetchMock.mockImplementation(async (url: unknown) => {
      if (url === '/api/avatar-session') return jsonResponse({ ...SESION, socketUrl: SOCKET_URL }, 200);
      if (url === '/api/avatar-reports') return jsonResponse({ ok: true, ref: 'U16' }, 200);
      return jsonResponse({}, 404);
    });
    initMock.mockImplementation(async (getToken) => {
      await getToken();
      return fakeInstance;
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  async function startVideo(): Promise<HTMLElement> {
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    return (await screen.findByTestId('napster-avatar-live')) as HTMLElement;
  }

  it('en reposo no observa ni acopla', () => {
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    expect(screen.getByTestId('napster-avatar')).toBeInTheDocument();
    expect(ioInstances).toBe(0);
    expect(document.querySelector('.napster-docked')).toBeNull();
  });

  it('al salir de la vista acopla y reserva el lugar original', async () => {
    const card = await startVideo();
    expect(ioInstances).toBe(1);
    expect(card.classList.contains('napster-docked')).toBe(false);
    Object.defineProperty(card, 'offsetHeight', { configurable: true, value: 600 });
    const host = screen.getByTestId('napster-dock-host') as HTMLElement;
    host.scrollIntoView = vi.fn();
    dockOut();
    expect(card.classList.contains('napster-docked')).toBe(true);
    expect(host.style.height).toBe('600px');
    expect(card).toHaveAttribute('aria-label', 'Guía en vivo');
    expect(card).not.toHaveAttribute('aria-labelledby');
  });

  it('al volver a verse se desacopla y libera la reserva', async () => {
    const card = await startVideo();
    Object.defineProperty(card, 'offsetHeight', { configurable: true, value: 600 });
    const host = screen.getByTestId('napster-dock-host') as HTMLElement;
    dockOut();
    expect(card.classList.contains('napster-docked')).toBe(true);
    dockIn();
    expect(card.classList.contains('napster-docked')).toBe(false);
    expect(host.style.height).toBe('');
    expect(card).not.toHaveAttribute('aria-label');
  });

  it('acoplar y desacoplar no remontan: init una vez y mismo nodo', async () => {
    const card = await startVideo();
    const video = screen.getByTestId('napster-avatar-video');
    Object.defineProperty(card, 'offsetHeight', { configurable: true, value: 600 });
    expect(initMock).toHaveBeenCalledTimes(1);
    dockOut();
    dockIn();
    dockOut();
    expect(initMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('napster-avatar-video')).toBe(video);
    expect(video.isConnected).toBe(true);
  });

  it('acoplar y desacoplar no desplazan la página (U15)', async () => {
    await startVideo();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    dockOut();
    dockIn();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it('al tocar la mini vuelve a la tarjeta; los botones no vuelven', async () => {
    const card = await startVideo();
    Object.defineProperty(card, 'offsetHeight', { configurable: true, value: 600 });
    const host = screen.getByTestId('napster-dock-host') as HTMLElement;
    host.scrollIntoView = vi.fn();
    dockOut();
    fireEvent.click(screen.getByTestId('napster-mic'));
    expect(host.scrollIntoView).not.toHaveBeenCalled();
    fireEvent.click(card);
    expect(host.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'smooth' });
    (host.scrollIntoView as ReturnType<typeof vi.fn>).mockClear();
    fireEvent.click(screen.getByTestId('napster-dock-back'));
    expect(host.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'smooth' });
  });

  it('la vuelta respeta reducir-movimiento', async () => {
    const card = await startVideo();
    Object.defineProperty(card, 'offsetHeight', { configurable: true, value: 600 });
    const host = screen.getByTestId('napster-dock-host') as HTMLElement;
    host.scrollIntoView = vi.fn();
    dockOut();
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockReturnValue({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }),
    );
    fireEvent.click(card);
    expect(host.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'auto' });
  });

  it('en inglés la mini se llama Live guide', async () => {
    localStorage.setItem('fp_locale', 'en');
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    const card = (await screen.findByTestId('napster-avatar-live')) as HTMLElement;
    Object.defineProperty(card, 'offsetHeight', { configurable: true, value: 600 });
    dockOut();
    expect(card).toHaveAttribute('aria-label', 'Live guide');
    expect(screen.getByTestId('napster-dock-back')).toHaveTextContent('Back');
  });

  it('el modo texto que aún conecta también se acopla', async () => {
    // NAP-U16: el estado real del visual es «Conectando el chat…» (texto sin
    // socket abierto); dockKey debe cubrirlo igual que el chat listo.
    render(
      <I18nProvider>
        <NapsterAvatar previewUrl="https://ejemplo.test/elena.jpg" />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-read'));
    const card = (await screen.findByTestId('napster-avatar-text')) as HTMLElement;
    expect(screen.getByText('Conectando el chat…')).toBeInTheDocument();
    Object.defineProperty(card, 'offsetHeight', { configurable: true, value: 500 });
    dockOut();
    expect(card.classList.contains('napster-docked')).toBe(true);
    expect(card).toHaveAttribute('aria-label', 'Guía en vivo');
    expect(ioInstances).toBe(1);
  });

  it('en modo texto la mini conserva cara, última línea y Terminar', async () => {
    render(
      <I18nProvider>
        <NapsterAvatar previewUrl="https://ejemplo.test/elena.jpg" />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-read'));
    const card = (await screen.findByTestId('napster-avatar-text')) as HTMLElement;
    expect(sockets).toHaveLength(1);
    act(() => {
      sockets[0]?.simulateOpen();
      sockets[0]?.simulateMessage({
        event: 'message_received',
        data: { message: { action: 'completed', content: 'Hola, soy tu guía', role: 'assistant' } },
      });
    });
    expect(await screen.findByText('Hola, soy tu guía')).toBeInTheDocument();
    expect(initMock).not.toHaveBeenCalled();
    Object.defineProperty(card, 'offsetHeight', { configurable: true, value: 500 });
    dockOut();
    expect(card.classList.contains('napster-docked')).toBe(true);
    expect(screen.getByTestId('napster-mini-face')).toHaveAttribute('src', 'https://ejemplo.test/elena.jpg');
    expect(screen.getByTestId('napster-avatar-end')).toHaveTextContent('Terminar');
    expect(screen.getByTestId('napster-dock-back')).toBeInTheDocument();
  });
});

describe('guía antes del formulario en celular (NAP-U16 pieza 2)', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    window.history.replaceState({}, '', '/');
    Element.prototype.scrollIntoView = vi.fn();
    initMock.mockImplementation(async (getToken) => {
      await getToken();
      return fakeInstance;
    });
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('la portada marca la creación para subir la guía en celular', async () => {
    vi.spyOn(api, 'getPortalEvents').mockResolvedValue({ events: [] });
    vi.spyOn(api, 'getAvatars').mockResolvedValue({ avatars: [] } as never);
    vi.spyOn(api, 'createAvatarSession').mockResolvedValue(SESION as never);
    render(
      <I18nProvider>
        <PortalLandingView onNavigateRegister={vi.fn()} onNavigateLogin={vi.fn()} />
      </I18nProvider>,
    );
    expect(screen.getByTestId('portal-hero').className).not.toContain('portal-hero-creating');
    fireEvent.click(screen.getByTestId('portal-hero-create'));
    expect(await screen.findByTestId('interview-panel')).toBeInTheDocument();
    expect(screen.getByTestId('portal-hero').className).toContain('portal-hero-creating');
    const portalCss = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '..', 'styles', 'portal-landing.css'),
      'utf8',
    );
    expect(portalCss).toContain('.portal-hero-creating .portal-hero-avatar');
    expect(portalCss).toContain('order: -1');
    // NAP-U16: ordena todo el rango apilado; la rejilla de dos columnas
    // empieza en 900 px, así que la tableta de 768 también lo necesita.
    expect(portalCss).toContain('@media (max-width: 899px)');
  });

  it('en /create la guía va en la primera columna del grid', () => {
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse({}, 404));
    vi.stubGlobal('fetch', fetchMock);
    render(
      <I18nProvider>
        <CreateInterviewPanel
          layout="page"
          onDone={vi.fn()}
          onCancel={vi.fn()}
          onShowToast={vi.fn()}
          avatar={<div data-testid="fake-guide">guía</div>}
        />
      </I18nProvider>,
    );
    const grid = document.querySelector('.interview-grid') as HTMLElement;
    expect(grid).not.toBeNull();
    const first = grid.children[0] as HTMLElement;
    expect(first.className).toContain('interview-avatar');
    expect(first.querySelector('[data-testid="fake-guide"]')).not.toBeNull();
  });

  it('en la invitación la guía va antes del formulario', async () => {
    const capsNone: Capabilities = {
      paypal: false,
      paypalClientId: null,
      paymentProvider: 'none',
      sandbox: true,
      email: false,
      avatar: false,
    };
    const event: FiestaEvent = {
      id: 'evt-u16',
      slug: 'asado-u16',
      title: 'Asado U16',
      template: 'comida',
      meal: 'cena',
      description: 'Nos vemos.',
      startsAt: '2026-12-15T19:00:00.000Z',
      endsAt: '2026-12-15T23:00:00.000Z',
      location: 'Quito',
      includes: [],
      agenda: [],
      priceCents: 1500,
      capacity: 12,
      goalCents: null,
      minimumCents: null,
      confirmed: false,
      collectedCents: 0,
      confirmedPeople: 0,
      minimumReached: false,
      createdAt: '2026-10-20T00:00:00Z',
      paymentProvider: 'none',
      paymentMethods: 'Transfiere al 099-123',
      guestList: 'participants',
    };
    const guest: Guest = {
      id: 'g-u16',
      name: 'Invitada',
      status: 'yes',
      companions: 1,
      paidCents: 0,
      dueCents: 0,
    };
    vi.spyOn(api, 'getEventBySlug').mockResolvedValue({ event, guest });
    vi.spyOn(api, 'getGuestList').mockResolvedValue({ guests: [] });
    render(
      <I18nProvider>
        <PublicInviteView slug="asado-u16" capabilities={capsNone} onShowToast={vi.fn()} onNavigateHome={vi.fn()} />
      </I18nProvider>,
    );
    await screen.findByTestId('direct-payment-card');
    const shell = document.querySelector('.invite-shell') as HTMLElement;
    expect(shell).not.toBeNull();
    const first = shell.children[0] as HTMLElement;
    expect(first.classList.contains('napster-card') || first.querySelector('.napster-card') !== null).toBe(true);
  });
});

describe('sticky, destinos y foco (NAP-U16 piezas 3, 4 y 6)', () => {
  it('la columna de la guía es sticky donde hay dos columnas', () => {
    const interviewCss = css('create-interview.css');
    expect(interviewCss).toContain('.interview-avatar');
    expect(interviewCss).toContain('position: sticky');
    expect(interviewCss).toContain('position: static');
    const portalCss = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '..', 'styles', 'portal-landing.css'),
      'utf8',
    );
    expect(portalCss).toContain('.portal-hero-avatar');
    expect(portalCss).toContain('@media (min-width: 900px)');
  });

  it('los destinos quedan bajo la mini guía y el foco nunca se tapa', () => {
    const avatarCss = css('napster-avatar.css');
    expect(avatarCss).toContain('[data-guide]');
    expect(avatarCss).toContain('scroll-margin-top: 140px');
    expect(avatarCss).toContain('scroll-margin-top: 24px');
    expect(avatarCss).toContain(':has(.napster-card.napster-docked)');
    expect(avatarCss).toContain('scroll-padding-top: 140px');
    expect(avatarCss).toContain('scroll-padding-top: 24px');
  });

  it('la mini guía es fija, compacta y respeta reducir-movimiento', () => {
    const avatarCss = css('napster-avatar.css');
    expect(avatarCss).toContain('.napster-card.napster-docked');
    expect(avatarCss).toContain('position: fixed');
    expect(avatarCss).toContain('max-height: 130px');
    expect(avatarCss).toContain('width: 240px');
    expect(avatarCss).toContain('napster-dock-in');
    expect(avatarCss).toContain('@media (prefers-reduced-motion: reduce)');
  });
});
