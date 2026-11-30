/**
 * NAP-13 — pagos directos, «Ya pagué», lista participativa y aviso al organizador.
 * Depende de PostgreSQL 16 (`DATABASE_URL`), migración 0020 y un adaptador de correo falso.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { CreatedEvent, Dashboard, FiestaEvent, Guest, GuestListResponse } from '@fiestapay/shared';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { migrate } from '../src/db/migrate.js';
import { createPool, type Pool } from '../src/db/pool.js';
import { notifyOrganizer, resetGuestNotifyLimits } from '../src/domain/guest-notify.js';
import type { EmailAdapter, OutboundEmail } from '../src/email/types.js';
import { sha256 } from '../src/lib/ids.js';
import { announceSkipWithoutDatabase, body, DATABASE_URL, testConfig } from './harness.js';

announceSkipWithoutDatabase('payment-methods.test');
const describeDb = DATABASE_URL ? describe : describe.skip;

const ROOT_HOST = 'somospanas.com';
const ROOT_ORIGIN = 'https://somospanas.com';
const LEGACY_HOST = 'fiestapay.somospanas.com';
const LEGACY_ORIGIN = 'http://localhost:5173';

/** NAP-S2: cada reunión atiende sus rutas en su propio subdominio, no en la raíz. */
const eventRoutes = new Map<string, { host: string; origin: string }>();

/**
 * Cliente de creación y de reunión. Crea en la raíz (proveedor `none`) o en el legado
 * (`paypal_sandbox`) y, tras conocer el subdominio, habla cada reunión por su host.
 */
class RootClient {
  cookie: string | undefined;
  private readonly adminKeys = new Map<string, string>();

  constructor(
    private readonly app: FastifyInstance,
    private readonly mode: 'root' | 'legacy' = 'root',
  ) {}

  private headers(url: string): Record<string, string> {
    const match = url.split('?')[0]?.match(/\/api\/events\/([^/]+)/);
    const slug = match?.[1] ? decodeURIComponent(match[1]) : null;
    const route = slug ? eventRoutes.get(slug) : undefined;
    const host = route?.host ?? (this.mode === 'legacy' ? LEGACY_HOST : ROOT_HOST);
    const origin = route?.origin ?? (this.mode === 'legacy' ? LEGACY_ORIGIN : ROOT_ORIGIN);
    const headers: Record<string, string> = { host, origin };
    if (this.cookie) headers.cookie = this.cookie;
    const key = slug ? this.adminKeys.get(slug) : undefined;
    if (key) headers['x-fiesta-admin-key'] = key;
    return headers;
  }

  private absorb<T extends { cookies: { name: string; value?: string }[]; body: string }>(res: T): T {
    const set = res.cookies.find((cookie) => cookie.name === 'fp_session');
    if (set?.value) this.cookie = `fp_session=${set.value}`;
    try {
      const data = JSON.parse(res.body) as { event?: { slug?: string }; adminKey?: unknown };
      if (data.event?.slug && typeof data.adminKey === 'string' && data.adminKey.length > 0) {
        this.adminKeys.set(data.event.slug, data.adminKey);
      }
    } catch {
      // No todas las respuestas crean una reunión.
    }
    return res;
  }

  async post(url: string, payload: Record<string, unknown> = {}) {
    return this.absorb(await this.app.inject({ method: 'POST', url, payload, headers: this.headers(url) }));
  }

  async put(url: string, payload: Record<string, unknown> = {}) {
    return this.absorb(await this.app.inject({ method: 'PUT', url, payload, headers: this.headers(url) }));
  }

  async get(url: string) {
    return this.absorb(await this.app.inject({ method: 'GET', url, headers: this.headers(url) }));
  }
}

class FakeEmail implements EmailAdapter {
  messages: OutboundEmail[] = [];
  fail = false;

  async send(message: OutboundEmail) {
    if (this.fail) throw new Error('smtp caido');
    this.messages.push(message);
    return { status: 'accepted' as const };
  }
}

function payload(over: Record<string, unknown> = {}): Record<string, unknown> {
  const startsAt = new Date(Date.now() + 2 * 86_400_000);
  const endsAt = new Date(Date.now() + 3 * 86_400_000);
  return {
    title: `Reunión NAP-13 ${randomBytes(3).toString('hex')}`,
    template: 'casa',
    meal: 'cena',
    description: 'Prueba de pago directo',
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    location: 'Quito',
    includes: [],
    agenda: [],
    priceCents: 2500,
    capacity: 10,
    goalCents: null,
    minimumCents: null,
    ...over,
  };
}

describeDb('NAP-13 pagos directos y lista participativa', () => {
  const schema = `fp_13_${randomBytes(5).toString('hex')}`;
  let pool: Pool;
  let app: FastifyInstance;
  let email: FakeEmail;

  async function crearEvento(over: Record<string, unknown> = {}, mode: 'root' | 'legacy' = 'root') {
    const client = new RootClient(app, mode);
    const res = await client.post('/api/events', payload(over));
    expect(res.statusCode).toBe(200);
    const creado = body<CreatedEvent>(res);
    // NAP-S2: la respuesta de la raíz trae el subdominio donde vive la reunión.
    if (mode === 'root') {
      expect(creado.event.subdomain).toBeTruthy();
      const host = `${creado.event.subdomain}.somospanas.com`;
      eventRoutes.set(creado.event.slug, { host, origin: `https://${host}` });
    } else {
      eventRoutes.set(creado.event.slug, { host: LEGACY_HOST, origin: LEGACY_ORIGIN });
    }
    return { client, event: creado.event, adminKey: creado.adminKey };
  }

  async function unirse(
    slug: string,
    status: 'yes' | 'no' | 'maybe' = 'yes',
    name = `Invitado ${randomBytes(2).toString('hex')}`,
    companions = 0,
  ) {
    const client = new RootClient(app);
    expect((await client.post(`/api/events/${slug}/join`, { name })).statusCode).toBe(200);
    expect((await client.post(`/api/events/${slug}/rsvp`, { status, companions })).statusCode).toBe(200);
    return client;
  }

  async function verificarContacto(eventId: string, direccion = 'organizador@example.test') {
    await pool.query(
      `INSERT INTO organizer_contacts (event_id, email, email_hash, verified_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (event_id) DO UPDATE
       SET email = EXCLUDED.email, email_hash = EXCLUDED.email_hash, verified_at = now()`,
      [eventId, direccion, sha256(direccion)],
    );
  }

  beforeAll(async () => {
    pool = createPool({ connectionString: DATABASE_URL!, schema });
    await migrate(pool, { schema });
    email = new FakeEmail();
    app = await buildApp({ pool, config: testConfig({ RATE_LIMIT: '0' }), email, logger: false });
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  beforeEach(() => {
    email.messages = [];
    email.fail = false;
    eventRoutes.clear();
    resetGuestNotifyLimits();
  });

  it('crear, leer y editar guardan paymentMethods y guestList', async () => {
    const { client, event } = await crearEvento({
      paymentMethods: '  Transferencia a mi cuenta o efectivo  ',
      guestList: 'participants',
    });
    expect(event.paymentMethods).toBe('Transferencia a mi cuenta o efectivo');
    expect(event.guestList).toBe('participants');

    const publica = body<{ event: FiestaEvent }>(await new RootClient(app).get(`/api/events/${event.slug}`));
    expect(publica.event.paymentMethods).toBe('Transferencia a mi cuenta o efectivo');
    expect(publica.event.guestList).toBe('participants');

    const editado = body<{ event: FiestaEvent }>(
      await client.put(`/api/events/${event.slug}`, payload({ paymentMethods: '', guestList: 'private' })),
    );
    expect(editado.event.paymentMethods).toBeNull();
    expect(editado.event.guestList).toBe('private');

    // Al editar sin los campos, se conserva lo guardado.
    await client.put(`/api/events/${event.slug}`, payload({ paymentMethods: 'Billetera digital' }));
    const conservado = body<{ event: FiestaEvent }>(
      await client.put(`/api/events/${event.slug}`, payload({ title: 'Solo título' })),
    );
    expect(conservado.event.paymentMethods).toBe('Billetera digital');
    expect(conservado.event.guestList).toBe('private');
  });

  it('crear sin guestList queda reservada y sin medios de pago', async () => {
    const { event } = await crearEvento();
    expect(event.guestList).toBe('private');
    expect(event.paymentMethods).toBeNull();
  });

  it('/paid: sí con status yes, idempotente y sin sesión 403', async () => {
    const { event } = await crearEvento({ guestList: 'participants' });
    const guestClient = await unirse(event.slug, 'yes');
    const primero = await guestClient.post(`/api/events/${event.slug}/paid`);
    expect(primero.statusCode).toBe(200);
    const primeroGuest = body<{ guest: Guest }>(primero).guest;
    expect(typeof primeroGuest.paidDeclaredAt).toBe('string');
    const segundo = await guestClient.post(`/api/events/${event.slug}/paid`);
    expect(segundo.statusCode).toBe(200);
    expect(body<{ guest: Guest }>(segundo).guest.paidDeclaredAt).toBe(primeroGuest.paidDeclaredAt);
    expect((await new RootClient(app).post(`/api/events/${event.slug}/paid`)).statusCode).toBe(403);
  });

  it('/paid: no y maybe no declaran pago', async () => {
    const { event } = await crearEvento();
    const no = await unirse(event.slug, 'no');
    expect((await no.post(`/api/events/${event.slug}/paid`)).statusCode).toBe(409);
    const maybe = await unirse(event.slug, 'maybe');
    expect((await maybe.post(`/api/events/${event.slug}/paid`)).statusCode).toBe(409);
  });

  it('/paid: dos peticiones simultáneas dejan un solo paid_declared_at', async () => {
    const { event } = await crearEvento();
    const guestClient = await unirse(event.slug, 'yes');
    const [a, b] = await Promise.all([
      guestClient.post(`/api/events/${event.slug}/paid`),
      guestClient.post(`/api/events/${event.slug}/paid`),
    ]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    const { rows } = await pool.query<{ n: number; marcas: number }>(
      `SELECT COUNT(*)::int AS n, COUNT(paid_declared_at)::int AS marcas
         FROM guests WHERE event_id = $1`,
      [event.id],
    );
    expect(rows[0]).toEqual({ n: 1, marcas: 1 });
  });

  it('/paid: una reunión con PayPal responde 409 paid_not_available', async () => {
    const { event } = await crearEvento({}, 'legacy');
    const guestClient = await unirse(event.slug, 'yes');
    const res = await guestClient.post(`/api/events/${event.slug}/paid`);
    expect(res.statusCode).toBe(409);
    expect(body<{ error: string }>(res).error).toBe('paid_not_available');
  });

  it('/paid-confirm: organizador sí, invitado no, true y false', async () => {
    const { client, event } = await crearEvento();
    const guestClient = await unirse(event.slug, 'yes');
    const guest = body<{ guest: Guest }>(
      await guestClient.post(`/api/events/${event.slug}/paid`),
    ).guest;

    const ajeno = await guestClient.post(`/api/events/${event.slug}/guests/${guest.id}/paid-confirm`, {
      confirmed: true,
    });
    expect(ajeno.statusCode).toBe(403);

    const confirmado = await client.post(`/api/events/${event.slug}/guests/${guest.id}/paid-confirm`, {
      confirmed: true,
    });
    expect(confirmado.statusCode).toBe(200);
    expect(typeof body<{ guest: Guest }>(confirmado).guest.paidConfirmedAt).toBe('string');
    const repetido = await client.post(`/api/events/${event.slug}/guests/${guest.id}/paid-confirm`, {
      confirmed: true,
    });
    expect(body<{ guest: Guest }>(repetido).guest.paidConfirmedAt).toBe(
      body<{ guest: Guest }>(confirmado).guest.paidConfirmedAt,
    );

    const quitado = await client.post(`/api/events/${event.slug}/guests/${guest.id}/paid-confirm`, {
      confirmed: false,
    });
    expect(quitado.statusCode).toBe(200);
    expect(body<{ guest: Guest }>(quitado).guest.paidConfirmedAt).toBeNull();
  });

  it('el dashboard trae paidDeclaredAt y paidConfirmedAt', async () => {
    const { client, event } = await crearEvento();
    const guestClient = await unirse(event.slug, 'yes');
    const guest = body<{ guest: Guest }>(await guestClient.post(`/api/events/${event.slug}/paid`)).guest;
    await client.post(`/api/events/${event.slug}/guests/${guest.id}/paid-confirm`, { confirmed: true });

    const dashboard = body<Dashboard>(await client.get(`/api/events/${event.slug}/dashboard`));
    const fila = dashboard.guests.find((item) => item.id === guest.id);
    expect(typeof fila?.paidDeclaredAt).toBe('string');
    expect(typeof fila?.paidConfirmedAt).toBe('string');
  });

  it('NAP-U18b: el dashboard suma pagos directos con acompañantes', async () => {
    const { client, event } = await crearEvento({ priceCents: 2500 });
    const ana = await unirse(event.slug, 'yes', 'Ana', 2);
    const anaGuest = body<{ guest: Guest }>(await ana.get(`/api/events/${event.slug}`)).guest;
    await ana.post(`/api/events/${event.slug}/paid`);
    await client.post(`/api/events/${event.slug}/guests/${anaGuest.id}/paid-confirm`, { confirmed: true });

    const beto = await unirse(event.slug, 'yes', 'Beto', 1);
    await beto.post(`/api/events/${event.slug}/paid`);
    await unirse(event.slug, 'yes', 'Carla', 0);
    await unirse(event.slug, 'no', 'Dani', 0);

    const dashboard = body<Dashboard>(await client.get(`/api/events/${event.slug}/dashboard`));
    expect(dashboard.directPaymentTotals).toEqual({
      confirmedCents: 7500,
      declaredCents: 5000,
      expectedCents: 15000,
      confirmedCount: 1,
      declaredCount: 1,
      expectedPeople: 6,
    });
  });

  it('NAP-U18b: sin confirmados los montos confirmados y avisados quedan en 0', async () => {
    const { client, event } = await crearEvento({ priceCents: 2500 });
    await unirse(event.slug, 'yes', 'Sin pagar', 1);
    const dashboard = body<Dashboard>(await client.get(`/api/events/${event.slug}/dashboard`));
    expect(dashboard.directPaymentTotals).toEqual({
      confirmedCents: 0,
      declaredCents: 0,
      expectedCents: 5000,
      confirmedCount: 0,
      declaredCount: 0,
      expectedPeople: 2,
    });
  });

  it('NAP-U18b: una reunión PayPal no trae directPaymentTotals', async () => {
    const { client, event } = await crearEvento({}, 'legacy');
    const dashboard = body<Dashboard>(await client.get(`/api/events/${event.slug}/dashboard`));
    expect(dashboard).not.toHaveProperty('directPaymentTotals');
  });

  it('/guest-list: reservada 403, ajeno 403 y solo integrantes con yes', async () => {
    const { client, event } = await crearEvento();
    const participante = await unirse(event.slug, 'yes', 'Ana');
    await unirse(event.slug, 'maybe', 'Quizá');
    expect(
      (await client.get(`/api/events/${event.slug}/guest-list`)).json<{ error: string }>().error,
    ).toBe('guest_list_private');

    await client.put(`/api/events/${event.slug}`, payload({ guestList: 'participants' }));
    const ajeno = await new RootClient(app).get(`/api/events/${event.slug}/guest-list`);
    expect(ajeno.statusCode).toBe(403);
    expect(ajeno.json<{ error: string }>().error).toBe('not_participant');

    const guest = body<{ guest: Guest }>(await participante.get(`/api/events/${event.slug}`)).guest;
    await client.post(`/api/events/${event.slug}/guests/${guest.id}/paid-confirm`, { confirmed: true });

    const lista = body<GuestListResponse>(await participante.get(`/api/events/${event.slug}/guest-list`));
    expect(lista.guests).toEqual([{ name: 'Ana', companions: 0, paidConfirmed: true }]);
    expect(JSON.stringify(lista)).not.toContain(guest.id);
    expect(JSON.stringify(lista)).not.toContain('paidDeclared');
    expect(Object.keys(lista.guests[0]!).sort()).toEqual(['companions', 'name', 'paidConfirmed']);

    // El organizador también la ve, sin ids ni sesión.
    const comoOrganizador = await client.get(`/api/events/${event.slug}/guest-list`);
    expect(comoOrganizador.statusCode).toBe(200);
    expect(JSON.stringify(body<GuestListResponse>(comoOrganizador))).not.toContain(guest.id);
  });

  it('/guest-list excluye removidos y bloqueados', async () => {
    const { client, event } = await crearEvento({ guestList: 'participants' });
    const bloqueado = await unirse(event.slug, 'yes', 'Bloqueado');
    const removido = await unirse(event.slug, 'yes', 'Removido');
    await unirse(event.slug, 'yes', 'Visible');
    for (const [cliente, campo] of [
      [bloqueado, 'blocked_at'],
      [removido, 'removed_at'],
    ] as const) {
      const guest = body<{ guest: Guest }>(await cliente.get(`/api/events/${event.slug}`)).guest;
      await pool.query(`UPDATE guests SET ${campo} = now() WHERE id = $1`, [guest.id]);
    }
    const lista = body<GuestListResponse>(await client.get(`/api/events/${event.slug}/guest-list`));
    expect(lista.guests.map((item) => item.name)).toEqual(['Visible']);
  });

  it('correo: solo con contacto verificado, al pasar a yes y al primer aviso de pago', async () => {
    const { client, event } = await crearEvento();
    await verificarContacto(event.id);
    const guestClient = await unirse(event.slug, 'yes', 'Ana Pérez');
    expect(email.messages).toHaveLength(1);
    expect(email.messages[0]!.to).toBe('organizador@example.test');
    expect(email.messages[0]!.subject).toContain(event.title);
    expect(email.messages[0]!.text).toContain('Ana Pérez');
    expect(email.messages[0]!.text).toContain('Abre tu panel con tu QR o enlace de administrador');
    expect(email.messages[0]!.text).not.toContain('adminKey');
    expect(email.messages[0]!.text).not.toContain('/recover');

    // Repetir el mismo RSVP no envía otra vez.
    await guestClient.post(`/api/events/${event.slug}/rsvp`, { status: 'yes', companions: 0 });
    expect(email.messages).toHaveLength(1);

    await guestClient.post(`/api/events/${event.slug}/paid`);
    expect(email.messages).toHaveLength(2);
    expect(email.messages[1]!.text).toContain('avisó que pagó');
    await guestClient.post(`/api/events/${event.slug}/paid`);
    expect(email.messages).toHaveLength(2);
    expect(client).toBeDefined();
  });

  it('correo: no se envía sin contacto verificado ni para no o maybe', async () => {
    const sinContacto = await crearEvento();
    await unirse(sinContacto.event.slug, 'yes');
    expect(email.messages).toHaveLength(0);

    const conContacto = await crearEvento();
    await verificarContacto(conContacto.event.id);
    await unirse(conContacto.event.slug, 'no');
    await unirse(conContacto.event.slug, 'maybe');
    expect(email.messages).toHaveLength(0);

    await pool.query('UPDATE organizer_contacts SET verified_at = NULL WHERE event_id = $1', [
      conContacto.event.id,
    ]);
    await unirse(conContacto.event.slug, 'yes');
    expect(email.messages).toHaveLength(0);
  });

  it('correo: un fallo del adaptador no rompe el RSVP ni el aviso de pago', async () => {
    const { event } = await crearEvento();
    await verificarContacto(event.id);
    email.fail = true;
    const guestClient = new RootClient(app);
    expect((await guestClient.post(`/api/events/${event.slug}/join`, { name: 'Ana' })).statusCode).toBe(200);
    expect(
      (await guestClient.post(`/api/events/${event.slug}/rsvp`, { status: 'yes', companions: 0 })).statusCode,
    ).toBe(200);
    expect((await guestClient.post(`/api/events/${event.slug}/paid`)).statusCode).toBe(200);
    const { rows } = await pool.query<{ status: string; declarado: boolean }>(
      `SELECT status, paid_declared_at IS NOT NULL AS declarado FROM guests
        WHERE event_id = $1`,
      [event.id],
    );
    expect(rows[0]).toEqual({ status: 'yes', declarado: true });
  });
});

describe('notifyOrganizer (NAP-13)', () => {
  const contactoVerificado = {
    query: async () => ({ rows: [{ email: 'org@example.test', verified_at: new Date() }] }),
  } as unknown as Pool;

  it('corta en 50 correos por reunión en 24 h', async () => {
    resetGuestNotifyLimits();
    const enviados: OutboundEmail[] = [];
    const adapter: EmailAdapter = {
      send: async (message) => {
        enviados.push(message);
        return { status: 'accepted' };
      },
    };
    for (let i = 0; i < 55; i += 1) {
      await notifyOrganizer(
        contactoVerificado,
        adapter,
        { id: `evento-${randomBytes(3).toString('hex')}`, title: 'Tope' },
        { id: `invitado-${i}`, name: `Persona ${i}` },
        'joined',
        1_000,
      );
    }
    // Cada iteración usa un evento distinto, así que el tope se prueba en el reinicio de abajo.
    expect(enviados).toHaveLength(55);

    resetGuestNotifyLimits();
    enviados.length = 0;
    for (let i = 0; i < 55; i += 1) {
      await notifyOrganizer(
        contactoVerificado,
        adapter,
        { id: 'mismo-evento', title: 'Tope' },
        { id: `invitado-${i}`, name: `Persona ${i}` },
        'joined',
        1_000,
      );
    }
    expect(enviados).toHaveLength(50);
  });
});
