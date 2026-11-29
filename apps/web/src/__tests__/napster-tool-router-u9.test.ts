/**
 * NAP-U9 pieza 2 — `fill_event_draft` acepta `step: 'visibility'` y la
 * visibilidad válida viaja en la propuesta. Sin red real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumeGuideDraftProposal } from '../guide/showOnScreen';
import { createAvatarToolRouter } from '../components/avatar/toolRouter';

describe('router avatar U9 (paso de visibilidad)', () => {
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

  it("step 'visibility' con valor válido produce propuesta de visibilidad", async () => {
    const tool = createAvatarToolRouter({ visitor: 'creator', navigateTo });
    const output = await tool.route({
      call_id: 'u9-1',
      name: 'fill_event_draft',
      arguments: { visibility: 'public', step: 'visibility' },
    });
    expect(output).toEqual({ ok: true });
    expect(navigateTo).toHaveBeenCalledWith('/create');
    const proposal = consumeGuideDraftProposal();
    expect(proposal).toMatchObject({ visibility: 'public', step: 'visibility' });
    expect(proposal?.suggested).toContain('visibility');
  });

  it('una visibilidad inválida se ignora sin romper el paso', async () => {
    const tool = createAvatarToolRouter({ visitor: 'creator', navigateTo });
    const output = await tool.route({
      call_id: 'u9-2',
      name: 'fill_event_draft',
      arguments: { title: 'Asado', visibility: 'friends', step: 'visibility' },
    });
    expect(output).toEqual({ ok: true });
    const proposal = consumeGuideDraftProposal();
    expect(proposal).toMatchObject({ title: 'Asado', step: 'visibility' });
    expect(proposal).not.toHaveProperty('visibility');
    expect(proposal?.suggested).not.toContain('visibility');
  });
});
