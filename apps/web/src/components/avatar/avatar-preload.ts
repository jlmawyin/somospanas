/**
 * Precarga sin sesión (NAP-U13): cuando el navegador está libre, calienta el
 * módulo del SDK de Napster y la foto de la guía, sin pedir token, micrófono
 * ni conexión. Best-effort e idempotente; el clic sigue siendo la única vía
 * para abrir sesión.
 */

let sdkPreloaded = false;
const photosPreloaded = new Set<string>();

/** Calienta la foto con `Image` y un `link[rel=preload]` observable. */
export function preloadAvatarPhoto(photoUrl: string | null | undefined): void {
  if (!photoUrl) return;
  const url = photoUrl.trim();
  if (url.length === 0 || photosPreloaded.has(url)) return;
  photosPreloaded.add(url);
  try {
    const img = new Image();
    img.src = url;
  } catch {
    // La precarga nunca rompe la vista.
  }
  try {
    if (typeof document !== 'undefined' && !document.querySelector(`link[data-avatar-preload="${url}"]`)) {
      const link = document.createElement('link');
      link.rel = 'preload';
      link.as = 'image';
      link.href = url;
      link.setAttribute('data-avatar-preload', url);
      document.head.appendChild(link);
    }
  } catch {
    // Sin DOM no hay marca observable; la `Image` ya calentó.
  }
}

/** Calienta el SDK con el mismo import dinámico que usa la sesión. */
export function preloadAvatarSdk(): void {
  if (sdkPreloaded) return;
  sdkPreloaded = true;
  try {
    void import('@touchcastllc/napster-companion-api').catch(() => undefined);
  } catch {
    // La sesión lo importa de verdad al hacer clic.
  }
}

/** SDK + foto de una vez; lo que ya se hizo no se repite. */
export function preloadAvatarAssets(photoUrl?: string | null): void {
  preloadAvatarSdk();
  if (photoUrl) preloadAvatarPhoto(photoUrl);
}

/**
 * Programa la precarga cuando el navegador esté libre
 * (`requestIdleCallback` con respaldo `setTimeout`). Nunca toca red de
 * sesión, micrófono ni conexión.
 */
export function scheduleAvatarPreload(getPhoto: () => string | null | undefined): void {
  const run = (): void => {
    try {
      preloadAvatarAssets(getPhoto());
    } catch {
      // La precarga nunca rompe la vista.
    }
  };
  try {
    const idle = (
      window as unknown as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      }
    ).requestIdleCallback;
    if (typeof idle === 'function') {
      idle.call(window, run, { timeout: 2000 });
      return;
    }
  } catch {
    // Sin idle, cae al temporizador.
  }
  try {
    window.setTimeout(run, 1);
  } catch {
    // Sin temporizador no hay precarga; el clic sigue funcionando.
  }
}

/** Solo pruebas: rearma la precarga entre casos. */
export function resetAvatarPreloadForTests(): void {
  sdkPreloaded = false;
  photosPreloaded.clear();
  try {
    document.querySelectorAll('link[data-avatar-preload]').forEach((link) => link.remove());
  } catch {
    // Sin DOM no hay marcas que limpiar.
  }
}
