/**
 * NAP-U10 — portada: dos botones en el héroe («Crea tu reunión» dorado a
 * /create y «Conoce Somos Panas» que arranca la avatar pública con
 * NapsterAvatar en el lugar de la foto) y sección «¿Qué es Somos Panas?»
 * entre el héroe y «En tres pasos». Sin red real: API y SDK mockeados.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NapsterCompanionApiSdk,
  type NapsterCompanionApiInstance,
} from '@touchcastllc/napster-companion-api';
import { I18nProvider } from '../i18n/I18nContext';
import { PortalLandingView } from '../views/PortalLandingView';
import { consumeCreateIntent } from '../components/avatar/sessionIntent';
import { api } from '../api/client';

vi.mock('../lib/app-host', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/app-host')>()),
  readAppHostContext: () => ({ kind: 'somospanas-root' as const, isSiteHost: false, slug: null }),
}));

vi.mock('@touchcastllc/napster-companion-api', () => ({
  NapsterCompanionApiSdk: { init: vi.fn() },
  DataChannelMessageType: { SEND_MESSAGE: 'send_message', FUNCTION_CALL_OUTPUT: 'send_function_output' },
}));

const initMock = vi.mocked(NapsterCompanionApiSdk.init);

const SESION_PUBLICA = {
  token: 'tok-u10-publica',
  handle: '123e4567-e89b-12d3-a456-426614174000',
  visitor: 'public',
  lang: 'es',
  agent: 'default',
};

function mount() {
  const onNavigateCreate = vi.fn();
  const view = render(
    <I18nProvider>
      <PortalLandingView
        onNavigateRegister={vi.fn()}
        onNavigateLogin={vi.fn()}
        onNavigateCreate={onNavigateCreate}
      />
    </I18nProvider>,
  );
  return { ...view, onNavigateCreate };
}

describe('héroe con dos botones (NAP-U10)', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    window.history.replaceState({}, '', '/');
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    vi.spyOn(api, 'getPortalEvents').mockResolvedValue({ events: [] });
    vi.spyOn(api, 'createAvatarSession').mockResolvedValue(SESION_PUBLICA as never);
    Element.prototype.scrollIntoView = vi.fn();
    initMock.mockImplementation(async (getToken) => {
      await getToken();
      return { destroy: vi.fn(), sendCommand: vi.fn() } as unknown as NapsterCompanionApiInstance;
    });
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.unstubAllGlobals();
    consumeCreateIntent();
  });

  it('el dorado crea y el secundario conoce, en español', () => {
    mount();
    const hero = screen.getByTestId('portal-hero');
    expect(within(hero).getByTestId('portal-hero-create')).toHaveTextContent('Crea tu reunión');
    expect(within(hero).getByTestId('portal-hero-meet')).toHaveTextContent('Conoce Somos Panas');
    expect(within(hero).getByTestId('portal-hero-create').className).toContain('portal-btn-gold');
    expect(within(hero).getByTestId('portal-hero-meet').className).not.toContain('portal-btn-gold');
  });

  it('el dorado crea y el secundario conoce, en inglés', () => {
    localStorage.setItem('fp_locale', 'en');
    mount();
    expect(screen.getByTestId('portal-hero-create')).toHaveTextContent('Create your meetup');
    expect(screen.getByTestId('portal-hero-meet')).toHaveTextContent('Meet Somos Panas');
  });

  it('el dorado abre en línea y el secundario no navega (NAP-U12)', async () => {
    const { onNavigateCreate } = mount();
    fireEvent.click(screen.getByTestId('portal-hero-meet'));
    expect(onNavigateCreate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('portal-hero-create'));
    expect(onNavigateCreate).not.toHaveBeenCalled();
    expect(await screen.findByTestId('interview-panel')).toBeTruthy();
    expect(window.location.pathname).toBe('/');
  });

  it('sin clic no hay sesión: ni endpoint ni SDK', () => {
    mount();
    expect(screen.getByTestId('portal-avatar-spotlight')).toBeTruthy();
    expect(api.createAvatarSession).not.toHaveBeenCalled();
    expect(initMock).not.toHaveBeenCalled();
  });

  it('conocer arranca la avatar pública con el mismo clic, en el lugar de la foto', async () => {
    mount();
    fireEvent.click(screen.getByTestId('portal-hero-meet'));
    expect(await screen.findByTestId('napster-avatar-live')).toBeTruthy();
    expect(screen.queryByTestId('portal-avatar-spotlight')).toBeNull();
    expect(api.createAvatarSession).toHaveBeenCalledWith({ lang: 'es' });
    expect(initMock).toHaveBeenCalledTimes(1);
  });

  it('si falla el video, pasa a texto y luego al guion fijo', async () => {
    initMock.mockImplementationOnce(async (getToken) => {
      await getToken();
      throw new Error('sin video');
    });
    mount();
    fireEvent.click(screen.getByTestId('portal-hero-meet'));
    expect(await screen.findByTestId('napster-avatar-tutorial')).toBeTruthy();
    const llamadas = vi.mocked(api.createAvatarSession).mock.calls;
    expect(llamadas.length).toBeGreaterThanOrEqual(2);
    expect(llamadas[1]?.[0]).toMatchObject({ mode: 'text' });
  });
});

describe('sección ¿Qué es Somos Panas? (NAP-U10)', () => {
  beforeEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    window.history.replaceState({}, '', '/');
    localStorage.setItem('fp_locale', 'es');
    // NAP-U19: la guia exige consentimiento guardado.
    localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
    vi.spyOn(api, 'getPortalEvents').mockResolvedValue({ events: [] });
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('va justo después del héroe y antes de los pasos', () => {
    mount();
    const pagina = screen.getByTestId('portal-landing');
    const orden = Array.from(pagina.children).map((nodo) => (nodo as HTMLElement).dataset.testid ?? '');
    const hero = orden.indexOf('portal-hero');
    const queEs = orden.indexOf('portal-que-es');
    const pasos = orden.indexOf('portal-steps');
    expect(hero).toBeGreaterThanOrEqual(0);
    expect(queEs).toBe(hero + 1);
    expect(pasos).toBe(queEs + 1);
  });

  it('explica con frase, tres tarjetas y cierre, en español', () => {
    mount();
    const seccion = screen.getByTestId('portal-que-es');
    expect(within(seccion).getByRole('heading', { level: 2 })).toHaveTextContent('¿Qué es Somos Panas?');
    expect(within(seccion).getByText(/Organiza reuniones entre amigos/)).toBeTruthy();
    expect(within(seccion).getByTestId('portal-que-es-card-0')).toHaveTextContent('Mira las reuniones abiertas');
    expect(within(seccion).getByTestId('portal-que-es-card-1')).toHaveTextContent('fecha, lugar, cupo y cuota');
    expect(within(seccion).getByTestId('portal-que-es-card-2')).toHaveTextContent('confirmas en un clic');
    expect(within(seccion).getByText(/sin comisiones/)).toBeTruthy();
  });

  it('explica en inglés sin «pana»', () => {
    localStorage.setItem('fp_locale', 'en');
    mount();
    const seccion = screen.getByTestId('portal-que-es');
    expect(within(seccion).getByRole('heading', { level: 2 })).toHaveTextContent('What is Somos Panas?');
    expect(within(seccion).getByText(/by talking with a guide/)).toBeTruthy();
    expect(within(seccion).getByTestId('portal-que-es-card-0')).toHaveTextContent('join one');
    const sinMarca = (seccion.textContent ?? '').replace(/somos panas/gi, '');
    expect(sinMarca).not.toMatch(/pana/i);
  });

  it('accesible: un encabezado y tarjetas como lista', () => {
    mount();
    const seccion = screen.getByTestId('portal-que-es');
    expect(within(seccion).getAllByRole('heading')).toHaveLength(1);
    const lista = within(seccion).getByRole('list');
    expect(within(lista).getAllByRole('listitem')).toHaveLength(3);
  });

  it('en móvil 390×844 no desborda: una columna que crece a tres', () => {
    const cssPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'styles', 'portal-landing.css');
    const css = readFileSync(cssPath, 'utf8');
    expect(css).toContain('.portal-que-es-cards');
    expect(css).toContain('grid-template-columns: 1fr');
    expect(css).toContain('repeat(3, 1fr)');
    expect(css).toContain('.portal-que-es-card');
  });
});
