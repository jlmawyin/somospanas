/**
 * Vigilante de cuadros del video (NAP-U22, «labios congelados»): mientras hay
 * video, si no llegan cuadros nuevos en 1,5 s con la sesión conectada,
 * primero intenta `play()` y si sigue congelado funde a la foto animada
 * hasta que vuelvan. Sin contenido multimedia en el diagnóstico: episodios
 * (`video.stall.<n>`) y ms del más largo (`video.resume.<ms>ms`).
 */
import { useEffect, useRef, useState } from 'react';

/** NAP-U22: sin cuadros nuevos este tiempo, el video se declara congelado. */
export const VIDEO_STALL_AFTER_MS = 1_500;
/** NAP-U22: congelado este tiempo, se funde a la foto hasta que vuelvan. */
export const VIDEO_OVERLAY_AFTER_MS = 3_000;
/** NAP-U22: sondeo del reloj de cuadros. */
const VIDEO_STALL_TICK_MS = 250;

export type VideoStallState = 'ok' | 'play' | 'waiting' | 'overlay';

export interface VideoStallTrackerOptions {
  stallAfterMs?: number;
  overlayAfterMs?: number;
}

export interface VideoStallTracker {
  /** Marca un cuadro nuevo; verdadero si cierra un episodio abierto. */
  noteFrame: (nowMs: number) => boolean;
  /** Estado para `nowMs`: 'play' sale una sola vez por episodio. */
  check: (nowMs: number) => VideoStallState;
  reset: () => void;
  readonly episodes: number;
  readonly longestMs: number;
}

export function createVideoStallTracker(options?: VideoStallTrackerOptions): VideoStallTracker {
  const stallAfter = options?.stallAfterMs ?? VIDEO_STALL_AFTER_MS;
  const overlayAfter = options?.overlayAfterMs ?? VIDEO_OVERLAY_AFTER_MS;
  let lastFrame = -1;
  let episodeOpen = false;
  let episodeStart = 0;
  let episodes = 0;
  let longestMs = 0;
  return {
    noteFrame(nowMs: number): boolean {
      const resumed = episodeOpen;
      if (episodeOpen) {
        episodeOpen = false;
        if (nowMs - episodeStart > longestMs) longestMs = nowMs - episodeStart;
      }
      lastFrame = nowMs;
      return resumed;
    },
    check(nowMs: number): VideoStallState {
      if (lastFrame < 0) return 'ok';
      const gap = nowMs - lastFrame;
      if (gap <= stallAfter) return 'ok';
      if (!episodeOpen) {
        episodeOpen = true;
        episodeStart = lastFrame;
        episodes += 1;
        return 'play';
      }
      if (gap > overlayAfter) return 'overlay';
      return 'waiting';
    },
    reset(): void {
      lastFrame = -1;
      episodeOpen = false;
      episodeStart = 0;
      episodes = 0;
      longestMs = 0;
    },
    get episodes(): number {
      return episodes;
    },
    get longestMs(): number {
      return longestMs;
    },
  };
}

type StallVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: () => void) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
  getVideoPlaybackQuality?: () => { totalVideoFrames?: unknown };
};

/** Cuadros totales del motor, o -1 si no se puede leer. */
function totalFramesOf(video: StallVideo): number {
  try {
    if (typeof video.getVideoPlaybackQuality !== 'function') return -1;
    const total = video.getVideoPlaybackQuality().totalVideoFrames;
    return typeof total === 'number' ? total : -1;
  } catch {
    return -1;
  }
}

export interface VideoStallGuardOptions extends VideoStallTrackerOptions {
  tickMs?: number;
}

/**
 * Vigila el `<video>` dentro del contenedor mientras `active`. Devuelve si
 * debe mostrarse la foto de respaldo. `record` recibe `video.stall.<n>` al
 * abrir cada episodio y `video.resume.<ms>ms` al cerrarlo. El video nunca se
 * mueve: solo se observa, se le fijan playsinline/autoplay y se le pide
 * `play()` al congelarse.
 */
export function useVideoStallGuard(
  active: boolean,
  containerRef: { readonly current: HTMLElement | null },
  record: (name: string) => void,
  options?: VideoStallGuardOptions,
): boolean {
  const [stalled, setStalled] = useState(false);
  const trackerRef = useRef<VideoStallTracker | null>(null);
  if (!trackerRef.current) trackerRef.current = createVideoStallTracker(options);
  const recordRef = useRef(record);
  recordRef.current = record;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    const tracker = trackerRef.current;
    const container = containerRef.current;
    if (!tracker || !active || !container) {
      tracker?.reset();
      setStalled(false);
      return;
    }
    const tickMs = optionsRef.current?.tickMs ?? VIDEO_STALL_TICK_MS;
    let stopped = false;
    let lastTime = -1;
    let lastFrames = -1;
    const flagged = new WeakSet<HTMLVideoElement>();
    let frameHandle = 0;
    let frameVideo: StallVideo | null = null;

    const videoOf = (): StallVideo | null => {
      try {
        return container.querySelector('video');
      } catch {
        return null;
      }
    };

    // NAP-U22c: playsinline + autoplay en el video del SDK (no ofrece opción
    // propia; se fijan en el elemento, sin moverlo ni silenciarlo).
    const flagVideo = (video: StallVideo): void => {
      if (flagged.has(video)) return;
      flagged.add(video);
      try {
        video.playsInline = true;
        video.autoplay = true;
        video.setAttribute('playsinline', '');
        video.setAttribute('autoplay', '');
      } catch {
        // Sin atributos, el vigilante igual detecta el congelado.
      }
    };

    const chainFrames = (video: StallVideo): void => {
      if (frameVideo === video || typeof video.requestVideoFrameCallback !== 'function') return;
      cancelFrames();
      frameVideo = video;
      const loop = (): void => {
        if (stopped || frameVideo !== video) return;
        tracker.noteFrame(performance.now());
        try {
          frameHandle = video.requestVideoFrameCallback?.(loop) ?? 0;
        } catch {
          frameVideo = null;
        }
      };
      try {
        frameHandle = video.requestVideoFrameCallback(loop);
      } catch {
        frameVideo = null;
      }
    };

    const cancelFrames = (): void => {
      const video = frameVideo;
      frameVideo = null;
      if (!video) return;
      try {
        video.cancelVideoFrameCallback?.(frameHandle);
      } catch {
        // El encadenado ya se detuvo con `stopped`.
      }
    };

    const playVideo = (video: StallVideo): void => {
      try {
        const pending = video.play();
        if (pending && typeof pending.catch === 'function') pending.catch(() => undefined);
      } catch {
        // Si play falla, el overlay igual cubre la cara congelada.
      }
    };

    const tick = (): void => {
      if (stopped) return;
      const now = performance.now();
      const video = videoOf();
      if (video) {
        flagVideo(video);
        chainFrames(video);
        // Sin datos aún no hay congelado que declarar (carga, no pausa).
        if (video.readyState >= 2) {
          const time = video.currentTime;
          const frames = totalFramesOf(video);
          if (time !== lastTime || frames !== lastFrames) {
            lastTime = time;
            lastFrames = frames;
            if (tracker.noteFrame(now)) {
              setStalled(false);
              recordRef.current(`video.resume.${tracker.longestMs}ms`);
            }
          }
        }
      }
      const state = tracker.check(now);
      if (state === 'play') {
        const current = videoOf();
        if (current) playVideo(current);
        recordRef.current(`video.stall.${tracker.episodes}`);
      } else if (state === 'overlay') {
        setStalled(true);
      }
    };

    const timer = setInterval(tick, tickMs);
    tick();
    let observer: MutationObserver | null = null;
    try {
      if (typeof MutationObserver === 'function') {
        // El SDK monta el video tarde o lo repone al reiniciar.
        observer = new MutationObserver(() => {
          if (stopped) return;
          tick();
        });
        observer.observe(container, { childList: true, subtree: true });
      }
    } catch {
      observer = null;
    }
    return () => {
      stopped = true;
      clearInterval(timer);
      cancelFrames();
      try {
        observer?.disconnect();
      } catch {
        // La limpieza nunca rompe la tarjeta.
      }
    };
  }, [active, containerRef]);

  return stalled;
}
