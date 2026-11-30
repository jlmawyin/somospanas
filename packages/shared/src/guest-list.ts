/**
 * NAP-13: contrato de la cuota pagada directo al organizador y de la lista participativa.
 * Depende de zod. Las cantidades siguen en centavos enteros; aquí no hay dinero.
 */
import { z } from 'zod';

/** Reservada: solo el organizador ve la lista. Participativa: los integrantes unidos ven quiénes van. */
export const GUEST_LIST_MODES = ['private', 'participants'] as const;
export type GuestListMode = (typeof GUEST_LIST_MODES)[number];

/** Medios de pago en texto plano escritos por el organizador (sin HTML ni enlaces). */
export const PAYMENT_METHODS_MAX = 500;

export interface GuestListEntry {
  name: string;
  companions: number;
  paidConfirmed: boolean;
}

export interface GuestListResponse {
  guests: GuestListEntry[];
}

/** El organizador confirma o deshace la recepción del pago. Nunca lo hace la avatar. */
export const paidConfirmSchema = z.object({ confirmed: z.boolean() }).strict();
export type PaidConfirm = z.infer<typeof paidConfirmSchema>;
