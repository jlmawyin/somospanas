/**
 * NAP-13: «Ya pagué» del invitado, confirmación del organizador y lista participativa.
 * Depende de `read.ts`, `access.ts`, `moderation.ts` y `audit.ts`. Las cantidades no se tocan.
 */
import type { Guest, GuestListResponse } from '@fiestapay/shared';
import { withTransaction, type Pool } from '../db/pool.js';
import { conflict, forbidden, notFound } from '../errors.js';
import { assertAdminKey, digestMatches, type EventPortalGate } from './access.js';
import { audit } from './audit.js';
import { assertActive } from './events.js';
import { assertSessionMayAct } from './moderation.js';
import { paymentProviderIdForEventId } from '../payments/provider.js';
import {
  GUEST_COLUMNS,
  findEventBySlug,
  findGuestBySession,
  getEventBySlug,
  loadGuest,
  lockEvent,
  type GuestRow,
} from './read.js';
import { concealExpired } from './retention.js';

export const PAID_NOT_AVAILABLE = 'paid_not_available';
export const GUEST_LIST_PRIVATE = 'guest_list_private';
export const NOT_PARTICIPANT = 'not_participant';

export interface PaidDeclarationResult {
  guest: Guest;
  /** True solo la primera vez; la ruta lo usa para enviar un único aviso al organizador. */
  firstDeclaration: boolean;
  /** Datos mínimos del evento para el correo; no forma parte de la respuesta HTTP. */
  event: { id: string; title: string };
}

/**
 * El invitado declara que pagó. Exige sesión, invitado de la reunión con status 'yes' y
 * proveedor 'none'; la escritura es idempotente y deja un solo paid_declared_at.
 */
export async function declareGuestPaid(
  pool: Pool,
  sessionId: string,
  slug: string,
  gate?: EventPortalGate,
): Promise<PaidDeclarationResult> {
  const visible = await findEventBySlug(pool, slug, gate);
  if (!visible) throw notFound('Evento no encontrado');
  await concealExpired(pool, visible);
  assertActive(visible);
  if ((await paymentProviderIdForEventId(pool, visible.id)) !== 'none') {
    throw conflict(PAID_NOT_AVAILABLE);
  }
  return withTransaction(pool, async (client) => {
    const event = await lockEvent(client, visible.id);
    const guest = await findGuestBySession(client, event.id, sessionId);
    if (!guest || guest.status !== 'yes') throw conflict('Confirma tu asistencia antes de avisar que pagaste');
    await assertSessionMayAct(client, event.id, sessionId);
    const firstDeclaration = !guest.paid_declared_at;
    const { rows } = await client.query<GuestRow>(
      `UPDATE guests SET paid_declared_at = COALESCE(paid_declared_at, now())
        WHERE id = $1 RETURNING ${GUEST_COLUMNS}`,
      [guest.id],
    );
    if (firstDeclaration) await audit(client, event.id, 'guest_paid_declared');
    return {
      guest: await loadGuest(client, rows[0]!, event),
      firstDeclaration,
      event: { id: event.id, title: event.title },
    };
  });
}

/**
 * El organizador confirma o deshace la recepción del pago. Misma autorización que block/remove:
 * clave de organizador; la sesión de invitado no sirve.
 */
export async function confirmGuestPaid(
  pool: Pool,
  slug: string,
  guestId: string,
  presentedKey: string | null,
  confirmed: boolean,
  gate?: EventPortalGate,
): Promise<{ guest: Guest }> {
  const event = await getEventBySlug(pool, slug, gate);
  assertAdminKey(event, presentedKey);
  await concealExpired(pool, event);
  assertActive(event);
  return withTransaction(pool, async (client) => {
    const locked = await lockEvent(client, event.id);
    const found = await client.query<GuestRow>(
      `SELECT ${GUEST_COLUMNS} FROM guests WHERE id = $1 AND event_id = $2 FOR UPDATE`,
      [guestId, locked.id],
    );
    const guest = found.rows[0];
    if (!guest) throw notFound('Invitado no encontrado');
    const { rows } = await client.query<GuestRow>(
      `UPDATE guests
          SET paid_confirmed_at = CASE WHEN $2::boolean THEN COALESCE(paid_confirmed_at, now()) ELSE NULL END
        WHERE id = $1 RETURNING ${GUEST_COLUMNS}`,
      [guest.id, confirmed],
    );
    await audit(client, locked.id, confirmed ? 'guest_paid_confirmed' : 'guest_paid_confirmation_removed');
    return { guest: await loadGuest(client, rows[0]!, locked) };
  });
}

/**
 * Lista «Quiénes van» de una reunión participativa. Solo status 'yes', sin removidos ni
 * bloqueados; jamás ids, sesión ni paid_declared_at. Organizador o integrante unido.
 */
export async function participantsGuestList(
  pool: Pool,
  slug: string,
  sessionId: string | null,
  presentedKey: string | null,
  gate?: EventPortalGate,
): Promise<GuestListResponse> {
  const event = await getEventBySlug(pool, slug, gate);
  await concealExpired(pool, event);
  assertActive(event);
  if (event.guest_list !== 'participants') throw forbidden(GUEST_LIST_PRIVATE);

  const organizer = digestMatches(event.admin_key_hash, presentedKey);
  let participant = false;
  if (sessionId) {
    const guest = await findGuestBySession(pool, event.id, sessionId);
    participant = Boolean(
      guest && guest.status === 'yes' && !guest.blocked_at && !guest.removed_at,
    );
  }
  if (!organizer && !participant) throw forbidden(NOT_PARTICIPANT);

  const { rows } = await pool.query<{
    name: string;
    companions: number;
    paid_confirmed_at: Date | null;
  }>(
    `SELECT name, companions, paid_confirmed_at
       FROM guests
      WHERE event_id = $1 AND status = 'yes' AND removed_at IS NULL AND blocked_at IS NULL
      ORDER BY created_at ASC, id ASC`,
    [event.id],
  );
  return {
    guests: rows.map((row) => ({
      name: row.name,
      companions: row.companions,
      paidConfirmed: row.paid_confirmed_at !== null,
    })),
  };
}
