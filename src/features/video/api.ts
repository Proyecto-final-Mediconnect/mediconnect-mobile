import { apiRequest } from '../../shared/lib/api-client';
import type { RecordingConsent, TestRoom, VideoConsultationAccess } from './types';

/**
 * `POST /appointments/:id/video`: entra a la videoconsulta del turno y devuelve
 * la URL de la sala con el meeting token. La primera llamada **crea** la sala,
 * así que no es una lectura, y la URL lleva una credencial: no se cachea.
 */
export function joinVideoConsultation(appointmentId: string): Promise<VideoConsultationAccess> {
  return apiRequest<VideoConsultationAccess>(
    `/appointments/${encodeURIComponent(appointmentId)}/video`,
    { method: 'POST', fallbackMessage: 'No se pudo abrir la videoconsulta.' },
  );
}

/**
 * `POST /video/test-room`: una sala de Daily para una sola persona, para probar
 * cámara y micrófono en cualquier momento, sin turno.
 */
export function createTestRoom(): Promise<TestRoom> {
  return apiRequest<TestRoom>('/video/test-room', {
    method: 'POST',
    fallbackMessage: 'No pudimos preparar la prueba. Intentá de nuevo.',
  });
}

/** `GET /appointments/:id/recording-consent`: qué decidió el paciente sobre la grabación. */
export function getRecordingConsent(appointmentId: string): Promise<RecordingConsent> {
  return apiRequest<RecordingConsent>(
    `/appointments/${encodeURIComponent(appointmentId)}/recording-consent`,
    { method: 'GET', fallbackMessage: 'No pudimos consultar la grabación.' },
  );
}

/**
 * `PUT /appointments/:id/recording-consent`: guarda la decisión del paciente.
 * Lleva la versión del texto que leyó: si cambió, el backend responde 409.
 */
export function decideRecordingConsent(
  appointmentId: string,
  input: { accepted: boolean; version: string },
): Promise<RecordingConsent> {
  return apiRequest<RecordingConsent>(
    `/appointments/${encodeURIComponent(appointmentId)}/recording-consent`,
    { method: 'PUT', body: input, fallbackMessage: 'No pudimos guardar tu decisión.' },
  );
}
