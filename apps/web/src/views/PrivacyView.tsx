/**
 * Política de privacidad (NAP-U19): /privacidad en español y /privacy en
 * inglés. El texto sale de contenido/privacidad.json (solo hechos L1);
 * {contacto} se reemplaza al pintar. Cada idioma enlaza al otro y ofrece
 * retirar el consentimiento de la demo en este dispositivo.
 */
import React, { useEffect, useState } from 'react';
import privacidad from '../../../../contenido/privacidad.json';
import { useMessages } from '../i18n/I18nContext';
import { legalCatalog } from '../i18n/messages/legal';
import { clearConsent } from '../components/avatar/consent';
import '../index.css';

export type PrivacyLang = 'es' | 'en';

interface PrivacyViewProps {
  lang: PrivacyLang;
  onSwitchLanguage: () => void;
  onNavigateHome: () => void;
}

function paint(text: string, contacto: string): string {
  return text.split('{contacto}').join(contacto);
}

export const PrivacyView: React.FC<PrivacyViewProps> = ({ lang, onSwitchLanguage, onNavigateHome }) => {
  const m = useMessages(legalCatalog);
  const [withdrawn, setWithdrawn] = useState(false);
  // NAP-U19.2 (U17): el body acompaña al tema; sin esto, de noche el fondo
  // queda día con tinta noche y la política no se lee.
  useEffect(() => {
    try {
      document.body.classList.add('sp-tema-body');
    } catch {
      // Sin DOM no hay marco que teñir.
    }
    return () => {
      try {
        document.body.classList.remove('sp-tema-body');
      } catch {
        // El DOM ya se fue con la vista.
      }
    };
  }, []);
  const copy = lang === 'en' ? privacidad.en : privacidad.es;
  const contacto = privacidad.contacto;
  return (
    <article className="sp-privacy" data-testid="privacy-page" aria-labelledby="privacy-title">
      <h1 id="privacy-title">{copy.titulo}</h1>
      <p className="sp-privacy-updated" data-testid="privacy-updated">
        {m.privacyUpdated(privacidad.actualizado)}
      </p>
      {copy.secciones.map((seccion) => (
        <section key={seccion.id} data-testid={`privacy-section-${seccion.id}`} aria-labelledby={`privacy-${seccion.id}`}>
          <h2 id={`privacy-${seccion.id}`}>{seccion.titulo}</h2>
          {seccion.parrafos.map((parrafo, index) => (
            <p key={index}>{paint(parrafo, contacto)}</p>
          ))}
          {seccion.lista.length > 0 ? (
            <ul>
              {seccion.lista.map((item, index) => (
                <li key={index}>{paint(item, contacto)}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}
      <div className="sp-privacy-actions">
        <button
          type="button"
          className="btn btn-secondary"
          data-testid="privacy-withdraw"
          onClick={() => {
            clearConsent();
            setWithdrawn(true);
          }}
        >
          {m.privacyWithdraw}
        </button>
        <button type="button" className="btn btn-secondary" data-testid="privacy-switch" onClick={onSwitchLanguage}>
          {m.privacySwitch}
        </button>
        <button type="button" className="btn btn-secondary" data-testid="privacy-back" onClick={onNavigateHome}>
          {m.privacyBack}
        </button>
      </div>
      {withdrawn ? (
        <p role="status" data-testid="privacy-withdrawn">
          {m.privacyWithdrawDone}
        </p>
      ) : null}
    </article>
  );
};
