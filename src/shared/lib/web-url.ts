/**
 * La web de MediConnect. La app la usa para lo que vive allá y no se duplica:
 * los textos legales (ENG-140) y la ficha de emergencia que abre quien escanea
 * el MediPass (ENG-117).
 *
 * Sin dirección por defecto (ENG-232): una fija apuntaría un build a la web
 * equivocada sin que nadie lo note. En EAS la variable es obligatoria
 * (`app.config.ts` corta el build sin ella); en local sale del `.env`.
 *
 * Expo solo reemplaza la variable si se escribe literal
 * `process.env.EXPO_PUBLIC_WEB_URL`.
 */
export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? '').replace(/\/+$/, '');
