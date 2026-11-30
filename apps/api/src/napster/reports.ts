/**
 * Reportes y diagnósticos de la conversación de la avatar (NAP-S10).
 * Depende de `zod` y de la tabla `avatar_reports` (0019). El cuerpo se valida aquí y nunca
 * se registra: la ruta solo escribe ref, kind y tamaño.
 */
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { Pool } from '../db/pool.js';

const REF_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const MAX_EVENTS = 200;
const MAX_TRANSCRIPT = 100;
const IDENT = /^[a-z0-9_.:-]{1,40}$/;

/** NAP-S10: topes globales de almacenamiento, además del límite por IP de la ruta. */
export const MAX_REPORT_ROWS = 2000;
export const MAX_REPORT_PAYLOAD_BYTES = 50 * 1024 * 1024;

export interface AvatarReportLimits {
  maxRows: number;
  maxPayloadBytes: number;
}

export const AVATAR_REPORT_LIMITS: AvatarReportLimits = {
  maxRows: MAX_REPORT_ROWS,
  maxPayloadBytes: MAX_REPORT_PAYLOAD_BYTES,
};

/** La tabla ya no admite más reportes; la ruta lo traduce a 429 sin insertar. */
export class AvatarReportCapacityError extends Error {
  constructor() {
    super('Capacidad de reportes agotada');
    this.name = 'AvatarReportCapacityError';
  }
}

const eventSchema = z
  .object({
    t: z.number().int().min(0),
    type: z.enum(['status', 'tool', 'error']),
    name: z.string().regex(IDENT),
    code: z.string().regex(IDENT).optional(),
    ms: z.number().int().min(0).optional(),
  })
  .strict();

const transcriptItemSchema = z
  .object({
    role: z.enum(['guide', 'person']),
    text: z.string().max(500),
  })
  .strict();

const baseShape = {
  visitor: z.enum(['public', 'creator', 'guest']).nullable(),
  page: z
    .string()
    .min(1)
    .max(100)
    .regex(/^\//),
  lang: z.enum(['es', 'en']),
  agent: z.string().max(40).optional(),
  events: z.array(eventSchema).max(MAX_EVENTS),
};

/** `transcript` y `note` solo existen en kind 'report'; un diagnostic con ellos es 400. */
export const avatarReportSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('diagnostic'),
      ...baseShape,
    })
    .strict(),
  z
    .object({
      kind: z.literal('report'),
      ...baseShape,
      transcript: z.array(transcriptItemSchema).max(MAX_TRANSCRIPT).optional(),
      note: z.string().max(500).optional(),
    })
    .strict(),
]);

export type AvatarReportInput = z.infer<typeof avatarReportSchema>;

/** Ref pública corta, sin datos de la persona. */
function createRef(): string {
  const bytes = randomBytes(6);
  let ref = '';
  for (const byte of bytes) ref += REF_ALPHABET[byte % REF_ALPHABET.length];
  return ref;
}

/**
 * Inserta el reporte y, en la misma operación, borra las filas más viejas que la retención.
 * Devuelve la ref de 6 caracteres; reintenta si una colisión de unicidad la ocupó.
 */
export async function saveAvatarReport(
  pool: Pool,
  report: AvatarReportInput,
  retentionDays: number,
  limits: AvatarReportLimits = AVATAR_REPORT_LIMITS,
): Promise<string> {
  // La retención se aplica en cada inserción, como pide el contrato, sin un trabajo aparte.
  await pool.query(`DELETE FROM avatar_reports WHERE created_at < now() - ($1 * interval '1 day')`, [
    retentionDays,
  ]);

  // Tope global barato (máximo 2000 filas): filas y tamaño del payload antes de insertar.
  const capacity = await pool.query<{ total: string; bytes: string }>(
    `SELECT count(*)::text AS total,
            COALESCE(sum(pg_column_size(payload)), 0)::text AS bytes
       FROM avatar_reports`,
  );
  const total = Number(capacity.rows[0]?.total ?? 0);
  const bytes = Number(capacity.rows[0]?.bytes ?? 0);
  if (total >= limits.maxRows || bytes >= limits.maxPayloadBytes) {
    throw new AvatarReportCapacityError();
  }

  const payload: Record<string, unknown> = { events: report.events };
  if (report.kind === 'report') {
    if (report.transcript !== undefined) payload.transcript = report.transcript;
    if (report.note !== undefined) payload.note = report.note;
  }
  const serialized = JSON.stringify(payload);

  for (let intento = 0; intento < 5; intento += 1) {
    const ref = createRef();
    try {
      await pool.query(
        `INSERT INTO avatar_reports (ref, kind, visitor, page, lang, agent, payload)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
        [ref, report.kind, report.visitor, report.page, report.lang, report.agent ?? null, serialized],
      );
      return ref;
    } catch (error) {
      // 23505: ref repetida; se prueba otra. Cualquier otro fallo se propaga.
      if ((error as { code?: unknown }).code === '23505') continue;
      throw error;
    }
  }
  throw new Error('No se pudo generar una ref unica');
}
