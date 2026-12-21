import { diaArgentino } from '../../../shared/lib/argentina-time';
import type { Appointment } from '../types';

/**
 * Reglas de los turnos del paciente, portadas de `mediconnect-web`
 * (`lib/myAppointments.ts`). Lógica pura, para testearla sin montar pantallas.
 */

/** Estados que ocupan el horario. Espeja `ACTIVE_STATUSES` del backend. */
const ACTIVE_STATUSES = ['RESERVADO_SIN_PAGAR', 'CONFIRMADO'];

/**
 * Nombre visible de cada estado. Son los de la web acortados para que entren en
 * un chip: "Reservado (sin pagar)" pasa a "Sin pagar", que es lo que el paciente
 * tiene que saber. Un estado desconocido se muestra crudo en vez de romper.
 */
const STATUS_LABELS: Record<string, string> = {
  RESERVADO_SIN_PAGAR: 'Sin pagar',
  CONFIRMADO: 'Confirmado',
  CANCELADO: 'Cancelado',
  COMPLETADO: 'Completado',
  NO_ASISTIO: 'No asistió',
  LIBERADO: 'Liberado',
  A_REPROGRAMAR: 'A reprogramar',
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

/**
 * Cómo se pinta cada estado: `ok` en teal, `warning` en el naranja del canvas
 * ("A confirmar"), `neutral` en gris para lo que ya no está vigente.
 */
export function statusTone(status: string): 'ok' | 'warning' | 'neutral' {
  if (status === 'CONFIRMADO') return 'ok';
  // ENG-204: el profesional canceló y el paciente tiene que elegir. Pide algo.
  if (status === 'RESERVADO_SIN_PAGAR' || status === 'A_REPROGRAMAR') return 'warning';
  return 'neutral';
}

export function isActive(appointment: Appointment): boolean {
  return ACTIVE_STATUSES.includes(appointment.status);
}

/**
 * Un turno pagado que el profesional canceló y espera que el paciente elija
 * otro horario o el reembolso (ENG-204, ADR-018). No ocupa el horario, pero
 * tampoco terminó.
 */
export function awaitsPatientChoice(appointment: Appointment): boolean {
  return appointment.status === 'A_REPROGRAMAR';
}

/**
 * El turno que va en la tarjeta del inicio: el próximo vigente.
 *
 * Un turno cancelado no es "tu próxima consulta" aunque sea el más cercano. Uno
 * que está en curso sí: sigue siendo el que importa hasta que termina, y es
 * justo cuando hace falta el botón para entrar a la sala.
 */
export function nextAppointment(
  appointments: Appointment[],
  now: Date = new Date(),
): Appointment | null {
  const vigentes = appointments
    .filter((a) => isActive(a) && finDe(a) > now.getTime())
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));

  return vigentes[0] ?? null;
}

/**
 * "Próximos" y "Pasados", con el corte en el instante y no en el estado —igual
 * que la web—: un turno cancelado de la semana que viene sigue en Próximos con
 * su etiqueta, que es donde el paciente lo va a buscar. Los próximos del más
 * cercano al más lejano; los pasados al revés, lo último primero.
 */
export function splitByTime(
  appointments: Appointment[],
  now: Date = new Date(),
): { upcoming: Appointment[]; past: Appointment[] } {
  const ordenados = [...appointments].sort(
    (a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt),
  );
  const upcoming = ordenados.filter((a) => finDe(a) > now.getTime());
  const past = ordenados.filter((a) => finDe(a) <= now.getTime()).reverse();
  return { upcoming, past };
}

/**
 * Si se ofrece cancelar. Las mismas condiciones que revalida el backend —vigente
 * y todavía no empezó—; la autoridad es el servidor, esto solo decide el botón.
 * No hace falta mirar de quién es: la app mobile es solo para pacientes y
 * `/appointments/me` devuelve solo los suyos.
 */
export function canCancel(appointment: Appointment, now: Date = new Date()): boolean {
  return isActive(appointment) && Date.parse(appointment.scheduledAt) > now.getTime();
}

/**
 * Si se le puede ofrecer reprogramar (ENG-66): lo mismo que cancelar, una sola
 * vez y con profesional conocido. Que un pagado esté dentro del plazo del
 * reembolso total lo dice la política; el backend es la fuente de verdad.
 */
export function canReschedule(appointment: Appointment, now: Date = new Date()): boolean {
  return canCancel(appointment, now) && !appointment.rescheduledAt && !!appointment.professional;
}

function finDe(appointment: Appointment): number {
  return Date.parse(appointment.scheduledAt) + appointment.durationMinutes * 60_000;
}

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * `2026-09-03` + `09:30` → `jue 3 sep · 09:30`. Con el mes: en una lista que
 * cruza meses, "jue 3" no dice cuál.
 *
 * Sale de `date`/`startTime`, que ya son la hora local del turno, y el día de la
 * semana se calcula en UTC sobre esa fecha: calcularlo con la zona del teléfono
 * podría correrlo un día para quien viaja.
 */
export function formatShortDay(date: string, startTime: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const dia = DIAS[new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1)).getUTCDay()];
  return `${dia} ${d} ${MESES[(m ?? 1) - 1]} · ${startTime}`;
}

const DIAS_LARGOS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES_LARGOS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** `2026-10-21` → `miércoles 21 de octubre`, para el detalle del turno. */
export function formatLongDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const dia = DIAS_LARGOS[new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1)).getUTCDay()];
  return `${dia} ${d} de ${MESES_LARGOS[(m ?? 1) - 1]}`;
}

/**
 * `2026-09-03` + `09:30` → `jueves 3 de septiembre a las 09:30`, para meterlo en
 * una oración ("Tu turno del jueves 3 de septiembre a las 09:30 con…"). El
 * formato corto de las tarjetas ("jue 3 sep · 09:30") se lee como un rótulo, no
 * como parte de una frase.
 */
export function formatSentenceDay(date: string, startTime: string): string {
  return `${formatLongDay(date)} a las ${startTime}`;
}

/**
 * Cuándo es un turno, dicho como se habla: "en 40 minutos", "hoy a las 15:00",
 * "mañana a las 09:30" o "el jueves 3 de septiembre a las 09:30".
 *
 * Compara días de calendario en Argentina, no horas: a las 23:00, un turno a
 * las 08:00 es "mañana" aunque falten nueve horas, y uno a 30 horas puede ser
 * pasado mañana.
 */
export function whenIs(appointment: Appointment, now: Date = new Date()): string {
  const minutos = Math.ceil((Date.parse(appointment.scheduledAt) - now.getTime()) / 60_000);
  if (minutos > 0 && minutos < 60) {
    return minutos <= 1 ? 'en menos de un minuto' : `en ${minutos} minutos`;
  }
  if (appointment.date === diaArgentino(now)) return `hoy a las ${appointment.startTime}`;
  if (appointment.date === diaArgentino(now, 1)) return `mañana a las ${appointment.startTime}`;
  return `el ${formatSentenceDay(appointment.date, appointment.startTime)}`;
}

/** `2026-10` → `Octubre 2026`, el título de cada mes en "Mis turnos". */
export function formatMonth(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const mes = MESES_LARGOS[(m ?? 1) - 1] ?? '';
  return `${mes.charAt(0).toUpperCase()}${mes.slice(1)} ${y}`;
}

/**
 * `18500` → `$18.500`; `9250.5` → `$9.250,50`. A mano y no con `Intl`, por lo
 * mismo que la hora. Siempre en pesos: hoy la plataforma cobra solo en ARS (el
 * `currency` de turnos y pagos es `ARS` por defecto en el backend).
 */
export function formatPrice(amount: number): string {
  const centavos = Math.round(amount * 100);
  const enteros = Math.trunc(centavos / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const resto = Math.abs(centavos % 100);
  return resto === 0 ? `$${enteros}` : `$${enteros},${resto.toString().padStart(2, '0')}`;
}

/**
 * Lo que anuncia el lector de pantalla al tocar un turno (ENG-304). Antes todos
 * decían «Ver el turno con Ana García» y no se distinguían entre sí.
 */
export function openAppointmentLabel(appointment: Appointment): string {
  return `Ver el turno con ${professionalName(appointment)}, el ${formatSentenceDay(
    appointment.date,
    appointment.startTime,
  )}`;
}

export function professionalName(appointment: Appointment): string {
  const p = appointment.professional;
  // Es una consulta médica: perder el nombre es mejor que perder el turno.
  return p ? `${p.firstName} ${p.lastName}` : 'Profesional sin nombre cargado';
}
