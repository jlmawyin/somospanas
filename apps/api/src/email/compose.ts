import { formatEventDateTime, formatMoney } from '@fiestapay/shared';
import type { OutboundEmail } from './types.js';

export function recoveryEmail(
  purpose: 'verify' | 'recover',
  origin: string,
  to: string,
  token: string,
  eventTitle?: string,
): OutboundEmail {
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(token)) throw new Error('token de recuperación inválido');
  const link = `${origin.replace(/\/+$/, '')}/recover#t=${token}`;
  const title = eventTitle?.trim() ? eventTitle.trim() : 'tu reunión';
  if (purpose === 'verify') {
    return {
      to,
      subject: `Confirma tu correo para «${title}»`,
      text: [
        `Confirma el correo opcional de recuperación de tu reunión «${title}».`,
        'El enlace caduca en 15 minutos y funciona una sola vez.',
        'Abrir el enlace no confirma nada: tienes que pulsar el botón en la página.',
        link,
        'If you did not request this, ignore this message.',
        'Si no pediste esto, ignora el mensaje.',
      ].join('\n\n'),
    };
  }
  return {
    to,
    subject: 'Recupera tu enlace de organizador en Somos Panas',
    text: [
      `Puedes crear un enlace de organizador nuevo para tu reunión «${title}».`,
      'El enlace anterior dejará de servir. Este caduca en 15 minutos y funciona una sola vez.',
      'Abrir el enlace no cambia la clave: tienes que pulsar el botón en la página.',
      link,
      'If you did not request this, ignore this message.',
      'Si no pediste esto, ignora el mensaje.',
    ].join('\n\n'),
  };
}

export interface EventSummaryData {
  title: string;
  startsAt: string | Date;
  location: string;
  priceCents: number;
  paymentMethods?: string | null;
  subdomain?: string | null;
  slug?: string | null;
}

/**
 * NAP-S14: resumen de la reunión al verificar el contacto de recuperación.
 * Lleva datos y enlace de invitados; nunca la clave ni el enlace de administrador.
 */
export function eventSummaryEmail(to: string, event: EventSummaryData): OutboundEmail {
  const title = event.title.trim();
  const date = formatEventDateTime(event.startsAt, 'es');
  const price = formatMoney(event.priceCents, 'es');
  const invite = event.subdomain
    ? `https://${event.subdomain}.somospanas.com`
    : `https://somospanas.com/e/${event.slug ?? ''}`;
  const lines = [
    `Tu reunión «${title}» quedó lista en Somos Panas.`,
    `Fecha y hora: ${date}`,
    `Lugar: ${event.location}`,
    `Cuota por persona: ${price}`,
  ];
  if (event.paymentMethods?.trim()) lines.push(`Cómo pagar:\n${event.paymentMethods.trim()}`);
  lines.push(
    `Invitación: ${invite}`,
    'Entra con tu QR o enlace de administrador. Si los pierdes, pide un enlace de recuperación en somospanas.com/recover con este correo.',
    'This message summarizes your meetup; the invitation and recovery links are above.',
  );
  return {
    to,
    subject: `Tu reunión en Somos Panas: ${title}`,
    text: lines.join('\n\n'),
  };
}
