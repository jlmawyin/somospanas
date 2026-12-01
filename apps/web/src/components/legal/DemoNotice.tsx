/**
 * Aviso de demo conceptual (NAP-U19): arriba en todas las páginas, en flujo
 * para no tapar nunca la mini guía acoplada. Se cierra y vuelve en cada
 * visita nueva (sessionStorage).
 */
import React, { useState } from 'react';
import { useI18n, useMessages } from '../../i18n/I18nContext';
import { legalCatalog } from '../../i18n/messages/legal';
import { privacyHref } from '../../lib/privacidad';
import '../../index.css';

export const DEMO_NOTICE_KEY = 'sp_demo_notice_v1';

function wasDismissed(): boolean {
  try {
    return sessionStorage.getItem(DEMO_NOTICE_KEY) === '1';
  } catch {
    return false;
  }
}

export const DemoNotice: React.FC = () => {
  const { locale } = useI18n();
  const m = useMessages(legalCatalog);
  const [dismissed, setDismissed] = useState(wasDismissed);
  if (dismissed) return null;
  const lang = locale === 'en' ? 'en' : 'es';
  return (
    <div className="sp-demo-notice" role="region" aria-label={m.demoNoticeLink} data-testid="demo-notice">
      <p className="sp-demo-notice-text" data-testid="demo-notice-text">
        {m.demoNotice}{' '}
        <a className="sp-demo-notice-link" data-testid="demo-notice-link" href={privacyHref(lang)}>
          {m.demoNoticeLink}
        </a>
      </p>
      <button
        type="button"
        className="sp-demo-notice-close"
        data-testid="demo-notice-close"
        aria-label={m.demoNoticeDismiss}
        onClick={() => {
          try {
            sessionStorage.setItem(DEMO_NOTICE_KEY, '1');
          } catch {
            // Sin almacenamiento el aviso se cierra igual en esta vista.
          }
          setDismissed(true);
        }}
      >
        ×
      </button>
    </div>
  );
};
