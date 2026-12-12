/**
 * Tipos del MediPass (EP-05): el contrato de la API, el mismo que consume la
 * web (ENG-72, ENG-74, ENG-75, ENG-103).
 */

/**
 * Qué parte de la historia clínica ve quien accede. Todavía no hay forma de
 * elegirlo (ENG-149): hoy el consultante ve solo el bloque vital.
 *
 * El orden va de lo que salva una vida a lo que es privacidad pura.
 */
export type EmergencyScope = 'VITAL' | 'CONDICIONES' | 'NOTAS' | 'ESTUDIOS';

/** `GET /medipass/me`: el código vigente del paciente (ENG-72). */
export interface MediPassCode {
  codigo: string;
  /** ISO-8601: cuándo deja de valer y hay que pedir el siguiente. */
  expiraEl: string;
}

/**
 * Un acceso abierto ahora sobre el MediPass (`GET /medipass/me/accesses`,
 * ENG-74). El backend ya filtra los vencidos y los revocados.
 */
export interface MediPassAccess {
  /** El id de la sesión: es lo que se manda para cortarla (ENG-75). */
  id: string;
  /** El nombre que dio quien escaneó el código. */
  consultante: string;
  /** Obligatoria desde ENG-139; los accesos viejos pueden no tenerla. */
  matricula: string | null;
  /** Entró con su cuenta de profesional validado (ENG-139). */
  verificada?: boolean;
  /** ISO-8601. */
  desde: string;
  /** ISO-8601: cuándo se corta sola (ENG-104). */
  expiraEl: string;
  minutosRestantes: number;
  /** Por dónde entró: el código o la tarjeta de emergencia (ENG-176). */
  origen?: 'CODIGO' | 'TARJETA';
}

/** `GET /medipass/me/emergency-card`: si hay una tarjeta activa. Nunca el token (ENG-176). */
export interface EmergencyCardStatus {
  activa: boolean;
  creadaEl: string | null;
}

/** `POST /medipass/me/emergency-card`: la tarjeta recién generada. El token llega una sola vez. */
export interface EmergencyCardCreated {
  tarjeta: string;
  creadaEl: string;
}

/**
 * El bloque vital (ENG-103), lo único que ve quien escanea el código.
 *
 * Los opcionales son los que el paciente puede no tener cargados todavía
 * (ENG-136): la pantalla los omite en vez de mostrar un hueco.
 */
export interface VitalBlock {
  nombre: string;
  edad?: number | null;
  sexo?: string | null;
  grupoSanguineo?: string | null;
  pais?: string | null;
  alergias?: { que: string; gravedad: string }[] | null;
  medicacion?: { droga: string; dosis: string; nota?: string | null }[] | null;
  condiciones?: { nombre: string; codigo: string }[] | null;
  contacto?: { nombre: string; vinculo: string; telefono: string } | null;
}

/**
 * Qué bloques ve un consultante externo (`GET`/`PUT /medipass/me/scope`,
 * ENG-149). Sin configurar, todos. El nombre y la edad siempre se ven.
 */
export interface MediPassScope {
  grupoSanguineo: boolean;
  alergias: boolean;
  medicacion: boolean;
  condiciones: boolean;
  contacto: boolean;
}

/** Cómo quedó un acceso del historial (ENG-76). */
export type MediPassHistoryStatus = 'ACTIVO' | 'VENCIDO' | 'REVOCADO';

/** Un acceso de un consultante al MediPass, con lo que miró (`GET /medipass/me/historial`). */
export interface MediPassHistoryEntry {
  sesionId: string;
  consultante: { nombre: string | null; matricula: string | null; verificada?: boolean };
  /** Opcional por compatibilidad con un backend anterior a ENG-176. */
  origen?: 'CODIGO' | 'TARJETA';
  /** ISO-8601. */
  inicio: string;
  vence: string;
  revocadoEl: string | null;
  estado: MediPassHistoryStatus;
  vistas: { recurso: string | null; etiqueta: string; el: string }[];
}

/** Una página del historial, del más reciente al más viejo. */
export interface MediPassHistory {
  accesos: MediPassHistoryEntry[];
  pagina: number;
  hayMas: boolean;
}
