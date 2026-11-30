/**
 * NAP-S15: el JavaScript que llega al navegador no lleva la clave de Napster.
 * Revisa `apps/web/dist` si existe y, además, el código fuente de `apps/web/src`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const RAIZ = join(import.meta.dirname, '..', '..');
const DIST = join(RAIZ, 'apps', 'web', 'dist');
const SRC = join(RAIZ, 'apps', 'web', 'src');
const SECRETOS = [/X-Api-Key/i, /NAPSTER_API_KEY/, /\b(?:sk|pk)-[A-Za-z0-9_-]{8,}/];

function archivos(dir: string, extensiones: readonly string[]): string[] {
  if (!existsSync(dir)) return [];
  const salida: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) salida.push(...archivos(full, extensiones));
    else if (extensiones.some((ext) => entry.name.endsWith(ext))) salida.push(full);
  }
  return salida;
}

describe('secretos fuera del navegador (NAP-S15)', () => {
  it('ningún JS de dist ni fuente de la web contiene la clave ni formas sk-/pk-', () => {
    const revisados = [
      ...archivos(DIST, ['.js']),
      ...archivos(SRC, ['.ts', '.tsx']),
    ];
    expect(revisados.length).toBeGreaterThan(0);
    const infracciones: string[] = [];
    for (const file of revisados) {
      const text = readFileSync(file, 'utf8');
      for (const patron of SECRETOS) {
        if (patron.test(text)) infracciones.push(`${file}: ${patron}`);
      }
    }
    expect(infracciones).toEqual([]);
  });
});
