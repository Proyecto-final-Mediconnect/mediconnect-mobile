// Config dinámica sobre `app.json` (ENG-71): solo agrega lo que depende del
// entorno. Todo lo demás sigue en `app.json`.
import { existsSync } from 'node:fs';
import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * `google-services.json` (Firebase) es lo que necesita Android para recibir
 * push por FCM. No se versiona: trae una API key de Google que el escaneo de
 * secretos del CI marca. Se usa el que esté en la raíz (build local), o el que
 * EAS deja en `GOOGLE_SERVICES_JSON` (variable secreta de tipo archivo). Sin
 * ninguno, la app compila igual y solo no recibe push.
 */
function googleServicesFile(): string | undefined {
  if (process.env.GOOGLE_SERVICES_JSON) return process.env.GOOGLE_SERVICES_JSON;
  return existsSync('./google-services.json') ? './google-services.json' : undefined;
}

/**
 * Lo que un build de EAS no puede no tener (ENG-232). Las direcciones viven en
 * `eas env`, por entorno, y no en `eas.json` ni como valor por defecto en el
 * código: sin ellas el APK sale apuntando a ningún lado, así que se corta el
 * build acá. Supabase no está: sin él el chat consulta cada tanto.
 */
const REQUERIDAS_EN_EAS = ['EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_WEB_URL'] as const;

function exigirVariablesDeEas(): void {
  if (process.env.EAS_BUILD !== 'true') return;
  // El perfil `development` arma el dev client, que no lleva el JS adentro: lo
  // sirve Metro con el `.env` de la computadora. El entorno `development` de
  // `eas env` no tiene estas variables, y exigirlas solo cortaría ese build.
  if (process.env.EAS_BUILD_PROFILE === 'development') return;
  const faltan = REQUERIDAS_EN_EAS.filter((k) => !process.env[k]);
  if (faltan.length > 0) {
    throw new Error(
      `Faltan en eas env (${process.env.EAS_BUILD_PROFILE ?? 'perfil desconocido'}): ${faltan.join(', ')}`,
    );
  }
}

export default ({ config }: ConfigContext): ExpoConfig => {
  exigirVariablesDeEas();
  const file = googleServicesFile();
  return {
    ...(config as ExpoConfig),
    android: { ...config.android, ...(file ? { googleServicesFile: file } : {}) },
  };
};
