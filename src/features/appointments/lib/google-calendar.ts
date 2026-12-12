import type { Appointment } from '../types';

/** `20261210T150000Z`, como lo pide el link de plantilla de Google. */
const stamp = (date: Date) =>
  date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

/** Link "Agregar a Google Calendar" (ENG-193): sin API ni credenciales. */
export function googleCalendarUrl(
  turno: Pick<Appointment, 'scheduledAt' | 'durationMinutes'>,
  counterpart: string,
): string {
  const start = new Date(turno.scheduledAt);
  const end = new Date(start.getTime() + turno.durationMinutes * 60_000);
  const text = encodeURIComponent(`Consulta con ${counterpart} — MediConnect`);
  const dates = `${stamp(start)}/${stamp(end)}`;
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${text}&dates=${dates}`;
}
