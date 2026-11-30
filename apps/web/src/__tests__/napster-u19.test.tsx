/**
 * NAP-U19 — cumplimiento legal de la demo (LOPDP): aviso conceptual que se
 * cierra y reaparece en sesion nueva, consentimiento antes de cualquier
 * sesion de la guia, rutas /privacidad y /privacy con las 10 secciones,
 * pie con enlace, etiqueta de IA y «Borrar mis datos» con los dos DELETE.
 * Sin red real: API, SDK y fetch mockeados.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NapsterCompanionApiSdk,
  type NapsterCompanionApiInstance,
} from '@touchcastllc/napster-companion-api';
import { I18nProvider } from '../i18n/I18nContext';
import { api } from '../api/client';
import { App } from '../App';
import { NapsterAvatar } from '../components/avatar/NapsterAvatar';
import { HostAvatar } from '../components/avatar/HostAvatar';
import { EventAvatarSection } from '../components/avatar/EventAvatarSection';
import { DemoNotice } from '../components/legal/DemoNotice';
import { LegalFooter } from '../components/legal/LegalFooter';
import { DeleteMyDataCard } from '../components/dashboard/DeleteMyDataCard';
import { RecoveryEmailCard } from '../components/dashboard/RecoveryEmailCard';
import { PrivacyView } from '../views/PrivacyView';
import { PortalLandingView } from '../views/PortalLandingView';
import { PublicInviteView } from '../views/PublicInviteView';
import { CONSENT_KEY } from '../components/avatar/consent';
import { openAvatar } from '../components/avatar/avatar-open';
import { privacyHref } from '../lib/privacidad';
import type { FiestaEvent } from '../types';

vi.mock('@touchcastllc/napster-companion-api', () => ({
  NapsterCompanionApiSdk: { init: vi.fn() },
  DataChannelMessageType: { SEND_MESSAGE: 'send_message', FUNCTION_CALL_OUTPUT: 'send_function_output' },
}));

const initMock = vi.mocked(NapsterCompanionApiSdk.init);

const SESION = {
  token: 'tok-u19',
  handle: '123e4567-e89b-12d3-a456-426614174019',
  visitor: 'public',
  lang: 'es',
  agent: 'default',
};

const SECCIONES = [
  'responsable',
  'datos',
  'finalidad',
  'destinatarios',
  'plazos',
  'derechos',
  'edad',
  'ia',
  'cookies',
  'cambios',
];

function eventFixture(): FiestaEvent {
  return {
    id: 'evt-u19',
    slug: 'asado-u19',
    title: 'Asado U19',
    template: 'casa',
    meal: 'cena',
    description: 'Invitacion de prueba',
    startsAt: '2026-12-05T18:00:00Z',
    endsAt: '2026-12-05T22:00:00Z',
    location: 'Quito',
    includes: [],
    agenda: [],
    priceCents: 0,
    capacity: 10,
    goalCents: 0,
    minimumCents: 0,
    confirmed: false,
    collectedCents: 0,
    confirmedPeople: 0,
    paidPeople: 0,
    minimumReached: true,
    createdAt: '2026-11-30T09:00:00Z',
    fundingStatus: 'open',
    fundingDeadlineAt: null,
    organizerName: 'Ana Org',
    theme: 'mesa',
    paymentProvider: 'none',
  } as FiestaEvent;
}

function giveConsent(): void {
  localStorage.setItem(CONSENT_KEY, JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
}

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('fp_locale', 'es');
  window.history.replaceState({}, '', '/');
  Element.prototype.scrollIntoView = vi.fn();
  initMock.mockImplementation(async (getToken) => {
    await getToken();
    return { destroy: vi.fn(), sendCommand: vi.fn() } as unknown as NapsterCompanionApiInstance;
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  document.body.classList.remove('sp-tema-body');
});

describe('aviso de demo en todas las paginas (NAP-U19 pieza 1)', () => {
  it('muestra el texto exacto con enlace y se cierra hasta la visita nueva', () => {
    render(
      <I18nProvider>
        <DemoNotice />
      </I18nProvider>,
    );
    expect(screen.getByTestId('demo-notice-text')).toHaveTextContent(
      'Demo conceptual. Somos Panas es un prototipo creado para el Napster API Ignite Hackathon.',
    );
    const link = screen.getByTestId('demo-notice-link');
    expect(link).toHaveTextContent('Política de privacidad');
    expect(link).toHaveAttribute('href', '/privacidad');
    fireEvent.click(screen.getByTestId('demo-notice-close'));
    expect(screen.queryByTestId('demo-notice')).toBeNull();
    expect(sessionStorage.getItem('sp_demo_notice_v1')).toBe('1');
    // Nueva visita: sin la marca de sessionStorage el aviso vuelve.
    sessionStorage.clear();
    render(
      <I18nProvider>
        <DemoNotice />
      </I18nProvider>,
    );
    expect(screen.getByTestId('demo-notice')).toBeInTheDocument();
  });

  it('en ingles muestra el texto exacto con su enlace', () => {
    localStorage.setItem('fp_locale', 'en');
    render(
      <I18nProvider>
        <DemoNotice />
      </I18nProvider>,
    );
    expect(screen.getByTestId('demo-notice-text')).toHaveTextContent(
      'Concept demo. Somos Panas is a prototype built for the Napster API Ignite Hackathon.',
    );
    const link = screen.getByTestId('demo-notice-link');
    expect(link).toHaveTextContent('Privacy policy');
    expect(link).toHaveAttribute('href', '/privacy');
  });

  it('el enlace es absoluto en subdominios de reunion', () => {
    expect(privacyHref('es', 'asado.somospanas.com')).toBe('https://somospanas.com/privacidad');
    expect(privacyHref('en', 'asado.somospanas.com')).toBe('https://somospanas.com/privacy');
    expect(privacyHref('es', 'somospanas.com')).toBe('/privacidad');
    expect(privacyHref('en', 'localhost')).toBe('/privacy');
  });
});

describe('consentimiento antes de la guia (NAP-U19 pieza 3)', () => {
  it('sin consentimiento el reposo es la casilla sin marcar y Continuar desactivado', () => {
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    expect(screen.getByTestId('napster-consent-step')).toBeInTheDocument();
    const check = screen.getByTestId('napster-consent-check') as HTMLInputElement;
    expect(check.checked).toBe(false);
    expect(screen.getByTestId('napster-consent-label')).toHaveTextContent(
      'Acepto que Somos Panas y Napster procesen mi foto, voz y video para esta demo, según la Política de privacidad.',
    );
    expect(screen.getByTestId('napster-consent-policy')).toHaveAttribute('href', '/privacidad');
    expect(screen.getByTestId('napster-consent-continue')).toBeDisabled();
    expect(screen.getByTestId('napster-consent-continue')).toHaveTextContent('Continuar');
  });

  it('sin consentimiento, «Conoce» monta la tarjeta sin llamar a la API ni al SDK', async () => {
    vi.spyOn(api, 'getPortalEvents').mockResolvedValue({ events: [] });
    vi.spyOn(api, 'getAvatars').mockResolvedValue({ avatars: [] });
    const createSession = vi.spyOn(api, 'createAvatarSession');
    render(
      <I18nProvider>
        <PortalLandingView onNavigateRegister={vi.fn()} onNavigateLogin={vi.fn()} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('portal-hero-meet'));
    expect(await screen.findByTestId('napster-consent-step')).toBeInTheDocument();
    expect(createSession).not.toHaveBeenCalled();
    expect(initMock).not.toHaveBeenCalled();
  });

  it('con consentimiento, «Conoce» si inicia la sesion', async () => {
    giveConsent();
    vi.spyOn(api, 'getPortalEvents').mockResolvedValue({ events: [] });
    vi.spyOn(api, 'getAvatars').mockResolvedValue({ avatars: [] });
    vi.spyOn(api, 'createAvatarSession').mockResolvedValue(SESION as never);
    render(
      <I18nProvider>
        <PortalLandingView onNavigateRegister={vi.fn()} onNavigateLogin={vi.fn()} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('portal-hero-meet'));
    expect(await screen.findByTestId('napster-avatar-live')).toBeInTheDocument();
    expect(api.createAvatarSession).toHaveBeenCalled();
    expect(initMock).toHaveBeenCalled();
  });

  it('al continuar, el mismo clic guarda la marca con fecha e inicia video', async () => {
    vi.spyOn(api, 'createAvatarSession').mockResolvedValue(SESION as never);
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('napster-consent-check'));
    expect(screen.getByTestId('napster-consent-continue')).toBeEnabled();
    fireEvent.click(screen.getByTestId('napster-consent-continue'));
    expect(await screen.findByTestId('napster-avatar-live')).toBeInTheDocument();
    const stored = JSON.parse(localStorage.getItem(CONSENT_KEY) ?? 'null') as { date?: unknown } | null;
    expect(typeof stored?.date).toBe('string');
    expect(api.createAvatarSession).toHaveBeenCalled();
  });

  it('el modo texto tambien exige la casilla', async () => {
    vi.spyOn(api, 'createAvatarSession').mockResolvedValue({ ...SESION, socketUrl: 'wss://x.test/s' } as never);
    // Socket que nunca abre: el chat queda en «Conectando» sin red real.
    vi.stubGlobal(
      'WebSocket',
      class {
        static OPEN = 1;
        readyState = 0;
        onopen: (() => void) | null = null;
        onmessage: unknown = null;
        onerror: unknown = null;
        onclose: unknown = null;
        send(): void {}
        close(): void {}
      },
    );
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    expect(screen.getByTestId('napster-avatar-read')).toBeDisabled();
    fireEvent.click(screen.getByTestId('napster-consent-check'));
    fireEvent.click(screen.getByTestId('napster-avatar-read'));
    expect(await screen.findByTestId('napster-avatar-text')).toBeInTheDocument();
    expect(localStorage.getItem(CONSENT_KEY)).not.toBeNull();
  });

  it('si «Continuar» queda fuera, el aviso desplaza una vez y enfoca la casilla (NAP-U19.2)', () => {
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    const check = screen.getByTestId('napster-consent-check') as HTMLElement;
    const cont = screen.getByTestId('napster-consent-continue') as HTMLElement;
    const rect = (top: number, bottom: number): DOMRect =>
      ({ top, bottom, left: 8, right: 300, width: 292, height: bottom - top, x: 8, y: top }) as DOMRect;
    check.getBoundingClientRect = () => rect(100, 130);
    cont.getBoundingClientRect = () => rect(900, 950);
    const scrollCheck = vi.fn();
    const scrollCont = vi.fn();
    check.scrollIntoView = scrollCheck;
    cont.scrollIntoView = scrollCont;
    openAvatar();
    expect(scrollCont).toHaveBeenCalledTimes(1);
    expect(scrollCont).toHaveBeenCalledWith({ block: 'nearest' });
    expect(scrollCheck).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(check);
  });

  it('si paso y botón ya se ven, el aviso no desplaza pero enfoca la casilla (NAP-U19.2)', () => {
    render(
      <I18nProvider>
        <NapsterAvatar />
      </I18nProvider>,
    );
    const check = screen.getByTestId('napster-consent-check') as HTMLElement;
    const cont = screen.getByTestId('napster-consent-continue') as HTMLElement;
    const rect = (top: number, bottom: number): DOMRect =>
      ({ top, bottom, left: 8, right: 300, width: 292, height: bottom - top, x: 8, y: top }) as DOMRect;
    check.getBoundingClientRect = () => rect(100, 130);
    cont.getBoundingClientRect = () => rect(200, 250);
    const scrollCheck = vi.fn();
    const scrollCont = vi.fn();
    check.scrollIntoView = scrollCheck;
    cont.scrollIntoView = scrollCont;
    openAvatar();
    expect(scrollCheck).not.toHaveBeenCalled();
    expect(scrollCont).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(check);
  });

  it('la subida de foto usa el mismo texto de consentimiento', async () => {
    vi.spyOn(api, 'getEventAvatar').mockResolvedValue({ status: 'none' } as never);
    render(
      <I18nProvider>
        <EventAvatarSection slug="asado-u19" />
      </I18nProvider>,
    );
    expect(await screen.findByTestId('event-avatar-form')).toBeInTheDocument();
    expect(screen.getByTestId('event-avatar-form')).toHaveTextContent(
      'Acepto que Somos Panas y Napster procesen mi foto, voz y video para esta demo, según la Política de privacidad.',
    );
    expect(screen.getByTestId('event-avatar-submit')).toBeDisabled();
  });

  it('el correo de recuperacion explica su uso y la invitacion lleva su linea', async () => {
    vi.spyOn(api, 'getRecoveryStatus').mockResolvedValue({ contact: { state: 'none' } } as never);
    render(
      <I18nProvider>
        <RecoveryEmailCard slug="asado-u19" available />
      </I18nProvider>,
    );
    expect(await screen.findByTestId('recovery-email-purpose')).toHaveTextContent(
      'Para recuperar tu acceso y recibir avisos de tu reunión',
    );

    vi.spyOn(api, 'getEventBySlug').mockResolvedValue({ event: eventFixture(), guest: null });
    render(
      <I18nProvider>
        <PublicInviteView slug="asado-u19" capabilities={null} onShowToast={vi.fn()} onNavigateHome={vi.fn()} />
      </I18nProvider>,
    );
    expect(await screen.findByTestId('invite-privacy-line')).toHaveTextContent(
      'Tus datos solo se usan para esta reunión',
    );
    expect(screen.getByTestId('invite-privacy-link')).toHaveAttribute('href', '/privacidad');
  });
});

describe('politica /privacidad y /privacy (NAP-U19 pieza 2)', () => {
  it('en español trae las 10 secciones con {contacto} reemplazado', () => {
    render(<PrivacyView lang="es" onSwitchLanguage={vi.fn()} onNavigateHome={vi.fn()} />);
    expect(screen.getByTestId('privacy-page')).toHaveTextContent('Política de privacidad');
    for (const id of SECCIONES) {
      expect(screen.getByTestId(`privacy-section-${id}`)).toBeInTheDocument();
    }
    const body = screen.getByTestId('privacy-page').textContent ?? '';
    expect(body).toContain('hola@somospanas.com');
    expect(body).not.toContain('{contacto}');
  });

  it('en ingles trae las 10 secciones con {contacto} reemplazado', () => {
    localStorage.setItem('fp_locale', 'en');
    render(
      <I18nProvider>
        <PrivacyView lang="en" onSwitchLanguage={vi.fn()} onNavigateHome={vi.fn()} />
      </I18nProvider>,
    );
    expect(screen.getByTestId('privacy-page')).toHaveTextContent('Privacy Policy');
    for (const id of SECCIONES) {
      expect(screen.getByTestId(`privacy-section-${id}`)).toBeInTheDocument();
    }
    const body = screen.getByTestId('privacy-page').textContent ?? '';
    expect(body).toContain('hola@somospanas.com');
    expect(body).not.toContain('{contacto}');
  });

  it('cada idioma ofrece el otro y retirar borra la marca', () => {
    giveConsent();
    const onSwitch = vi.fn();
    render(
      <I18nProvider>
        <PrivacyView lang="es" onSwitchLanguage={onSwitch} onNavigateHome={vi.fn()} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('privacy-switch'));
    expect(onSwitch).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('privacy-withdraw'));
    expect(localStorage.getItem(CONSENT_KEY)).toBeNull();
    expect(screen.getByTestId('privacy-withdrawn')).toBeInTheDocument();
  });

  it('la política tiñe el body con el tema y lo limpia al salir (NAP-U19.2)', () => {
    expect(document.body.classList.contains('sp-tema-body')).toBe(false);
    const { unmount } = render(
      <I18nProvider>
        <PrivacyView lang="es" onSwitchLanguage={vi.fn()} onNavigateHome={vi.fn()} />
      </I18nProvider>,
    );
    expect(document.body.classList.contains('sp-tema-body')).toBe(true);
    unmount();
    expect(document.body.classList.contains('sp-tema-body')).toBe(false);
  });

  it('App sirve /privacidad y /privacy con aviso y pie', async () => {
    vi.spyOn(api, 'getCapabilities').mockResolvedValue({} as never);
    vi.spyOn(api, 'getOrganizerEvents').mockResolvedValue({ events: [] });
    window.history.replaceState({}, '', '/privacidad');
    render(
      <I18nProvider>
        <App />
      </I18nProvider>,
    );
    expect(await screen.findByTestId('privacy-page')).toHaveTextContent('Política de privacidad');
    expect(screen.getByTestId('demo-notice')).toBeInTheDocument();
    expect(screen.getByTestId('legal-footer-privacy')).toHaveAttribute('href', '/privacidad');
    cleanup();

    window.history.replaceState({}, '', '/privacy');
    render(
      <I18nProvider>
        <App />
      </I18nProvider>,
    );
    expect(await screen.findByTestId('privacy-page')).toHaveTextContent('Privacy Policy');
  });
});

describe('pie, etiqueta de IA y marcas (NAP-U19 piezas 2, 5 y 6)', () => {
  it('el pie enlaza la politica y la guia muestra la etiqueta', () => {
    giveConsent();
    render(
      <I18nProvider>
        <LegalFooter />
        <NapsterAvatar />
      </I18nProvider>,
    );
    const link = screen.getByTestId('legal-footer-privacy');
    expect(link).toHaveTextContent('Política de privacidad');
    expect(link).toHaveAttribute('href', '/privacidad');
    expect(screen.getByTestId('napster-ai-label')).toHaveTextContent('Contenido generado con IA');
    expect(screen.getByTestId('napster-avatar-start')).toBeInTheDocument();
  });

  it('la anfitriona del organizador muestra la etiqueta', async () => {
    vi.spyOn(api, 'getAvatars').mockResolvedValue({
      avatars: [{ id: 'elena', displayName: 'Elena', previewUrl: 'https://x.test/e.jpg', default: true }],
    } as never);
    render(
      <I18nProvider>
        <HostAvatar slug="asado-u19" currentId={null} />
      </I18nProvider>,
    );
    expect(await screen.findByTestId('host-avatar-ai-label')).toHaveTextContent('Contenido generado con IA');
  });

  it('el sello Napster sigue y no aparece Microsoft', () => {
    giveConsent();
    const { container } = render(
      <I18nProvider>
        <NapsterAvatar />
        <LegalFooter />
        <DemoNotice />
      </I18nProvider>,
    );
    expect(container.textContent ?? '').not.toMatch(/microsoft/i);
    expect(container.textContent ?? '').toContain('Napster');
  });
});

describe('«Borrar mis datos» (NAP-U19 pieza 4)', () => {
  it('pide confirmacion y llama a los dos DELETE mostrando lo borrado', async () => {
    const calls: Array<{ url: string; method?: string }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: unknown, init?: { method?: string }) => {
        calls.push({ url: String(url), method: init?.method });
        if (String(url).endsWith('/avatar')) return new Response(null, { status: 204 });
        return new Response(JSON.stringify({ contact: { state: 'none' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
    render(
      <I18nProvider>
        <DeleteMyDataCard slug="asado-u19" />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByTestId('delete-my-data-cta'));
    expect(screen.getByTestId('delete-my-data-yes')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('delete-my-data-yes'));
    await waitFor(() => expect(screen.getByTestId('delete-my-data-done')).toBeInTheDocument());
    expect(screen.getByTestId('delete-my-data-done')).toHaveTextContent('Foto del avatar borrada.');
    expect(screen.getByTestId('delete-my-data-done')).toHaveTextContent('Correo de recuperación borrado.');
    const deletes = calls.filter((call) => call.method === 'DELETE').map((call) => call.url);
    expect(deletes).toContain('/api/events/asado-u19/avatar');
    expect(deletes).toContain('/api/events/asado-u19/recovery/contact');
  });
});
