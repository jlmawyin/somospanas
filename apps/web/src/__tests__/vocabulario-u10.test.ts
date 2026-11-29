/**
 * NAP-U10 pieza 4 — vocabulario: falla si «panas» o «pana» aparece en
 * apps/web/src/i18n/** o contenido/portada.json fuera de lo permitido: la
 * marca «Somos Panas», el dominio «somospanas», el lema en español, la nota
 * que explica la palabra y los comentarios de código.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const I18N = join(RAIZ, 'apps', 'web', 'src', 'i18n');
const PORTADA = join(RAIZ, 'contenido', 'portada.json');

const LEMA_CORTO = 'Organiza como panas';
const NOTA_ES = 'Pana = amigo, como decimos en Ecuador.';
const NOTA_EN = 'pana = friend in Ecuador';

function archivosTs(dir: string): string[] {
  const salida: string[] = [];
  for (const entrada of readdirSync(dir)) {
    const ruta = join(dir, entrada);
    if (statSync(ruta).isDirectory()) salida.push(...archivosTs(ruta));
    else if (entrada.endsWith('.ts')) salida.push(ruta);
  }
  return salida.sort();
}

/** Quita comentarios de código sin romper las URL https:// de los textos. */
function sinComentarios(fuente: string): string {
  const protegido = '__DOS_PUNTOS_BARRA_BARRA__';
  const blindado = fuente.replace(/:\/\//g, `:${protegido}`);
  const sinBloque = blindado.replace(/\/\*[\s\S]*?\*\//g, '');
  const sinLinea = sinBloque.replace(/\/\/.*$/gm, '');
  return sinLinea.replace(new RegExp(protegido, 'g'), '//');
}

/** Quita los casos permitidos: marca, dominio, lema y nota que explica. */
function sinPermitidos(texto: string): string {
  return texto
    .split(NOTA_ES)
    .join('')
    .split(NOTA_EN)
    .join('')
    .replace(/somos panas/gi, '')
    .split(LEMA_CORTO)
    .join('')
    .replace(/somospanas/gi, '');
}

function valoresJson(entrada: unknown, salida: string[]): void {
  if (typeof entrada === 'string') salida.push(entrada);
  else if (Array.isArray(entrada)) {
    for (const valor of entrada) valoresJson(valor, salida);
  } else if (entrada && typeof entrada === 'object') {
    for (const valor of Object.values(entrada as Record<string, unknown>)) valoresJson(valor, salida);
  }
}

describe('vocabulario sin panas genérico (NAP-U10)', () => {
  it('apps/web/src/i18n/** no trae «pana(s)» fuera de lo permitido', () => {
    const fallos: string[] = [];
    for (const archivo of archivosTs(I18N)) {
      const limpio = sinPermitidos(sinComentarios(readFileSync(archivo, 'utf8')));
      limpio.split('\n').forEach((linea, indice) => {
        if (/pana/i.test(linea)) {
          const relativo = archivo.slice(RAIZ.length + 1);
          fallos.push(`${relativo}:${indice + 1}: ${linea.trim().slice(0, 140)}`);
        }
      });
    }
    expect(fallos.join('\n')).toBe('');
  });

  it('contenido/portada.json no trae «pana(s)» fuera de lo permitido', () => {
    const textos: string[] = [];
    valoresJson(JSON.parse(readFileSync(PORTADA, 'utf8')) as unknown, textos);
    const malos = textos.filter((valor) => /pana/i.test(sinPermitidos(valor)));
    expect(malos).toEqual([]);
  });
});
