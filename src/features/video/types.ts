/** Respuesta de `POST /appointments/:id/video`. Mismo tipo que la web. */
export interface VideoConsultationAccess {
  appointmentId: string;
  role: 'PACIENTE' | 'PROFESIONAL';
  /** URL de la sala con el meeting token. Es efímera: no se guarda en ningún lado. */
  roomUrl: string;
  /** ISO-8601. Cuando llega, Daily cierra la sala y expulsa a todos. */
  expiresAt: string;
  /** La otra persona de la consulta. `null` si no tiene el perfil cargado. */
  counterpart: { firstName: string; lastName: string } | null;
  recording: {
    /** Si el audio de esta consulta se está grabando. */
    enabled: boolean;
    mode: 'off' | 'browser';
  };
}

/**
 * `GET /appointments/:id/recording-consent` (ENG-125). El texto lo manda el
 * backend: es el mismo que lee el paciente en la web, con su versión.
 */
export interface RecordingConsent {
  /** Si este entorno graba. En `false` no hay nada que preguntar. */
  available: boolean;
  version: string;
  text: string[];
  status: 'GRANTED' | 'DECLINED' | 'PENDING';
  /** Hasta que entran los dos, la decisión se puede cambiar. */
  canChange: boolean;
  /** Si esta consulta se graba. */
  recording: boolean;
}

/** `POST /video/test-room`: la sala de prueba de cámara y micrófono, solo para quien la pidió. */
export interface TestRoom {
  /** URL de la sala con el meeting token. No se guarda en ningún lado. */
  url: string;
  /** ISO-8601. A los diez minutos Daily cierra la sala. */
  expiraEl: string;
}
