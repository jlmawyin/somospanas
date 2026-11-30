/**
 * Portada de somospanas.com (NAP-U2, NAP-U10): presentación «aquí un agente te
 * guía de principio a fin». Secciones ordenadas por `contenido/paginas.json`.
 * Depende de `contenido/portada.json`, tokens en `estilos/tokens.css` y listado
 * `GET /api/portal/events` (si no hay eventos, la sección no se muestra). El
 * héroe trae dos botones: el dorado va a /create y «Conoce Somos Panas»
 * arranca la avatar pública con NapsterAvatar en el lugar de la foto.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '../../../../estilos/tokens.css';
import '../styles/portal-landing.css';
import portada from '../../../../contenido/portada.json';
import paginas from '../../../../contenido/paginas.json';
import { useI18n, useMessages } from '../i18n/I18nContext';
import { avatarCatalog } from '../i18n/messages/avatar';
import { api, type PortalListedEvent } from '../api/client';
import { adminKeyFor } from '../api/admin-key';
import { SiteLogo } from '../components/brand/SiteLogo';
import { ThemeToggle } from '../components/theme/ThemeToggle';
import { AvatarSpotlight } from '../components/portal/AvatarSpotlight';
import { DEFAULT_AVATAR_PREVIEW_URL, NapsterAvatar } from '../components/avatar/NapsterAvatar';
import type { NapsterSessionStatus } from '../components/avatar/useNapsterSession';
import { pickDefaultGuideAvatar, type DefaultGuide } from '../components/avatar/defaultGuide';
import { preloadAvatarAssets, scheduleAvatarPreload } from '../components/avatar/avatar-preload';
import { openAvatar } from '../components/avatar/avatar-open';
import { markCreateIntent } from '../components/avatar/sessionIntent';
import { PORTAL_CREATE_OPEN_EVENT } from '../components/avatar/portal-create';
import { CreateInterviewPanel } from '../components/interview/CreateInterviewPanel';
import { SampleInviteCard } from '../components/demo/SampleInviteCard';

type LocaleKey = 'es' | 'en';
type SectionId = (typeof paginas.portadaRaiz.secciones)[number]['id'];

export interface PortalLandingViewProps {
  onNavigateRegister: () => void;
  onNavigateLogin: () => void;
  /**
   * NAP-U2: el botón dorado iba a /create (App lo cableaba). NAP-U12: el
   * dorado abre la creación en línea sin navegar; se conserva por
   * compatibilidad con montajes sueltos, pero ya no se llama.
   */
  onNavigateCreate?: () => void;
  /** NAP-U12: la tarjeta de correo del panel final la usa (App la cablea). */
  recoveryAvailable?: boolean;
}

function pick<T extends Record<LocaleKey, string>>(block: T, locale: LocaleKey): string {
  return block[locale] ?? block.es;
}

function formatEventWhen(startsAt: string, locale: LocaleKey): string {
  try {
    const date = new Date(startsAt);
    return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-EC', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return startsAt;
  }
}

/** NAP-U12: la creación en línea se refleja en la URL sin navegar. */
const CREAR_HASH = '#crear';

function hashWantsCreate(): boolean {
  try {
    return window.location.hash === CREAR_HASH;
  } catch {
    return false;
  }
}

/** Fija o quita el hash sin desmontar la portada (replaceState no navega). */
function writeCreateHash(open: boolean): void {
  try {
    if (open) {
      window.history.replaceState(null, '', CREAR_HASH);
    } else {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  } catch {
    // La URL es cortesía; el estado ya cambió.
  }
}

/** Textos de pasos y muestra con tipos del JSON (claves nuevas NAP-U2). */
interface PasoPortada {
  titulo: Record<LocaleKey, string>;
  texto: Record<LocaleKey, string>;
}

interface MuestraPortada {
  titulo: Record<LocaleKey, string>;
  fecha: Record<LocaleKey, string>;
  lugar: Record<LocaleKey, string>;
  url: Record<LocaleKey, string>;
  qrPie: Record<LocaleKey, string>;
}

/** Textos de «¿Qué es Somos Panas?» con el patrón de las secciones existentes. */
interface TarjetaQueEs {
  titulo: Record<LocaleKey, string>;
  texto: Record<LocaleKey, string>;
}

interface QueEsPortada {
  titulo: Record<LocaleKey, string>;
  intro: Record<LocaleKey, string>;
  tarjetas: TarjetaQueEs[];
  cierre: Record<LocaleKey, string>;
}

/**
 * Vista principal de la raíz: monta bloques según `paginas.json` sin copiar textos en el componente.
 */
export const PortalLandingView: React.FC<PortalLandingViewProps> = ({
  onNavigateRegister,
  onNavigateLogin,
  recoveryAvailable = false,
}) => {
  const { locale, setLocale } = useI18n();
  const lang = (locale === 'en' ? 'en' : 'es') as LocaleKey;
  const avatarTexts = useMessages(avatarCatalog);

  const [listedEvents, setListedEvents] = useState<PortalListedEvent[]>([]);
  const [activeStep, setActiveStep] = useState(0);
  const [conocerActivo, setConocerActivo] = useState(false);
  // NAP-U12: la entrevista en línea junto a la guía, sin cambiar de página.
  const [createOpen, setCreateOpen] = useState(hashWantsCreate);
  const [inlineToast, setInlineToast] = useState<{ message: string; title?: string } | null>(null);
  // NAP-U12: la sesión viva para el aviso de sistema y el «published».
  const sessionApiRef = useRef<{
    status: NapsterSessionStatus;
    textReady: boolean;
    notifyPublished: () => void;
    notifySystem: (message: string) => void;
  } | null>(null);
  // NAP-U11: la misma foto y el mismo nombre de guía que en /create, para que
  // al conectar no se vea un recuadro vacío.
  const [guide, setGuide] = useState<DefaultGuide | null>(null);
  const pasos = (portada.hero as { pasos?: PasoPortada[] }).pasos ?? [];
  const muestra = (portada.hero as { muestra?: MuestraPortada }).muestra;
  const pasosTitulo = (portada.hero as { pasosTitulo?: Record<LocaleKey, string> }).pasosTitulo;
  const muestraTitulo = (portada.hero as { muestraTitulo?: Record<LocaleKey, string> }).muestraTitulo;
  const botonCrear = (portada.hero as { botonCrear?: Record<LocaleKey, string> }).botonCrear;
  const botonConocer = (portada.hero as { botonConocer?: Record<LocaleKey, string> }).botonConocer;
  const enlaceIdioma = (portada.hero as { enlaceIdioma?: Record<LocaleKey, string> }).enlaceIdioma;
  const notaPana = (portada.hero as { notaPana?: Record<LocaleKey, string> }).notaPana;
  const saludo = (portada.hero as { saludo?: Record<LocaleKey, string> }).saludo;
  const queEs = (portada as { queEs?: QueEsPortada }).queEs;

  const loadEvents = useCallback(async () => {
    try {
      const res = await api.getPortalEvents();
      setListedEvents(res.events);
    } catch {
      // Sin listado no hay sección de eventos; la portada sigue intacta.
      setListedEvents([]);
    }
  }, []);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    let alive = true;
    api
      .getAvatars()
      .then((res) => {
        if (alive) setGuide(pickDefaultGuideAvatar(res.avatars));
      })
      .catch(() => {
        // Sin catálogo la tarjeta usa la foto general; la portada sigue intacta.
        if (alive) setGuide(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  // NAP-U13: precarga sin sesión cuando el navegador está libre; nunca pide token ni micrófono.
  const guidePhotoRef = useRef<string | null>(null);
  guidePhotoRef.current = guide?.previewUrl ?? null;
  useEffect(() => {
    scheduleAvatarPreload(() => guidePhotoRef.current ?? DEFAULT_AVATAR_PREVIEW_URL);
  }, []);
  useEffect(() => {
    if (guide?.previewUrl) preloadAvatarAssets(guide.previewUrl);
  }, [guide]);
  const warmAvatar = useCallback(() => {
    preloadAvatarAssets(guide?.previewUrl ?? DEFAULT_AVATAR_PREVIEW_URL);
  }, [guide]);

  // NAP-U2: el body acompaña al tema solo en la raíz (tokens.css lo tiñe).
  useEffect(() => {
    try {
      document.body.classList.add('portal-body');
    } catch {
      // Sin DOM no hay marco que teñir.
    }
    return () => {
      try {
        document.body.classList.remove('portal-body');
      } catch {
        // El DOM ya se fue con la vista.
      }
    };
  }, []);

  // NAP-U10: «Conoce Somos Panas» monta NapsterAvatar en el héroe y la arranca
  // con el mismo clic (el gesto sigue vigente; la hija ya escucha el aviso).
  useEffect(() => {
    if (conocerActivo) openAvatar();
  }, [conocerActivo]);

  // NAP-U12: abrir/cerrar la creación en línea; la guía nunca se desmonta.
  const openInlineCreate = useCallback(() => {
    writeCreateHash(true);
    setInlineToast(null);
    setCreateOpen(true);
  }, []);
  const closeInlineCreate = useCallback(() => {
    writeCreateHash(false);
    setInlineToast(null);
    setCreateOpen(false);
  }, []);

  // NAP-U12: el dorado abre la creación y arranca la guía en modo creador
  // con el mismo clic, sin navegar. Con sesión activa no la reinicia: abre
  // y manda el aviso de sistema con el texto fijo del catálogo.
  const handleCreateClick = useCallback(() => {
    openInlineCreate();
    markCreateIntent();
    if (!conocerActivo) {
      setConocerActivo(true);
    } else {
      openAvatar();
      sessionApiRef.current?.notifySystem(avatarTexts.createInlineNotice);
    }
  }, [avatarTexts.createInlineNotice, conocerActivo, openInlineCreate]);

  // NAP-U12: `start_new_space` abre la creación; la sesión sigue viva y
  // recibe el mismo aviso de sistema.
  useEffect(() => {
    const onPortalCreate = (): void => {
      openInlineCreate();
      sessionApiRef.current?.notifySystem(avatarTexts.createInlineNotice);
    };
    document.addEventListener(PORTAL_CREATE_OPEN_EVENT, onPortalCreate);
    return () => document.removeEventListener(PORTAL_CREATE_OPEN_EVENT, onPortalCreate);
  }, [avatarTexts.createInlineNotice, openInlineCreate]);

  // NAP-U12: al abrir, la entrevista se muestra y se resalta una vez.
  useEffect(() => {
    if (!createOpen) return;
    try {
      const panel = document.querySelector('[data-testid="interview-panel"]');
      if (!(panel instanceof HTMLElement)) return;
      panel.scrollIntoView({ block: 'nearest' });
      panel.classList.add('napster-guide-flash');
      window.setTimeout(() => {
        try {
          panel.classList.remove('napster-guide-flash');
        } catch {
          // El resaltado es decorativo; su limpieza nunca falla.
        }
      }, 2500);
    } catch {
      // El scroll y el resaltado son cortesía; la entrevista ya abrió.
    }
  }, [createOpen]);

  // NAP-U12: tras publicar en línea se va al panel (o a la invitación sin
  // clave), igual que en /create. El aviso de la entrevista ya se mostró.
  const handleInlineDone = useCallback((slug: string) => {
    try {
      const path = adminKeyFor(slug) ? `/e/${encodeURIComponent(slug)}/admin` : `/e/${encodeURIComponent(slug)}`;
      window.location.assign(path);
    } catch {
      // Sin navegación la pantalla final ya muestra la invitación.
    }
  }, []);

  const showInlineToast = useCallback(
    (type: 'success' | 'error' | 'info' | 'warning', message: string, title?: string) => {
      void type;
      setInlineToast({ message, title });
    },
    [],
  );

  const sectionOrder = paginas.portadaRaiz.secciones;

  const blocks = useMemo(() => {
    const map: Partial<Record<SectionId, React.ReactNode>> = {
      barra: (
        <header className="portal-bar portal-wrap" data-testid="portal-bar">
          <SiteLogo />
          <ThemeToggle />
        </header>
      ),
      hero: (
        <section
          // NAP-U16: creando, la guía sube primero en celular (orden CSS).
          className={createOpen ? 'portal-hero portal-wrap portal-hero-creating' : 'portal-hero portal-wrap'}
          id="portal-section-hero"
          data-testid="portal-hero"
        >
          <div className="portal-hero-copy">
            {createOpen ? (
              <>
                {inlineToast ? (
                  <p className="portal-inline-toast" role="status" data-testid="portal-inline-toast">
                    {inlineToast.title ? `${inlineToast.title}: ` : null}
                    {inlineToast.message}
                  </p>
                ) : null}
                <CreateInterviewPanel
                  layout="inline"
                  onDone={handleInlineDone}
                  onCancel={closeInlineCreate}
                  onShowToast={showInlineToast}
                  recoveryAvailable={recoveryAvailable}
                  avatarId={guide?.avatarId ?? null}
                  notifyPublished={() => sessionApiRef.current?.notifyPublished()}
                />
              </>
            ) : (
              <>
                <h1>{pick(portada.hero.titulo, lang)}</h1>
                <p className="portal-hero-text">{pick(portada.hero.texto, lang)}</p>
                {lang === 'en' && notaPana ? <p className="portal-pana-note">{notaPana.en}</p> : null}
                <div className="portal-hero-actions">
                  {botonCrear ? (
                    <button
                      type="button"
                      className="portal-btn-gold"
                      data-testid="portal-hero-create"
                      onClick={handleCreateClick}
                      onMouseEnter={warmAvatar}
                      onFocus={warmAvatar}
                    >
                      {pick(botonCrear, lang)}
                    </button>
                  ) : null}
                  {botonConocer ? (
                    <button
                      type="button"
                      className="portal-btn-secondary"
                      data-testid="portal-hero-meet"
                      onClick={() => setConocerActivo(true)}
                      onMouseEnter={warmAvatar}
                      onFocus={warmAvatar}
                    >
                      {pick(botonConocer, lang)}
                    </button>
                  ) : null}
                  {enlaceIdioma ? (
                    <button
                      type="button"
                      className="portal-lang-link"
                      data-testid="portal-language-link"
                      onClick={() => setLocale(lang === 'en' ? 'es' : 'en')}
                    >
                      {pick(enlaceIdioma, lang)}
                    </button>
                  ) : null}
                </div>
              </>
            )}
          </div>
          <div className="portal-hero-avatar">
            {conocerActivo ? (
              <NapsterAvatar
                previewUrl={guide?.previewUrl}
                guideName={guide?.guideName}
                inlineCreateOpen={createOpen}
                onSessionApi={(apiState) => {
                  sessionApiRef.current = apiState;
                }}
              />
            ) : (
              <>
                {saludo ? (
                  <AvatarSpotlight saludo={pick(saludo, lang)} previewAlt={avatarTexts.previewAlt} />
                ) : null}
                <p className="portal-powered" data-testid="portal-powered">
                  {avatarTexts.poweredBy}
                </p>
              </>
            )}
          </div>
        </section>
      ),
      'que-es': queEs ? (
        <section className="portal-section portal-wrap" id="portal-section-que-es" data-testid="portal-que-es">
          <h2>{pick(queEs.titulo, lang)}</h2>
          <p className="portal-que-es-intro">{pick(queEs.intro, lang)}</p>
          <ul className="portal-que-es-cards">
            {queEs.tarjetas.map((tarjeta, index) => (
              <li key={tarjeta.titulo.es} className="portal-que-es-card" data-testid={`portal-que-es-card-${index}`}>
                <p className="portal-que-es-card-title">{pick(tarjeta.titulo, lang)}</p>
                <p className="portal-que-es-card-text">{pick(tarjeta.texto, lang)}</p>
              </li>
            ))}
          </ul>
          <p className="portal-que-es-cierre">{pick(queEs.cierre, lang)}</p>
        </section>
      ) : undefined,
      pasos: (
        <section className="portal-section portal-wrap" id="portal-section-pasos" data-testid="portal-steps">
          {pasosTitulo ? <h2>{pick(pasosTitulo, lang)}</h2> : null}
          <ol className="portal-steps">
            {pasos.map((paso, index) => (
              <li key={paso.titulo.es}>
                <button
                  type="button"
                  className={index === activeStep ? 'portal-step portal-step-active' : 'portal-step'}
                  aria-current={index === activeStep ? 'step' : undefined}
                  data-testid={`portal-step-${index}`}
                  onClick={() => setActiveStep(index)}
                >
                  <span className="portal-step-num" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span className="portal-step-title">{pick(paso.titulo, lang)}</span>
                  <span className="portal-step-text">{pick(paso.texto, lang)}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      ),
      ejemplo: muestra ? (
        <section className="portal-section portal-wrap" id="portal-section-ejemplo" data-testid="portal-sample">
          {muestraTitulo ? <h2>{pick(muestraTitulo, lang)}</h2> : null}
          <SampleInviteCard
            titulo={pick(muestra.titulo, lang)}
            fecha={pick(muestra.fecha, lang)}
            lugar={pick(muestra.lugar, lang)}
            url={pick(muestra.url, lang)}
            qrPie={pick(muestra.qrPie, lang)}
          />
        </section>
      ) : undefined,
      'eventos-publicos':
        listedEvents.length > 0 ? (
          <section
            className="portal-section portal-wrap"
            id="portal-section-eventos-publicos"
            data-testid="portal-events"
          >
            <h2>
              {pick(
                portada.barra.enlaces.find((e) => e.id === 'eventos-publicos') ?? {
                  es: 'Eventos públicos',
                  en: 'Public events',
                },
                lang,
              )}
            </h2>
            <div className="portal-cards">
              {listedEvents.map((event) => (
                <article key={event.slug} className="portal-card" data-testid={`portal-listed-event-${event.slug}`}>
                  <h3>{event.title}</h3>
                  <p className="portal-muted">{formatEventWhen(event.startsAt, lang)}</p>
                  {event.location ? <p className="portal-muted">{event.location}</p> : null}
                  <p className="portal-muted">
                    {event.siteName} ({event.siteSlug}.somospanas.com)
                  </p>
                  <a href={event.url}>{event.url}</a>
                </article>
              ))}
            </div>
          </section>
        ) : undefined,
      pie: (
        <footer className="portal-footer portal-wrap" id="portal-section-pie" data-testid="portal-footer">
          <SiteLogo size="sm" />
          <p className="portal-footer-actions">
            <button type="button" className="portal-footer-link" onClick={onNavigateRegister}>
              {pick(portada.hero.enlaceRegistro, lang)}
            </button>
            <button type="button" className="portal-footer-link" onClick={onNavigateLogin}>
              {pick(portada.hero.enlaceIniciarSesion, lang)}
            </button>
            {/* NAP-U7: «Organizar una reunión» abre /create en el mismo host. */}
            <a
              className="portal-footer-link"
              data-testid="portal-organize-meeting"
              href="/create"
            >
              {avatarTexts.organizeMeeting}
            </a>
          </p>
        </footer>
      ),
    };
    return map;
  }, [
    activeStep,
    avatarTexts,
    botonConocer,
    botonCrear,
    closeInlineCreate,
    conocerActivo,
    createOpen,
    enlaceIdioma,
    guide,
    handleCreateClick,
    handleInlineDone,
    inlineToast,
    lang,
    listedEvents,
    muestra,
    muestraTitulo,
    notaPana,
    onNavigateLogin,
    onNavigateRegister,
    pasos,
    pasosTitulo,
    queEs,
    recoveryAvailable,
    saludo,
    setLocale,
    showInlineToast,
  ]);

  return (
    <div className="portal-page" data-testid="portal-landing">
      {sectionOrder.map((section) => (
        <React.Fragment key={section.id}>{blocks[section.id]}</React.Fragment>
      ))}
    </div>
  );
};
