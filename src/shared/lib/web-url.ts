import Constants from 'expo-constants';

/**
 * La web de MediConnect. La app la usa para lo que vive allá y no se duplica:
 * los textos legales (ENG-140) y la ficha de emergencia que abre quien escanea
 * el MediPass (ENG-117).
 *
 * Sin dirección fija (ENG-232): una apuntaría un build a la web equivocada sin
 * que nadie lo note. En EAS la variable es obligatoria (`app.config.ts` corta
 * el build sin ella); en local sale del `.env`.
 *
 * Expo solo reemplaza la variable si se escribe literal
 * `process.env.EXPO_PUBLIC_WEB_URL`. `||` y no `??`: `.env.example` la trae
 * vacía.
 */
export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL || webLocal()).replace(/\/+$/, '');

/**
 * Solo en desarrollo y sin la variable: la web local (Vite, puerto 5173) en la
 * computadora que sirve Metro. `hostUri` es la IP con la que el celular llega a
 * Metro, así que anda también desde Expo Go en la red. En un build no hay
 * Metro ni respaldo: queda vacía.
 */
function webLocal(): string {
  if (!__DEV__) return '';
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return host ? `http://${host}:5173` : '';
}
