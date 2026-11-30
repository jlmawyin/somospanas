/**
 * NAP-U17 — contraste AA en la creación, la invitación y el panel: la
 * entrevista usa solo tokens SP, las tres vistas tiñen el body y los pares
 * texto/fondo de ambos temas llegan a 4,5:1. Sin red real: API mockeada.
 */
import React from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contrastRatio, THEMES } from '@fiestapay/shared';
import { I18nProvider } from '../i18n/I18nContext';
import { ApiError, api } from '../api/client';
import { CreateEventView } from '../views/CreateEventView';
import { PublicInviteView } from '../views/PublicInviteView';
import { OrganizerDashboardView } from '../views/OrganizerDashboardView';
import type { Dashboard, FiestaEvent, Guest } from '../types';

vi.mock('@touchcastllc/napster-companion-api', () => ({
  NapsterCompanionApiSdk: { init: vi.fn() },
  DataChannelMessageType: { SEND_MESSAGE: 'send_message', FUNCTION_CALL_OUTPUT: 'send_function_output' },
}));

// jsdom no pinta la rejilla; aquí solo importa que el panel monte con el tema.
vi.mock('ag-grid-react', () => ({
  AgGridReact: () => <div data-testid="guest-grid-mock" />,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.classList.remove('sp-tema-body');
});

const AQUÍ = dirname(fileURLToPath(import.meta.url));
const cssInterview = (): string => readFileSync(join(AQUÍ, '..', 'styles', 'create-interview.css'), 'utf8');
const cssBase = (): string => readFileSync(join(AQUÍ, '..', 'index.css'), 'utf8');

describe('la entrevista usa solo tokens del tema (NAP-U17 pieza 1)', () => {
  it('create-interview.css no referencia colores fijos legados', () => {
    const css = cssInterview();
    // Los paneles auxiliares del final usan legados a propósito (papel claro
    // opaco en la portada, tematizados bajo el puente nocturno).
    const sinPaneles = css.replace(/\.interview \.panel [^{]*\{[^}]*\}/g, '');
    expect(sinPaneles).not.toContain('var(--color-');
    expect(css).not.toContain('--color-gold');
  });

  it('la tarjeta, el título, el paso activo y la opción usan superficie, tinta y acento', () => {
    const css = cssInterview();
    expect(css).toContain('.interview-form');
    expect(css).toContain('background: var(--sp-color-surface)');
    expect(css).toContain('.interview-head h1');
    expect(css).toContain('color: var(--sp-color-ink)');
    expect(css).toContain('.interview-step-active');
    expect(css).toContain('.interview-template-active');
    expect(css).toContain('background: var(--sp-color-yellow-tint)');
  });

  it('los estados hover, focus y disabled de chips y botones se ven de noche', () => {
    const css = cssInterview();
    expect(css).toContain('.interview-step-dot:hover');
    expect(css).toContain('.interview-template:hover');
    expect(css).toContain('.interview-pick:hover');
    expect(css).toContain(':focus-visible');
    expect(css).toContain('.btn-secondary:hover:not(:disabled)');
    expect(cssBase()).toContain('.btn:disabled');
  });
});

describe('el puente nocturno vive en index.css (NAP-U17 pieza 1)', () => {
  it('los legados apuntan a tokens SP bajo sp-tema-body de noche', () => {
    const css = cssBase();
    expect(css).toContain('body.sp-tema-body');
    expect(css).toContain('--color-ink: var(--sp-color-ink)');
    expect(css).toContain('--color-surface: var(--sp-color-surface)');
  });

  it('botones, insignias, frase, rejilla y pines tienen su regla', () => {
    const css = cssBase();
    expect(css).toContain('.btn-primary:not(.btn-theme-primary)');
    expect(css).toContain('.badge-yellow');
    expect(css).toContain('.theme-phrase');
    expect(css).toContain('.ag-theme-fiestapay');
    expect(css).toContain('.toast-container');
    expect(css).toContain('.invite-facts');
  });
});

function eventoInvitacion(): FiestaEvent {
  const theme = THEMES[0]!;
  return {
    id: 'evt-u17',
    slug: 'contraste-u17',
    title: 'Contraste U17',
    template: theme.template,
    meal: 'cena',
    description: 'Prueba del tema en la invitación.',
    startsAt: '2026-12-15T19:00:00.000Z',
    endsAt: '2026-12-16T15:00:00.000Z',
    location: 'Salón principal',
    includes: [],
    agenda: [],
    priceCents: 2500,
    capacity: 8,
    goalCents: null,
    minimumCents: null,
    confirmed: false,
    collectedCents: 0,
    confirmedPeople: 0,
    minimumReached: false,
    createdAt: '2026-10-20T00:00:00.000Z',
    fundingStatus: 'inactive',
    organizerName: 'Ana',
    theme: theme.key,
  };
}

const guestsPanel: Guest[] = [
  { id: 'g1', name: 'José Demo', status: 'yes', companions: 0, paidCents: 2500, dueCents: 0 },
];

function panel(): Dashboard {
  return {
    event: { ...eventoInvitacion(), id: 'panel', slug: 'panel', title: 'Panel U17' },
    guests: guestsPanel,
    audit: [],
  };
}

describe('las tres vistas tiñen el body mientras están montadas (NAP-U17)', () => {
  it('/create añade sp-tema-body y lo quita al salir', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ avatars: [] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { unmount } = render(
      <I18nProvider>
        <CreateEventView onEventCreated={vi.fn()} onCancel={vi.fn()} onShowToast={vi.fn()} />
      </I18nProvider>,
    );
    expect(document.body.classList.contains('sp-tema-body')).toBe(true);
    await screen.findByTestId('create-interview');
    unmount();
    expect(document.body.classList.contains('sp-tema-body')).toBe(false);
  });

  it('la invitación añade sp-tema-body y lo quita al salir', async () => {
    vi.spyOn(api, 'getEventBySlug').mockResolvedValue({ event: eventoInvitacion(), guest: null });
    const { unmount } = render(
      <PublicInviteView slug="contraste-u17" capabilities={null} onShowToast={vi.fn()} onNavigateHome={vi.fn()} />,
    );
    expect(document.body.classList.contains('sp-tema-body')).toBe(true);
    await screen.findByRole('heading', { name: 'Contraste U17' });
    unmount();
    expect(document.body.classList.contains('sp-tema-body')).toBe(false);
  });

  it('el panel añade sp-tema-body y lo quita al salir', async () => {
    vi.spyOn(api, 'getDashboard').mockResolvedValue(panel());
    vi.spyOn(api, 'getModerationGuests').mockResolvedValue({ guests: [] });
    vi.spyOn(api, 'getModerationConversations').mockResolvedValue({ conversations: [] });
    vi.spyOn(api, 'getAvatars').mockResolvedValue({ avatars: [] });
    vi.spyOn(api, 'getEventAvatar').mockRejectedValue(new ApiError('privado', 403));
    const { unmount } = render(
      <I18nProvider>
        <OrganizerDashboardView
          slug="panel"
          capabilities={null}
          onNavigateInvite={vi.fn()}
          onNavigateHome={vi.fn()}
          onShowToast={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(document.body.classList.contains('sp-tema-body')).toBe(true);
    await screen.findByText('Panel U17');
    unmount();
    expect(document.body.classList.contains('sp-tema-body')).toBe(false);
  });
});

describe('los pares texto/fondo de ambos temas llegan a AA (NAP-U17 meta)', () => {
  // Hex de estilos/tokens.css (día primero, noche en html[data-tema]).
  const dia = {
    cloud: '#FAF7F1', ink: '#12263A', muted: '#4A5D73',
    blue: '#125FE6', blueTint: '#EEF4FD', tealHover: '#08665E', tealTint: '#E8F6F4',
    yellow: '#FFC85A', yellowTint: '#FFF9EB', coralHover: '#D04836', coralTint: '#FDEDEA',
    surface: '#FFFFFF', subtle: '#F1F5F9',
  };
  const noche = {
    cloud: '#0A1930', ink: '#F8F4EB', muted: '#C2CDE0', light: '#8FA0B8',
    blue: '#7AA8FF', blueTint: '#1B3355', teal: '#4FD1C5', tealTint: '#123B3D',
    yellowDark: '#FFD58A', yellowTint: '#3A2C12', coral: '#FF8A75', coralTint: '#47231F',
    coralHover: '#FFAA99', borderDark: '#3D5A85', surface: '#12263F', subtle: '#1B3355',
  };
  const pares: Array<[string, string, string]> = [
    ['día tinta/página', dia.ink, dia.cloud],
    ['día tinta/panel', dia.ink, dia.surface],
    ['día atenuada/panel', dia.muted, dia.surface],
    ['día tinta/dorado-claro (paso activo)', dia.ink, dia.yellowTint],
    ['día oscura/dorado (botón)', '#12263A', dia.yellow],
    ['día blanca/azul (botón)', '#FFFFFF', dia.blue],
    ['día blanca/hover-coral (aviso)', '#FFFFFF', dia.coralHover],
    ['día azul/tinta-azul (chip)', dia.blue, dia.blueTint],
    ['día hover-teal/tinta-teal (insignia)', dia.tealHover, dia.tealTint],
    ['día hover-coral/panel (error)', dia.coralHover, dia.surface],
    ['día tinta/tinta-coral (alerta)', dia.ink, dia.coralTint],
    ['noche tinta/página', noche.ink, noche.cloud],
    ['noche tinta/panel', noche.ink, noche.surface],
    ['noche atenuada/panel', noche.muted, noche.surface],
    ['noche clara/panel (apuntes)', noche.light, noche.surface],
    ['noche tinta/dorado-oscuro (paso activo)', noche.ink, noche.yellowTint],
    ['noche atenuada/dorado-oscuro (nota)', noche.muted, noche.yellowTint],
    ['noche oscura/dorado (botón)', '#12263A', dia.yellow],
    ['noche oscura/azul (botón)', noche.cloud, noche.blue],
    ['noche oscura/teal (botón)', noche.cloud, noche.teal],
    ['noche oscura/coral (botón)', noche.cloud, noche.coral],
    ['noche azul/panel (enlace)', noche.blue, noche.surface],
    ['noche azul/tinta-azul (chip)', noche.blue, noche.blueTint],
    ['noche teal/tinta-teal (chip)', noche.teal, noche.tealTint],
    ['noche coral/tinta-coral (alerta)', noche.coral, noche.coralTint],
    ['noche dorada/tinta-dorada (insignia)', noche.yellowDark, noche.yellowTint],
    ['noche tinta/sutil (panel)', noche.ink, noche.subtle],
    ['noche tinta/borde (insignia)', noche.ink, noche.borderDark],
  ];
  it.each(pares)('%s ≥ 4,5:1', (_etiqueta, fg, bg) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
});
