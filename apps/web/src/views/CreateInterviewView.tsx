/**
 * Entrevista de creación (NAP-U3): la persona arma su reunión conversando con
 * la avatar. La avatar va a la izquierda (video, subtítulos y micrófono de
 * U1); a la derecha, el formulario se llena por pasos y el dorado marca solo
 * el paso activo. `fill_event_draft` con step llena los campos y activa ese
 * paso; la persona corrige a mano cuando quiere y solo ella publica. Al
 * publicar, la pantalla final muestra la invitación, la dirección propia, los
 * dos QR, el correo opcional y cómo compartirla.
 * NAP-U5: sugeridas por tag, anfitriona que recibe invitados, ?subdominio=,
 * saludo propio con foto y resumen del borrador al cambiar de avatar.
 * NAP-U12: el formulario y el panel final viven en `CreateInterviewPanel`
 * (maqueta `page`); esta vista conserva el catálogo, el selector, la avatar
 * y el resumen al reiniciar.
 */
import React, { useEffect, useRef, useState } from 'react';
import { AVATAR_TAGS, recommendAvatarId, type AvatarTag } from '@fiestapay/shared';
import { api, type AvatarCatalogItem } from '../api/client';
import { useI18n, useMessages } from '../i18n/I18nContext';
import { interviewCatalog } from '../i18n/messages/interview';
import {
  AVATAR_SUGGEST_EVENT,
  consumeAvatarSuggestion,
  type AvatarSuggestDetail,
} from '../components/avatar/avatar-suggest';
import { DEFAULT_AVATAR_PREVIEW_URL, NapsterAvatar } from '../components/avatar/NapsterAvatar';
import { pickDefaultGuideAvatar } from '../components/avatar/defaultGuide';
import { preloadAvatarAssets, scheduleAvatarPreload } from '../components/avatar/avatar-preload';
import { AvatarPicker } from '../components/avatar/AvatarPicker';
import { CreateInterviewPanel } from '../components/interview/CreateInterviewPanel';
import type { NapsterSessionStatus } from '../components/avatar/useNapsterSession';

interface CreateInterviewViewProps {
  onDone: (slug: string) => void;
  onCancel: () => void;
  onShowToast: (type: 'success' | 'error' | 'info' | 'warning', message: string, title?: string) => void;
  recoveryAvailable?: boolean;
}

export const CreateInterviewView: React.FC<CreateInterviewViewProps> = ({
  onDone,
  onCancel,
  onShowToast,
  recoveryAvailable = false,
}) => {
  const { locale } = useI18n();
  const m = useMessages(interviewCatalog);

  const [avatars, setAvatars] = useState<AvatarCatalogItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [restartToken, setRestartToken] = useState(0);
  const [sessionStatus, setSessionStatus] = useState<NapsterSessionStatus>('idle');
  const sessionApiRef = useRef<{
    status: NapsterSessionStatus;
    textReady: boolean;
    notifyPublished: () => void;
    notifySystem: (message: string) => void;
  } | null>(null);
  /** NAP-U5: tag de `suggest_avatars`; la fila resalta las de ese tag. */
  const [suggestedTag, setSuggestedTag] = useState<AvatarTag | null>(null);
  /** NAP-13: anfitriona elegida a mano por el organizador, si ya eligió. */
  const [pickedId, setPickedId] = useState<string | null>(null);
  /** NAP-U5: resumen del borrador para la nueva avatar al reiniciar. */
  const pendingSummaryRef = useRef<string | null>(null);
  /** NAP-U12: el panel asigna aquí cómo resumir su borrador. */
  const draftSummaryRef = useRef<(() => string | null) | null>(null);

  const selected = avatars.find((item) => item.id === selectedId) ?? null;

  useEffect(() => {
    let alive = true;
    api
      .getAvatars()
      .then((res) => {
        if (!alive) return;
        setAvatars(res.avatars);
        setSelectedId(pickDefaultGuideAvatar(res.avatars)?.avatarId ?? null);
      })
      .catch(() => {
        // Sin catálogo no hay fila; la sesión usa la default del servidor.
        if (alive) setAvatars([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  // NAP-U13: precarga sin sesión cuando el navegador está libre.
  const selectedPhotoRef = useRef<string | null>(null);
  selectedPhotoRef.current = selected?.previewUrl ?? null;
  useEffect(() => {
    scheduleAvatarPreload(() => selectedPhotoRef.current ?? DEFAULT_AVATAR_PREVIEW_URL);
  }, []);
  useEffect(() => {
    if (selected?.previewUrl) preloadAvatarAssets(selected.previewUrl);
  }, [selected]);

  // NAP-U5: `suggest_avatars{tag}` resalta las de ese tag; la persona elige.
  useEffect(() => {
    const pending = consumeAvatarSuggestion();
    if (pending) setSuggestedTag(pending);
    const onSuggest = (event: Event): void => {
      const tag = (event as CustomEvent<AvatarSuggestDetail>).detail?.tag;
      consumeAvatarSuggestion();
      if (tag && AVATAR_TAGS.some((entry) => entry.id === tag)) setSuggestedTag(tag);
    };
    document.addEventListener(AVATAR_SUGGEST_EVENT, onSuggest);
    return () => document.removeEventListener(AVATAR_SUGGEST_EVENT, onSuggest);
  }, []);

  const suggestedIds = suggestedTag ? avatars.filter((item) => item.tags.includes(suggestedTag)).map((item) => item.id) : [];
  const suggestedTagLabel = suggestedTag
    ? (AVATAR_TAGS.find((entry) => entry.id === suggestedTag)?.[locale] ?? null)
    : null;
  /**
   * NAP-13: recomendada para la reunión con el tag, en el orden del catálogo.
   * Si el organizador aún no eligió anfitriona, la recomendada viaja como
   * anfitriona de la reunión sin cambiar la guía en vivo. Sin tag, no hay
   * insignia ni propuesta.
   */
  const recommendedId = suggestedTag ? recommendAvatarId(avatars, suggestedTag) : null;
  const hostId = pickedId ?? recommendedId ?? selected?.id ?? null;

  const sessionActive = sessionStatus === 'connecting' || sessionStatus === 'live' || sessionStatus === 'text';

  /** Entrega el resumen pendiente en cuanto la (nueva) sesión puede oírlo. */
  const flushResumeSummary = (apiState: {
    status: NapsterSessionStatus;
    textReady: boolean;
    notifySystem: (message: string) => void;
  }): void => {
    const summary = pendingSummaryRef.current;
    if (!summary) return;
    const audible = apiState.status === 'live' || (apiState.status === 'text' && apiState.textReady);
    if (!audible) return;
    pendingSummaryRef.current = null;
    apiState.notifySystem(summary);
  };

  const flushResumeSummaryRef = useRef(flushResumeSummary);
  flushResumeSummaryRef.current = flushResumeSummary;

  const onPickAvatar = (id: string): void => {
    // El borrador se conserva: solo se guarda el resumen para la nueva.
    if (sessionActive) pendingSummaryRef.current = draftSummaryRef.current?.() ?? null;
    setSelectedId(id);
    setPickedId(id);
    // Con sesión en curso la tarjeta reinicia con la nueva elegida.
    setRestartToken((n) => n + 1);
  };

  return (
    <CreateInterviewPanel
      layout="page"
      onDone={onDone}
      onCancel={onCancel}
      onShowToast={onShowToast}
      recoveryAvailable={recoveryAvailable}
      avatarId={hostId}
      notifyPublished={() => sessionApiRef.current?.notifyPublished()}
      draftSummaryRef={draftSummaryRef}
      picker={
        <AvatarPicker
          avatars={avatars}
          selectedId={selectedId}
          suggestedIds={suggestedIds}
          suggestedTagLabel={suggestedTagLabel}
          recommendedId={recommendedId}
          sessionActive={sessionActive}
          onSelect={onPickAvatar}
        />
      }
      avatar={
        <NapsterAvatar
          intent="create"
          avatarId={selected?.id}
          guideName={selected?.firstName}
          previewUrl={selected?.previewUrl}
          restartToken={restartToken}
          idleGreeting={m.interviewGreeting}
          onSessionApi={(apiState) => {
            sessionApiRef.current = apiState;
            setSessionStatus(apiState.status);
            flushResumeSummaryRef.current(apiState);
          }}
        />
      }
    />
  );
};
