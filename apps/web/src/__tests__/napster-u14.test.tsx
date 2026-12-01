/**
 * NAP-U14 — pagos directos y lista participativa en la web: creación con
 * medios y reservada/participativa, tarjeta «Cómo pagar» con «Ya pagué»,
 * lista «Quiénes van», panel con confirmar/quitar y edición, avatar
 * recomendada y ningún selector en la invitación. Sin red real: fetch y API
 * falsos.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { api, ApiError } from '../api/client';
import { CreateInterviewView } from '../views/CreateInterviewView';
import { PublicInviteView } from '../views/PublicInviteView';
import { OrganizerDashboardView } from '../views/OrganizerDashboardView';
import {
  GUIDE_DRAFT_EVENT,
  consumeGuideDraftProposal,
  registerGuideNavigator,
  showOnScreen,
} from '../guide/showOnScreen';
import { setAvatarSuggestion } from '../components/avatar/avatar-suggest';
import { createAvatarToolRouter } from '../components/avatar/toolRouter';
import type { Capabilities, Dashboard, FiestaEvent, Guest } from '../types';
import { formatMoney } from '@fiestapay/shared';

vi.mock('@touchcastllc/napster-companion-api', () => ({
  NapsterCompanionApiSdk: { init: vi.fn() },
  DataChannelMessageType: { SEND_MESSAGE: 'send_message', FUNCTION_CALL_OUTPUT: 'send_function_output' },
}));

vi.mock('ag-grid-react', () => ({
  AgGridReact: () => <div data-testid="guest-grid" />,
}));

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const AVATARS = {
  avatars: [
    { id: 'elena', firstName: 'Elena', displayName: 'Elena Navarro', gender: 'female', previewUrl: 'https://img/e.jpg', loopUrl: null, tags: ['fiesta'], default: true },
    { id: 'marco', firstName: 'Marco', displayName: 'Marco Paz', gender: 'male', previewUrl: 'https://img/m.jpg', loopUrl: null, tags: ['karaoke'], default: false },
  ],
};

const CREATED = {
  id: 'evt-1',
  slug: 'asado-sabado',
  title: 'Asado del sábado',
  template: 'comida',
  meal: 'cena',
  description: '',
  startsAt: '2026-12-12T18:00:00.000Z',
  endsAt: '2026-12-12T21:00:00.000Z',
  location: 'Mi casa',
  includes: [],
  agenda: [],
  priceCents: 2500,
  capacity: 10,
  goalCents: null,
  minimumCents: null,
  confirmed: false,
  collectedCents: 0,
  confirmedPeople: 0,
  minimumReached: false,
  createdAt: '2026-11-28T00:00:00.000Z',
  subdomain: 'asado-sabado',
  publicUrl: 'https://asado-sabado.somospanas.com',
  paymentProvider: 'none',
};

function sendDraft(proposal: Record<string, unknown>): void {
  document.dispatchEvent(new CustomEvent(GUIDE_DRAFT_EVENT, { detail: { proposal } }));
}

describe('creación con medios de pago y lista (NAP-U14 pieza 1)', () => {
  const fetchMock = vi.fn();
  const posts: Array<{ url: string; body: Record<string, unknown> }> = [];

  beforeEach(() => {
    localStorage.setItem('fp_locale', 'es');
    posts.length = 0;
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url === '/api/avatars') return json(AVATARS);
      if (url === '/api/events' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        posts.push({ url, body });
        return json({ event: CREATED, adminKey: 'clave-1' });
      }
      if (url === `/api/events/${CREATED.slug}/recovery`) {
        return json({ contact: { state: 'none', masked: null } });
      }
      if (url === `/api/events/${CREATED.slug}/avatar`) {
        return json({ status: 'none', firstName: null, ready: false });
      }
      return json({ error: 'sin mock' }, 500);
    });
    vi.stubGlobal('fetch', fetchMock);
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  const renderInterview = () =>
    render(
      <I18nProvider>
        <CreateInterviewView onDone={vi.fn()} onCancel={vi.fn()} onShowToast={vi.fn()} />
      </I18nProvider>,
    );

  const fillToReview = async (): Promise<void> => {
    renderInterview();
    await screen.findByTestId('avatar-pick-elena');
    fireEvent.change(screen.getByTestId('interview-title'), { target: { value: 'Asado del sábado' } });
    fireEvent.click(screen.getByTestId('interview-step-4'));
    fireEvent.change(screen.getByTestId('interview-location'), { target: { value: 'Mi casa' } });
    fireEvent.click(screen.getByTestId('interview-step-5'));
    fireEvent.change(screen.getByTestId('interview-capacity'), { target: { value: '10' } });
    fireEvent.click(screen.getByTestId('interview-step-6'));
    fireEvent.change(screen.getByTestId('interview-price'), { target: { value: '25' } });
    fireEvent.click(screen.getByTestId('interview-step-7'));
  };

  it('paso paymentMethods manual: ejemplo, nota, máximo 500, revisión y payload', async () => {
    await fillToReview();
    const field = screen.getByTestId('interview-payment-methods') as HTMLTextAreaElement;
    expect(field.tagName).toBe('TEXTAREA');
    expect(field).toHaveAttribute('placeholder', 'Ej.: transferencia a mi cuenta, billetera digital o efectivo');
    expect(field).toHaveAttribute('maxLength', '500');
    expect(screen.getByText('Escríbelo tú; la guía no lo repite en voz alta')).toBeInTheDocument();

    fireEvent.change(field, { target: { value: 'Transfiere al 099-123\nO trae efectivo' } });
    expect(screen.getByTestId('interview-review')).toHaveTextContent('Transfiere al 099-123');
    fireEvent.click(screen.getByTestId('interview-publish'));

    expect(await screen.findByTestId('interview-final')).toBeInTheDocument();
    expect(posts.find((post) => post.url === '/api/events')?.body).toMatchObject({
      paymentMethods: 'Transfiere al 099-123\nO trae efectivo',
    });
  });

  it('guestList manual: reservada por defecto y participativa viaja', async () => {
    await fillToReview();
    expect(screen.getByRole('radiogroup', { name: '¿Quiénes ven la lista?' })).toBeInTheDocument();
    const privada = screen.getByTestId('interview-guest-list-private');
    const participativa = screen.getByTestId('interview-guest-list-participants');
    expect(privada).toHaveAttribute('aria-checked', 'true');
    expect(privada).toHaveTextContent('Solo tú ves quién va.');
    expect(participativa).toHaveTextContent('Los integrantes ven quién va y quién tiene el pago confirmado.');
    expect(screen.getByTestId('interview-review')).toHaveTextContent('Reservada');

    fireEvent.click(participativa);
    expect(participativa).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('interview-review')).toHaveTextContent('Participativa');
    fireEvent.click(screen.getByTestId('interview-publish'));

    expect(await screen.findByTestId('interview-final')).toBeInTheDocument();
    expect(posts.find((post) => post.url === '/api/events')?.body).toMatchObject({
      guestList: 'participants',
    });
  });

  it('por defecto publica reservada, sin medios y con la guía general', async () => {
    await fillToReview();
    fireEvent.click(screen.getByTestId('interview-publish'));

    expect(await screen.findByTestId('interview-final')).toBeInTheDocument();
    expect(posts.find((post) => post.url === '/api/events')?.body).toMatchObject({
      paymentMethods: null,
      guestList: 'private',
      avatarId: 'elena',
    });
  });

  it('fill_event_draft con step paymentMethods lo llena y activa la revisión', async () => {
    renderInterview();
    await screen.findByTestId('avatar-pick-elena');
    sendDraft({
      template: 'evento',
      paymentMethods: 'Yape al 999-888',
      includes: [],
      suggested: ['paymentMethods'],
      source: 'rules',
      step: 'paymentMethods',
    });

    expect(await screen.findByTestId('interview-draft-notice')).toHaveTextContent('Revisar');
    expect(screen.getByTestId('interview-step-7')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByTestId('interview-payment-methods')).toHaveValue('Yape al 999-888');
  });

  it('fill_event_draft con step guestList lo llena y activa la revisión', async () => {
    renderInterview();
    await screen.findByTestId('avatar-pick-elena');
    sendDraft({
      template: 'evento',
      guestList: 'participants',
      includes: [],
      suggested: ['guestList'],
      source: 'rules',
      step: 'guestList',
    });

    expect(await screen.findByTestId('interview-draft-notice')).toHaveTextContent('Revisar');
    expect(screen.getByTestId('interview-step-7')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByTestId('interview-guest-list-participants')).toHaveAttribute('aria-checked', 'true');
  });

  it('el borrador salta al primero que falte como los demás', async () => {
    renderInterview();
    await screen.findByTestId('avatar-pick-elena');
    // Paso 2 indicado pero con campos posteriores: el título sigue vacío.
    sendDraft({
      template: 'evento',
      date: '2026-12-12',
      startTime: '18:00',
      paymentMethods: 'Yape al 999',
      includes: [],
      suggested: ['date', 'startTime', 'paymentMethods'],
      source: 'rules',
      step: 'date',
    });

    expect(await screen.findByTestId('interview-draft-notice')).toHaveTextContent('Tipo de reunión');
    expect(screen.getByTestId('interview-step-1')).toHaveAttribute('aria-current', 'step');
  });

  it('lo escrito a mano no lo pisa el borrador', async () => {
    await fillToReview();
    fireEvent.change(screen.getByTestId('interview-payment-methods'), { target: { value: 'A mano' } });
    sendDraft({
      template: 'evento',
      paymentMethods: 'De la avatar',
      includes: [],
      suggested: ['paymentMethods'],
      source: 'rules',
      step: 'paymentMethods',
    });

    expect(await screen.findByTestId('interview-draft-notice')).toBeInTheDocument();
    expect(screen.getByTestId('interview-payment-methods')).toHaveValue('A mano');
  });

  it('en inglés: etiquetas de medios y lista', async () => {
    localStorage.setItem('fp_locale', 'en');
    await fillToReview();
    expect(screen.getByText('How do guests pay you? (optional)')).toBeInTheDocument();
    expect(screen.getByText('Type it yourself; the guide does not read it aloud')).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Who sees the guest list?' })).toBeInTheDocument();
    expect(screen.getByTestId('interview-guest-list-participants')).toHaveTextContent('Shared');
    expect(screen.getByTestId('interview-review')).toHaveTextContent('Private');
  });
});

describe('fill_event_draft acepta medios y lista (NAP-U14 pieza 1)', () => {
  afterEach(() => {
    consumeGuideDraftProposal();
  });

  const router = () =>
    createAvatarToolRouter({ visitor: 'creator', isInlineCreateMounted: () => true });

  it('lleva paymentMethods y guestList a la propuesta con su step', async () => {
    const output = await router().route({
      name: 'fill_event_draft',
      arguments: { step: 'paymentMethods', paymentMethods: 'Yape al 999' },
    });
    expect(output).toEqual({ ok: true });
    expect(consumeGuideDraftProposal()).toMatchObject({
      step: 'paymentMethods',
      paymentMethods: 'Yape al 999',
      suggested: ['paymentMethods'],
    });

    const outputList = await router().route({
      name: 'fill_event_draft',
      arguments: { step: 'guestList', guestList: 'participants' },
    });
    expect(outputList).toEqual({ ok: true });
    expect(consumeGuideDraftProposal()).toMatchObject({
      step: 'guestList',
      guestList: 'participants',
      suggested: ['guestList'],
    });
  });

  it('un valor inválido se ignora sin romper el resto', async () => {
    const output = await router().route({
      name: 'fill_event_draft',
      arguments: { step: 'guestList', guestList: 'todos', headcount: 10 },
    });
    expect(output).toEqual({ ok: true });
    expect(consumeGuideDraftProposal()).toMatchObject({
      headcount: 10,
      suggested: ['headcount'],
    });
  });

  it('una clave desconocida se ignora y el campo válido se aplica (S18)', async () => {
    const output = await router().route({
      name: 'fill_event_draft',
      arguments: { step: 'guestList', inviteUrl: 'https://x.test' },
    });
    expect(output).toEqual({ ok: true });
    expect(consumeGuideDraftProposal()).toMatchObject({ step: 'guestList' });
  });
});

describe('avatar recomendada para la reunión (NAP-U14 pieza 4)', () => {
  const fetchMock = vi.fn();
  const posts: Array<{ url: string; body: Record<string, unknown> }> = [];

  beforeEach(() => {
    localStorage.setItem('fp_locale', 'es');
    posts.length = 0;
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url === '/api/avatars') return json(AVATARS);
      if (url === '/api/events' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        posts.push({ url, body });
        return json({ event: CREATED, adminKey: 'clave-1' });
      }
      if (url === `/api/events/${CREATED.slug}/recovery`) {
        return json({ contact: { state: 'none', masked: null } });
      }
      if (url === `/api/events/${CREATED.slug}/avatar`) {
        return json({ status: 'none', firstName: null, ready: false });
      }
      return json({ error: 'sin mock' }, 500);
    });
    vi.stubGlobal('fetch', fetchMock);
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  const renderInterview = () =>
    render(
      <I18nProvider>
        <CreateInterviewView onDone={vi.fn()} onCancel={vi.fn()} onShowToast={vi.fn()} />
      </I18nProvider>,
    );

  const fillAndPublish = async (): Promise<Record<string, unknown> | undefined> => {
    fireEvent.change(screen.getByTestId('interview-title'), { target: { value: 'Asado del sábado' } });
    fireEvent.click(screen.getByTestId('interview-step-4'));
    fireEvent.change(screen.getByTestId('interview-location'), { target: { value: 'Mi casa' } });
    fireEvent.click(screen.getByTestId('interview-step-5'));
    fireEvent.change(screen.getByTestId('interview-capacity'), { target: { value: '10' } });
    fireEvent.click(screen.getByTestId('interview-step-6'));
    fireEvent.change(screen.getByTestId('interview-price'), { target: { value: '25' } });
    fireEvent.click(screen.getByTestId('interview-step-7'));
    fireEvent.click(screen.getByTestId('interview-publish'));
    await screen.findByTestId('interview-final');
    return posts.find((post) => post.url === '/api/events')?.body;
  };

  it('insignia en la recomendada, que queda propuesta sin cambiar la guía', async () => {
    renderInterview();
    await screen.findByTestId('avatar-pick-elena');
    setAvatarSuggestion('karaoke');

    const marco = await screen.findByTestId('avatar-pick-marco');
    expect(await within(marco).findByText('Recomendada para tu reunión')).toBeInTheDocument();
    expect(marco).toHaveAttribute('data-recommended', 'true');
    const elena = screen.getByTestId('avatar-pick-elena');
    expect(elena).not.toHaveAttribute('data-recommended');
    expect(within(elena).queryByText('Recomendada para tu reunión')).toBeNull();
    // La guía en vivo sigue siendo Elena.
    expect(elena).toHaveAttribute('aria-pressed', 'true');

    const body = await fillAndPublish();
    expect(body).toMatchObject({ avatarId: 'marco' });
  });

  it('sin tag no hay insignia', async () => {
    renderInterview();
    await screen.findByTestId('avatar-pick-elena');
    expect(screen.queryByText('Recomendada para tu reunión')).toBeNull();
    expect(screen.queryByText('Recommended for your meetup')).toBeNull();
  });

  it('la elección manual del organizador gana a la recomendada', async () => {
    renderInterview();
    await screen.findByTestId('avatar-pick-elena');
    fireEvent.click(screen.getByTestId('avatar-pick-marco'));
    setAvatarSuggestion('fiesta');

    const elena = await screen.findByTestId('avatar-pick-elena');
    expect(await within(elena).findByText('Recomendada para tu reunión')).toBeInTheDocument();
    const body = await fillAndPublish();
    expect(body).toMatchObject({ avatarId: 'marco' });
  });

  it('en inglés dice Recommended for your meetup', async () => {
    localStorage.setItem('fp_locale', 'en');
    renderInterview();
    await screen.findByTestId('avatar-pick-elena');
    setAvatarSuggestion('karaoke');
    const marco = await screen.findByTestId('avatar-pick-marco');
    expect(await within(marco).findByText('Recommended for your meetup')).toBeInTheDocument();
  });
});

describe('invitación con pago directo y lista (NAP-U14 pieza 2)', () => {
  const capsNone: Capabilities = {
    paypal: false,
    paypalClientId: null,
    paymentProvider: 'none',
    sandbox: true,
    email: false,
    avatar: false,
  };

  const baseEvent: FiestaEvent = {
    id: 'evt-u14',
    slug: 'asado-u14',
    title: 'Asado U14',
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
    paymentMethods: 'Transfiere al 099-123\nO trae efectivo',
    guestList: 'participants',
  };

  const yesGuest = (extra: Partial<Guest> = {}): Guest => ({
    id: 'g-u14',
    name: 'Invitada',
    status: 'yes',
    companions: 1,
    paidCents: 0,
    dueCents: 0,
    ...extra,
  });

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('fp_locale', 'es');
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    registerGuideNavigator(null);
    localStorage.clear();
  });

  const renderInvite = () =>
    render(
      <I18nProvider>
        <PublicInviteView
          slug="asado-u14"
          capabilities={capsNone}
          onShowToast={vi.fn()}
          onNavigateHome={vi.fn()}
        />
      </I18nProvider>,
    );

  it('tarjeta Cómo pagar con texto plano y botón Ya pagué que avisa', async () => {
    vi.spyOn(api, 'getEventBySlug').mockResolvedValue({ event: baseEvent, guest: yesGuest() });
    vi.spyOn(api, 'getGuestList').mockResolvedValue({ guests: [] });
    const declarePaid = vi
      .spyOn(api, 'declarePaid')
      .mockResolvedValue({ guest: yesGuest({ paidDeclaredAt: '2026-11-30T10:00:00.000Z' }) });
    renderInvite();

    const card = await screen.findByTestId('direct-payment-card');
    expect(card).toHaveAttribute('data-guide', 'payment-methods');
    expect(screen.getByTestId('direct-payment-text')).toHaveTextContent('Transfiere al 099-123');
    expect(screen.getByTestId('direct-payment-text')).toHaveTextContent('O trae efectivo');
    expect(card.querySelector('a')).toBeNull();
    const button = screen.getByTestId('direct-payment-paid');
    expect(button).toHaveAttribute('data-guide', 'paid-button');
    expect(button).toHaveTextContent('Ya pagué');

    fireEvent.click(button);
    expect(declarePaid).toHaveBeenCalledWith('asado-u14');
    expect(await screen.findByTestId('direct-payment-declared')).toHaveTextContent(
      'Avisaste que pagaste; el organizador lo confirmará',
    );
    expect(screen.queryByTestId('direct-payment-paid')).toBeNull();
  });

  it('sin medios dice que el organizador dirá cómo pagar', async () => {
    vi.spyOn(api, 'getEventBySlug').mockResolvedValue({
      event: { ...baseEvent, paymentMethods: null },
      guest: yesGuest(),
    });
    vi.spyOn(api, 'getGuestList').mockResolvedValue({ guests: [] });
    renderInvite();

    expect(await screen.findByTestId('direct-payment-card')).toBeInTheDocument();
    expect(screen.getByTestId('direct-payment-text')).toHaveTextContent('El organizador te dirá cómo pagar');
  });

  it('el HTML de los medios se pinta como texto, sin enlaces', async () => {
    vi.spyOn(api, 'getEventBySlug').mockResolvedValue({
      event: { ...baseEvent, paymentMethods: '<b>Yape</b> al 999, ver https://x.test' },
      guest: yesGuest(),
    });
    vi.spyOn(api, 'getGuestList').mockResolvedValue({ guests: [] });
    renderInvite();

    const card = await screen.findByTestId('direct-payment-card');
    expect(card).toHaveTextContent('<b>Yape</b> al 999, ver https://x.test');
    expect(card.querySelector('b')).toBeNull();
    expect(card.querySelector('a')).toBeNull();
  });

  it('pago confirmado por el organizador, sin botón', async () => {
    vi.spyOn(api, 'getEventBySlug').mockResolvedValue({
      event: baseEvent,
      guest: yesGuest({
        paidDeclaredAt: '2026-11-30T10:00:00.000Z',
        paidConfirmedAt: '2026-11-30T11:00:00.000Z',
      }),
    });
    vi.spyOn(api, 'getGuestList').mockResolvedValue({ guests: [] });
    renderInvite();

    expect(await screen.findByTestId('direct-payment-confirmed')).toHaveTextContent(
      'Pago confirmado por el organizador',
    );
    expect(screen.queryByTestId('direct-payment-paid')).toBeNull();
  });

  it('antes de unirse avisa que la lista es visible, sin tarjeta ni lista', async () => {
    vi.spyOn(api, 'getEventBySlug').mockResolvedValue({ event: baseEvent, guest: null });
    const getGuestList = vi.spyOn(api, 'getGuestList').mockResolvedValue({ guests: [] });
    renderInvite();

    expect(await screen.findByTestId('participants-notice')).toHaveTextContent(
      'En esta reunión los integrantes ven quién va y quién tiene el pago confirmado',
    );
    expect(screen.queryByTestId('direct-payment-card')).toBeNull();
    expect(screen.queryByTestId('guest-list')).toBeNull();
    expect(getGuestList).not.toHaveBeenCalled();
  });

  it('tras unirse muestra Quiénes van con acompañantes y ✓ de confirmado', async () => {
    vi.spyOn(api, 'getEventBySlug').mockResolvedValue({ event: baseEvent, guest: yesGuest() });
    vi.spyOn(api, 'getGuestList').mockResolvedValue({
      guests: [
        { name: 'Invitada', companions: 1, paidConfirmed: false },
        { name: 'Carlos', companions: 0, paidConfirmed: true },
      ],
    });
    renderInvite();

    const list = await screen.findByTestId('guest-list');
    expect(list).toHaveAttribute('data-guide', 'guest-list');
    expect(list).toHaveTextContent('Quiénes van');
    expect(list).toHaveTextContent('Invitada');
    expect(list).toHaveTextContent('(+1)');
    expect(list).toHaveTextContent('Carlos');
    const marks = screen.getAllByRole('img', { name: 'Pago confirmado' });
    expect(marks).toHaveLength(1);
    expect(marks[0]).toHaveTextContent('✓');
  });

  it('reservada: tarjeta sí, pero sin aviso ni lista', async () => {
    vi.spyOn(api, 'getEventBySlug').mockResolvedValue({
      event: { ...baseEvent, guestList: 'private' },
      guest: yesGuest(),
    });
    const getGuestList = vi.spyOn(api, 'getGuestList').mockResolvedValue({ guests: [] });
    renderInvite();

    expect(await screen.findByTestId('direct-payment-card')).toBeInTheDocument();
    expect(screen.queryByTestId('participants-notice')).toBeNull();
    expect(screen.queryByTestId('guest-list')).toBeNull();
    expect(getGuestList).not.toHaveBeenCalled();
  });

  it('un 403 esconde la lista en silencio', async () => {
    vi.spyOn(api, 'getEventBySlug').mockResolvedValue({ event: baseEvent, guest: yesGuest() });
    const getGuestList = vi.spyOn(api, 'getGuestList').mockRejectedValue(new ApiError('guest_list_private', 403));
    renderInvite();

    expect(await screen.findByTestId('direct-payment-card')).toBeInTheDocument();
    await waitFor(() => expect(getGuestList).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId('guest-list')).toBeNull());
  });

  it('reunión con PayPal: sin tarjeta de pago directo', async () => {
    vi.spyOn(api, 'getEventBySlug').mockResolvedValue({
      event: { ...baseEvent, paymentProvider: 'paypal_sandbox' },
      guest: { ...yesGuest(), status: 'maybe' },
    });
    renderInvite();

    expect(await screen.findByText('Asado U14')).toBeInTheDocument();
    expect(screen.queryByTestId('direct-payment-card')).toBeNull();
    expect(screen.queryByTestId('direct-payment-paid')).toBeNull();
  });

  it('show_on_screen resalta los destinos nuevos en la invitación', async () => {
    vi.spyOn(api, 'getEventBySlug').mockResolvedValue({ event: baseEvent, guest: yesGuest() });
    vi.spyOn(api, 'getGuestList').mockResolvedValue({
      guests: [{ name: 'Invitada', companions: 0, paidConfirmed: false }],
    });
    renderInvite();
    await screen.findByTestId('guest-list');

    registerGuideNavigator({
      navigate: () => undefined,
      getCurrentPage: () => null,
      getCurrentInviteSlug: () => 'asado-u14',
    });
    for (const target of ['payment-methods', 'paid-button', 'guest-list'] as const) {
      const result = await showOnScreen({ target }, { inviteSlug: 'asado-u14', timeoutMs: 500 });
      expect(result).toEqual({ ok: true, target });
    }
  });

  it('ningún selector de avatar en la invitación', async () => {
    vi.spyOn(api, 'getEventBySlug').mockResolvedValue({ event: baseEvent, guest: yesGuest() });
    vi.spyOn(api, 'getGuestList').mockResolvedValue({ guests: [] });
    renderInvite();

    expect(await screen.findByTestId('direct-payment-card')).toBeInTheDocument();
    expect(screen.queryByTestId('avatar-picker')).toBeNull();
    expect(screen.queryByTestId('host-avatar')).toBeNull();
    expect(screen.queryByText('Elige quién te acompaña')).toBeNull();
    expect(screen.queryByText('Choose who joins you')).toBeNull();
  });
});

describe('panel con pagos directos y edición (NAP-U14 pieza 3)', () => {
  const SLUG = 'asado-u14';

  const dashboardNone = (): Dashboard => ({
    event: {
      id: 'evt-u14',
      slug: SLUG,
      title: 'Asado U14',
      template: 'comida',
      meal: 'cena',
      description: '',
      startsAt: '2026-12-12T18:00:00.000Z',
      endsAt: '2026-12-12T21:00:00.000Z',
      location: 'Mi casa',
      includes: [],
      agenda: [],
      priceCents: 2500,
      capacity: 10,
      goalCents: null,
      minimumCents: null,
      confirmed: false,
      collectedCents: 0,
      confirmedPeople: 0,
      minimumReached: false,
      createdAt: '2026-11-28T00:00:00.000Z',
      subdomain: 'asado-u14',
      publicUrl: 'https://asado-u14.somospanas.com',
      paymentProvider: 'none',
      paymentMethods: 'Transfiere al 123',
      guestList: 'private',
      avatarId: 'marco',
    },
    guests: [
      { id: 'g1', name: 'Ana', status: 'yes', companions: 0, paidCents: 0, dueCents: 0, paidDeclaredAt: '2026-11-30T10:00:00.000Z' },
      { id: 'g2', name: 'Beto', status: 'yes', companions: 1, paidCents: 0, dueCents: 0, paidDeclaredAt: '2026-11-30T09:00:00.000Z', paidConfirmedAt: '2026-11-30T09:30:00.000Z' },
      { id: 'g3', name: 'Celia', status: 'yes', companions: 0, paidCents: 0, dueCents: 0 },
    ],
    directPaymentTotals: {
      confirmedCents: 5000,
      declaredCents: 2500,
      expectedCents: 10000,
      confirmedCount: 1,
      declaredCount: 1,
      expectedPeople: 4,
    },
    audit: [],
  });

  const renderDashboard = () =>
    render(
      <I18nProvider>
        <OrganizerDashboardView
          slug={SLUG}
          capabilities={null}
          onNavigateInvite={vi.fn()}
          onNavigateHome={vi.fn()}
          onShowToast={vi.fn()}
        />
      </I18nProvider>,
    );

  beforeEach(() => {
    localStorage.setItem('fp_locale', 'es');
    localStorage.setItem(`fp_admin_${SLUG}`, 'clave-1');
    Element.prototype.scrollIntoView = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.spyOn(api, 'getAvatars').mockResolvedValue(AVATARS as never);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('insignias por invitado y totales de avisos y confirmados', async () => {
    vi.spyOn(api, 'getDashboard').mockResolvedValue(dashboardNone());
    renderDashboard();

    expect(await screen.findByTestId('dashboard-direct-payments')).toBeInTheDocument();
    expect(screen.getByTestId('direct-payments-totals')).toHaveTextContent(
      'Avisaron que pagaron: 1 · Pagos confirmados: 1',
    );
    expect(screen.getByTestId('direct-payments-money-totals')).toHaveTextContent(
      `Recibido: ${formatMoney(5000, 'es')} · Avisaron: ${formatMoney(2500, 'es')} · Esperado: ${formatMoney(10000, 'es')}`,
    );
    expect(within(screen.getByTestId('direct-payment-guest-g1')).getByText('Avisó que pagó')).toBeInTheDocument();
    expect(within(screen.getByTestId('direct-payment-guest-g2')).getByText('Pago confirmado')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('direct-payment-guest-g2')).queryByText('Avisó que pagó'),
    ).toBeNull();
    expect(
      within(screen.getByTestId('direct-payment-guest-g3')).queryByText('Avisó que pagó'),
    ).toBeNull();
  });

  it('marcar pago recibido confirma y quitar confirmación la deshace', async () => {
    const data = dashboardNone();
    const recalcTotals = (): void => {
      let confirmedCents = 0;
      let declaredCents = 0;
      let expectedCents = 0;
      let confirmedCount = 0;
      let declaredCount = 0;
      let expectedPeople = 0;
      for (const guest of data.guests) {
        const amount = data.event.priceCents * (1 + guest.companions);
        if (guest.paidConfirmedAt) {
          confirmedCents += amount;
          confirmedCount += 1;
        } else if (guest.paidDeclaredAt) {
          declaredCents += amount;
          declaredCount += 1;
        }
        if (guest.status === 'yes') {
          expectedCents += amount;
          expectedPeople += 1 + guest.companions;
        }
      }
      data.directPaymentTotals = {
        confirmedCents,
        declaredCents,
        expectedCents,
        confirmedCount,
        declaredCount,
        expectedPeople,
      };
    };
    vi.spyOn(api, 'getDashboard').mockResolvedValue(data);
    const confirmGuestPaid = vi
      .spyOn(api, 'confirmGuestPaid')
      .mockImplementation(async (_slug: string, guestId: string, confirmed: boolean) => {
        const current = data.guests.find((guest) => guest.id === guestId)!;
        current.paidConfirmedAt = confirmed ? '2026-11-30T12:00:00.000Z' : null;
        recalcTotals();
        return { guest: { ...current } };
      });
    renderDashboard();
    await screen.findByTestId('dashboard-direct-payments');

    fireEvent.click(screen.getByTestId('direct-payment-toggle-g3'));
    expect(confirmGuestPaid).toHaveBeenCalledWith(SLUG, 'g3', true);
    expect(
      await within(screen.getByTestId('direct-payment-guest-g3')).findByText('Pago confirmado'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('direct-payments-totals')).toHaveTextContent(
      'Avisaron que pagaron: 1 · Pagos confirmados: 2',
    );

    fireEvent.click(screen.getByTestId('direct-payment-toggle-g2'));
    expect(confirmGuestPaid).toHaveBeenCalledWith(SLUG, 'g2', false);
    expect(
      await within(screen.getByTestId('direct-payment-guest-g2')).findByText('Avisó que pagó'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('direct-payments-totals')).toHaveTextContent(
      'Avisaron que pagaron: 2 · Pagos confirmados: 1',
    );
  });

  it('edita medios y lista con PUT', async () => {
    const data = dashboardNone();
    vi.spyOn(api, 'getDashboard').mockResolvedValue(data);
    const updateEvent = vi.spyOn(api, 'updateEvent').mockImplementation(async (_slug: string, input) => ({
      event: {
        ...data.event,
        paymentMethods: input.paymentMethods ?? null,
        guestList: input.guestList ?? 'private',
      },
    }));
    renderDashboard();
    await screen.findByTestId('dashboard-direct-payments');

    expect(screen.getByTestId('dashboard-payment-methods')).toHaveValue('Transfiere al 123');
    fireEvent.change(screen.getByTestId('dashboard-payment-methods'), { target: { value: 'Yape al 999' } });
    fireEvent.click(screen.getByTestId('dashboard-guest-list-participants'));
    fireEvent.click(screen.getByTestId('dashboard-payments-save'));

    await waitFor(() => expect(updateEvent).toHaveBeenCalledTimes(1));
    const sent = updateEvent.mock.calls[0]![1] as Record<string, unknown>;
    expect(sent).toMatchObject({
      title: data.event.title,
      template: data.event.template,
      meal: data.event.meal,
      description: data.event.description,
      location: data.event.location,
      includes: data.event.includes,
      agenda: data.event.agenda,
      priceCents: data.event.priceCents,
      capacity: data.event.capacity,
      goalCents: data.event.goalCents,
      minimumCents: data.event.minimumCents,
      paymentMethods: 'Yape al 999',
      guestList: 'participants',
    });
    expect(typeof sent.startsAt).toBe('string');
    expect(typeof sent.endsAt).toBe('string');
  });

  it('reunión con PayPal: sin panel de pagos directos', async () => {
    const data = dashboardNone();
    data.event = { ...data.event, paymentProvider: 'paypal_sandbox' };
    vi.spyOn(api, 'getDashboard').mockResolvedValue(data);
    renderDashboard();

    await screen.findByTestId('guest-grid');
    expect(screen.queryByTestId('dashboard-direct-payments')).toBeNull();
  });
});
