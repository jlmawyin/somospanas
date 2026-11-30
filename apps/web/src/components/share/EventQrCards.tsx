/**
 * QR de invitados y de administrador (NAP-U3). El de administrador es
 * visualmente distinto (otro marco y color) y lleva el aviso de no
 * compartirlo, porque abre el panel de organizador.
 * NAP-U12b: bajo el QR de invitados el enlace va como texto seleccionable
 * con botón «Copiar»; bajo el de administrador el enlace (con clave) nunca
 * aparece como texto, solo el botón de copia con el aviso de no compartir.
 */
import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { useMessages } from '../../i18n/I18nContext';
import { shareCatalog } from '../../i18n/messages/share';

interface EventQrCardsProps {
  guestUrl: string;
  /** Sin clave de organizador no hay QR de administrador. */
  adminUrl: string | null;
}

export const EventQrCards: React.FC<EventQrCardsProps> = ({ guestUrl, adminUrl }) => {
  const m = useMessages(shareCatalog);
  const [copied, setCopied] = useState<'guest' | 'admin' | null>(null);

  const copy = async (which: 'guest' | 'admin', value: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(which);
      window.setTimeout(() => setCopied((current) => (current === which ? null : current)), 2500);
    } catch {
      setCopied(null);
    }
  };

  return (
    <div className="share-qrs">
      <figure className="share-qr share-qr-guest" data-testid="share-guest-qr">
        <span className="share-qr-box">
          <QRCodeSVG value={guestUrl} size={180} level="M" includeMargin />
        </span>
        <figcaption>
          <strong>{m.guestQrTitle}</strong>
          <span>{m.guestQrBody}</span>
          <a className="share-qr-link" data-testid="share-guest-link" href={guestUrl}>
            {guestUrl}
          </a>
          <button
            type="button"
            className="btn btn-secondary"
            data-testid="share-guest-copy"
            onClick={() => void copy('guest', guestUrl)}
          >
            {m.copy}
          </button>
          {copied === 'guest' ? (
            <span className="share-copied" role="status" data-testid="share-guest-copied">
              {m.copiedShort}
            </span>
          ) : null}
        </figcaption>
      </figure>
      {adminUrl ? (
        <figure className="share-qr share-qr-admin" data-testid="share-admin-qr">
          <span className="share-qr-box">
            <QRCodeSVG value={adminUrl} size={180} level="M" includeMargin fgColor="#7A1F1F" />
          </span>
          <figcaption>
            <strong>{m.adminQrTitle}</strong>
            <span className="share-qr-warning" data-testid="share-admin-warning">
              {m.adminWarning}
            </span>
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="share-admin-copy"
              onClick={() => void copy('admin', adminUrl)}
            >
              {m.copyAdminLink}
            </button>
            {copied === 'admin' ? (
              <span className="share-copied" role="status" data-testid="share-admin-copied">
                {m.copiedShort}
              </span>
            ) : null}
          </figcaption>
        </figure>
      ) : null}
    </div>
  );
};
