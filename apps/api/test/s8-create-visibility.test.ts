/**
 * NAP-S8 — visibilidad al crear una reunión desde la raíz.
 * Depende de Postgres 16 (`DATABASE_URL`) y de las migraciones 0013–0018.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/db/migrate.js';
import { createPool, type Pool } from '../src/db/pool.js';
import { DATABASE_URL, testConfig } from './harness.js';
import { FakePayPal } from './fake-paypal.js';

const describeDb = DATABASE_URL ? describe : describe.skip;

const ROOT_HOST = 'somospanas.com';
const ROOT_ORIGIN = 'https://somospanas.com';

interface Created {
  event: { slug: string; visibility?: string; title: string };
  adminKey: string | null;
}

describeDb('NAP-S8 visibilidad al crear', () => {
  const schema = `fp_s8_${randomBytes(5).toString('hex')}`;
  let pool: Pool;
  let app: FastifyInstance;

  beforeAll(async () => {
    pool = createPool({ connectionString: DATABASE_URL!, schema });
    await migrate(pool, { schema });
    app = await buildApp({
      pool,
      config: testConfig({ PUBLIC_ORIGIN: ROOT_ORIGIN, RATE_LIMIT: '0' }),
      paypal: new FakePayPal(),
    });
  });

  afterAll(async () => {
    await pool?.end();
  });

  function payload(over: Record<string, unknown> = {}): Record<string, unknown> {
    const startsAt = new Date(Date.now() + 2 * 86_400_000);
    const endsAt = new Date(Date.now() + 3 * 86_400_000);
    return {
      title: `Reunión S8 ${randomBytes(3).toString('hex')}`,
      template: 'casa',
      meal: 'cena',
      description: 'Prueba de visibilidad',
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      location: 'Quito',
      includes: [],
      agenda: [],
      priceCents: 2500,
      capacity: 8,
      goalCents: null,
      minimumCents: null,
      ...over,
    };
  }

  async function postEvent(body: Record<string, unknown>) {
    return app.inject({
      method: 'POST',
      url: '/api/events',
      headers: { host: ROOT_HOST, origin: ROOT_ORIGIN },
      payload: body,
    });
  }

  async function listPortalSlugs(): Promise<string[]> {
    const res = await app.inject({
      method: 'GET',
      url: '/api/portal/events',
      headers: { host: ROOT_HOST, origin: ROOT_ORIGIN },
    });
    expect(res.statusCode).toBe(200);
    return res.json<{ events: { slug: string }[] }>().events.map((event) => event.slug);
  }

  async function countByTitle(title: string): Promise<number> {
    const { rows } = await pool.query<{ total: number }>(
      'SELECT COUNT(*)::int AS total FROM events WHERE title = $1',
      [title],
    );
    return rows[0]?.total ?? 0;
  }

  it('crear pública en la raíz la muestra en GET /api/portal/events', async () => {
    const res = await postEvent(payload({ visibility: 'public' }));
    expect(res.statusCode).toBe(200);
    const created = res.json<Created>();
    expect(created.event.visibility).toBe('public');
    expect(await listPortalSlugs()).toContain(created.event.slug);
  });

  it('sin visibility queda privada y no aparece en el directorio', async () => {
    const res = await postEvent(payload());
    expect(res.statusCode).toBe(200);
    const created = res.json<Created>();
    expect(created.event.visibility).toBe('private');
    expect(await listPortalSlugs()).not.toContain(created.event.slug);
  });

  it('pública con código de acceso responde 400 y no crea nada', async () => {
    const title = `Pública con código ${randomBytes(3).toString('hex')}`;
    const res = await postEvent(payload({ title, visibility: 'public', accessCode: 'secreto-valido' }));
    expect(res.statusCode).toBe(400);
    expect(res.body.toLowerCase()).toMatch(/código de acceso|codigo de acceso/i);
    expect(await countByTitle(title)).toBe(0);
  });

  it('un valor de visibility fuera de la lista responde 400', async () => {
    const title = `Visibilidad inválida ${randomBytes(3).toString('hex')}`;
    const res = await postEvent(payload({ title, visibility: 'secret' }));
    expect(res.statusCode).toBe(400);
    expect(await countByTitle(title)).toBe(0);
  });

  it('una privada no aparece en el directorio ni por slug', async () => {
    const res = await postEvent(payload({ visibility: 'private' }));
    expect(res.statusCode).toBe(200);
    const created = res.json<Created>();
    expect(await listPortalSlugs()).not.toContain(created.event.slug);
    const read = await app.inject({
      method: 'GET',
      url: `/api/events/${created.event.slug}`,
      headers: { host: ROOT_HOST, origin: ROOT_ORIGIN },
    });
    expect(read.statusCode).toBe(404);
  });
});
