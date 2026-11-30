/**
 * NAP-U11 — la guía crea desde la portada y el reporte de fallos es visible:
 * `crear-reunion` resalta el botón dorado y `report-problem` abre el control
 * de reporte en cualquier página con guía. Listas cerradas, sin red.
 */
import { describe, expect, it } from 'vitest';
import { AVATAR_TOOLS } from '../src/avatar-tools.js';
import { CREATE_UI_TARGETS, GUIDE_UI_TARGETS, ROOT_UI_TARGETS } from '../src/ui-guide.js';

describe('destinos U11 de show_on_screen', () => {
  it('la raíz acepta crear-reunion para resaltar el botón dorado', () => {
    expect(ROOT_UI_TARGETS).toContain('crear-reunion');
    const target = AVATAR_TOOLS.show_on_screen.parameters.properties.target as { enum: string[] };
    expect(target.enum).toContain('crear-reunion');
  });

  it('report-problem vale en toda página con guía y viaja en el enum', () => {
    expect(GUIDE_UI_TARGETS).toEqual(['report-problem']);
    const target = AVATAR_TOOLS.show_on_screen.parameters.properties.target as { enum: string[] };
    expect(target.enum).toContain('report-problem');
  });

  it('las listas siguen cerradas: sin PayPal, demo ni comodines', () => {
    const target = AVATAR_TOOLS.show_on_screen.parameters.properties.target as { enum: string[] };
    expect(ROOT_UI_TARGETS as readonly string[]).not.toContain('openPayPal');
    expect(ROOT_UI_TARGETS as readonly string[]).not.toContain('paymentDemo');
    expect(GUIDE_UI_TARGETS).toHaveLength(1);
    expect(CREATE_UI_TARGETS).toEqual(['recovery-email']);
    for (const id of target.enum) expect(id).not.toContain('*');
  });
});
