/**
 * Guía por defecto del catálogo (NAP-U11): la marcada `default` del servidor
 * o la primera de la lista. La entrevista (/create) y la portada resuelven la
 * misma foto y el mismo nombre con este helper, sin duplicar la regla.
 */
import type { AvatarCatalogItem } from '../../api/client';

export interface DefaultGuide {
  avatarId: string;
  previewUrl: string;
  guideName: string;
}

/** La default del catálogo o la primera; null sin catálogo. */
export function pickDefaultGuideAvatar(avatars: readonly AvatarCatalogItem[]): DefaultGuide | null {
  const favorite = avatars.find((item) => item.default) ?? avatars[0] ?? null;
  if (!favorite) return null;
  return { avatarId: favorite.id, previewUrl: favorite.previewUrl, guideName: favorite.firstName };
}
