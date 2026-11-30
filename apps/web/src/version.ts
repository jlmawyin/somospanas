/**
 * NAP-U18: versión visible de la web para identificar el despliegue que probó
 * cada reporte. `APP_VERSION` es el único número de versión; el director lo
 * sube en cada despliegue. La fecha de compilación llega por define de Vite.
 */

export const APP_VERSION = '1.13';

/** Fecha fija de pruebas y de compilaciones sin define (hora de Ecuador). */
export const FALLBACK_BUILD_DATE = '2026-11-30T12:00:00.000Z';

/** Letras de mes del contrato U18, de enero a diciembre. */
export const MONTH_LETTERS = ['e', 'f', 'mz', 'ab', 'my', 'jn', 'jl', 'ag', 's', 'o', 'n', 'd'] as const;

function guayaquilDate(date: Date): { month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Guayaquil',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(date);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 || day > 31) {
    throw new Error('fecha de compilacion invalida');
  }
  return { month, day };
}

/**
 * Formatea `v<version><letra-de-mes><día>` con la fecha en America/Guayaquil.
 * Entrada: fecha de compilación y versión. Salida: por ejemplo `v1.11n30`.
 */
export function formatVersionLabel(date: Date, version: string = APP_VERSION): string {
  const safe = Number.isNaN(date.getTime()) ? new Date(FALLBACK_BUILD_DATE) : date;
  const { month, day } = guayaquilDate(safe);
  return `v${version}${MONTH_LETTERS[month - 1]}${day}`;
}

function buildDate(): Date {
  const raw = typeof __BUILD_DATE__ === 'undefined' ? FALLBACK_BUILD_DATE : __BUILD_DATE__;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? new Date(FALLBACK_BUILD_DATE) : parsed;
}

/** Etiqueta ya resuelta que muestran el encabezado y el diagnóstico. */
export const APP_VERSION_LABEL = formatVersionLabel(buildDate());
