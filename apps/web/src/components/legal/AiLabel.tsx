/**
 * Etiqueta «Contenido generado con IA» (NAP-U19, NAP-U20): el mismo
 * componente discreto junto a toda imagen de avatar, con sesión o sin ella
 * (guía en vivo, anfitriona, foco de la portada y selector).
 */
import React from 'react';
import { useMessages } from '../../i18n/I18nContext';
import { legalCatalog } from '../../i18n/messages/legal';
import '../../styles/napster-avatar.css';

interface AiLabelProps {
  testid: string;
}

export const AiLabel: React.FC<AiLabelProps> = ({ testid }) => {
  const legal = useMessages(legalCatalog);
  return (
    <p className="napster-ai-label" data-testid={testid}>
      {legal.aiLabel}
    </p>
  );
};
