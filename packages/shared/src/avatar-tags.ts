/**
 * Etiquetas cerradas para sugerir avatares (NAP-S3).
 * Depende solo de TypeScript. La web y las tools comparten estos ids bilingües.
 */
export const AVATAR_TAGS = [
  { id: 'fiesta', es: 'Fiesta', en: 'Party' },
  { id: 'karaoke', es: 'Karaoke', en: 'Karaoke' },
  { id: 'musica', es: 'Música', en: 'Music' },
  { id: 'comida', es: 'Comida', en: 'Food' },
  { id: 'reunion', es: 'Reunión', en: 'Meetup' },
  { id: 'deportes', es: 'Deportes', en: 'Sports' },
  { id: 'ejercicio', es: 'Ejercicio', en: 'Exercise' },
  { id: 'playa', es: 'Playa', en: 'Beach' },
  { id: 'viajes', es: 'Viajes', en: 'Travel' },
  { id: 'navidad', es: 'Navidad', en: 'Christmas' },
  { id: 'recaudacion', es: 'Recaudación', en: 'Fundraising' },
  { id: 'estudio', es: 'Estudio', en: 'Study' },
  { id: 'cultura', es: 'Cultura', en: 'Culture' },
  { id: 'eventos', es: 'Eventos', en: 'Events' },
] as const;

export type AvatarTag = (typeof AVATAR_TAGS)[number]['id'];

export const AVATAR_TAG_IDS: readonly AvatarTag[] = AVATAR_TAGS.map((tag) => tag.id);

/** NAP-13: entrada mínima para recomendar la avatar anfitriona sin ids internos de Napster. */
export interface AvatarRecommendationEntry {
  id: string;
  /** Etiquetas de Jorge, en el orden del catálogo. */
  tags: readonly string[];
  /** Etiquetas que devuelve Napster; hoy vacío, listo para cuando lleguen. */
  napsterTags?: readonly string[];
  default?: boolean;
}

/**
 * NAP-13: recomienda una avatar para el tipo de reunión, en el orden del catálogo.
 * Orden: primera con `tags` de Jorge, primera con `napsterTags`, la default, la primera.
 * Entrada: catálogo y etiqueta cerrada. Salida: id recomendado o null si no hay avatares.
 */
export function recommendAvatarId(
  avatars: readonly AvatarRecommendationEntry[],
  tag: string,
): string | null {
  const withOwnTag = avatars.find((avatar) => avatar.tags.includes(tag));
  if (withOwnTag) return withOwnTag.id;
  const withNapsterTag = avatars.find((avatar) => avatar.napsterTags?.includes(tag));
  if (withNapsterTag) return withNapsterTag.id;
  const byDefault = avatars.find((avatar) => avatar.default);
  if (byDefault) return byDefault.id;
  return avatars[0]?.id ?? null;
}
