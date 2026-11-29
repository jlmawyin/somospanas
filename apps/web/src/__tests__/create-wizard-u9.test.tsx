/**
 * NAP-U9 pieza 5 — el CreateWizard manda `visibility` coherente con el mapeo
 * U8 (pública quita el código; con código es privada), sin cambiar su
 * comportamiento por defecto (privada). Sin red: el wizard manual no llama.
 */
import React, { act } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateWizard } from '../components/events/CreateWizard';
import { GUIDE_DRAFT_EVENT } from '../guide/showOnScreen';
import type { DraftEventProposal } from '../lib/draft-proposal';
import { I18nProvider } from '../i18n/I18nContext';
import type { CreateEventInput } from '../api/client';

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

describe('el wizard manda visibility coherente (NAP-U9 pieza 5)', () => {
  beforeEach(() => {
    localStorage.setItem('fp_locale', 'es');
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  const renderWizard = (onSubmit: (input: CreateEventInput) => Promise<void>) =>
    render(
      <I18nProvider>
        <CreateWizard onSubmit={onSubmit} onCancel={vi.fn()} isLoading={false} />
      </I18nProvider>,
    );

  /** Llena lo obligatorio hasta el resumen, sin tocar el código. */
  const fillToReview = (): void => {
    fireEvent.change(screen.getByLabelText(/Título del Evento/i), { target: { value: 'Asado real' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir' }));
    fireEvent.change(screen.getByLabelText(/Lugar o Dirección/i), { target: { value: 'Oficina' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir' }));
    fireEvent.change(screen.getByLabelText(/Cuota por persona/i), { target: { value: '25.00' } });
    fireEvent.change(screen.getByLabelText(/Capacidad máxima/i), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir' }));
  };

  const lastPayload = (onSubmit: ReturnType<typeof vi.fn>): CreateEventInput =>
    onSubmit.mock.calls[onSubmit.mock.calls.length - 1][0] as CreateEventInput;

  it('por defecto publica privada, como antes', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    renderWizard(onSubmit);
    fillToReview();
    fireEvent.click(screen.getByRole('button', { name: 'Publicar invitación' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const payload = lastPayload(onSubmit);
    expect(payload.visibility).toBe('private');
    expect(payload.title).toBe('Asado real');
    expect(payload.accessCode).toBeUndefined();
  });

  it('propuesta pública: publica pública y sin código', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    renderWizard(onSubmit);
    fillToReview();

    act(() => sendDraft({ suggested: ['visibility'], visibility: 'public' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publicar invitación' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const payload = lastPayload(onSubmit);
    expect(payload.visibility).toBe('public');
    expect(payload.accessCode).toBeNull();
  });

  it('con código escrito la invitación es privada', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Publicar invitación' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const payload = lastPayload(onSubmit);
    expect(payload.visibility).toBe('private');
    expect(payload.accessCode).toBe('secreto');
  });

  it('escribir un código tras la propuesta pública vuelve a privada', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    renderWizard(onSubmit);
    fillToReview();

    act(() => sendDraft({ suggested: ['visibility'], visibility: 'public' }));
    fireEvent.click(screen.getByRole('button', { name: 'Editar Cuota por persona' }));
    fireEvent.click(screen.getByRole('button', { name: 'Opciones avanzadas' }));
    fireEvent.change(screen.getByLabelText(/Codigo de acceso/i), { target: { value: 'secreto' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar y seguir' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publicar invitación' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const payload = lastPayload(onSubmit);
    expect(payload.visibility).toBe('private');
    expect(payload.accessCode).toBe('secreto');
  });
});
