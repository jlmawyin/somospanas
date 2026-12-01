/**
 * S18 (V9M6SN) — start_new_space tolera pistas opcionales y fill_event_draft
 * ignora claves desconocidas y campos inválidos uno por uno. Sin red real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumeGuideDraftProposal } from '../guide/showOnScreen';
import { createAvatarToolRouter } from '../components/avatar/toolRouter';

describe('router avatar S18 (argumentos tolerantes)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    consumeGuideDraftProposal();
    document.body.innerHTML = '';
    window.history.replaceState({}, '', '/');
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    consumeGuideDraftProposal();
    window.history.replaceState({}, '', '/');
  });

  it('start_new_space con title o slug inválido responde ok y abre la creación', async () => {
    const statuses: Array<[string, string | undefined]> = [];
    const tool = createAvatarToolRouter({
      visitor: 'public',
      openInlineCreate: () => {
        document.body.innerHTML = '<div data-testid="interview-panel"></div>';
        return true;
      },
      reportStatus: (name, toolName) => statuses.push([name, toolName]),
    });

    const withTitle = await tool.route({
      call_id: 's18-1',
      name: 'start_new_space',
      arguments: { title: 'Almuerzo' },
    });
    expect(withTitle).toEqual({ ok: true });
    expect(document.querySelector('[data-testid="interview-panel"]')).toBeTruthy();
    expect(consumeGuideDraftProposal()).toMatchObject({ title: 'Almuerzo', suggested: ['title'] });
    expect(statuses).not.toContainEqual(['tool.args_ignored', 'start_new_space']);

    const withBadSlug = await tool.route({
      call_id: 's18-2',
      name: 'start_new_space',
      arguments: { slug: 'Mi Reunión' },
    });
    expect(withBadSlug).toEqual({ ok: true });
    expect(document.querySelector('[data-testid="interview-panel"]')).toBeTruthy();
    expect(consumeGuideDraftProposal()).toBeNull();
    expect(statuses).toContainEqual(['tool.args_ignored', 'start_new_space']);
  });

  it('fill_event_draft aplica los campos válidos e ignora la clave extra', async () => {
    const navigateTo = vi.fn();
    const tool = createAvatarToolRouter({
      visitor: 'creator',
      navigateTo,
      isInlineCreateMounted: () => true,
    });

    const output = await tool.route({
      call_id: 's18-3',
      name: 'fill_event_draft',
      arguments: { startsAt: '2026-12-12T14:00', title: 'X', foo: 1 },
    });
    expect(output).toEqual({ ok: true });
    expect(consumeGuideDraftProposal()).toMatchObject({
      title: 'X',
      date: '2026-12-12',
      startTime: '14:00',
    });
    expect(navigateTo).not.toHaveBeenCalled();
  });

  it('fill_event_draft solo con una clave desconocida responde invalid_args', async () => {
    const navigateTo = vi.fn();
    const tool = createAvatarToolRouter({ visitor: 'creator', navigateTo });

    const output = await tool.route({
      call_id: 's18-4',
      name: 'fill_event_draft',
      arguments: { foo: 1 },
    });
    expect(output).toEqual({ ok: false, error: 'invalid_args' });
    expect(consumeGuideDraftProposal()).toBeNull();
    expect(navigateTo).not.toHaveBeenCalled();
  });
});
