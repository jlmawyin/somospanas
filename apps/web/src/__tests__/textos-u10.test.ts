/**
 * NAP-U10 pieza 3 — textos sin «panas» genérico, variados y sin repetir la
 * misma frase, en español e inglés. Cubre los catálogos y portada.json.
 */
import { describe, expect, it } from 'vitest';
import portada from '../../../../contenido/portada.json';
import { appCatalog } from '../i18n/catalogs/app';
import { interviewCatalog } from '../i18n/messages/interview';
import { inviteCatalog } from '../i18n/messages/invite';
import { dashboardCatalog } from '../i18n/messages/organizerDashboard';
import { shareCatalog } from '../i18n/messages/share';

const DINERO = '$25,00';

describe('textos sin panas genérico (NAP-U10)', () => {
  it('entrevista: colecta entre amigos, grupos y cuota a juntar', () => {
    expect(interviewCatalog.es.quotaNote).toBe(
      'Colecta entre amigos: la cuota se recoge fuera del sitio, sin cobro en línea.',
    );
    expect(interviewCatalog.es.finalLead).toBe(
      'Esta es tu invitación con su dirección propia. Compártela con tus grupos.',
    );
    expect(interviewCatalog.es.finalQuotaLine(DINERO)).toBe(
      `Cuota de ${DINERO} por persona, a juntar fuera del sitio`,
    );
    expect(interviewCatalog.en.finalLead).toBe(
      'This is your invitation with its own address. Share it with your groups.',
    );
    expect(interviewCatalog.en.finalQuotaLine(DINERO)).toBe(`${DINERO} per person, to pool outside the site`);
  });

  it('invitación: se arregla en grupo, entre todos y bienvenida', () => {
    expect(inviteCatalog.es.collectaQuotaBadge(DINERO)).toBe(
      `Cuota por persona: ${DINERO}, se arregla en grupo`,
    );
    expect(inviteCatalog.es.collectaSub).toBe(
      'Únete con tu nombre y confirma si vienes. La colecta se arregla entre todos, fuera del sitio.',
    );
    expect(inviteCatalog.es.attendanceConfirmed).toBe('Asistencia confirmada. ¡Te esperamos!');
    expect(inviteCatalog.en.collectaQuotaBadge(DINERO)).toBe(
      `Share per person: ${DINERO}, settled as a group`,
    );
    expect(inviteCatalog.en.collectaSub).toBe(
      'Join with your name and confirm whether you are coming. The collection is settled together, outside the site.',
    );
    expect(inviteCatalog.en.attendanceConfirmed).toBe('Attendance confirmed. See you there!');
  });

  it('panel y QR: colecta del grupo e invitación fácil de escanear', () => {
    expect(dashboardCatalog.es.colectaTitle).toBe('Colecta del grupo');
    expect(dashboardCatalog.es.colectaBody).toBe(
      'Sin cobro en línea: la cuota se recoge entre los invitados, fuera del sitio.',
    );
    expect(dashboardCatalog.en.colectaTitle).toBe('Group collection');
    expect(shareCatalog.es.guestQrBody).toBe('Fácil de escanear: llegan directo a tu invitación.');
    expect(shareCatalog.en.guestQrBody).toBe('Easy to scan: they land straight on your invitation.');
  });

  it('portada: dos botones, nota que explica, paso 3 y muestra', () => {
    expect(portada.hero.botonCrear.es).toBe('Crea tu reunión');
    expect(portada.hero.botonCrear.en).toBe('Create your meetup');
    expect(portada.hero.botonConocer.es).toBe('Conoce Somos Panas');
    expect(portada.hero.botonConocer.en).toBe('Meet Somos Panas');
    expect(portada.hero.notaPana.es).toBe('Pana = amigo, como decimos en Ecuador.');
    expect(portada.hero.notaPana.en).toBe('pana = friend in Ecuador');
    expect(portada.hero.titulo.en).toBe('Plan it like friends do: a guide walks you through it');
    expect(portada.hero.pasos[2]?.texto.es).toBe('Publica y comparte el enlace con un QR fácil de escanear.');
    expect(portada.eventosPublicos.ejemplos[1]?.titulo.es).toBe('Noche de juegos en casa');
  });

  it('el 404 ya no dice «pana»', () => {
    expect(appCatalog.es.notFoundTitle).toBe('Aquí no hay nada, amigo');
    expect(appCatalog.en.notFoundTitle).toBe('Nothing here, friend');
  });

  it('ninguna frase de cuota se repite, en ningún idioma', () => {
    const es = [
      interviewCatalog.es.quotaNote,
      interviewCatalog.es.finalQuotaLine(DINERO),
      inviteCatalog.es.collectaQuotaBadge(DINERO),
      inviteCatalog.es.collectaSub,
      inviteCatalog.es.attendanceConfirmed,
      dashboardCatalog.es.colectaTitle,
      dashboardCatalog.es.colectaBody,
      shareCatalog.es.guestQrBody,
    ];
    expect(new Set(es).size).toBe(es.length);
    const en = [
      interviewCatalog.en.quotaNote,
      interviewCatalog.en.finalQuotaLine(DINERO),
      inviteCatalog.en.collectaQuotaBadge(DINERO),
      inviteCatalog.en.collectaSub,
      inviteCatalog.en.attendanceConfirmed,
      dashboardCatalog.en.colectaTitle,
      dashboardCatalog.en.colectaBody,
      shareCatalog.en.guestQrBody,
    ];
    expect(new Set(en).size).toBe(en.length);
    for (const frase of [...es, ...en]) {
      expect(frase).not.toMatch(/pana/i);
    }
  });
});
