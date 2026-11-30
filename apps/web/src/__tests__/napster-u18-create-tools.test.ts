/**
 * NAP-U18 — creación abierta en la portada para el visitante público.
 * Regresión del reporte K9N5QK: «Conoce» → start_new_space → fill_event_draft
 * debe devolver ok mientras la entrevista está montada. Sin red real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumeGuideDraftProposal } from '../guide/showOnScreen';
import { createAvatarToolRouter } from '../components/avatar/toolRouter';

describe('router avatar U18 (creación abierta al público)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    consumeGuideDraftProposal();
    document.body.innerHTML = '';
    window.history.pushState({}, '', '/');
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    window.history.pushState({}, '', '/');
    consumeGuideDraftProposal();
  });

  it('con la entrevista montada, fill_event_draft y suggest_avatars responden ok', async () => {
    document.body.innerHTML = '<div data-testid="interview-panel"></div>';
    const tool = createAvatarToolRouter({ visitor: 'public' });

    const fill = await tool.route({
      call_id: 'u18-1',
      name: 'fill_event_draft',
      arguments: { template: 'comida', step: 'template' },
    });
    expect(fill).toEqual({ ok: true });
    expect(consumeGuideDraftProposal()).toMatchObject({ template: 'comida', step: 'template' });

    const suggest = await tool.route({
      call_id: 'u18-2',
      name: 'suggest_avatars',
      arguments: { tag: 'comida' },
    });
    expect(suggest).toEqual({ ok: true });
  });

  it('sin la entrevista montada las mismas tools vuelven a not_allowed', async () => {
    const tool = createAvatarToolRouter({ visitor: 'public' });
    const fill = await tool.route({
      call_id: 'u18-3',
      name: 'fill_event_draft',
      arguments: { template: 'comida', step: 'template' },
    });
    expect(fill).toEqual({ ok: false, error: 'not_allowed' });
    const suggest = await tool.route({
      call_id: 'u18-4',
      name: 'suggest_avatars',
      arguments: { tag: 'comida' },
    });
    expect(suggest).toEqual({ ok: false, error: 'not_allowed' });
    expect(consumeGuideDraftProposal()).toBeNull();
  });

  it('el panel de cierre ya no mantiene las tools de creación', async () => {
    document.body.innerHTML = '<div data-testid="create-interview-done"></div>';
    const tool = createAvatarToolRouter({ visitor: 'public' });
    const fill = await tool.route({
      call_id: 'u18-8',
      name: 'fill_event_draft',
      arguments: { template: 'comida', step: 'template' },
    });
    expect(fill).toEqual({ ok: false, error: 'not_allowed' });
  });

  it('caso exacto del reporte: Conoce → start_new_space → fill_event_draft(template, step)', async () => {
    const tool = createAvatarToolRouter({
      visitor: 'public',
      openInlineCreate: () => {
        document.body.innerHTML = '<div data-testid="interview-panel"></div>';
        return true;
      },
    });
    const start = await tool.route({ call_id: 'u18-5', name: 'start_new_space', arguments: {} });
    expect(start).toEqual({ ok: true });
    const fill = await tool.route({
      call_id: 'u18-6',
      name: 'fill_event_draft',
      arguments: { template: 'comida', step: 'template' },
    });
    expect(fill).toEqual({ ok: true });
    const proposal = consumeGuideDraftProposal();
    expect(proposal).toMatchObject({ template: 'comida', step: 'template' });
    expect(proposal?.suggested).toContain('template');
  });

  it('en ese modo show_on_screen sigue resaltando recovery-email de la creación', async () => {
    document.body.innerHTML = [
      '<div data-testid="interview-panel"></div>',
      '<div data-guide="recovery-email"></div>',
    ].join('');
    const tool = createAvatarToolRouter({ visitor: 'public' });
    const output = await tool.route({
      call_id: 'u18-7',
      name: 'show_on_screen',
      arguments: { target: 'recovery-email' },
    });
    expect(output).toEqual({ ok: true, target: 'recovery-email' });
  });
});
