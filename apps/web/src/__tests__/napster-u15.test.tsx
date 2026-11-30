/**
 * NAP-U15 — tras pulsar «Conoce Somos Panas» la ventana no se mueve sola: el
 * clic no centra el botón, onOpen solo desplaza con la tarjeta fuera de
 * pantalla (block nearest), los focus() del SDK no desplazan y la tarjeta
 * reserva su alto desde «Conectando…». Sin red real: API y SDK mockeados.
 */
import React from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NapsterCompanionApiSdk,
  type NapsterCompanionApiConfig,
  type NapsterCompanionApiInstance,
} from '@touchcastllc/napster-companion-api';
import { I18nProvider } from '../i18n/I18nContext';
import { api } from '../api/client';
import { PortalLandingView } from '../views/PortalLandingView';
import { NapsterAvatar } from '../components/avatar/NapsterAvatar';
import { openAvatar } from '../components/avatar/avatar-open';
import { installSdkNoScrollFocus } from '../components/avatar/sdk-focus-guard';
import { isFullyOnScreen } from '../guide/scroll-visibility';
import {
  GUIDE_SHOW_EVENT,
  registerGuideNavigator,
  showOnScreen,
} from '../guide/showOnScreen';
import { startGuideScroll } from '../guide/step-preview';

vi.mock('@touchcastllc/napster-companion-api', () => ({
  NapsterCompanionApiSdk: { init: vi.fn() },
  DataChannelMessageType: { SEND_MESSAGE: 'send_message', FUNCTION_CALL_OUTPUT: 'send_function_output' },
}));

const initMock = vi.mocked(NapsterCompanionApiSdk.init);

const SESION_PUBLICA = {
  token: 'tok-u15-publica',
  handle: '123e4567-e89b-12d3-a456-426614174001',
  visitor: 'public',
  lang: 'es',
  agent: 'default',
};

const fakeInstance = {
  destroy: vi.fn(),
  sendCommand: vi.fn(),
} as unknown as NapsterCompanionApiInstance;

function domRect(top: number, height: number, left = 0, width = 300): DOMRect {
  return {
    top,
    bottom: top + height,
    height,
    left,
    right: left + width,
    width,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('el clic en Conoce no centra el botón (NAP-U15 pieza 1)', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    window.history.replaceState({}, '', '/');
    vi.spyOn(api, 'getPortalEvents').mockResolvedValue({ events: [] });
    vi.spyOn(api, 'getAvatars').mockResolvedValue({ avatars: [] } as never);
    vi.spyOn(api, 'createAvatarSession').mockResolvedValue(SESION_PUBLICA as never);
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

  it('el botón Conoce nunca recibe scrollIntoView', async () => {
    render(
      <I18nProvider>
        <PortalLandingView onNavigateRegister={vi.fn()} onNavigateLogin={vi.fn()} />
      </I18nProvider>,
    );
    const meet = screen.getByTestId('portal-hero-meet');
    meet.scrollIntoView = vi.fn();
    fireEvent.click(meet);
    expect(await screen.findByTestId('napster-avatar-live')).toBeTruthy();
    expect(meet.scrollIntoView).not.toHaveBeenCalled();
  });
});

describe('onOpen solo desplaza con la tarjeta fuera de pantalla (NAP-U15 pieza 2)', () => {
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
    localStorage.clear();
  });

  it('con la tarjeta visible no desplaza', () => {
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    const card = screen.getByTestId('napster-avatar') as HTMLElement;
    expect(isFullyOnScreen(card)).toBe(false);
    card.getBoundingClientRect = () => domRect(100, 200);
    expect(isFullyOnScreen(card)).toBe(true);
    card.scrollIntoView = vi.fn();
    act(() => openAvatar());
    expect(card.scrollIntoView).not.toHaveBeenCalled();
  });

  it('con la tarjeta fuera desplaza con block nearest', () => {
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    const card = screen.getByTestId('napster-avatar') as HTMLElement;
    card.getBoundingClientRect = () => domRect(2000, 200);
    expect(isFullyOnScreen(card)).toBe(false);
    card.scrollIntoView = vi.fn();
    act(() => openAvatar());
    expect(card.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  });
});

describe('los focus() del SDK no desplazan (NAP-U15 pieza 3)', () => {
  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('fuerza preventScroll en elementos del SDK y deja los demás', () => {
    const container = document.createElement('div');
    container.setAttribute('data-testid', 'sdk-root');
    document.body.appendChild(container);
    const spy = vi.spyOn(HTMLElement.prototype, 'focus');
    const uninstall = installSdkNoScrollFocus(container);
    try {
      const inside = document.createElement('button');
      inside.textContent = 'dentro';
      container.appendChild(inside);
      inside.focus();
      expect(spy).toHaveBeenLastCalledWith({ preventScroll: true });
      expect(document.activeElement).toBe(inside);

      const permission = document.createElement('button');
      permission.id = 'np_companion-mic-permission-primary';
      permission.textContent = 'permiso';
      document.body.appendChild(permission);
      permission.focus();
      expect(spy).toHaveBeenLastCalledWith({ preventScroll: true });
      expect(document.activeElement).toBe(permission);

      spy.mockClear();
      const plain = document.createElement('button');
      plain.textContent = 'fuera';
      document.body.appendChild(plain);
      plain.focus();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenLastCalledWith(undefined);
      expect(document.activeElement).toBe(plain);
    } finally {
      uninstall();
      spy.mockRestore();
    }
  });

  it('se instala con la sesión y se retira al desmontar', async () => {
    const original = HTMLElement.prototype.focus;
    vi.spyOn(api, 'getPortalEvents').mockResolvedValue({ events: [] });
    vi.spyOn(api, 'getAvatars').mockResolvedValue({ avatars: [] } as never);
    vi.spyOn(api, 'createAvatarSession').mockResolvedValue(SESION_PUBLICA as never);
    Element.prototype.scrollIntoView = vi.fn();
    initMock.mockImplementation(async (getToken) => {
      await getToken();
      return fakeInstance;
    });
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    render(
      <I18nProvider>
        <PortalLandingView onNavigateRegister={vi.fn()} onNavigateLogin={vi.fn()} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('portal-hero-meet'));
    expect(await screen.findByTestId('napster-avatar-live')).toBeTruthy();
    expect(HTMLElement.prototype.focus).not.toBe(original);
    cleanup();
    expect(HTMLElement.prototype.focus).toBe(original);
  });
});

describe('la guía no centra lo que ya se ve (NAP-U15 pieza 1)', () => {
  const fixtures: HTMLElement[] = [];

  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
  });

  afterEach(() => {
    for (const fixture of fixtures.splice(0)) fixture.remove();
    cleanup();
    registerGuideNavigator(null);
    localStorage.clear();
  });

  it('show_on_screen resalta sin desplazar un objetivo visible', async () => {
    registerGuideNavigator({ navigate: () => undefined, getCurrentPage: () => 'demo' });
    const fixture = document.createElement('section');
    fixture.setAttribute('data-guide', 'myDemos');
    fixture.textContent = 'Mis demos';
    fixture.getBoundingClientRect = () => domRect(100, 40);
    fixture.scrollIntoView = vi.fn();
    document.body.appendChild(fixture);
    fixtures.push(fixture);
    const seen: Event[] = [];
    const onShow = (event: Event): void => {
      seen.push(event);
    };
    document.addEventListener(GUIDE_SHOW_EVENT, onShow);
    try {
      const result = await showOnScreen({ target: 'myDemos' });
      expect(result).toEqual({ ok: true, page: 'demo', target: 'myDemos' });
      expect(fixture.scrollIntoView).not.toHaveBeenCalled();
      expect(seen).toHaveLength(1);
    } finally {
      document.removeEventListener(GUIDE_SHOW_EVENT, onShow);
    }
  });

  it('el desplazamiento centrado se salta lo visible y conserva lo oculto', () => {
    const visible = document.createElement('button');
    visible.textContent = 'visible';
    visible.getBoundingClientRect = () => domRect(100, 40);
    visible.scrollIntoView = vi.fn();
    document.body.appendChild(visible);
    fixtures.push(visible);
    startGuideScroll({ target: visible, reducedMotion: false, mobile: false });
    expect(visible.scrollIntoView).not.toHaveBeenCalled();

    const hidden = document.createElement('button');
    hidden.textContent = 'oculto';
    hidden.getBoundingClientRect = () => domRect(2000, 40);
    hidden.scrollIntoView = vi.fn();
    document.body.appendChild(hidden);
    fixtures.push(hidden);
    startGuideScroll({ target: hidden, reducedMotion: false, mobile: false });
    expect(hidden.scrollIntoView).toHaveBeenCalledWith(
      expect.objectContaining({ block: 'center', inline: 'center' }),
    );
  });
});

describe('la tarjeta reserva su alto desde Conectando (NAP-U15 pieza 4)', () => {
  const fetchMock = vi.fn();
  let capturedConfig: NapsterCompanionApiConfig | null = null;

  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    fetchMock.mockReset();
    capturedConfig = null;
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    vi.stubGlobal('fetch', fetchMock);
    Element.prototype.scrollIntoView = vi.fn();
    window.history.replaceState({}, '', '/');
    fetchMock.mockImplementation(async (url: unknown) => {
      if (url === '/api/avatar-session') return jsonResponse(SESION_PUBLICA, 200);
      if (url === '/api/avatar-reports') return jsonResponse({ ok: true, ref: 'U15' }, 200);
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
  });

  it('la fila de conexión reserva su sitio cuando llega el video', async () => {
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    await screen.findByTestId('napster-avatar-video');
    expect(screen.getByTestId('napster-avatar-progress')).toBeInTheDocument();
    act(() => {
      capturedConfig?.onSessionStatusChange?.('readyVideo');
    });
    const progress = await screen.findByTestId('napster-avatar-progress');
    const row = progress.closest('.napster-connecting') as HTMLElement | null;
    expect(row).not.toBeNull();
    expect(row).toHaveClass('napster-connecting-hidden');
    expect(row).toHaveAttribute('aria-hidden', 'true');
  });

  it('los estilos reservan subtítulos y desactivan el anclaje', () => {
    const cssPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'styles', 'napster-avatar.css');
    const css = readFileSync(cssPath, 'utf8');
    expect(css).toContain('overflow-anchor: none');
    expect(css).toContain('min-height: 12rem');
    expect(css).toContain('.napster-connecting-hidden');
    expect(css).toContain('visibility: hidden');
  });
});
