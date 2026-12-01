/**
 * «Borrar mis datos» (NAP-U19): la persona borra su foto del avatar y su
 * correo de recuperación de la reunión. Pide confirmación y muestra lo que
 * borró; usa los DELETE que ya existen en el API.
 */
import React, { useState } from 'react';
import { api } from '../../api/client';
import { useMessages } from '../../i18n/I18nContext';
import { legalCatalog } from '../../i18n/messages/legal';

interface DeleteMyDataCardProps {
  slug: string;
  onChanged?: () => void;
}

export const DeleteMyDataCard: React.FC<DeleteMyDataCardProps> = ({ slug, onChanged }) => {
  const m = useMessages(legalCatalog);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState<{ photo: boolean; email: boolean } | null>(null);
  const [failed, setFailed] = useState(false);

  const run = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await api.deleteEventAvatar(slug);
      await api.removeRecoveryContact(slug);
      setDeleted({ photo: true, email: true });
      setConfirming(false);
      onChanged?.();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel" aria-label={m.deleteDataTitle} data-testid="delete-my-data">
      <h2 style={{ fontSize: '1.15rem', marginBottom: '0.35rem' }}>{m.deleteDataTitle}</h2>
      <p style={{ fontSize: '0.875rem', color: 'var(--color-ink-muted)', marginBottom: '0.75rem' }}>{m.deleteDataLead}</p>
      {deleted ? (
        <ul data-testid="delete-my-data-done" style={{ fontSize: '0.875rem', paddingLeft: '1.1rem' }}>
          {deleted.photo ? <li>{m.deleteDataPhoto}</li> : null}
          {deleted.email ? <li>{m.deleteDataEmail}</li> : null}
        </ul>
      ) : confirming ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <p style={{ fontSize: '0.875rem' }}>{m.deleteDataConfirm}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <button
              type="button"
              className="btn btn-primary"
              data-testid="delete-my-data-yes"
              disabled={busy}
              onClick={() => void run()}
            >
              {busy ? m.deleteDataBusy : m.deleteDataYes}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="delete-my-data-no"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              {m.deleteDataNo}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="btn btn-secondary"
          data-testid="delete-my-data-cta"
          onClick={() => setConfirming(true)}
        >
          {m.deleteDataCta}
        </button>
      )}
      {failed ? (
        <p role="alert" data-testid="delete-my-data-error" style={{ fontSize: '0.875rem', marginTop: '0.75rem' }}>
          {m.deleteDataFail}
        </p>
      ) : null}
    </section>
  );
};
