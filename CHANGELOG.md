# Changelog

Todos los cambios notables de este proyecto se documentan en este archivo.

El formato se basa en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/)
y este proyecto adhiere a [Semantic Versioning](https://semver.org/lang/es/).

## [2.0.0] - 2026-12-13

### Added

- Crear la cuenta de paciente y completar los datos personales desde la app
  (ENG-235, ENG-236).
- Pagos: confirmación con comprobante y desglose del cargo de servicio
  (ENG-199, ENG-212).
- Turnos: reprogramar, resolver un turno que canceló el profesional (otro horario
  o reembolso total) y ver si hubo ausencia o falla técnica (ENG-203, ENG-204,
  ENG-237).
- Avisos: campanita en la app y push que abren el turno (ENG-208).
- Chat en tiempo real, con "escribiendo", "Leído" y adjuntos (ENG-250).
- MediPass: quién abrió el pase, con el nombre y la matrícula de quien consulta,
  marcada como declarada o verificada, y pantalla centrada en el código y lo
  urgente (ENG-76, ENG-139).
- Resumen de salud del paciente en el inicio y como documento IPS (ENG-198,
  ENG-246).
- Navegación renovada, con el MediPass al centro de la barra (#57).
- Agregar el turno al calendario con el link de Google (ENG-193).

### Changed

- Las reglas de negocio las informa el backend (ENG-229).
- Las reseñas se publican sin moderación.
- Si la cuenta es de un administrador, la app avisa que es para pacientes
  (ENG-240).
- Build preparada para producción (ENG-232).

### También incluido

Ya estaba en la app pero la sección 1.0.0 no lo listaba:

- Aceptación de términos y consentimiento, verificación en dos pasos y derechos
  ARCO (ENG-143, ENG-88, ENG-86).
- Pago con MercadoPago desde la app, pago antes de entrar a la videoconsulta,
  política de cancelación y estado del reembolso (ENG-168, ENG-172, ENG-147,
  ENG-173, ENG-174).
- Chat con fotos y PDF y push por mensajes nuevos (ENG-152, ENG-102, ENG-71).
- MediPass contra la API real, datos de emergencia y tarjeta de emergencia
  (ENG-117, ENG-136, ENG-176).
- Reseñas, prueba de cámara y micrófono y monitoreo de errores (ENG-80, ENG-82,
  ENG-188, ENG-99, ENG-190).

### Added

- "Marcar todas como leídas" en el desplegable de avisos (ENG-264).

### Changed

- Reembolso de un turno cancelado: si MercadoPago no lo pudo devolver, el turno dice que se
  devuelve por transferencia y que el equipo le escribe al paciente; una vez devuelto, dice
  "Te devolvimos $X por transferencia" (ENG-261).

## [1.0.0] - 2026-11-13

Primera versión numerada: es la que se distribuye como APK para la demo y la
defensa.
Incluye lo que había en la rama `release/1.2.0`, anterior a esta numeración.

### Added

- Build interno distribuible (ENG-119): APK con el perfil `preview` de EAS,
  apuntando al backend publicado en Render, sin pasar por las stores. El README
  explica las variables del entorno `preview`, cómo generarlo y cómo
  instalarlo. La versión deja de ser `0.0.0`.
- Mis documentos (ENG-164): el paciente sube los estudios y papeles que trae de
  antes —sacándole una foto con la cámara, desde la galería o como PDF— con
  tipo, nombre, fecha e institución, los ve con una URL firmada y los retira
  con confirmación (deja de verse, pero queda registrado). Usa
  `POST /patients/me/documents`, `GET /patients/me/documents`,
  `DELETE /patients/me/documents/:id` y `GET /patient-documents/:id/download`.
  Tipo y tamaño (PDF, JPG o PNG hasta 10 MB) se validan antes de subir. Se llega
  desde la historia clínica y desde el perfil. El cliente HTTP manda un
  `FormData` como multipart.
- Inicio renovado y "Reservar" como tab central. El inicio saluda según la hora
  de Argentina y, debajo de la próxima consulta, muestra los turnos que siguen,
  los profesionales con los que ya se atendió el paciente para volver a
  reservar, y los accesos a la historia clínica y al MediPass. Sacar un turno
  pasa a la barra de tabs, destacado en el centro.
- Sacar un turno desde la app (ENG-132, ENG-133). Buscar profesionales
  (`GET /catalog/professionals`, `GET /specialties`) con filtro por especialidad
  y por tope de precio, buscador local por nombre y scroll infinito; perfil
  público (`GET /professionals/:id`); y elegir día y horario de las próximas dos
  semanas (`GET /professionals/:id/availability`) y reservar con confirmación
  (`POST /appointments`). El turno queda sin pagar y la app avisa que hay 15
  minutos para pagarlo desde la web. Accesos desde el inicio y desde "Mis
  turnos". La hoja de confirmación ya no confirma dos veces con un doble toque.
- Entrar a la videoconsulta desde la app (ENG-131): "Ingresar a la sala" en el
  inicio y en la tarjeta del turno en "Mis turnos", solo con la sala abierta.
  Pide la sala a `POST /appointments/:id/video` y la abre en el navegador del
  sistema dentro de la app (`expo-web-browser`), con Daily Prebuilt, la misma
  sala que la web; el navegador pide cámara y micrófono. Si la consulta se
  graba, avisa antes de entrar. La URL de la sala no se guarda en la caché.
- Pantallas del paciente (ENG-115, ENG-116, ENG-117): inicio con la próxima
  consulta y el botón para entrar a la sala; mis turnos con próximos y pasados,
  pull-to-refresh y cancelar con confirmación; historia clínica en línea de
  tiempo, con filtro por tipo, correcciones vinculadas y el registro completo;
  MediPass con el código rotatorio, el bloque vital y los accesos en curso con
  opción de revocar; y el perfil con la ficha del paciente. Turnos
  (`GET /appointments/me`, `PATCH /appointments/:id/cancel`), historia clínica
  (`GET /patients/:id/clinical-record`, siempre con el id de la sesión) y ficha
  (`GET /patients/me`) salen del backend; el MediPass, de datos de ejemplo hasta
  que el backend tenga sus rutas. Al cerrar sesión se descarta la caché, para que
  el siguiente paciente no vea los datos del anterior.
- Shell navegable de la app (ENG-113), según la sección "App paciente" del canvas
  de diseño: navegador raíz con React Navigation 7 (ADR-016), tabs Inicio,
  Turnos, MediPass y Perfil, la historia clínica abierta desde el inicio, las
  fuentes y los tokens de marca de la web, y componentes base en `shared/ui/`
  (botón, campo de texto, pantalla con encabezado, etiqueta de estado, acceso
  rápido y estados de carga, error y vacío). Las reglas de turnos y la ventana
  para entrar a la sala, portadas de la web, con la tarjeta de la próxima
  consulta lista para conectar en ENG-115.
- Inicio de sesión del paciente con la sesión persistida (ENG-114): pantalla de
  ingreso, tokens guardados solo en `expo-secure-store` (Keychain / Keystore),
  sesión restaurada al volver a abrir la app, renovación automática y única del
  access token cuando vence, y "Cerrar sesión" en el perfil. Solo entran
  pacientes: a un profesional se le indica que su panel está en la web, sin
  guardar su sesión. Cliente HTTP compartido (`shared/lib/api-client.ts`) con
  `Authorization: Bearer`, listo para que cada `api.ts` pase a la API real.
  Tests de integración con MSW.
- Inicialización del repositorio `mediconnect-mobile`: proyecto Expo (managed
  workflow) + React Native + TypeScript estricto, estructura de carpetas por
  features (Sprint 0 §3.4.6), tooling de ESLint + Prettier (§3.4.2), testing con
  Vitest + React Testing Library (§3.4.10), plantilla de PR (§2.5.2) y Dev
  Container reproducible.
