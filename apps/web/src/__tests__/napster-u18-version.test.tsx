/**
 * NAP-U18 — versión visible y evento de diagnóstico.
 * Depende de `version.ts`, `SiteLogo`, `Header` y `avatar-diagnostics`.
 */
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { SiteLogo } from '../components/brand/SiteLogo';
import { Header } from '../components/common/Header';
import { createAvatarDiagnostics } from '../components/avatar/avatar-diagnostics';
import { APP_VERSION, APP_VERSION_LABEL, formatVersionLabel } from '../version';

afterEach(() => cleanup());

describe('versión visible (NAP-U18)', () => {
  it('formatea mes y día en America/Guayaquil', () => {
    expect(APP_VERSION).toBe('1.12');
    expect(formatVersionLabel(new Date('2026-11-30T12:00:00.000Z'))).toBe('v1.12n30');
    expect(formatVersionLabel(new Date('2026-12-15T12:00:00.000Z'))).toBe('v1.12d15');
    // 02:00 UTC del 1 de diciembre todavía es 30 de noviembre en Ecuador.
    expect(formatVersionLabel(new Date('2026-12-01T02:00:00.000Z'))).toBe('v1.12n30');
    // Una fecha inválida cae a la fecha fija de pruebas.
    expect(formatVersionLabel(new Date('invalida'))).toBe('v1.12n30');
  });

  it('muestra la versión debajo de Somos Panas en el encabezado', () => {
    render(<SiteLogo />);
    expect(screen.getByTestId('app-version')).toHaveTextContent(/^v1\.11n30$/);
    cleanup();

    render(
      <I18nProvider>
        <Header onNavigateHome={() => undefined} onNavigateCreate={() => undefined} />
      </I18nProvider>,
    );
    expect(screen.getByTestId('app-version')).toHaveTextContent(/^v1\.11n30$/);
  });

  it('registra version:v1.12n30 como primer estado del diagnóstico y del reporte', () => {
    expect(APP_VERSION_LABEL).toBe('v1.12n30');
    const diagnostics = createAvatarDiagnostics({ lang: 'es', page: '/' });
    expect(diagnostics.snapshotEvents()[0]).toMatchObject({
      type: 'status',
      name: 'version:v1.12n30',
    });
    expect(diagnostics.buildReport([]).events[0]).toMatchObject({
      type: 'status',
      name: 'version:v1.12n30',
    });
  });
});
