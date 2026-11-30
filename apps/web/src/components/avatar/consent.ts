/**
 * Consentimiento de la demo (NAP-U19): una marca en localStorage con fecha.
 * La guía (video o texto) y la foto del avatar solo arrancan con esta marca;
 * se retira borrando los datos del sitio o desde la página de privacidad.
 */

export const CONSENT_KEY = 'sp_consent_v1';

export interface DemoConsent {
  /** Fecha ISO en que la persona marcó la casilla. */
  date: string;
}

/** Lee la marca; null si nunca se dio o si el valor es ilegible. */
export function readConsent(): DemoConsent | null {
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const date = (parsed as { date?: unknown }).date;
    if (typeof date !== 'string' || date.length === 0) return null;
    return { date };
  } catch {
    return null;
  }
}

/** Guarda la marca con la fecha actual; la casilla ya se marcó en la UI. */
export function saveConsent(): void {
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify({ date: new Date().toISOString() } satisfies DemoConsent));
  } catch {
    // Sin almacenamiento la sesión sigue: el gesto de este clic ya consintió.
  }
}

/** Retira la marca (botón «Retirar consentimiento» de la política). */
export function clearConsent(): void {
  try {
    localStorage.removeItem(CONSENT_KEY);
  } catch {
    // Si no se puede borrar, la marca ilegible equivale a no consentir.
  }
}
