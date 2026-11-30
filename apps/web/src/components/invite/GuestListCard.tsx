/**
 * Lista «Quiénes van» de la invitación participativa (NAP-13): solo la ven
 * los integrantes unidos, con nombre, acompañantes y la marca de pago
 * confirmado por el organizador. El grupo nunca ve «avisó que pagó»: el
 * servidor solo envía paidConfirmed. Un 403 (reservada o sin participación)
 * esconde la lista en silencio.
 */
import React, { useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { GuestListEntry } from '../../types';
import { useMessages } from '../../i18n/I18nContext';
import { inviteCatalog } from '../../i18n/messages/invite';

interface GuestListCardProps {
  slug: string;
}

export const GuestListCard: React.FC<GuestListCardProps> = ({ slug }) => {
  const m = useMessages(inviteCatalog);
  const [guests, setGuests] = useState<GuestListEntry[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .getGuestList(slug)
      .then((res) => {
        if (alive) setGuests(res.guests);
      })
      .catch(() => {
        // 403 (reservada o no participante) u otro fallo: sin lista, sin ruido.
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [slug]);

  if (failed) return null;

  if (guests === null) {
    return (
      <section
        className="panel"
        aria-label={m.guestListTitle}
        data-guide="guest-list"
        data-testid="guest-list"
        style={{ marginTop: '1rem' }}
      >
        <h3 style={{ fontSize: '1rem', marginBottom: '0.5rem', color: 'var(--color-ink)' }}>
          {m.guestListTitle}
        </h3>
        <p role="status" style={{ fontSize: '0.875rem', color: 'var(--color-ink-muted)' }}>
          {m.guestListLoading}
        </p>
      </section>
    );
  }

  return (
    <section
      className="panel"
      aria-label={m.guestListTitle}
      data-guide="guest-list"
      data-testid="guest-list"
      style={{ marginTop: '1rem' }}
    >
      <h3 style={{ fontSize: '1rem', marginBottom: '0.5rem', color: 'var(--color-ink)' }}>
        {m.guestListTitle}
      </h3>
      {guests.length === 0 ? (
        <p style={{ fontSize: '0.875rem', color: 'var(--color-ink-muted)' }}>{m.guestListEmpty}</p>
      ) : (
        <ul style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', fontSize: '0.875rem', paddingLeft: '1.1rem' }}>
          {guests.map((entry, index) => (
            <li key={`${entry.name}-${index}`}>
              <span>{entry.name}</span>
              {entry.companions > 0 ? <span> (+{entry.companions})</span> : null}
              {entry.paidConfirmed ? (
                <span
                  role="img"
                  aria-label={m.guestListConfirmed}
                  title={m.guestListConfirmed}
                  style={{ color: 'var(--color-teal)', fontWeight: 800, marginLeft: '0.35rem' }}
                >
                  ✓
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
