/**
 * NAP-U8 — `fill_event_draft` parcial (cupo, cuota, visibilidad) y
 * `show_on_screen{target:'recovery-email'}`. Sin red real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumeGuideDraftProposal } from '../guide/showOnScreen';
import { AVATAR_FLASH_CLASS, createAvatarToolRouter } from '../components/avatar/toolRouter';

describe('router avatar U8 (cupo, cuota, visibilidad y correo)', () => {
  const navigateTo = vi.fn();

  beforeEach(() => {
    vi.restoreAllMocks();
    navigateTo.mockReset();
    consumeGuideDraftProposal();
    document.body.innerHTML = '';
    Element.prototype.scrollIntoView = vi.fn();
    window.history.pushState({}, '', '/');
  });

  afterEach(() => {
    window.history.pushState({}, '', '/');
    consumeGuideDraftProposal();
  });

  it('fill_event_draft parcial: solo cupo produce propuesta parcial', async () => {
    const tool = createAvatarToolRouter({ visitor: 'creator', navigateTo });
    const output = await tool.route({
      call_id: 'u8-1',
      name: 'fill_event_draft',
      arguments: { headcount: 10, step: 'headcount' },
    });
    expect(output).toEqual({ ok: true });
    expect(navigateTo).toHaveBeenCalledWith('/create');
    const proposal = consumeGuideDraftProposal();
    expect(proposal).toMatchObject({ headcount: 10, step: 'headcount' });
    expect(proposal?.suggested).toContain('headcount');
    expect(proposal?.suggested).not.toContain('title');
    expect(proposal).not.toHaveProperty('title');
  });

  it('fill_event_draft: 30 dólares viajan como 3000 centavos enteros', async () => {
    const tool = createAvatarToolRouter({ visitor: 'creator', navigateTo });
    const output = await tool.route({
      call_id: 'u8-2',
      name: 'fill_event_draft',
      arguments: { perPersonCents: 3000, step: 'perPersonCents' },
    });
    expect(output).toEqual({ ok: true });
    const proposal = consumeGuideDraftProposal();
    expect(proposal).toMatchObject({ perPersonCents: 3000 });
    expect(proposal?.suggested).toContain('budgetCents');
  });

  it('fill_event_draft: la visibilidad válida viaja en la propuesta', async () => {
    const tool = createAvatarToolRouter({ visitor: 'creator', navigateTo });
    const output = await tool.route({
      call_id: 'u8-3',
      name: 'fill_event_draft',
      arguments: { visibility: 'private' },
    });
    expect(output).toEqual({ ok: true });
    const proposal = consumeGuideDraftProposal();
    expect(proposal).toMatchObject({ visibility: 'private' });
    expect(proposal?.suggested).toContain('visibility');
  });

  it('fill_event_draft ignora cupo, cuota o visibilidad inválidos sin romper el resto', async () => {
    const tool = createAvatarToolRouter({ visitor: 'creator', navigateTo });
    const output = await tool.route({
      call_id: 'u8-4',
      name: 'fill_event_draft',
      arguments: {
        title: 'Asado',
        headcount: 0,
        perPersonCents: -5,
        visibility: 'friends',
        step: 'headcount',
      },
    });
    expect(output).toEqual({ ok: true });
    const proposal = consumeGuideDraftProposal();
    expect(proposal).toMatchObject({ title: 'Asado', step: 'headcount' });
    expect(proposal).not.toHaveProperty('headcount');
    expect(proposal).not.toHaveProperty('perPersonCents');
    expect(proposal).not.toHaveProperty('visibility');
    expect(proposal?.suggested).toEqual(['title']);

    const wrongTypes = await tool.route({
      call_id: 'u8-5',
      name: 'fill_event_draft',
      arguments: { title: 'Asado', headcount: 'diez', perPersonCents: '3000', visibility: 1 },
    });
    expect(wrongTypes).toEqual({ ok: true });
    expect(consumeGuideDraftProposal()).toMatchObject({ title: 'Asado' });
    expect(consumeGuideDraftProposal()).toBeNull();
  });

  it('fill_event_draft sin campos abre el formulario con borrador vacío', async () => {
    const tool = createAvatarToolRouter({ visitor: 'creator', navigateTo });
    const output = await tool.route({ call_id: 'u8-6', name: 'fill_event_draft', arguments: {} });
    expect(output).toEqual({ ok: true });
    expect(navigateTo).toHaveBeenCalledWith('/create');
    expect(consumeGuideDraftProposal()).toMatchObject({ template: 'evento', suggested: [] });
  });

  it('fill_event_draft ignora título o fecha inválidos y conserva lo válido (S18)', async () => {
    const tool = createAvatarToolRouter({ visitor: 'creator', navigateTo });
    expect(
      await tool.route({ call_id: 'u8-7', name: 'fill_event_draft', arguments: { title: '' } }),
    ).toEqual({ ok: false, error: 'invalid_args' });
    expect(
      await tool.route({
        call_id: 'u8-8',
        name: 'fill_event_draft',
        arguments: { headcount: 10, startsAt: '2026-13-40T18:00' },
      }),
    ).toEqual({ ok: true });
    expect(navigateTo).toHaveBeenCalledWith('/create');
    const proposal = consumeGuideDraftProposal();
    expect(proposal).toMatchObject({ headcount: 10 });
    expect(proposal).not.toHaveProperty('date');
  });

  it("show_on_screen recovery-email resalta la tarjeta sin escribir el correo", async () => {
    document.body.innerHTML = [
      '<section class="panel" data-guide="recovery-email">',
      '<input id="recovery-email-x" value="" />',
      '</section>',
    ].join('');
    const input = document.getElementById('recovery-email-x') as HTMLInputElement;
    input.value = 'yo@example.com';
    const tool = createAvatarToolRouter({ visitor: 'creator', navigateTo });
    const output = await tool.route({
      call_id: 'u8-9',
      name: 'show_on_screen',
      arguments: { target: 'recovery-email' },
    });
    expect(output).toEqual({ ok: true, target: 'recovery-email' });
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(document.querySelector('[data-guide="recovery-email"]')?.classList.contains(AVATAR_FLASH_CLASS)).toBe(
      true,
    );
    expect(input.value).toBe('yo@example.com');
  });

  it('show_on_screen recovery-email sin tarjeta informa no disponible', async () => {
    const tool = createAvatarToolRouter({ visitor: 'creator', navigateTo });
    const output = await tool.route({
      call_id: 'u8-10',
      name: 'show_on_screen',
      arguments: { target: 'recovery-email' },
    });
    expect(output).toEqual({ ok: false, error: 'unavailable' });
  });
});
