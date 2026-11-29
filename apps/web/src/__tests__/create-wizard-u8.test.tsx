/**
 * NAP-U8 — el borrador parcial de la avatar fusiona cupo, cuota y visibilidad
 * en el formulario sin borrar lo ya lleno. Sin red: el wizard manual no llama.
 */
import React, { act } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateWizard } from '../components/events/CreateWizard';
import { GUIDE_DRAFT_EVENT } from '../guide/showOnScreen';
import type { DraftEventProposal } from '../lib/draft-proposal';
import { I18nProvider } from '../i18n/I18nContext';
import type { EventInput } from '../types';

function draft(extra: Record<string, unknown>): DraftEventProposal {
  return {
    template: 'evento',
    includes: [],
    suggested: [],
    source: 'rules',
    ...extra,
  } as DraftEventProposal;
}

function sendDraft(extra: Record<string, unknown>): void {
  document.dispatchEvent(new CustomEvent(GUIDE_DRAFT_EVENT, { detail: { proposal: draft(extra) } }));
}

describe('borrador parcial con cupo, cuota y visibilidad (NAP-U8)', () => {
  beforeEach(() => {
    localStorage.setItem('fp_locale', 'es');
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  const renderWizard = (onSubmit: (input: EventInput) => Promise<void>) =>
    render(
      <I18nProvider>
        <CreateWizard onSubmit={onSubmit} onCancel={vi.fn()} isLoading={false} />
      </I18nProvider>,
    );

  it('llena #event-capacity y #event-price sin borrar el título', async () => {
    renderWizard(vi.fn().mockResolvedValue(undefined));
    fireEvent.change(screen.getByLabelText(/Título del Evento/i), { target: { value: 'Asado real' } });
    sendDraft({ suggested: ['headcount', 'budgetCents'], headcount: 10, perPersonCents: 3000 });

    // El título manual sigue en el resumen (previa y fila).
    expect((await screen.findAllByText('Asado real')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Editar Cuota por persona' }));
    expect((document.getElementById('event-capacity') as HTMLInputElement).value).toBe('10');
    // Centavos enteros que se muestran en dólares.
    expect((document.getElementById('event-price') as HTMLInputElement).value).toBe('30.00');
  });

  it('visibilidad pública quita el código y conserva el resto al publicar', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    renderWizard(onSubmit);
    fireEvent.change(screen.getByLabelText(/Título del Evento/i), { target: { value: 'Asado real' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir' }));
    fireEvent.change(screen.getByLabelText(/Lugar o Dirección/i), { target: { value: 'Oficina' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir' }));
    fireEvent.change(screen.getByLabelText(/Cuota por persona/i), { target: { value: '25.00' } });
    fireEvent.change(screen.getByLabelText(/Capacidad máxima/i), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Opciones avanzadas' }));
    fireEvent.change(screen.getByLabelText(/Codigo de acceso/i), { target: { value: 'secreto' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir' }));

    act(() => sendDraft({ suggested: ['visibility'], visibility: 'public' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publicar invitación' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const payload = onSubmit.mock.calls[0][0] as EventInput;
    expect(payload.accessCode).toBeNull();
    expect(payload.capacity).toBe(8);
    expect(payload.priceCents).toBe(2500);
    expect(payload.title).toBe('Asado real');
  });

  it('visibilidad privada lleva al campo para que la persona escriba el código', async () => {
    renderWizard(vi.fn().mockResolvedValue(undefined));
    sendDraft({ suggested: ['visibility'], visibility: 'private' });

    const input = (await screen.findByLabelText(/Codigo de acceso/i)) as HTMLInputElement;
    expect(input.value).toBe('');
    await waitFor(() => expect(document.activeElement).toBe(input));
  });
});
