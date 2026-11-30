/**
 * NAP-13: aviso por correo al organizador cuando un invitado confirma o avisa que pagó.
 * Depende del adaptador de correo existente y de `organizer_contacts`. Nunca envía claves,
 * enlaces de administrador ni direcciones al log; un fallo jamás rompe la acción del invitado.
 */
import type { Pool } from '../db/pool.js';
import type { EmailAdapter } from '../email/types.js';

export type GuestNoticeKind = 'joined' | 'paid';

const WINDOW_MS = 24 * 60 * 60 * 1_000;
const MAX_PER_EVENT = 50;

/** Intentos recientes por evento (en memoria, como pide el contrato). */
const intentosPorEvento = new Map<string, number[]>();
/** Evita repetir el mismo aviso aunque el llamador vuelva a invocarlo. */
const avisosEnviados = new Set<string>();

/** Solo para pruebas: limpia el estado en memoria entre casos. */
export function resetGuestNotifyLimits(): void {
  intentosPorEvento.clear();
  avisosEnviados.clear();
}

function permitirIntento(eventId: string, now: number): boolean {
  const vigentes = (intentosPorEvento.get(eventId) ?? []).filter((marca) => now - marca < WINDOW_MS);
  if (vigentes.length >= MAX_PER_EVENT) {
    intentosPorEvento.set(eventId, vigentes);
    return false;
  }
  vigentes.push(now);
  intentosPorEvento.set(eventId, vigentes);
  return true;
}

/** Asunto y cuerpo bilingües: la reunión nueva no guarda un idioma propio. */
export function guestNoticeEmail(
  to: string,
  eventTitle: string,
  guestName: string,
  kind: GuestNoticeKind,
): { to: string; subject: string; text: string } {
  const accionEs = kind === 'joined' ? 'confirmó su asistencia' : 'avisó que pagó';
  const accionEn = kind === 'joined' ? 'confirmed their attendance' : 'said they paid';
  return {
    to,
    subject: `Nuevo aviso en tu reunión «${eventTitle}» / New notice for your meetup “${eventTitle}”`,
    text: [
      `Hola: ${guestName} ${accionEs} en tu reunión «${eventTitle}».`,
      'Este aviso no confirma el pago: revísalo en tu panel.',
      'Abre tu panel con tu QR o enlace de administrador.',
      '',
      `Hello: ${guestName} ${accionEn} for your meetup “${eventTitle}”.`,
      'This notice does not confirm payment: review it in your dashboard.',
      'Open your dashboard with your organizer QR or administrator link.',
    ].join('\n'),
  };
}

/**
 * Envía como máximo un aviso por invitado y tipo, solo con contacto verificado.
 * Entrada: pool, adaptador (null si no hay SMTP), evento, invitado y tipo de aviso.
 * Salida: nada. Todos los fallos se absorben; el log solo lleva un código estable.
 */
export async function notifyOrganizer(
  pool: Pool,
  adapter: EmailAdapter | null,
  event: { id: string; title: string },
  guest: { id: string; name: string },
  kind: GuestNoticeKind,
  now = Date.now(),
): Promise<void> {
  try {
    if (!adapter) return;
    const clave = `${event.id}:${guest.id}:${kind}`;
    if (avisosEnviados.has(clave)) return;
    const { rows } = await pool.query<{ email: string; verified_at: Date | null }>(
      'SELECT email, verified_at FROM organizer_contacts WHERE event_id = $1',
      [event.id],
    );
    const contacto = rows[0];
    if (!contacto?.verified_at) return;
    if (!permitirIntento(event.id, now)) {
      console.warn('guest-notify: rate_limited');
      return;
    }
    avisosEnviados.add(clave);
    let resultado;
    try {
      resultado = await adapter.send(guestNoticeEmail(contacto.email, event.title, guest.name, kind));
    } catch {
      resultado = { status: 'failed' as const };
    }
    if (resultado.status !== 'accepted') console.warn(`guest-notify: ${resultado.status}`);
  } catch {
    // El aviso es auxiliar: nunca debe romper la acción del invitado.
    console.warn('guest-notify: failed');
  }
}
