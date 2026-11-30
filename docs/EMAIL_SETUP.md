# Correo del organizador y avisos de pago

Método vigente: SMTP de Banahosting/cPanel, cuenta `hola@somospanas.com`. El remitente visible es **hola@somospanas.com** tanto para la verificación/recuperación del organizador como para los avisos de pago directo.

Somos Panas utiliza el servidor de correo existente. No instala otro, no modifica MX/DNS del dominio ni cuentas existentes. NameSilo es el registrador; Banahosting aloja el correo; Cloudflare mantiene DNS/proxy del sitio.

## Configuración privada

Las cinco variables están cargadas **solo en el archivo de entorno privado del servidor**, con permisos restringidos. La contraseña se guarda directamente allí; no debe enviarse por chat, archivos locales, Git, logs ni argumentos de comandos. No publicar direcciones de prueba ni destinos reales en el repositorio.

| Variable | Configuración |
|---|---|
| `SMTP_HOST` | `mail.somospanas.com`, según los ajustes de cPanel confirmados por Jorge. |
| `SMTP_PORT` | `465`, TLS desde el inicio; también se admite `587` con STARTTLS obligatorio. |
| `SMTP_USER` | Cuenta completa `hola@somospanas.com`. |
| `SMTP_PASS` | Contraseña privada; nunca mostrar su valor. |
| `EMAIL_FROM` | `hola@somospanas.com`, una dirección simple. La validación actual rechaza nombres de presentación y listas. |

En cPanel **Email Accounts → Connect Devices** pueden contrastarse los ajustes seguros. [Guía oficial](https://docs.cpanel.net/cpanel/email/set-up-mail-client/). El adaptador Nodemailer valida certificadoTLS, exige cifrado en 587 y desactiva trazas de autenticación/cuerpo y lectura de archivos/URLs. [Opciones oficiales](https://nodemailer.com/smtp).

## Recrear únicamente la API

Editar el archivo no cambia el entorno del contenedor existente. La interpolación de Compose usa el archivo de entorno del despliegue; la API recibe el suyo. No intercambiar estos archivos ni imprimir la configuración resuelta.

Tras la renovación del dominio, el resolutor heredado del VPS y de Docker seguía devolviendo la IP de estacionamiento para el correo. Se añadió [compose.smtp-runtime.yml](../deploy/compose.smtp-runtime.yml): resolutores `1.1.1.1`/`8.8.8.8` **solo para la API de Somos Panas**. No cambia registros DNS, resolutor global, PostgreSQL, proxy ni otras apps. [Atributo dns de Compose](https://docs.docker.com/reference/compose-file/services/#dns).

Mientras este ajuste esté activo, toda recreación posterior debe incluir ambos archivos:

```sh
cd <directorio-de-despliegue>
docker compose --env-file .env -f deploy/compose.yml -f deploy/compose.smtp-runtime.yml config --quiet
docker compose --env-file .env -f deploy/compose.yml -f deploy/compose.smtp-runtime.yml up -d --no-deps --no-build --pull never --force-recreate api
```

No ejecutar la segunda operación si falla la validación. Verificar salud, `emailConfigured`, resolución SMTP y nombre interno de la DB. No usar `docker compose config` sin modo silencioso: puede imprimir secretos. Si hay error, diagnosticar con resultados saneados, sin copiar stderr crudo ni revelar entorno.

## Mantener o rotar la contraseña

Abrir el archivo privado en el servidor con el cliente SSH y el host que Jorge indique fuera del repositorio:

```sh
ssh -t <host-del-servidor> "nano --ignorercfiles <ruta-del-entorno-privado>"
```

Editar únicamente `SMTP_PASS`. La contraseña puede verse dentro del editor; no compartir capturas del archivo ni ponerla en comandos. Para el caso sencillo, las comillas simples conservan literalmente `$` y los símbolos habituales. Si contiene comilla simple o barra invertida, detenerse y determinar el formato correcto sin compartir la contraseña ni adivinar escapes. [Formato oficial de Compose](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/#env-file-syntax).

Guardar con Ctrl+O, Enter y salir con Ctrl+X. Luego validar configuración sin imprimir valores y recrear únicamente la API.

## Contrato de recuperación

- Correo opcional; jueces e invitados no deben entregar datos para entrar a la demo. Contacto editable solo con autorización del organizador y verificado antes de habilitar recuperación.
- Respuesta pública uniforme para no revelar direcciones. Límites compartidos por IP, evento y día.
- Token aleatorio de 32 bytes, guardado solo como hash, máximo 15 minutos y un uso. Consumo y rotación de adminKey en una transacción; un ganador ante dos consumos concurrentes. Clave anterior invalidada.
- No recuperar la clave original desde su hash; emitir una nueva. No registrar token ni credenciales. El fragmento del enlace se retira a memoria en el navegador y exige confirmar; no carga terceros.
- Cambiar o quitar el contacto, o borrar/caducar el evento, invalida pruebas anteriores; mantener las referencias financieras necesarias.
- Distinguir solicitud aceptada, aceptación SMTP y recepción. La respuesta uniforme de recuperación no demuestra envío; comprobar entrega registrada y confirmación de entrada/spam. Un servidor desconfigurado no simula éxito.

## Avisos de pago directo

- Solo se envían si la reunión tiene un contacto de recuperación **verificado**.
- Se envían al organizador cuando un invitado pasa a `yes` o declara su pago por primera vez. No se repiten por el mismo aviso ni se envían para `no`/`maybe`.
- El asunto y el cuerpo son cortos, bilingües si la reunión no guarda idioma, e incluyen el nombre del invitado y el título. **Nunca** llevan la clave ni el enlace de administrador.
- Tope: 50 correos por reunión en 24 horas, en memoria. Un fallo de correo no rompe la acción del invitado; el log solo lleva un código estable, nunca la dirección.
- Las pruebas usan un adaptador falso; no se hacen envíos reales.

## Aceptación y mantenimiento

Para futuras pruebas de correo, registrar versión, hora, aceptación SMTP y entrada/spam, y no enviar a destinatarios distintos sin autorización de Jorge. Si un correo cae en spam, revisar SPF/DKIM y guías de entregabilidad en Banahosting/cPanel. Estas tareas no modifican MX ni el correo del dominio.

