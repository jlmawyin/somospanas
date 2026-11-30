/**
 * NAP-13 — migración 0020_payment_methods_guest_list.sql.
 * Depende de PostgreSQL 16 y `DATABASE_URL`; columns, defaults y CHECKs de la migración.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { createPool, type Pool } from '../src/db/pool.js';
import { DATABASE_URL } from './harness.js';

const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb('migracion 0020 payment_methods y guest_list', () => {
  const schema = `fp_0020_${randomBytes(5).toString('hex')}`;
  let pool: Pool;
  let sessionId: string;

  async function insertEvent(extra: { paymentMethods?: string | null; guestList?: string | null } = {}) {
    const id = randomUUID();
    const slug = `sp13-${randomBytes(5).toString('hex')}`;
    const starts = new Date(Date.now() + 86_400_000).toISOString();
    const ends = new Date(Date.now() + 90_000_000).toISOString();
    const guestList = extra.guestList === undefined ? null : extra.guestList;
    await pool.query(
      `INSERT INTO events (
         id, slug, organizer_session_id, title, template, meal, description,
         starts_at, ends_at, location, price_cents, payment_methods, guest_list
       ) VALUES ($1,$2,$3,'Reunión NAP-13','casa','cena','Prueba',
         $4::timestamptz,$5::timestamptz,'Quito',2500,$6,COALESCE($7,'private'))`,
      [id, slug, sessionId, starts, ends, extra.paymentMethods ?? null, guestList],
    );
    return { id, slug };
  }

  beforeAll(async () => {
    pool = createPool({ connectionString: DATABASE_URL!, schema });
    await migrate(pool, { schema });
    sessionId = randomUUID();
    await pool.query('INSERT INTO sessions (id, token_hash) VALUES ($1, $2)', [sessionId, randomBytes(32)]);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it('crea las columnas con sus tipos, nulabilidad y valores por defecto', async () => {
    const { rows } = await pool.query<{
      table_name: string;
      column_name: string;
      data_type: string;
      is_nullable: string;
      column_default: string | null;
    }>(
      `SELECT table_name, column_name, data_type, is_nullable, column_default
         FROM information_schema.columns
        WHERE table_schema = $1
          AND ((table_name = 'events' AND column_name IN ('payment_methods','guest_list'))
            OR (table_name = 'guests' AND column_name IN ('paid_declared_at','paid_confirmed_at')))
        ORDER BY table_name, column_name`,
      [schema],
    );
    const porNombre = new Map(rows.map((row) => [`${row.table_name}.${row.column_name}`, row]));
    expect(porNombre.get('events.payment_methods')).toMatchObject({
      data_type: 'text',
      is_nullable: 'YES',
      column_default: null,
    });
    expect(porNombre.get('events.guest_list')).toMatchObject({
      data_type: 'text',
      is_nullable: 'NO',
      column_default: "'private'::text",
    });
    for (const columna of ['guests.paid_declared_at', 'guests.paid_confirmed_at']) {
      expect(porNombre.get(columna)).toMatchObject({
        data_type: 'timestamp with time zone',
        is_nullable: 'YES',
        column_default: null,
      });
    }
  });

  it('acepta medios de hasta 500 caracteres y la lista participativa', async () => {
    const { id } = await insertEvent({
      paymentMethods: 'x'.repeat(500),
      guestList: 'participants',
    });
    const { rows } = await pool.query<{ payment_methods: string; guest_list: string }>(
      'SELECT payment_methods, guest_list FROM events WHERE id = $1',
      [id],
    );
    expect(rows[0]?.payment_methods).toHaveLength(500);
    expect(rows[0]?.guest_list).toBe('participants');
  });

  it('la lista es reservada por defecto y los medios pueden quedar nulos', async () => {
    const { id } = await insertEvent();
    const { rows } = await pool.query<{ payment_methods: string | null; guest_list: string }>(
      'SELECT payment_methods, guest_list FROM events WHERE id = $1',
      [id],
    );
    expect(rows[0]).toEqual({ payment_methods: null, guest_list: 'private' });
  });

  it('los CHECK rechazan 501 caracteres y una lista desconocida', async () => {
    await expect(insertEvent({ paymentMethods: 'x'.repeat(501) })).rejects.toThrow();
    await expect(insertEvent({ guestList: 'public' })).rejects.toThrow();
  });
});
