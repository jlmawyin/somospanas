import { defineCatalog } from '../catalog';

/**
 * Textos para compartir la invitación (NAP-U3): QR de invitados y de
 * administrador, descargas de imagen, WhatsApp y copiar enlace. Catálogo
 * suelto, fuera de los mapas con claves fijas.
 */
export const shareCatalog = defineCatalog({
  es: {
    guestQrTitle: 'QR de invitados',
    guestQrBody: 'Fácil de escanear: llegan directo a tu invitación.',
    adminQrTitle: 'QR de administrador',
    adminWarning: 'No compartas este QR: abre tu panel de organizador',
    downloadSquare: 'Descargar cuadrada (1080×1080)',
    downloadStory: 'Descargar vertical (1080×1920)',
    downloading: 'Armando imagen…',
    whatsapp: 'Enviar por WhatsApp',
    copyLink: 'Copiar enlace',
    copied: 'Enlace copiado',
    shareTitle: 'Comparte tu invitación',
    // NAP-U12b: enlace visible bajo el QR de invitados y copia del admin.
    copy: 'Copiar',
    copiedShort: 'Copiado',
    copyAdminLink: 'Copiar enlace de administrador',
  },
  en: {
    guestQrTitle: 'Guest QR',
    guestQrBody: 'Easy to scan: they land straight on your invitation.',
    adminQrTitle: 'Organizer QR',
    adminWarning: 'Do not share this QR: it opens your organizer panel',
    downloadSquare: 'Download square (1080×1080)',
    downloadStory: 'Download vertical (1080×1920)',
    downloading: 'Building image…',
    whatsapp: 'Send over WhatsApp',
    copyLink: 'Copy link',
    copied: 'Link copied',
    shareTitle: 'Share your invitation',
    // NAP-U12b: visible link under the guest QR and admin copy.
    copy: 'Copy',
    copiedShort: 'Copied',
    copyAdminLink: 'Copy organizer link',
  },
});
