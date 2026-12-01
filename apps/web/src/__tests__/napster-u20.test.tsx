/**
 * NAP-U20 — etiqueta IA en avatares sin sesión (foco de la portada y nota
 * común del selector) y nombre de la política como enlace único en el
 * diálogo de consentimiento. Sin red real: API mockeada.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { api, type AvatarCatalogItem } from '../api/client';
import { PortalLandingView } from '../views/PortalLandingView';
import { NapsterAvatar } from '../components/avatar/NapsterAvatar';
import { AvatarPicker } from '../components/avatar/AvatarPicker';

vi.mock('@touchcastllc/napster-companion-api', () => ({
  NapsterCompanionApiSdk: { init: vi.fn() },
  DataChannelMessageType: { SEND_MESSAGE: 'send_message', FUNCTION_CALL_OUTPUT: 'send_function_output' },
}));

// NAP-U19.3: jsdom no implementa showModal/close; espejo mínimo para el diálogo.
if (typeof HTMLDialogElement !== 'undefined') {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement): void {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement): void {
    this.removeAttribute('open');
  };
}

const AVATARS: AvatarCatalogItem[] = [
  {
    id: 'elena',
    firstName: 'Elena',
    displayName: 'Elena Navarro',
    gender: 'female',
    previewUrl: 'https://img.test/e.jpg',
    loopUrl: null,
    tags: ['fiesta'],
    default: true,
  },
  {
    id: 'marco',
    firstName: 'Marco',
    displayName: 'Marco Paz',
    gender: 'male',
    previewUrl: 'https://img.test/m.jpg',
    loopUrl: null,
    tags: ['karaoke'],
    default: false,
  },
];

function setLocale(locale: 'es' | 'en'): void {
  localStorage.setItem('fp_locale', locale);
}

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  setLocale('es');
  window.history.replaceState({}, '', '/');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

describe('etiqueta IA sin sesión (NAP-U20 pieza 1)', () => {
  it('la portada muestra la etiqueta en español sin conversar', async () => {
    vi.spyOn(api, 'getPortalEvents').mockResolvedValue({ events: [] });
    vi.spyOn(api, 'getAvatars').mockResolvedValue({ avatars: [] });
    render(
      <I18nProvider>
        <PortalLandingView onNavigateRegister={vi.fn()} onNavigateLogin={vi.fn()} />
      </I18nProvider>,
    );
    expect(await screen.findByTestId('portal-avatar-spotlight')).toBeInTheDocument();
    expect(screen.queryByTestId('napster-avatar')).toBeNull();
    expect(screen.getByTestId('portal-avatar-ai-label')).toHaveTextContent('Contenido generado con IA');
  });

  it('la portada muestra la etiqueta en inglés sin conversar', async () => {
    setLocale('en');
    vi.spyOn(api, 'getPortalEvents').mockResolvedValue({ events: [] });
    vi.spyOn(api, 'getAvatars').mockResolvedValue({ avatars: [] });
    render(
      <I18nProvider>
        <PortalLandingView onNavigateRegister={vi.fn()} onNavigateLogin={vi.fn()} />
      </I18nProvider>,
    );
    expect(await screen.findByTestId('portal-avatar-spotlight')).toBeInTheDocument();
    expect(screen.getByTestId('portal-avatar-ai-label')).toHaveTextContent('AI-generated content');
  });

  it('el selector lleva una sola nota común sobre las tarjetas', () => {
    render(
      <I18nProvider>
        <AvatarPicker avatars={AVATARS} selectedId="elena" sessionActive={false} onSelect={vi.fn()} />
      </I18nProvider>,
    );
    const note = screen.getByTestId('avatar-picker-ai-note');
    expect(note).toHaveTextContent('Contenido generado con IA');
    expect(screen.getByTestId('avatar-picker').contains(note)).toBe(true);
  });
});

describe('política como enlace único (NAP-U20 pieza 2)', () => {
  it('el nombre sale una sola vez y es el enlace, en español', () => {
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    const label = screen.getByTestId('napster-consent-label');
    expect(label.textContent?.match(/Política de privacidad/g)).toHaveLength(1);
    const link = screen.getByTestId('napster-consent-policy');
    expect(link).toHaveTextContent('Política de privacidad');
    expect(link).toHaveAttribute('href', '/privacidad');
    expect(label.contains(link)).toBe(true);
  });

  it('el nombre sale una sola vez y es el enlace, en inglés', () => {
    setLocale('en');
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-avatar-start'));
    const label = screen.getByTestId('napster-consent-label');
    expect(label.textContent?.match(/Privacy Policy/g)).toHaveLength(1);
    const link = screen.getByTestId('napster-consent-policy');
    expect(link).toHaveTextContent('Privacy Policy');
    expect(link).toHaveAttribute('href', '/privacy');
    expect(label.contains(link)).toBe(true);
  });
});
