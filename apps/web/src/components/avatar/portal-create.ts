/**
 * Apertura de la creación en línea de la portada (NAP-U12). La tool
 * `start_new_space` la pide y `PortalLandingView` la abre sin navegar ni
 * reiniciar la sesión; el aviso de sistema a la guía lo manda la vista, que
 * es la que guarda el `notifySystem` de la sesión. Mismo patrón de evento de
 * un solo uso que `avatar-open`/`avatar-suggest`, en rutas propias de avatar.
 */

/** La portada escucha este evento para abrir la entrevista en línea. */
export const PORTAL_CREATE_OPEN_EVENT = 'somospanas:portal-create-open' as const;

/** Pide a la portada montada que abra la creación en línea. */
export function openPortalCreate(): void {
  try {
    document.dispatchEvent(new CustomEvent(PORTAL_CREATE_OPEN_EVENT));
  } catch {
    // Sin portada montada el aviso no hace nada.
  }
}
