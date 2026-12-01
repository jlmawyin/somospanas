/**
 * Enlace a la política de privacidad (NAP-U19). En la raíz y el legado es
 * relativo (/privacidad o /privacy); en subdominios de reunión es absoluto a
 * somospanas.com, donde vive la página.
 */

export const PRIVACY_ROOT = 'https://somospanas.com';

export type PrivacyLocale = 'es' | 'en';

export function privacyPath(locale: PrivacyLocale): '/privacidad' | '/privacy' {
  return locale === 'en' ? '/privacy' : '/privacidad';
}

/** Href listo para pintar en avisos, pies, casillas y líneas de invitación. */
export function privacyHref(locale: PrivacyLocale, hostname = window.location.hostname): string {
  if (hostname.toLowerCase().endsWith('.somospanas.com')) {
    return `${PRIVACY_ROOT}${privacyPath(locale)}`;
  }
  return privacyPath(locale);
}
