/**
 * Pie legal mínimo (NAP-U19): enlace a la política en todas las páginas. En
 * subdominios de reunión apunta en absoluto a somospanas.com.
 */
import React from 'react';
import { useI18n, useMessages } from '../../i18n/I18nContext';
import { legalCatalog } from '../../i18n/messages/legal';
import { privacyHref } from '../../lib/privacidad';
import '../../index.css';

export const LegalFooter: React.FC = () => {
  const { locale } = useI18n();
  const m = useMessages(legalCatalog);
  const lang = locale === 'en' ? 'en' : 'es';
  return (
    <footer className="sp-legal-footer" data-testid="legal-footer">
      <a data-testid="legal-footer-privacy" href={privacyHref(lang)}>
        {m.footerPrivacy}
      </a>
    </footer>
  );
};
