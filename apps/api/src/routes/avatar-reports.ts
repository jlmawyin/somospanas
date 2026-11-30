/**
 * Reportes y diagnósticos de la conversación de la avatar (NAP-S10).
 * Depende de `napster/reports.ts` y de la config del servidor. Atiende raíz, legado, sitio y
 * evento; el cuerpo nunca se escribe en el log.
 */
import type { FastifyInstance } from 'fastify';
import {
  AvatarReportCapacityError,
  avatarReportSchema,
  saveAvatarReport,
} from '../napster/reports.js';
import type { RouteDeps } from './deps.js';

const MAX_BYTES = 64 * 1024;

/** Bytes UTF-8 del cuerpo crudo que guardó el parser, solo para el log. */
function rawBytes(req: { rawBody?: unknown }): number {
  return typeof req.rawBody === 'string' ? Buffer.byteLength(req.rawBody, 'utf8') : 0;
}

export async function registerAvatarReportsRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { pool, config } = deps;

  app.post(
    '/avatar-reports',
    {
      bodyLimit: MAX_BYTES,
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      if (!config.avatarReports.enabled) return reply.code(404).send({ error: 'Ruta no encontrada' });

      const parsed = avatarReportSchema.safeParse(req.body);
      if (!parsed.success) return reply.code(400).send({ error: 'Datos invalidos' });

      const bytes = rawBytes(req as { rawBody?: unknown });
      try {
        const ref = await saveAvatarReport(
          pool,
          parsed.data,
          config.avatarReports.retentionDays,
          deps.avatarReportLimits,
        );
        // Solo ref, kind y tamaño: el cuerpo puede contener la conversación de la persona.
        req.log.info({ ref, kind: parsed.data.kind, bytes }, 'reporte de avatar guardado');
        return { ok: true as const, ref };
      } catch (error) {
        if (error instanceof AvatarReportCapacityError) {
          return reply.code(429).send({ error: 'Demasiados reportes; intenta más tarde' });
        }
        req.log.error({ err: error, kind: parsed.data.kind, bytes }, 'fallo al guardar reporte de avatar');
        return reply.code(500).send({ error: 'Error interno del servidor' });
      }
    },
  );
}
