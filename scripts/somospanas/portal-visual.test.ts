/**
 * Prueba visual de la portada NAP-U2: 390×844 y 1440×960 en día y noche, con
 * contraste AA medido en navegador. Sirve la web compilada desde el API con
 * Postgres real (DATABASE_URL) y Chromium propio de Playwright.
 * Depende de: @playwright/test, express (API), pg, vitest.
 */
import { execFileSync, execSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';
import pg from 'pg';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';

const RAIZ = join(import.meta.dirname, '..', '..');
const PUERTO = Number(process.env.PORTAL_VISUAL_PORT ?? 3099);
const ORIGEN = `http://somospanas.com:${PUERTO}`;
const ARTIFACTS = '/opt/cursor/artifacts';
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  throw new Error('portal-visual.test requiere DATABASE_URL (Postgres 16 como CI)');
}

const VIEWPORTS = [
  { etiqueta: 'movil-390x844', width: 390, height: 844 },
  { etiqueta: 'escritorio-1440x960', width: 1440, height: 960 },
] as const;

// NAP-U16: la guía siempre visible, con la tableta intermedia.
const GUIA_VIEWPORTS = [
  { etiqueta: 'movil-390x844', width: 390, height: 844 },
  { etiqueta: 'tableta-768x1024', width: 768, height: 1024 },
  { etiqueta: 'escritorio-1440x960', width: 1440, height: 960 },
] as const;

const TEMAS = [
  { tema: 'dia', fondo: 'rgb(250, 247, 241)', tinta: 'rgb(18, 38, 58)' },
  { tema: 'noche', fondo: 'rgb(10, 25, 48)', tinta: 'rgb(248, 244, 235)' },
] as const;

/** Ejecuta npm con el mismo mecanismo multiplataforma en Windows y Linux. */
function runNpm(args: string[]): void {
  const npmCli = process.env.npm_execpath;
  if (npmCli && existsSync(npmCli)) {
    execFileSync(process.execPath, [npmCli, ...args], { cwd: RAIZ, stdio: 'inherit' });
    return;
  }
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, { cwd: RAIZ, stdio: 'inherit' });
}

/** Garantiza packages/shared compilado y, si falta, apps/web/dist antes de servir. */
function ensureBuild(): void {
  // NAP-U2-D2: el API importa @fiestapay/shared desde dist; se recompila siempre para no usar uno viejo.
  runNpm(['run', 'build', '-w', '@fiestapay/shared']);
  // NAP-U16: el dist de la web podía quedar de un commit anterior (solo se
  // compilaba si faltaba index.html) y la prueba medía una portada vieja sin
  // guía acoplada ni orden móvil. Se recompila siempre, como shared.
  runNpm(['run', 'build', '-w', '@fiestapay/web']);
  const dist = join(RAIZ, 'apps', 'web', 'dist', 'index.html');
  if (!existsSync(dist)) throw new Error('apps/web/dist/index.html no existe tras el build');
}

/**
 * NAP-U2: deja un evento público listado para la sección de eventos, con el
 * esquema actual (tenants + tenant_settings + events). Idempotente.
 */
async function preparePortalPublicEvent(): Promise<void> {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    await client.query(`DELETE FROM events WHERE slug = 'asado-jardin'`);
    await client.query(`DELETE FROM tenants WHERE slug = 'vecinos-norte'`);
    const tenantId = randomUUID();
    await client.query(
      `INSERT INTO tenants (id, slug, kind, discoverable, payment_provider)
       VALUES ($1, 'vecinos-norte', 'group', false, 'none')`,
      [tenantId],
    );
    await client.query(
      `INSERT INTO tenant_settings (
         tenant_id, display_name, tagline, about,
         color_cloudwhite, color_ink, color_ink_muted, color_blue, color_teal, color_yellow, color_coral,
         modulo_reuniones, modulo_eventos, modulo_recaudacion, modulo_asistente
       ) VALUES ($1,'Vecinos del Norte','','',
         '#F7FAFC','#12263A','#4A5D73','#125FE6','#0B8075','#FFC85A','#E85D4A',
         true,true,true,true)`,
      [tenantId],
    );
    const sessionId = randomUUID();
    await client.query(`INSERT INTO sessions (id, token_hash) VALUES ($1, $2)`, [sessionId, randomBytes(32)]);
    await client.query(
      `INSERT INTO events (
         id, slug, tenant_id, organizer_session_id, generation, title, template, meal, description,
         starts_at, ends_at, location, includes, agenda, price_cents, capacity, goal_cents, minimum_cents,
         visibility, admin_key_hash, access_code_hash
       ) VALUES (
         $1,'asado-jardin',$2,$3,0,'Asado en el jardín','casa','cena','Trae tu silla',
         now() + interval '2 days', now() + interval '3 days','Quito','[]','[]',2500,8,10000,5000,
         'public',$4,null
       )`,
      [randomUUID(), tenantId, sessionId, randomBytes(32)],
    );
  } finally {
    await client.end();
  }
}

/**
 * NAP-U2: petición al API con Host de raíz (fetch no deja fijar Host y el
 * DNS de somospanas.com no existe fuera de Chromium).
 */
function fetchRoot(path: string): Promise<{ status: number; contentType: string }> {
  return new Promise((resolve, reject) => {
    const req = httpGet(
      { host: '127.0.0.1', port: PUERTO, path, headers: { host: 'somospanas.com' }, timeout: 5000 },
      (res) => {
        res.resume();
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, contentType: String(res.headers['content-type'] ?? '') }),
        );
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

/** Arranca el API sirviendo la web compilada y espera a que responda. */
async function startApiServer(): Promise<ChildProcess> {
  const child = spawn('node', ['--import', 'tsx', 'apps/api/src/index.ts'], {
    cwd: RAIZ,
    env: {
      ...process.env,
      PORT: String(PUERTO),
      SERVE_WEB: '1',
      WEB_DIST_DIR: join(RAIZ, 'apps', 'web', 'dist'),
      // NAP-U19-D1: todas las páginas salen de 127.0.0.1 y el límite global
      // (300/min por IP) devolvía 429 en JS y CSS, dejando la SPA en blanco.
      // Sube el tope solo para esta prueba; el limitador sigue activo.
      RATE_LIMIT_MAX: '100000',
    },
    stdio: 'pipe',
  });
  // NAP-U2-D2: conserva solo stderr para diagnosticar el arranque sin volcar todo el log.
  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer | string) => {
    stderr += chunk.toString();
    if (stderr.length > 40_000) stderr = stderr.slice(-40_000);
  });
  for (let i = 0; i < 150; i += 1) {
    try {
      const res = await fetchRoot('/api/portal/events');
      if (res.status === 200) return child;
    } catch {
      // El servidor aún arranca; se reintenta.
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill();
  const cola = stderr
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-20)
    .join('\n')
    .replace(/postgres(?:ql)?:\/\/\S+/gi, '[db]')
    .replace(/((?:api[_-]?key|authorization|password|secret)\s*[=:]\s*)\S+/gi, '$1[redacted]');
  throw new Error(
    `el API no respondió a tiempo${cola ? `\nÚltimas líneas de stderr:\n${cola}` : '\n(stderr vacío)'}`,
  );
}

/** Contrastes AA medidos sobre estilos computados reales de la portada. */
async function medirContrastes(page: Page): Promise<Record<string, number>> {
  return page.evaluate(() => {
    const luminancia = (rgb: string): number => {
      const m = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/) ?? ['0', '0', '0', '0'];
      const canal = (i: number): number => {
        const v = Number(m[i]) / 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * canal(1) + 0.7152 * canal(2) + 0.0722 * canal(3);
    };
    const razon = (fg: string, bg: string): number => {
      const [a, b] = [luminancia(fg), luminancia(bg)].sort((x, y) => y - x);
      return (a + 0.05) / (b + 0.05);
    };
    const css = (sel: string, prop: 'color' | 'backgroundColor'): string => {
      const el = document.querySelector(sel);
      if (!el) throw new Error(`falta ${sel}`);
      return getComputedStyle(el)[prop];
    };
    const fondoPortada = css('[data-testid="portal-landing"]', 'backgroundColor');
    const pasoActivo = document.querySelector('.portal-step-active');
    const textoPaso = document.querySelector('.portal-step-active .portal-step-text');
    const fondoPaso = pasoActivo ? getComputedStyle(pasoActivo).backgroundColor : fondoPortada;
    return {
      tinta: razon(css('[data-testid="portal-landing"]', 'color'), fondoPortada),
      subtitulo: razon(css('.portal-hero-text', 'color'), fondoPortada),
      botonDorado: razon(
        css('[data-testid="portal-hero-create"]', 'color'),
        css('[data-testid="portal-hero-create"]', 'backgroundColor'),
      ),
      pasoActivo: razon(
        textoPaso ? getComputedStyle(textoPaso).color : css('[data-testid="portal-landing"]', 'color'),
        fondoPaso,
      ),
      pie: razon(css('.portal-footer-link', 'color'), fondoPortada),
    };
  });
}

/** NAP-U17: contraste de la creación en línea sobre estilos computados reales. */
async function medirContrastesCreacion(page: Page): Promise<
  Record<string, { razon: number; grande: boolean; selector: string }>
> {
  return page.evaluate(() => {
    const rgba = (css: string): { r: number; g: number; b: number; a: number } => {
      const m = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      return {
        r: Number(m?.[1] ?? 0),
        g: Number(m?.[2] ?? 0),
        b: Number(m?.[3] ?? 0),
        a: m?.[4] === undefined ? 1 : Number(m[4]),
      };
    };
    const luminancia = (c: { r: number; g: number; b: number }): number => {
      const canal = (v: number): number => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * canal(c.r) + 0.7152 * canal(c.g) + 0.0722 * canal(c.b);
    };
    const razon = (fg: string, bg: string): number => {
      const [a, b] = [luminancia(rgba(fg)), luminancia(rgba(bg))].sort((x, y) => y - x);
      return (a + 0.05) / (b + 0.05);
    };
    // Fondo efectivo: el propio o el primer ancestro con fondo no transparente.
    const fondoEfectivo = (el: Element): string => {
      let actual: Element | null = el;
      while (actual) {
        const bg = getComputedStyle(actual).backgroundColor;
        if (rgba(bg).a > 0) return bg;
        actual = actual.parentElement;
      }
      return 'rgb(255, 255, 255)';
    };
    const par = (
      selector: string,
      texto?: string,
    ): { razon: number; grande: boolean; selector: string } => {
      const el = document.querySelector(selector);
      if (!el) throw new Error(`falta ${selector}`);
      const nodo = texto ? (el.querySelector(texto) ?? el) : el;
      const cs = getComputedStyle(nodo);
      const px = Number.parseFloat(cs.fontSize);
      const peso = cs.fontWeight === 'bold' ? 700 : Number.parseInt(cs.fontWeight, 10);
      const grande = px >= 24 || (px >= 18.66 && peso >= 700);
      return { razon: razon(cs.color, fondoEfectivo(nodo)), grande, selector };
    };
    return {
      titulo: par('[data-testid="interview-panel"] .interview-head h1'),
      pasoActivo: par('[data-testid="interview-step-1"]', '.interview-step-text'),
      opcionElegida: par('[data-testid="interview-template-comida"]'),
      etiqueta: par('[data-testid="interview-panel"] label[for="interview-title"]'),
      campo: par('#interview-title'),
    };
  });
}

/** NAP-U19: contraste de un texto contra su fondo efectivo (primer ancestro opaco). */
async function medirContrasteU19(page: Page, selector: string): Promise<number> {
  return page.evaluate((sel: string) => {
    const rgba = (css: string): { r: number; g: number; b: number; a: number } => {
      const m = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      return {
        r: Number(m?.[1] ?? 0),
        g: Number(m?.[2] ?? 0),
        b: Number(m?.[3] ?? 0),
        a: m?.[4] === undefined ? 1 : Number(m[4]),
      };
    };
    const luminancia = (c: { r: number; g: number; b: number }): number => {
      const canal = (v: number): number => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * canal(c.r) + 0.7152 * canal(c.g) + 0.0722 * canal(c.b);
    };
    const el = document.querySelector(sel);
    if (!el) throw new Error(`falta ${sel}`);
    let fondo = 'rgb(255, 255, 255)';
    let actual: Element | null = el;
    while (actual) {
      const bg = getComputedStyle(actual).backgroundColor;
      if (rgba(bg).a > 0) {
        fondo = bg;
        break;
      }
      actual = actual.parentElement;
    }
    const [a, b] = [luminancia(rgba(getComputedStyle(el).color)), luminancia(rgba(fondo))].sort(
      (x, y) => y - x,
    );
    return (a + 0.05) / (b + 0.05);
  }, selector);
}

describe('portada raíz — primera pantalla NAP-U2', () => {
  let api: ChildProcess | null = null;
  let browser: Browser | null = null;
  const meta: Record<string, { viewport: string; tema: string; contrastes: Record<string, number> }> = {};

  beforeAll(async () => {
    ensureBuild();
    execSync('npx playwright install chromium', { cwd: RAIZ, stdio: 'inherit', shell: true });
    api = await startApiServer();
    // El API migra al arrancar; los datos de prueba van después.
    await preparePortalPublicEvent();
    // NAP-U2: somospanas.com resuelve a local por bandera de Chromium.
    browser = await chromium.launch({
      args: ['--host-resolver-rules=MAP somospanas.com 127.0.0.1'],
    });
  }, 180_000);

  afterAll(async () => {
    await browser?.close().catch(() => undefined);
    api?.kill();
    api = null;
    // NAP-U2: el API migró public al arrancar; se devuelve prístino para que
    // las pruebas del API (que exigen public limpio) pasen después.
    try {
      const client = new pg.Client({ connectionString: DATABASE_URL });
      await client.connect();
      try {
        await client.query('DROP SCHEMA public CASCADE');
        await client.query('CREATE SCHEMA public');
      } finally {
        await client.end();
      }
    } catch {
      // Si la base ya estaba limpia no hay nada que devolver.
    }
    try {
      mkdirSync(ARTIFACTS, { recursive: true });
      writeFileSync(join(ARTIFACTS, 'u2-portada-meta.json'), JSON.stringify(meta, null, 2));
    } catch {
      // En local sin /opt el meta solo vive en el reporte.
    }
  });

  it('el API expone el listado sin credenciales y con cabeceras JSON', async () => {
    const probe = await fetchRoot('/api/portal/events');
    expect(probe.status).toBe(200);
    expect(probe.contentType).toMatch(/application\/json/);
  });

  // NAP-U15: tras pulsar «Conoce», con la sesión simulada (503 avatar_disabled
  // servido por la ruta, sin llamadas reales a Napster), la ventana queda
  // quieta 5 s tras asentarse: solo se permite el desplazamiento inicial.
  it('tras «Conoce» con SDK simulado, scrollY queda estable 5 s', async () => {
    expect(browser).toBeTruthy();
    for (const viewport of VIEWPORTS) {
      const page = await browser!.newPage({ viewport: { width: viewport.width, height: viewport.height } });
      try {
        // Sin stub de /api/capabilities: la portada lo ignora y route.fetch
        // desde Node no resuelve el host de pruebas (cuelga y envenena).
        await page.route('**/*', (route) => {
          const url = new URL(route.request().url());
          // Sesión simulada: el navegador nunca llega al API ni a Napster.
          if (url.pathname === '/api/avatar-session') {
            void route.fulfill({
              status: 503,
              contentType: 'application/json',
              body: JSON.stringify({ error: 'avatar_disabled' }),
            });
            return;
          }
          if (url.hostname === 'somospanas.com') void route.continue();
          else void route.abort();
        });
        await page.addInitScript(() => {
          try {
            window.localStorage.setItem('fp_tema', 'dia');
            window.localStorage.setItem('fp_locale', 'es');
            // NAP-U19: «Conoce» exige consentimiento guardado.
            window.localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
          } catch {
            // Sin almacenamiento la página usa sistema y español.
          }
        });
        await page.goto(ORIGEN, { waitUntil: 'domcontentloaded' });
        await page.getByTestId('portal-landing').waitFor({ state: 'visible' });
        await page.getByTestId('portal-avatar-greeting').waitFor({ state: 'visible' });
        await page.getByTestId('portal-hero-meet').click();
        // Con 503 la tarjeta pasa enseguida al respaldo; «Conectando» es
        // transitorio y no se espera. El estado estable es el guion fijo.
        await page.getByTestId('napster-avatar-tutorial').waitFor({ state: 'visible', timeout: 20_000 });
        await page.waitForTimeout(500);
        let min = await page.evaluate(() => window.scrollY);
        let max = min;
        for (let i = 0; i < 20; i += 1) {
          await page.waitForTimeout(250);
          const y = await page.evaluate(() => window.scrollY);
          if (y < min) min = y;
          if (y > max) max = y;
        }
        expect(max - min, `${viewport.etiqueta}: scrollY ${min}→${max}`).toBeLessThanOrEqual(4);
      } finally {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await page.close();
      }
    }
  });

  for (const viewport of VIEWPORTS) {
    for (const { tema, fondo, tinta } of TEMAS) {
      it(`primera pantalla ${viewport.etiqueta} en ${tema}: dorado único, sin menús, AA`, async () => {
        expect(browser).toBeTruthy();
        const page = await browser!.newPage({ viewport: { width: viewport.width, height: viewport.height } });
        try {
          // NAP-U2: sin red real; solo la portada bajo prueba responde.
          await page.route('**/*', (route) => {
            const url = new URL(route.request().url());
            if (url.hostname === 'somospanas.com') void route.continue();
            else void route.abort();
          });
          await page.addInitScript((temaFijado: string) => {
            try {
              window.localStorage.setItem('fp_tema', temaFijado);
              window.localStorage.setItem('fp_locale', 'es');
            } catch {
              // Sin almacenamiento la página usa sistema y español.
            }
          }, tema);
          // NAP-U2: carga más esperas explícitas (networkidle no se lleva con
          // el aborto de red externa).
          await page.goto(ORIGEN, { waitUntil: 'domcontentloaded' });
          const portada = page.getByTestId('portal-landing');
          await portada.waitFor({ state: 'visible' });
          await page.getByTestId('portal-avatar-greeting').waitFor({ state: 'visible' });
          await page.getByTestId('portal-listed-event-asado-jardin').waitFor({ state: 'visible' });

          // Tema aplicado desde la primera pintura.
          const estilos = await portada.evaluate((el) => {
            const s = getComputedStyle(el);
            return { backgroundColor: s.backgroundColor, color: s.color };
          });
          expect(estilos.backgroundColor).toBe(fondo);
          expect(estilos.color).toBe(tinta);
          expect(await page.evaluate(() => document.documentElement.getAttribute('data-tema'))).toBe(tema);

          // Un solo botón dorado, táctil, y la avatar con saludo.
          expect(await page.locator('.portal-btn-gold').count()).toBe(1);
          const dorado = page.getByTestId('portal-hero-create');
          await dorado.waitFor({ state: 'visible' });
          const cajaDorado = await dorado.boundingBox();
          expect(cajaDorado?.height ?? 0).toBeGreaterThanOrEqual(48);
          const temaBtn = page.getByTestId('theme-toggle');
          await temaBtn.waitFor({ state: 'visible' });
          const cajaTema = await temaBtn.boundingBox();
          expect(cajaTema?.width ?? 0).toBeGreaterThanOrEqual(44);
          expect(cajaTema?.height ?? 0).toBeGreaterThanOrEqual(44);
          await page.getByTestId('portal-avatar-greeting').waitFor({ state: 'visible' });

          // Sin menús ni tarjetas de tipo en la primera pantalla.
          expect(await page.locator('nav').count()).toBe(0);
          expect(await page.locator('[data-testid^="portal-bar-link-"]').count()).toBe(0);
          expect(await page.locator('[data-testid^="reference-invite-"]').count()).toBe(0);

          // Muestra con QR real y eventos con destino.
          const qr = page.getByTestId('portal-sample-qr').locator('svg');
          await qr.waitFor({ state: 'attached' });
          expect(await qr.locator('path,rect').count()).toBeGreaterThan(0);
          const evento = page.getByTestId('portal-listed-event-asado-jardin');
          await evento.waitFor({ state: 'visible' });
          expect(await evento.getByRole('link').getAttribute('href')).toContain('vecinos-norte.somospanas.com');

          // Sin desborde horizontal en el viewport pedido.
          const desborde = await page.evaluate(
            ([ancho]) => document.documentElement.scrollWidth <= ancho + 1,
            [viewport.width] as const,
          );
          expect(desborde).toBe(true);

          // Contraste AA en pares reales de la portada.
          const contrastes = await medirContrastes(page);
          for (const [par, razon] of Object.entries(contrastes)) {
            expect(razon, `${par}: ${razon.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
          }
          meta[`${viewport.etiqueta}-${tema}`] = {
            viewport: viewport.etiqueta,
            tema,
            contrastes,
          };

          try {
            mkdirSync(ARTIFACTS, { recursive: true });
            await page.screenshot({ path: join(ARTIFACTS, `u2-portada-${viewport.etiqueta}-${tema}.png`) });
          } catch {
            // En local sin /opt la captura solo vive en el reporte.
          }
        } finally {
          await page.unrouteAll({ behavior: 'ignoreErrors' });
          await page.close();
        }
      });
    }
  }

  // NAP-U16: con la creación abierta y la sesión simulada (la petición queda
  // pendiente: la guía sigue activa sin llegar al API ni a Napster), la guía
  // se ve arriba del pliegue y acoplada tras bajar, día y noche.
  for (const viewport of GUIA_VIEWPORTS) {
    for (const { tema } of TEMAS) {
      it(`guía siempre visible ${viewport.etiqueta} en ${tema}: arriba y acoplada`, async () => {
        expect(browser).toBeTruthy();
        const page = await browser!.newPage({ viewport: { width: viewport.width, height: viewport.height } });
        try {
          // Sin stub de /api/capabilities: la portada lo ignora y route.fetch
          // desde Node no resuelve el host de pruebas (cuelga y envenena).
          await page.route('**/*', (route) => {
            const url = new URL(route.request().url());
            // Sesión simulada: sin respuesta no hay llamada real a Napster.
            if (url.pathname === '/api/avatar-session') return;
            if (url.hostname === 'somospanas.com') void route.continue();
            else void route.abort();
          });
          await page.addInitScript((temaFijado: string) => {
            try {
              window.localStorage.setItem('fp_tema', temaFijado);
              window.localStorage.setItem('fp_locale', 'es');
              // NAP-U19: el dorado exige consentimiento guardado.
              window.localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
            } catch {
              // Sin almacenamiento la página usa sistema y español.
            }
          }, tema);
          await page.goto(ORIGEN, { waitUntil: 'domcontentloaded' });
          await page.getByTestId('portal-landing').waitFor({ state: 'visible' });
          await page.getByTestId('portal-avatar-greeting').waitFor({ state: 'visible' });
          await page.getByTestId('portal-hero-create').click();
          // Sesión pendiente: el estado estable es «Conectando» (video) o el
          // chat (texto) según el SDK; ambos valen como guía a la vista.
          await page.waitForFunction(
            () =>
              !!document.querySelector(
                '[data-testid="napster-avatar-live"],[data-testid="napster-avatar-text"]',
              ),
            undefined,
            { timeout: 15_000 },
          );
          const tarjeta = page.locator('[data-testid="napster-avatar-live"],[data-testid="napster-avatar-text"]');
          await tarjeta.waitFor({ state: 'visible' });
          await page.getByTestId('interview-panel').waitFor({ state: 'visible' });

          // Arriba del pliegue con la creación abierta.
          await page.evaluate(() => window.scrollTo(0, 0));
          const cajaArriba = await tarjeta.boundingBox();
          expect(cajaArriba).not.toBeNull();
          expect(cajaArriba!.y).toBeGreaterThanOrEqual(0);
          expect(cajaArriba!.y).toBeLessThan(viewport.height);
          if (viewport.width < 768) {
            const cajaPanel = await page.getByTestId('interview-panel').boundingBox();
            expect(cajaPanel).not.toBeNull();
            expect(cajaArriba!.y).toBeLessThan(cajaPanel!.y);
          }
          try {
            mkdirSync(ARTIFACTS, { recursive: true });
            await page.screenshot({ path: join(ARTIFACTS, `u16-guia-${viewport.etiqueta}-${tema}-arriba.png`) });
          } catch {
            // En local sin /opt la captura solo vive en el reporte.
          }

          // Tras bajar, la guía sigue a la vista: mini acoplada o tarjeta
          // sticky. Su caja interseca la ventana con 80 px de alto visible.
          await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
          await page.waitForFunction(
            () => {
              const card = document.querySelector(
                '[data-testid="napster-avatar-live"],[data-testid="napster-avatar-text"]',
              );
              if (!(card instanceof HTMLElement)) return false;
              const rect = card.getBoundingClientRect();
              const vh = window.innerHeight || 0;
              return Math.min(rect.bottom, vh) - Math.max(rect.top, 0) >= 80;
            },
            undefined,
            { timeout: 10_000 },
          );
          const cajaGuia = await tarjeta.boundingBox();
          expect(cajaGuia).not.toBeNull();
          const altoVisible =
            Math.min(cajaGuia!.y + cajaGuia!.height, viewport.height) - Math.max(cajaGuia!.y, 0);
          expect(altoVisible).toBeGreaterThanOrEqual(80);
          if (viewport.width < 768) {
            // NAP-U22: en celular la sesión es el centro: escena grande fija
            // arriba (no la mini de U16), con el video de al menos 220 px.
            const escena = page.locator('.napster-card.napster-spotlight-fixed');
            await escena.waitFor({ state: 'visible' });
            const cajaEscena = await escena.boundingBox();
            expect(cajaEscena).not.toBeNull();
            expect(cajaEscena!.y).toBeLessThanOrEqual(2);
            expect(cajaEscena!.width).toBeGreaterThan(viewport.width - 4);
            if ((await page.getByTestId('napster-avatar-live').count()) > 0) {
              const cajaVideo = await page.getByTestId('napster-avatar-video').boundingBox();
              expect(cajaVideo).not.toBeNull();
              expect(cajaVideo!.height).toBeGreaterThanOrEqual(220);
            }
          }
          try {
            await page.screenshot({ path: join(ARTIFACTS, `u16-guia-${viewport.etiqueta}-${tema}-abajo.png`) });
          } catch {
            // En local sin /opt la captura solo vive en el reporte.
          }

          // Al volver arriba se desacopla (NAP-U22: en móvil < 900 px la
          // escena fija vuelve al flujo; en escritorio se quita la mini).
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.waitForFunction(
            (ancho: number) =>
              !document.querySelector(
                ancho < 900 ? '.napster-card.napster-spotlight-fixed' : '.napster-card.napster-docked',
              ),
            viewport.width,
            { timeout: 5000 },
          );
        } finally {
          await page.unrouteAll({ behavior: 'ignoreErrors' });
          await page.close();
        }
      });
    }
  }

  // NAP-U17: con la creación abierta y la sesión simulada (503 avatar_disabled
  // servido por la ruta, sin llamadas reales a Napster), el título del panel,
  // el paso activo, la opción elegida, una etiqueta y el texto de un campo
  // cumplen AA en día y noche (4,5:1; 3:1 en texto grande).
  for (const viewport of VIEWPORTS) {
    for (const { tema } of TEMAS) {
      it(`contraste creación U17 ${viewport.etiqueta} en ${tema}: título, paso, opción, etiqueta y campo AA`, async () => {
        expect(browser).toBeTruthy();
        const page = await browser!.newPage({ viewport: { width: viewport.width, height: viewport.height } });
        try {
          await page.route('**/*', (route) => {
            const url = new URL(route.request().url());
            // Sesión simulada: el navegador nunca llega al API ni a Napster.
            if (url.pathname === '/api/avatar-session') {
              void route.fulfill({
                status: 503,
                contentType: 'application/json',
                body: JSON.stringify({ error: 'avatar_disabled' }),
              });
              return;
            }
            if (url.hostname === 'somospanas.com') void route.continue();
            else void route.abort();
          });
          await page.addInitScript((temaFijado: string) => {
            try {
              window.localStorage.setItem('fp_tema', temaFijado);
              window.localStorage.setItem('fp_locale', 'es');
            } catch {
              // Sin almacenamiento la página usa sistema y español.
            }
          }, tema);
          await page.goto(ORIGEN, { waitUntil: 'domcontentloaded' });
          await page.getByTestId('portal-landing').waitFor({ state: 'visible' });
          await page.getByTestId('portal-avatar-greeting').waitFor({ state: 'visible' });
          await page.getByTestId('portal-hero-create').click();
          await page.getByTestId('interview-panel').waitFor({ state: 'visible' });

          const contrastes = await medirContrastesCreacion(page);
          for (const [par, { razon, grande }] of Object.entries(contrastes)) {
            const umbral = grande ? 3 : 4.5;
            expect(razon, `${par}: ${razon.toFixed(2)}:1 (umbral ${umbral})`).toBeGreaterThanOrEqual(umbral);
          }

          try {
            mkdirSync(ARTIFACTS, { recursive: true });
            await page.screenshot({ path: join(ARTIFACTS, `u17-creacion-${viewport.etiqueta}-${tema}.png`) });
          } catch {
            // En local sin /opt la captura solo vive en el reporte.
          }
        } finally {
          await page.unrouteAll({ behavior: 'ignoreErrors' });
          await page.close();
        }
      });
    }
  }

  // NAP-U19: aviso de demo, paso de consentimiento y política en día y noche.
  // Sin consentimiento guardado, «Conoce» muestra la casilla sin llamar a la
  // sesión (la ruta 503 es red de seguridad, sin llamadas reales a Napster).
  // El texto del aviso y la etiqueta de la casilla cumplen AA (4,5:1).
  for (const viewport of VIEWPORTS) {
    for (const { tema } of TEMAS) {
      it(`legal U19 ${viewport.etiqueta} en ${tema}: aviso, consentimiento y política AA`, async () => {
        expect(browser).toBeTruthy();
        const page = await browser!.newPage({ viewport: { width: viewport.width, height: viewport.height } });
        // NAP-U19.3: forense de la intermitencia: errores de consola y página.
        const fallosConsola: string[] = [];
        page.on('pageerror', (error) => {
          fallosConsola.push(`pageerror: ${error instanceof Error ? error.message : String(error)}`);
        });
        page.on('console', (mensaje) => {
          if (mensaje.type() === 'error') fallosConsola.push(`console: ${mensaje.text()}`);
        });
        try {
          await page.route('**/*', (route) => {
            const url = new URL(route.request().url());
            if (url.pathname === '/api/avatar-session') {
              void route.fulfill({
                status: 503,
                contentType: 'application/json',
                body: JSON.stringify({ error: 'avatar_disabled' }),
              });
              return;
            }
            if (url.hostname === 'somospanas.com') void route.continue();
            else void route.abort();
          });
          await page.addInitScript((temaFijado: string) => {
            try {
              window.localStorage.setItem('fp_tema', temaFijado);
              window.localStorage.setItem('fp_locale', 'es');
              window.localStorage.removeItem('sp_consent_v1');
              window.sessionStorage.clear();
            } catch {
              // Sin almacenamiento la página usa sistema y español.
            }
          }, tema);
          await page.goto(ORIGEN, { waitUntil: 'domcontentloaded' });
          await page.getByTestId('portal-landing').waitFor({ state: 'visible' });
          await page.getByTestId('portal-avatar-greeting').waitFor({ state: 'visible' });

          // Aviso arriba con enlace a la política y contraste AA.
          const aviso = page.getByTestId('demo-notice');
          await aviso.waitFor({ state: 'visible' });
          expect(await page.getByTestId('demo-notice-link').getAttribute('href')).toBe('/privacidad');
          const contrasteAviso = await medirContrasteU19(page, '[data-testid="demo-notice-text"]');
          expect(contrasteAviso, `aviso: ${contrasteAviso.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
          try {
            mkdirSync(ARTIFACTS, { recursive: true });
            await page.screenshot({ path: join(ARTIFACTS, `u19-aviso-${viewport.etiqueta}-${tema}.png`) });
          } catch {
            // En local sin /opt la captura solo vive en el reporte.
          }

          // NAP-U19.3: «Conoce» sin consentimiento abre el diálogo modal con
          // la casilla sin marcar: AA y entero en la ventana en ambos tamaños.
          await page.getByTestId('portal-hero-meet').click();
          await page.getByTestId('napster-consent-dialog').waitFor({ state: 'visible' });
          expect(await page.getByTestId('napster-consent-check').isChecked()).toBe(false);
          expect(await page.getByTestId('napster-consent-continue').isDisabled()).toBe(true);
          const contrasteCasilla = await medirContrasteU19(page, '[data-testid="napster-consent-label"]');
          expect(contrasteCasilla, `casilla: ${contrasteCasilla.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
          await page.waitForFunction(
            () => {
              const dentro = (sel: string): boolean => {
                const el = document.querySelector(sel);
                if (!(el instanceof HTMLElement)) return false;
                const caja = el.getBoundingClientRect();
                return (
                  caja.top >= 0 &&
                  caja.left >= 0 &&
                  caja.bottom <= window.innerHeight &&
                  caja.right <= window.innerWidth
                );
              };
              return (
                dentro('[data-testid="napster-consent-dialog"]') &&
                dentro('[data-testid="napster-consent-continue"]') &&
                dentro('[data-testid="napster-consent-cancel"]')
              );
            },
            undefined,
            { timeout: 5000 },
          );
          try {
            await page.screenshot({ path: join(ARTIFACTS, `u19-consentimiento-${viewport.etiqueta}-${tema}.png`) });
          } catch {
            // En local sin /opt la captura solo vive en el reporte.
          }

          // Política con las 10 secciones y el contacto reemplazado.
          // NAP-U19.2: respuesta 200 y load antes de esperar el pintado.
          const respuestaPolitica = await page.goto(`${ORIGEN}/privacidad`, { waitUntil: 'domcontentloaded' });
          expect(respuestaPolitica?.ok()).toBe(true);
          await page.waitForLoadState('load');
          await page.getByTestId('privacy-page').waitFor({ state: 'visible' });
          expect(await page.locator('[data-testid^="privacy-section-"]').count()).toBe(10);
          const textoPolitica = (await page.getByTestId('privacy-page').textContent()) ?? '';
          expect(textoPolitica).toContain('hola@somospanas.com');
          expect(textoPolitica).not.toContain('{contacto}');
          expect(await page.getByTestId('legal-footer-privacy').getAttribute('href')).toBe('/privacidad');
          // NAP-U19.2: título y párrafo de la política en AA, día y noche.
          const contrasteTitulo = await medirContrasteU19(page, '#privacy-title');
          expect(contrasteTitulo, `título política: ${contrasteTitulo.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
          const contrasteParrafo = await medirContrasteU19(page, '[data-testid="privacy-section-datos"] p');
          expect(contrasteParrafo, `párrafo política: ${contrasteParrafo.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
          try {
            await page.screenshot({ path: join(ARTIFACTS, `u19-politica-${viewport.etiqueta}-${tema}.png`) });
          } catch {
            // En local sin /opt la captura solo vive en el reporte.
          }
        } catch (error) {
          // NAP-U19.3: al fallar, captura + url + estado para el director.
          let extra: string;
          try {
            const conteo = await page.locator('[data-testid="privacy-page"]').count();
            const cuerpo = ((await page.locator('body').textContent()) ?? '').slice(0, 200);
            extra =
              `url=${page.url()} privacy-page-count=${conteo} ` +
              `body=${JSON.stringify(cuerpo)} consola=[${fallosConsola.slice(-8).join(' ## ')}]`;
          } catch {
            extra = `url=${page.url()} consola=[${fallosConsola.slice(-8).join(' ## ')}]`;
          }
          try {
            mkdirSync(ARTIFACTS, { recursive: true });
            await page.screenshot({ path: join(ARTIFACTS, `u19-fallo-${viewport.etiqueta}-${tema}.png`) });
          } catch {
            // En local sin /opt la captura solo vive en el reporte.
          }
          const enriched = error instanceof Error ? error : new Error(String(error));
          enriched.message = `legal U19 no pintó (${extra}): ${enriched.message}`;
          throw enriched;
        } finally {
          await page.unrouteAll({ behavior: 'ignoreErrors' });
          await page.close();
        }
      });
    }
  }

  // NAP-U22: la avatar al centro en móvil (390×844, día y noche) con sesión
  // simulada (la petición queda pendiente: la guía sigue activa sin llegar al
  // API ni a Napster). Conoce iniciado, creación abierta y formulario
  // desplazado con la avatar arriba y visible; teclado simulado (mini guía).
  for (const { tema } of TEMAS) {
    it(`centro U22 movil-390x844 en ${tema}: escena grande arriba, fija al desplazar y mini con teclado`, async () => {
      expect(browser).toBeTruthy();
      const page = await browser!.newPage({ viewport: { width: 390, height: 844 } });
      try {
        await page.route('**/*', (route) => {
          const url = new URL(route.request().url());
          // Sesión simulada: sin respuesta no hay llamada real a Napster.
          if (url.pathname === '/api/avatar-session') return;
          if (url.hostname === 'somospanas.com') void route.continue();
          else void route.abort();
        });
        await page.addInitScript((temaFijado: string) => {
          try {
            window.localStorage.setItem('fp_tema', temaFijado);
            window.localStorage.setItem('fp_locale', 'es');
            window.localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
          } catch {
            // Sin almacenamiento la página usa sistema y español.
          }
        }, tema);
        // Teclado simulado: viewport visual falso que el test encoge.
        await page.addInitScript(() => {
          const listeners = new Set<() => void>();
          const falso = {
            height: 844,
            width: 390,
            addEventListener: (tipo: string, oyente: () => void): void => {
              if (tipo === 'resize') listeners.add(oyente);
            },
            removeEventListener: (tipo: string, oyente: () => void): void => {
              if (tipo === 'resize') listeners.delete(oyente);
            },
          };
          const ventana = window as unknown as Record<string, unknown>;
          try {
            Object.defineProperty(window, 'visualViewport', { configurable: true, value: falso });
            ventana.__u22teclado = {
              ok: true,
              setHeight: (alto: number): void => {
                falso.height = alto;
                listeners.forEach((oyente) => oyente());
              },
            };
          } catch {
            ventana.__u22teclado = { ok: false };
          }
        });
        await page.goto(ORIGEN, { waitUntil: 'domcontentloaded' });
        await page.getByTestId('portal-landing').waitFor({ state: 'visible' });
        await page.getByTestId('portal-avatar-greeting').waitFor({ state: 'visible' });
        const tecladoOk = await page.evaluate(
          () =>
            (window as unknown as { __u22teclado?: { ok?: boolean } }).__u22teclado?.ok === true,
        );
        expect(tecladoOk).toBe(true);

        // Conoce iniciado: la escena sube arriba una vez y queda grande.
        await page.getByTestId('portal-hero-meet').click();
        const tarjeta = page.locator('[data-testid="napster-avatar-live"],[data-testid="napster-avatar-text"]');
        await tarjeta.waitFor({ state: 'visible' });
        await page.locator('.napster-card.napster-spotlight').waitFor({ state: 'visible' });
        await page.waitForFunction(
          () => {
            const card = document.querySelector(
              '[data-testid="napster-avatar-live"],[data-testid="napster-avatar-text"]',
            );
            return card instanceof HTMLElement && card.getBoundingClientRect().top <= 2;
          },
          undefined,
          { timeout: 8000 },
        );
        if ((await page.getByTestId('napster-avatar-live').count()) > 0) {
          const cajaVideo = await page.getByTestId('napster-avatar-video').boundingBox();
          expect(cajaVideo).not.toBeNull();
          expect(cajaVideo!.height).toBeGreaterThanOrEqual(220);
        }
        // Aviso, etiqueta de IA y terminar: pintados y legibles. La escena
        // sube arriba al iniciar, así que el aviso puede quedar sobre el
        // pliegue: se afirma pintado y en AA, no dentro de la ventana.
        await page.getByTestId('demo-notice').waitFor({ state: 'visible' });
        const contrasteAviso = await medirContrasteU19(page, '[data-testid="demo-notice-text"]');
        expect(contrasteAviso, `aviso: ${contrasteAviso.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
        for (const testid of ['napster-ai-label', 'napster-avatar-end']) {
          const el = tarjeta.getByTestId(testid);
          await el.waitFor({ state: 'visible' });
          expect(await el.boundingBox(), testid).not.toBeNull();
        }
        try {
          mkdirSync(ARTIFACTS, { recursive: true });
          await page.screenshot({ path: join(ARTIFACTS, `u22-conoce-movil-390x844-${tema}.png`) });
        } catch {
          // En local sin /opt la captura solo vive en el reporte.
        }

        // Creación abierta: la avatar sigue arriba y visible.
        await page.getByTestId('portal-hero-create').click();
        await page.getByTestId('interview-panel').waitFor({ state: 'visible' });
        const cajaCreacion = await tarjeta.boundingBox();
        expect(cajaCreacion).not.toBeNull();
        expect(cajaCreacion!.y).toBeGreaterThanOrEqual(0);
        expect(cajaCreacion!.y).toBeLessThan(844);
        try {
          await page.screenshot({ path: join(ARTIFACTS, `u22-creacion-movil-390x844-${tema}.png`) });
        } catch {
          // En local sin /opt la captura solo vive en el reporte.
        }

        // Formulario desplazado: la escena queda fija arriba y grande.
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.locator('.napster-card.napster-spotlight-fixed').waitFor({ state: 'visible' });
        const cajaFija = await tarjeta.boundingBox();
        expect(cajaFija).not.toBeNull();
        expect(cajaFija!.y).toBeLessThanOrEqual(2);
        if ((await page.getByTestId('napster-avatar-live').count()) > 0) {
          const cajaVideo = await page.getByTestId('napster-avatar-video').boundingBox();
          expect(cajaVideo).not.toBeNull();
          expect(cajaVideo!.height).toBeGreaterThanOrEqual(220);
        }
        // Sin video no hay overlay de congelado.
        expect(await page.locator('[data-testid="napster-stall-fallback"]').count()).toBe(0);
        try {
          await page.screenshot({ path: join(ARTIFACTS, `u22-formulario-movil-390x844-${tema}.png`) });
        } catch {
          // En local sin /opt la captura solo vive en el reporte.
        }

        // Teclado simulado: mini guía sin tapar el campo. focus() en vez de
        // clic: la escena fija puede cubrir el punto y el clic caería en ella.
        await page.evaluate(() => {
          const control = (window as unknown as { __u22teclado?: { setHeight?: (n: number) => void } })
            .__u22teclado;
          control?.setHeight?.(300);
        });
        await page.locator('#interview-title').focus();
        await page.locator('.napster-card.napster-docked').waitFor({ state: 'visible' });
        const cajaMini = await tarjeta.boundingBox();
        expect(cajaMini).not.toBeNull();
        expect(cajaMini!.height).toBeGreaterThanOrEqual(110);
        expect(cajaMini!.height).toBeLessThanOrEqual(130);
        const cajaCampo = await page.locator('#interview-title').boundingBox();
        expect(cajaCampo).not.toBeNull();
        expect(cajaCampo!.y).toBeGreaterThanOrEqual(cajaMini!.y + cajaMini!.height - 1);
        expect(cajaCampo!.y + cajaCampo!.height).toBeLessThanOrEqual(844);
        try {
          await page.screenshot({ path: join(ARTIFACTS, `u22-teclado-movil-390x844-${tema}.png`) });
        } catch {
          // En local sin /opt la captura solo vive en el reporte.
        }

        // Al cerrar el teclado vuelve a grande.
        await page.evaluate(() => {
          const control = (window as unknown as { __u22teclado?: { setHeight?: (n: number) => void } })
            .__u22teclado;
          control?.setHeight?.(844);
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        });
        await page.waitForFunction(() => !document.querySelector('.napster-card.napster-docked'), undefined, {
          timeout: 5000,
        });
        await page.locator('.napster-card.napster-spotlight').waitFor({ state: 'visible' });
      } finally {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await page.close();
      }
    });
  }

  // NAP-U22b: con la creación abierta y la sesión simulada (petición
  // pendiente, sin llamadas reales), el borrador de la guía llena el campo,
  // resalta el paso y achica la escena en móvil.
  for (const { tema } of TEMAS) {
    it(`compacta U22b movil-390x844 en ${tema}: escena chica con el campo lleno debajo`, async () => {
      expect(browser).toBeTruthy();
      const page = await browser!.newPage({ viewport: { width: 390, height: 844 } });
      try {
        await page.route('**/*', (route) => {
          const url = new URL(route.request().url());
          // Sesión simulada: sin respuesta no hay llamada real a Napster.
          if (url.pathname === '/api/avatar-session') return;
          if (url.hostname === 'somospanas.com') void route.continue();
          else void route.abort();
        });
        await page.addInitScript((temaFijado: string) => {
          try {
            window.localStorage.setItem('fp_tema', temaFijado);
            window.localStorage.setItem('fp_locale', 'es');
            window.localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
          } catch {
            // Sin almacenamiento la página usa sistema y español.
          }
        }, tema);
        await page.goto(ORIGEN, { waitUntil: 'domcontentloaded' });
        await page.getByTestId('portal-landing').waitFor({ state: 'visible' });
        await page.getByTestId('portal-avatar-greeting').waitFor({ state: 'visible' });
        await page.getByTestId('portal-hero-meet').click();
        const tarjeta = page.locator('[data-testid="napster-avatar-live"],[data-testid="napster-avatar-text"]');
        await tarjeta.waitFor({ state: 'visible' });
        await page.getByTestId('portal-hero-create').click();
        await page.getByTestId('interview-panel').waitFor({ state: 'visible' });
        // Borrador real por evento (GUIDE_DRAFT_EVENT): la entrevista lo
        // aplica y la escena se achica; solo se evita el transporte SDK.
        await page.evaluate(() => {
          document.dispatchEvent(
            new CustomEvent('fiestapay:guide-draft', {
              detail: {
                proposal: {
                  template: 'casa',
                  title: 'Cena en casa',
                  includes: [],
                  suggested: ['title'],
                  source: 'rules',
                },
              },
            }),
          );
        });
        await page.locator('.napster-card.napster-compact').waitFor({ state: 'visible' });
        // Escena chica (~24 % del alto, mínimo 140 px) sin desaparecer. Si el
        // SDK real pinta el chat en vez del video, no hay escena que medir.
        if ((await page.getByTestId('napster-avatar-live').count()) > 0) {
          const cajaVideo = await page.getByTestId('napster-avatar-video').boundingBox();
          expect(cajaVideo).not.toBeNull();
          expect(cajaVideo!.height).toBeGreaterThanOrEqual(140);
          expect(cajaVideo!.height).toBeLessThanOrEqual(260);
        }
        // Campo lleno y sección a la vista con su resaltado.
        await page.waitForFunction(
          () => {
            const input = document.querySelector('#interview-title');
            return input instanceof HTMLInputElement && input.value === 'Cena en casa';
          },
          undefined,
          { timeout: 5000 },
        );
        await page.waitForFunction(
          () => {
            const panel = document.querySelector('[data-testid="interview-step-panel"]');
            return panel instanceof HTMLElement && panel.getBoundingClientRect().bottom <= window.innerHeight;
          },
          undefined,
          { timeout: 5000 },
        );
        const cajaPaso = await page.getByTestId('interview-step-panel').boundingBox();
        expect(cajaPaso).not.toBeNull();
        expect(cajaPaso!.y + cajaPaso!.height).toBeLessThanOrEqual(844);
        try {
          mkdirSync(ARTIFACTS, { recursive: true });
          await page.screenshot({ path: join(ARTIFACTS, `u22-compacta-movil-390x844-${tema}.png`) });
        } catch {
          // En local sin /opt la captura solo vive en el reporte.
        }
      } finally {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await page.close();
      }
    });
  }

  // NAP-U22: en escritorio no cambia nada.
  it('centro U22 escritorio-1440x960 en dia: sin cambios', async () => {
    expect(browser).toBeTruthy();
    const page = await browser!.newPage({ viewport: { width: 1440, height: 960 } });
    try {
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        // Sesión simulada: sin respuesta no hay llamada real a Napster.
        if (url.pathname === '/api/avatar-session') return;
        if (url.hostname === 'somospanas.com') void route.continue();
        else void route.abort();
      });
      await page.addInitScript(() => {
        try {
          window.localStorage.setItem('fp_tema', 'dia');
          window.localStorage.setItem('fp_locale', 'es');
          window.localStorage.setItem('sp_consent_v1', JSON.stringify({ date: '2026-11-30T12:00:00.000Z' }));
        } catch {
          // Sin almacenamiento la página usa sistema y español.
        }
      });
      await page.goto(ORIGEN, { waitUntil: 'domcontentloaded' });
      await page.getByTestId('portal-landing').waitFor({ state: 'visible' });
      await page.getByTestId('portal-avatar-greeting').waitFor({ state: 'visible' });
      await page.getByTestId('portal-hero-meet').click();
      const tarjeta = page.locator('[data-testid="napster-avatar-live"],[data-testid="napster-avatar-text"]');
      await tarjeta.waitFor({ state: 'visible' });
      expect(await page.locator('.napster-card.napster-spotlight').count()).toBe(0);
      try {
        mkdirSync(ARTIFACTS, { recursive: true });
        await page.screenshot({ path: join(ARTIFACTS, 'u22-escritorio-1440x960-dia.png') });
      } catch {
        // En local sin /opt la captura solo vive en el reporte.
      }
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await page.close();
    }
  });
});
