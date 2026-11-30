/**
 * Visibilidad en el viewport para desplazamientos (NAP-U15). Tras pulsar
 * «Conoce Somos Panas» la ventana no se mueve sola: los desplazamientos
 * propios se saltan cuando el elemento ya se ve entero. Un rectángulo sin
 * área (jsdom, elemento oculto) cuenta como no visible para no cambiar los
 * caminos que ya desplazan en pruebas.
 */

/** Verdadero cuando el elemento está entero dentro del viewport visible. */
export function isFullyOnScreen(element: Element): boolean {
  try {
    const rect = element.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return false;
    const viewportWidth = window.innerWidth || 0;
    const viewportHeight = window.innerHeight || 0;
    if (viewportWidth <= 0 || viewportHeight <= 0) return false;
    return rect.top >= 0 && rect.left >= 0 && rect.bottom <= viewportHeight && rect.right <= viewportWidth;
  } catch {
    return false;
  }
}
