/**
 * NAP-U9 — privada o pública en la entrevista: control con privada por
 * defecto, la avatar lo llena con `visibility` + step, publicar envía la
 * elección (pública sin código; un 400 muestra su mensaje sin perder el
 * borrador) y el panel final dice dónde quedó. Sin red: fetch y SDK falsos.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { CreateInterviewView } from '../views/CreateInterviewView';
import { GUIDE_DRAFT_EVENT } from '../guide/showOnScreen';

vi.mock('@touchcastllc/napster-companion-api', () => ({
  NapsterCompanionApiSdk: { init: vi.fn() },
  DataChannelMessageType: { SEND_MESSAGE: 'send_message', FUNCTION_CALL_OUTPUT: 'send_function_output' },
}));

const AVATARS = {
  avatars: [
    { id: 'elena', firstName: 'Elena', displayName: 'Elena Navarro', gender: 'female', previewUrl: 'https://img/e.jpg', loopUrl: null, tags: ['fiesta'], default: true },
  ],
};

const EVENT = {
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

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('visibilidad privada o pública en la entrevista (NAP-U9)', () => {
  const fetchMock = vi.fn();
  const posts: Array<{ url: string; body: Record<string, unknown> }> = [];
  let failNextCreateWith: { status: number; error: string } | null = null;

  beforeEach(() => {
    localStorage.setItem('fp_locale', 'es');
    posts.length = 0;
    failNextCreateWith = null;
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url === '/api/avatars') return json(AVATARS);
      if (url === '/api/events' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        posts.push({ url, body });
        if (failNextCreateWith) {
          const failure = failNextCreateWith;
          failNextCreateWith = null;
          return json({ error: failure.error }, failure.status);
        }
        return json({ event: EVENT, adminKey: 'clave-1' });
      }
      if (url === `/api/events/${EVENT.slug}/recovery`) {
        return json({ contact: { state: 'none', masked: null } });
      }
      if (url === `/api/events/${EVENT.slug}/avatar`) {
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

  const renderInterview = (onShowToast = vi.fn()) =>
    render(
      <I18nProvider>
        <CreateInterviewView onDone={vi.fn()} onCancel={vi.fn()} onShowToast={onShowToast} />
      </I18nProvider>,
    );

  const goReview = async (): Promise<void> => {
    renderInterview();
    await screen.findByTestId('avatar-pick-elena');
    fireEvent.click(screen.getByTestId('interview-step-7'));
  };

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

  const sendVisibilityDraft = (visibility: string): void => {
    document.dispatchEvent(
      new CustomEvent(GUIDE_DRAFT_EVENT, {
        detail: {
          proposal: {
            template: 'evento',
            visibility,
            includes: [],
            suggested: ['visibility'],
            source: 'rules',
            step: 'visibility',
          },
        },
      }),
    );
  };

  it('pieza 1: privada por defecto, con su línea, y se cambia a mano', async () => {
    await goReview();
    // Radiogroup con label; cada opción explica qué significa.
    expect(screen.getByRole('radiogroup', { name: '¿Quién puede ver tu reunión?' })).toBeInTheDocument();
    const privada = screen.getByTestId('interview-visibility-private');
    const publica = screen.getByTestId('interview-visibility-public');
    expect(privada).toHaveAttribute('aria-checked', 'true');
    expect(publica).toHaveAttribute('aria-checked', 'false');
    expect(privada).toHaveTextContent('Solo quien tenga el enlace.');
    expect(publica).toHaveTextContent('Aparece en el directorio de somospanas.com.');
    expect(screen.getByTestId('interview-review')).toHaveTextContent('Privada');

    fireEvent.click(publica);
    expect(publica).toHaveAttribute('aria-checked', 'true');
    expect(privada).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByTestId('interview-review')).toHaveTextContent('Pública');
  });

  it('pieza 1: el control se alcanza y se opera con teclado', async () => {
    await goReview();
    const publica = screen.getByTestId('interview-visibility-public') as HTMLButtonElement;
    expect(publica.tagName).toBe('BUTTON');
    publica.focus();
    expect(document.activeElement).toBe(publica);
    // Enter o espacio sobre el botón dispara el clic.
    fireEvent.click(publica);
    expect(publica).toHaveAttribute('aria-checked', 'true');
  });

  it('pieza 1: en inglés dice Private y Public con su línea', async () => {
    localStorage.setItem('fp_locale', 'en');
    renderInterview();
    await screen.findByTestId('avatar-pick-elena');
    fireEvent.click(screen.getByTestId('interview-step-7'));
    expect(screen.getByRole('radiogroup', { name: 'Who can see your gathering?' })).toBeInTheDocument();
    expect(screen.getByTestId('interview-visibility-private')).toHaveTextContent('Only people with the link.');
    expect(screen.getByTestId('interview-visibility-public')).toHaveTextContent(
      'Appears in the somospanas.com directory.',
    );
  });

  it('pieza 2: la avatar lo llena y resalta la revisión en dorado', async () => {
    renderInterview();
    await screen.findByTestId('avatar-pick-elena');
    sendVisibilityDraft('public');

    expect(await screen.findByTestId('interview-draft-notice')).toHaveTextContent('Revisar');
    expect(screen.getByTestId('interview-step-7')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByTestId('interview-step-7')).toHaveClass('interview-step-active');
    expect(screen.getByTestId('interview-visibility-public')).toHaveAttribute('aria-checked', 'true');
  });

  it('pieza 2: la elección manual no la pisa el borrador', async () => {
    await goReview();
    fireEvent.click(screen.getByTestId('interview-visibility-public'));
    sendVisibilityDraft('private');

    // El paso se activa, pero el valor manual se conserva.
    expect(await screen.findByTestId('interview-draft-notice')).toBeInTheDocument();
    expect(screen.getByTestId('interview-visibility-public')).toHaveAttribute('aria-checked', 'true');
  });

  it('pieza 3: publicar envía la elección y pública va sin código', async () => {
    await fillToReview();
    fireEvent.click(screen.getByTestId('interview-visibility-public'));
    fireEvent.click(screen.getByTestId('interview-publish'));

    expect(await screen.findByTestId('interview-final')).toBeInTheDocument();
    const body = posts.find((post) => post.url === '/api/events')?.body;
    expect(body).toMatchObject({ visibility: 'public' });
    expect(body).not.toHaveProperty('accessCode');
  });

  it('pieza 3: por defecto publica privada', async () => {
    await fillToReview();
    fireEvent.click(screen.getByTestId('interview-publish'));

    expect(await screen.findByTestId('interview-final')).toBeInTheDocument();
    expect(posts.find((post) => post.url === '/api/events')?.body).toMatchObject({ visibility: 'private' });
  });

  it('pieza 3: un 400 muestra su mensaje sin perder el borrador', async () => {
    const onShowToast = vi.fn();
    renderInterview(onShowToast);
    await screen.findByTestId('avatar-pick-elena');
    fireEvent.change(screen.getByTestId('interview-title'), { target: { value: 'Asado del sábado' } });
    fireEvent.click(screen.getByTestId('interview-step-4'));
    fireEvent.change(screen.getByTestId('interview-location'), { target: { value: 'Mi casa' } });
    fireEvent.click(screen.getByTestId('interview-step-5'));
    fireEvent.change(screen.getByTestId('interview-capacity'), { target: { value: '10' } });
    fireEvent.click(screen.getByTestId('interview-step-6'));
    fireEvent.change(screen.getByTestId('interview-price'), { target: { value: '25' } });
    fireEvent.click(screen.getByTestId('interview-step-7'));

    failNextCreateWith = { status: 400, error: 'Esa dirección ya está tomada' };
    fireEvent.click(screen.getByTestId('interview-publish'));

    expect(await screen.findByTestId('interview-step-error')).toHaveTextContent('Esa dirección ya está tomada');
    await waitFor(() => expect(onShowToast).toHaveBeenCalledWith('error', 'Esa dirección ya está tomada', expect.anything()));
    // Nada se publicó ni se borró: el borrador sigue intacto.
    expect(screen.queryByTestId('interview-final')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('interview-step-1'));
    expect(screen.getByTestId('interview-title')).toHaveValue('Asado del sábado');
    fireEvent.click(screen.getByTestId('interview-step-7'));
    expect(screen.getByTestId('interview-visibility-private')).toHaveAttribute('aria-checked', 'true');

    // Reintentar con el mismo borrador publica.
    fireEvent.click(screen.getByTestId('interview-publish'));
    expect(await screen.findByTestId('interview-final')).toBeInTheDocument();
    expect(posts).toHaveLength(2);
  });

  it('pieza 4: el panel final dice si quedó pública o privada', async () => {
    await fillToReview();
    fireEvent.click(screen.getByTestId('interview-visibility-public'));
    fireEvent.click(screen.getByTestId('interview-publish'));

    expect(await screen.findByTestId('interview-final-visibility')).toHaveTextContent(
      'Pública: aparece en el directorio de somospanas.com.',
    );
  });

  it('pieza 4: privada dice que es solo con el enlace (también en inglés)', async () => {
    await fillToReview();
    fireEvent.click(screen.getByTestId('interview-publish'));
    expect(await screen.findByTestId('interview-final-visibility')).toHaveTextContent(
      'Privada: solo quien tenga el enlace.',
    );

    cleanup();
    localStorage.setItem('fp_locale', 'en');
    posts.length = 0;
    renderInterview();
    await screen.findByTestId('avatar-pick-elena');
    fireEvent.change(screen.getByTestId('interview-title'), { target: { value: 'Saturday barbecue' } });
    fireEvent.click(screen.getByTestId('interview-step-4'));
    fireEvent.change(screen.getByTestId('interview-location'), { target: { value: 'My place' } });
    fireEvent.click(screen.getByTestId('interview-step-5'));
    fireEvent.change(screen.getByTestId('interview-capacity'), { target: { value: '10' } });
    fireEvent.click(screen.getByTestId('interview-step-6'));
    fireEvent.change(screen.getByTestId('interview-price'), { target: { value: '25' } });
    fireEvent.click(screen.getByTestId('interview-step-7'));
    fireEvent.click(screen.getByTestId('interview-publish'));
    expect(await screen.findByTestId('interview-final-visibility')).toHaveTextContent(
      'Private: only people with the link.',
    );
  });
});
