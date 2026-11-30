/**
 * Reportes y diagnósticos de la conversación de la avatar (NAP-S10).
 * Depende de PostgreSQL 16, la migración 0019, `buildApp` y la config real. Sin red.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/db/migrate.js';
import { createPool, type Pool } from '../src/db/pool.js';
import { MAX_REPORT_PAYLOAD_BYTES } from '../src/napster/reports.js';
import { announceSkipWithoutDatabase, DATABASE_URL, testConfig } from './harness.js';

announceSkipWithoutDatabase('avatar-reports.test');
const describeDb = DATABASE_URL ? describe : describe.skip;

const ROOT_HOST = 'somospanas.com';
const ROOT_ORIGIN = 'https://somospanas.com';
const LEGACY_HOST = 'fiestapay.somospanas.com';
const LEGACY_ORIGIN = 'http://localhost:5173';
const SITE_HOST = 'reportes.somospanas.com';
const SITE_ORIGIN = 'https://reportes.somospanas.com';

function diagnostic(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'diagnostic',
    visitor: 'public',
    page: '/create',
    lang: 'es',
    agent: 'elena',
    events: [
      { t: 0, type: 'status', name: 'session.start' },
      { t: 1200, type: 'error', name: 'start_new_space', code: 'not_found', ms: 40 },
    ],
    ...overrides,
  };
}

function report(overrides: Record<string, unknown> = {}) {
  return {
    ...diagnostic({ kind: 'report' }),
    transcript: [
      { role: 'guide', text: 'Hola, soy Elena.' },
      { role: 'person', text: 'Quiero crear una reunión.' },
    ],
    note: 'El botón de crear no respondió.',
    ...overrides,
  };
}

interface PostOptions {
  host?: string;
  origin?: string;
}

async function post(app: FastifyInstance, payload: Record<string, unknown>, opts: PostOptions = {}) {
  return app.inject({
    method: 'POST',
    url: '/api/avatar-reports',
    headers: {
      host: opts.host ?? ROOT_HOST,
      origin: opts.origin ?? ROOT_ORIGIN,
      'content-type': 'application/json',
    },
    payload,
  });
}

describeDb('reportes de la avatar (NAP-S10)', () => {
  const schema = `fp_test_${randomBytes(5).toString('hex')}`;
  let pool: Pool;
  let adminPool: Pool;
  let app: FastifyInstance;

  beforeAll(async () => {
    pool = createPool({ connectionString: DATABASE_URL!, schema });
    adminPool = createPool({ connectionString: DATABASE_URL!, max: 2 });
    await migrate(pool, { schema });
    await pool.query(
      `INSERT INTO tenants (id, slug, kind, discoverable, payment_provider)
       VALUES ($1, 'reportes', 'group', false, 'none')`,
      [randomUUID()],
    );
    app = await buildApp({ pool, config: testConfig(), logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    if (adminPool) {
      await adminPool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await adminPool.end();
    }
  });

  it('acepta diagnostic y report válidos, guarda el payload y devuelve una ref A-Z0-9', async () => {
    const diag = await post(app, diagnostic());
    expect(diag.statusCode).toBe(200);
    const diagBody = diag.json<{ ok: boolean; ref: string }>();
    expect(diagBody.ok).toBe(true);
    expect(diagBody.ref).toMatch(/^[A-Z0-9]{6}$/);

    const rep = await post(app, report());
    expect(rep.statusCode).toBe(200);
    const repBody = rep.json<{ ok: boolean; ref: string }>();
    expect(repBody.ref).toMatch(/^[A-Z0-9]{6}$/);
    expect(repBody.ref).not.toBe(diagBody.ref);

    const { rows } = await pool.query<{ kind: string; payload: Record<string, unknown> }>(
      'SELECT kind, payload FROM avatar_reports WHERE ref = $1',
      [repBody.ref],
    );
    expect(rows[0]?.kind).toBe('report');
    expect(rows[0]?.payload.transcript).toEqual([
      { role: 'guide', text: 'Hola, soy Elena.' },
      { role: 'person', text: 'Quiero crear una reunión.' },
    ]);
    expect(rows[0]?.payload.note).toBe('El botón de crear no respondió.');
    expect(rows[0]?.payload.events).toEqual(diagnostic({ kind: 'report' }).events);
  });

  it('funciona en raíz, legado y sitio', async () => {
    for (const [host, origin] of [
      [ROOT_HOST, ROOT_ORIGIN],
      [LEGACY_HOST, LEGACY_ORIGIN],
      [SITE_HOST, SITE_ORIGIN],
    ] as const) {
      const response = await post(app, diagnostic(), { host, origin });
      expect(response.statusCode, host).toBe(200);
    }
  });

  it('rechaza transcript o note en diagnostic, campos de más, page sin /, name inválido y 201 events', async () => {
    const invalidos: Array<[string, Record<string, unknown>]> = [
      ['diagnostic con transcript', diagnostic({ transcript: [{ role: 'guide', text: 'hola' }] })],
      ['diagnostic con note', diagnostic({ note: 'algo falló' })],
      ['campo de más', diagnostic({ extra: true })],
      ['page sin /', diagnostic({ page: 'create' })],
      ['name inválido', diagnostic({ events: [{ t: 0, type: 'tool', name: 'Elena' }] })],
      [
        '201 events',
        diagnostic({
          events: Array.from({ length: 201 }, (_, i) => ({ t: i, type: 'status', name: 'step' })),
        }),
      ],
    ];
    for (const [nombre, payload] of invalidos) {
      const response = await post(app, payload);
      expect(response.statusCode, nombre).toBe(400);
    }
  });

  it('responde 413 cuando el cuerpo pasa de 64 KB', async () => {
    const response = await post(app, report({ note: 'x'.repeat(70 * 1024) }));
    expect(response.statusCode).toBe(413);
  });

  it('responde 429 al pasar 10 peticiones por minuto y por IP', async () => {
    const limited = await buildApp({
      pool,
      config: testConfig({ RATE_LIMIT: '1', RATE_LIMIT_MAX: '500' }),
      logger: false,
    });
    await limited.ready();
    try {
      for (let intento = 0; intento < 10; intento += 1) {
        const response = await post(limited, { kind: 'invalido' });
        expect(response.statusCode).toBe(400);
      }
      const blocked = await post(limited, { kind: 'invalido' });
      expect(blocked.statusCode).toBe(429);
    } finally {
      await limited.close();
    }
  });

  it('responde 404 cuando AVATAR_REPORTS=off', async () => {
    const off = await buildApp({
      pool,
      config: testConfig({ AVATAR_REPORTS: 'off' }),
      logger: false,
    });
    await off.ready();
    try {
      const response = await post(off, diagnostic());
      expect(response.statusCode).toBe(404);
    } finally {
      await off.close();
    }
  });

  it('borra lo más viejo que AVATAR_REPORTS_DAYS en cada inserción', async () => {
    const old = await post(app, diagnostic());
    const oldRef = old.json<{ ref: string }>().ref;
    await pool.query(`UPDATE avatar_reports SET created_at = now() - interval '20 days' WHERE ref = $1`, [oldRef]);

    const fresh = await post(app, diagnostic());
    const freshRef = fresh.json<{ ref: string }>().ref;
    const { rows } = await pool.query<{ ref: string }>('SELECT ref FROM avatar_reports WHERE ref = ANY($1::text[])', [
      [oldRef, freshRef],
    ]);
    expect(rows.map((row) => row.ref)).toEqual([freshRef]);
  });

  it('nunca escribe el contenido de la conversación en el log', async () => {
    const logs: string[] = [];
    const secret = 'CONTENIDO-PRIVADO-QUE-NO-DEBE-IR-AL-LOG';
    const logged = await buildApp({
      pool,
      config: testConfig(),
      logger: false,
      logStream: { write: (message: string) => logs.push(message) },
    });
    await logged.ready();
    try {
      const response = await post(
        logged,
        report({
          transcript: [{ role: 'person', text: secret }],
          note: secret,
        }),
      );
      expect(response.statusCode).toBe(200);
      const ref = response.json<{ ref: string }>().ref;
      const salida = logs.join('');
      expect(salida).toContain(ref);
      expect(salida).toContain('reporte de avatar guardado');
      expect(salida).not.toContain(secret);
    } finally {
      await logged.close();
    }
  });

  it('responde 429 con el tope global inyectado y no crea la fila siguiente', async () => {
    const before = await pool.query<{ total: string }>('SELECT count(*)::text AS total FROM avatar_reports');
    const actuales = Number(before.rows[0]?.total ?? 0);
    const capped = await buildApp({
      pool,
      config: testConfig(),
      logger: false,
      avatarReportLimits: { maxRows: actuales + 1, maxPayloadBytes: MAX_REPORT_PAYLOAD_BYTES },
    });
    await capped.ready();
    try {
      const first = await post(capped, diagnostic());
      expect(first.statusCode).toBe(200);

      const blocked = await post(capped, diagnostic());
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json<{ error: string }>().error).toBe('Demasiados reportes; intenta más tarde');

      const after = await pool.query<{ total: string }>('SELECT count(*)::text AS total FROM avatar_reports');
      expect(Number(after.rows[0]?.total ?? 0)).toBe(actuales + 1);
    } finally {
      await capped.close();
    }
  });
});
