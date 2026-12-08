# mediconnect-mobile

Aplicación mobile de **MediConnect** (iOS y Android), construida con **React
Native + Expo (managed workflow) + TypeScript** estricto. Es uno de los cuatro
repositorios del proyecto (`mediconnect-backend`, `mediconnect-web`,
`mediconnect-mobile`, `mediconnect-docs`).

Decisión de stack: **ADR-003** (Sprint 0 §3.3.3). Expo aporta EAS Build (builds
en la nube sin Xcode local), Expo Notifications (FCM + APNs) y un SDK que cubre
cámara, QR, secure storage y file system.

## Stack

| Capa          | Tecnología                                                                  |
| ------------- | --------------------------------------------------------------------------- |
| Framework     | React Native 0.88 + Expo SDK 58 (managed)                                   |
| Lenguaje      | TypeScript estricto (§3.4.1)                                                |
| Lint / Format | ESLint (`@typescript-eslint` + `react` + `react-hooks`) + Prettier (§3.4.2) |
| Testing       | Vitest + React Testing Library (§3.4.10)                                    |
| Builds        | EAS Build (`eas.json`)                                                      |

## Requisitos

- **Node.js 20 LTS o superior** (recomendado 22 LTS; Expo SDK 58 / RN 0.88 no
  soportan versiones menores a 20).
- **npm** (incluido con Node).
- App **Expo Go** en un dispositivo físico, o un emulador Android / simulador iOS,
  para ejecutar la app.
- Cuenta de **Expo** (`npx expo login`) para usar EAS Build (opcional en local).

## Instalación local

```bash
npm install
cp .env.example .env   # completar con los valores del entorno local
```

> Los secretos reales **no** se commitean (§3.4.11). `.env.example` documenta la
> lista de variables sin valores. En Expo, solo las variables con prefijo
> `EXPO_PUBLIC_` se exponen al bundle del cliente.

### Variables de entorno

| Variable                                                     | Descripción                                                                                                           |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_API_URL`                                        | URL base de la API REST del backend.                                                                                  |
| `EXPO_PUBLIC_WEB_URL`                                        | URL de la web: legales, recuperar contraseña, MediPass. Vacía en desarrollo: la web local (`<IP de Metro>:5173`).     |
| `EXPO_PUBLIC_ENV`                                            | Entorno lógico: `development` \| `preview` \| `production`. En EAS lo fija `eas.json` según el perfil.                |
| `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Realtime del chat (mensajes en vivo, "escribiendo…", "Leído"). Sin ellas el chat sigue andando con consulta cada 4 s. |
| `EXPO_TOKEN`                                                 | Token de Expo para EAS Build en CI (solo CI, no se expone al cliente).                                                |

### Apuntar la app al backend

Expo Go corre en el celular, así que `localhost` es el celular y no tu
computadora. Para usar el backend local, `EXPO_PUBLIC_API_URL` tiene que llevar
la IP de la computadora en la red (por ejemplo `http://192.168.0.10:3000`), con
el celular en la misma red. También sirve la URL del backend desplegado.

Expo lee el `.env` al arrancar Metro: después de cambiarlo, reiniciá con
`npx expo start --clear`.

## Sesión (ENG-114)

La app usa las rutas `POST /auth/mobile/login` y `POST /auth/mobile/refresh`
del backend, que devuelven los tokens en el body (la web los recibe en cookies
httpOnly, que React Native no tiene). Los tokens se guardan **solo** en
`expo-secure-store` —Keychain en iOS, Keystore en Android— y viajan como
`Authorization: Bearer`. Todo request pasa por `src/shared/lib/api-client.ts`,
que renueva la sesión una sola vez cuando el access token vence y vuelve al
ingreso si ya no se puede renovar.

Solo ingresan pacientes: el panel profesional es la web.

## Correr la app (Expo)

```bash
npm start        # abre el dev server de Expo (Metro) + QR para Expo Go
npm run android  # abre en emulador/dispositivo Android
npm run ios      # abre en simulador/dispositivo iOS (requiere macOS para simulador)
npm run web      # abre la app en el navegador (react-native-web)
```

Escaneá el QR con la app **Expo Go** para correr en un dispositivo físico.

## Build interno (APK de demo, ENG-119)

La app no se publica en Google Play ni en App Store (Planning del 15/08/2026).
Se distribuye como APK con el perfil `preview` de EAS: link de descarga
interno, sin cuenta de desarrollador ni revisión de la store.

### Antes de generar

- La versión sale de `version` en `app.json` (Semantic Versioning). Subila
  antes de un build nuevo para la defensa; el `versionCode` lo numera EAS
  (`appVersionSource: remote`) y lo sube solo en cada build del perfil
  `preview` (`autoIncrement: true`).
- Las variables del entorno `preview` de EAS quedan **fijas dentro del APK**.
  Nunca una IP local: el APK solo andaría en la red de quien lo generó.
- Las direcciones y claves viven **solo en `eas env`**, una vez por entorno
  (`preview` y `production`), no en `eas.json` (ENG-232). `eas.json` solo dice
  qué entorno usa cada perfil (`environment`) y fija `EXPO_PUBLIC_ENV`.
  `app.config.ts` corta el build en EAS si falta `EXPO_PUBLIC_API_URL` o
  `EXPO_PUBLIC_WEB_URL`, salvo en el perfil `development`: el dev client toma
  el JS (y las variables) de Metro, con el `.env` local.

| Variable de `eas env` (`preview` y `production`)             | Valor                                                                  |
| ------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `EXPO_PUBLIC_API_URL`                                        | `https://mediconnect-backend-smss.onrender.com`                        |
| `EXPO_PUBLIC_WEB_URL`                                        | `https://mediconnect-web-bigz.onrender.com`                            |
| `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Las del proyecto de Supabase (la anon key es pública: la protege RLS)  |
| `EXPO_PUBLIC_SENTRY_DSN`                                     | DSN del proyecto mobile en Sentry                                      |
| `GOOGLE_SERVICES_JSON`                                       | `google-services.json` de Firebase, como variable secreta tipo archivo |
| `SENTRY_ORG` / `SENTRY_PROJECT`                              | Para subir los source maps                                             |
| `SENTRY_AUTH_TOKEN`                                          | Secreta                                                                |

**`preview` y `production` apuntan al mismo backend**, a propósito: no hay
staging, y el APK de demo se usa contra el sistema publicado. Lo que los
separa es `EXPO_PUBLIC_ENV` (`preview` / `production`), que es el entorno de
Sentry: los errores del APK de demo no se mezclan con los de un build de store.
Si algún día hay staging, alcanza con cambiar las variables del entorno
`preview` en `eas env`.

La clave de FCM V1 (cuenta de servicio de Firebase, proyecto `mediconnect-78d20`)
no es una variable: se sube una vez con `npx eas-cli credentials`. Sin ella o sin
`GOOGLE_SERVICES_JSON` el APK compila igual pero no recibe push (ENG-71); los
fallos de registro llegan a Sentry con el tag `push`. Para revisar lo cargado:
`npx eas-cli env:list preview` (o `production`).

Las secretas (`SENTRY_AUTH_TOKEN`, `GOOGLE_SERVICES_JSON`) se cargan con
visibilidad `secret`, nunca `plain text` ni `sensitive`: después no se pueden
volver a leer, ni siquiera con `env:list`.

```bash
npx eas-cli env:create --environment preview --environment production --visibility secret --name SENTRY_AUTH_TOKEN --value <token>
npx eas-cli env:create --environment preview --environment production --visibility secret --type file --name GOOGLE_SERVICES_JSON --value ./google-services.json
```

> **El APK habla con producción.** Usa el backend y la base reales: en la demo
> y en las pruebas en dispositivos, solo cuentas y datos sintéticos (nunca una
> historia clínica ni documentos reales). El link de descarga se comparte solo
> por el canal interno del equipo: cualquiera que lo tenga instala una app que
> opera contra producción.

### Ícono y splash (ENG-232)

Salen del corazón de la marca (`logo-mark.png` de la web, 256 px), sin
redibujarlo, en `assets/app/`: el ícono (fondo blanco), el adaptativo de
Android (el corazón dentro de la zona segura) con su versión monocromática para
los íconos temáticos, el ícono de las notificaciones (silueta blanca, como pide
Android) y la imagen del splash. 256 px alcanzan: Android muestra el ícono a
192 px como máximo. Si la marca consigue el original vectorial, se regeneran
desde ahí.

### Generar

```bash
npx eas-cli build --profile preview --platform android
```

Corre en la nube de EAS (unos 15 minutos) y al terminar da un link y un QR.
El link vence según el plan de EAS (con el nuestro, el build del 21/10 venció el
04/11, a los 14 días): guardá el `.apk` aparte si hace falta después.

### Instalar

1. Abrí el link o escaneá el QR desde el celular Android y descargá el `.apk`.
2. Abrilo. Android pide permitir la instalación desde esa app (el navegador o
   Archivos) la primera vez; no hace falta el modo desarrollador.
3. Si ya había otra versión instalada con otra firma, desinstalala antes.

## Tests

```bash
npm test          # corre la suite de Vitest una vez
npm run test:watch
```

Convención de nombres de archivos de test: **`.spec.ts` / `.spec.tsx`** (Sprint 0
§3.4.10). Los componentes React Native se renderizan en jsdom mapeando
`react-native` → `react-native-web` (el target web oficial de Expo).

La API se simula con **MSW** (Sprint 0 §4.2.1): cada test declara las respuestas
que necesita y un request sin handler hace fallar el test.

## Calidad de código

```bash
npm run lint        # ESLint
npm run lint:fix    # ESLint --fix
npm run format      # Prettier --write
npm run typecheck   # tsc --noEmit
```

Se recomienda configurar el editor para correr ESLint `--fix` + Prettier al
guardar (§3.4.2). El Dev Container ya viene con esto configurado.

## Estructura del proyecto (§3.4.6)

```
src/
├── navigation/      # navegación — React Navigation 7 (ADR-016)
├── screens/         # una pantalla por ruta
├── features/        # lógica de negocio por dominio (auth/, ...)
├── infrastructure/  # capacidades nativas del dispositivo
│   ├── notifications/
│   ├── secure-store/
│   └── camera/
└── shared/          # reutilizable entre features
    ├── ui/
    ├── hooks/
    ├── lib/
    └── utils/
assets/
```

## Dev Container

El repo incluye `.devcontainer/` para levantar un entorno de desarrollo
reproducible (Node LTS + tooling de Expo + extensiones de VS Code).

> **Limitaciones conocidas dentro de un Dev Container:**
>
> - **No hay acceso a emuladores/simuladores ni a hardware USB** desde el
>   contenedor. Para probar en un dispositivo físico, usá **Expo Go** sobre el
>   dev server (`npm start`) accediendo por red al host, o ejecutá Expo
>   directamente en la máquina anfitriona.
> - Los **builds nativos locales** (Android Studio / Xcode) no corren dentro del
>   contenedor. Para builds de dispositivo/stores se usa **EAS Build** (nube).
> - En túnel/LAN puede requerir exponer el puerto de Metro (`19000`/`8081`).

## Convenciones

- Código y nombres en **inglés**; strings de UI en **español** (§3.4.3).
- Commits con **Conventional Commits** en inglés (§2.4).
- Todo cambio entra por **Pull Request** usando la plantilla del repo (§2.5.2);
  si el código es mayoritariamente generado por IA, agregar el label
  `ai-assisted` (§1.7).
