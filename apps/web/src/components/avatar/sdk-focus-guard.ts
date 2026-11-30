/**
 * Guardia de foco del SDK Napster (NAP-U15). El SDK mueve el foco en varios
 * cambios de estado (permiso de micrófono, superposiciones) con focus() sin
 * preventScroll, lo que desplaza la ventana sola. Esta guardia envuelve
 * `HTMLElement.prototype.focus` mientras la sesión de video vive y fuerza
 * preventScroll solo en elementos del SDK (dentro de su contenedor o con
 * marca `np_companion`); el foco se sigue moviendo para lectores de
 * pantalla. Se instala al iniciar la sesión y se retira al desmontar.
 */

type FocusFn = (this: HTMLElement, options?: FocusOptions) => void;

let installs = 0;
let originalFocus: FocusFn | null = null;
const roots = new Set<object>();

function isSdkElement(element: HTMLElement): boolean {
  for (const root of roots) {
    try {
      if (root instanceof Node && root.contains(element)) return true;
    } catch {
      // Una raíz ilegible no bloquea al resto.
    }
  }
  try {
    if (element.id.startsWith('np_companion')) return true;
    const classes = element.className;
    if (typeof classes === 'string' && classes.includes('np_companion-')) return true;
  } catch {
    // Sin marca legible no es del SDK.
  }
  return false;
}

/**
 * Instala la guardia para un contenedor del SDK. Devuelve la limpieza, que
 * debe correr al desmontar. Reentrante: varias tarjetas comparten el
 * envoltorio y la última limpieza restaura el focus original.
 */
export function installSdkNoScrollFocus(root: ParentNode | null): () => void {
  if (typeof HTMLElement === 'undefined' || typeof HTMLElement.prototype.focus !== 'function') {
    return () => undefined;
  }
  if (installs === 0) {
    const current = HTMLElement.prototype.focus as FocusFn;
    originalFocus = current;
    const wrapped: FocusFn = function (this: HTMLElement, options?: FocusOptions): void {
      const original = originalFocus ?? current;
      try {
        if (isSdkElement(this)) {
          const base = options && typeof options === 'object' ? options : {};
          (original as FocusFn).call(this, { ...base, preventScroll: true });
          return;
        }
      } catch {
        // Si la detección falla, el foco sigue con sus opciones originales.
      }
      (original as FocusFn).call(this, options);
    };
    try {
      HTMLElement.prototype.focus = wrapped as typeof HTMLElement.prototype.focus;
    } catch {
      originalFocus = null;
      return () => undefined;
    }
  }
  installs += 1;
  if (root) roots.add(root);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (root) roots.delete(root);
    installs = Math.max(0, installs - 1);
    if (installs === 0 && originalFocus) {
      try {
        HTMLElement.prototype.focus = originalFocus as typeof HTMLElement.prototype.focus;
      } catch {
        // Sin restauración, el envoltorio restante sigue sin desplazar.
      }
      originalFocus = null;
    }
  };
}
