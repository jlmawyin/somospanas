import { defineCatalog } from '../catalog';

/**
 * Textos legales de la demo (NAP-U19, LOPDP): aviso de demo, pie, paso de
 * consentimiento de la guía, página de privacidad, «Borrar mis datos», línea
 * de la invitación y etiqueta de IA. Catálogo suelto como avatarCatalog:
 * fuera de los mapas con claves fijas que recorren las pruebas de paridad.
 * Los textos largos de la política viven en contenido/privacidad.json.
 */
export const legalCatalog = defineCatalog({
  es: {
    demoNotice:
      'Demo conceptual. Somos Panas es un prototipo creado para el Napster API Ignite Hackathon. No es un servicio comercial y puede dejar de funcionar sin aviso. Las conversaciones de voz y video las procesa Napster, un proveedor fuera de Ecuador.',
    demoNoticeLink: 'Política de privacidad',
    demoNoticeDismiss: 'Cerrar aviso',
    footerPrivacy: 'Política de privacidad',
    consentText:
      'Acepto que Somos Panas y Napster procesen mi foto, voz y video para esta demo, según la Política de privacidad.',
    consentTitle: 'Tu consentimiento',
    consentContinue: 'Continuar',
    consentCancel: 'Cancelar',
    privacyUpdated: (fecha: string) => `Actualizado: ${fecha}`,
    privacySwitch: 'Read in English',
    privacyWithdraw: 'Retirar consentimiento',
    privacyWithdrawDone: 'Consentimiento retirado en este dispositivo.',
    privacyBack: 'Volver al inicio',
    invitePrivacyLine: 'Tus datos solo se usan para esta reunión',
    recoveryPurpose: 'Para recuperar tu acceso y recibir avisos de tu reunión',
    deleteDataTitle: 'Borrar mis datos',
    deleteDataLead: 'Borra tu foto del avatar y tu correo de recuperación de esta reunión.',
    deleteDataCta: 'Borrar mis datos',
    deleteDataConfirm: '¿Borrar tu foto del avatar y tu correo de recuperación? No se puede deshacer.',
    deleteDataYes: 'Sí, borrar',
    deleteDataNo: 'Cancelar',
    deleteDataBusy: 'Borrando…',
    deleteDataPhoto: 'Foto del avatar borrada.',
    deleteDataEmail: 'Correo de recuperación borrado.',
    deleteDataFail: 'No se pudo borrar. Inténtalo de nuevo.',
    aiLabel: 'Contenido generado con IA',
  },
  en: {
    demoNotice:
      'Concept demo. Somos Panas is a prototype built for the Napster API Ignite Hackathon. It is not a commercial service and may stop working without notice. Voice and video conversations are processed by Napster, a provider outside Ecuador.',
    demoNoticeLink: 'Privacy policy',
    demoNoticeDismiss: 'Dismiss notice',
    footerPrivacy: 'Privacy policy',
    consentText:
      'I agree that Somos Panas and Napster process my photo, voice and video for this demo, as described in the Privacy Policy.',
    consentTitle: 'Your consent',
    consentContinue: 'Continue',
    consentCancel: 'Cancel',
    privacyUpdated: (fecha: string) => `Updated: ${fecha}`,
    privacySwitch: 'Leer en español',
    privacyWithdraw: 'Withdraw consent',
    privacyWithdrawDone: 'Consent withdrawn on this device.',
    privacyBack: 'Back to home',
    invitePrivacyLine: 'Your data is only used for this meeting',
    recoveryPurpose: 'To recover your access and receive notices about your meeting',
    deleteDataTitle: 'Delete my data',
    deleteDataLead: 'Deletes your avatar photo and your recovery email for this meeting.',
    deleteDataCta: 'Delete my data',
    deleteDataConfirm: 'Delete your avatar photo and your recovery email? This cannot be undone.',
    deleteDataYes: 'Yes, delete',
    deleteDataNo: 'Cancel',
    deleteDataBusy: 'Deleting…',
    deleteDataPhoto: 'Avatar photo deleted.',
    deleteDataEmail: 'Recovery email deleted.',
    deleteDataFail: 'Could not delete. Try again.',
    aiLabel: 'AI-generated content',
  },
});
