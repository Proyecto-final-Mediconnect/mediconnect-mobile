import { describe, expect, it } from 'vitest';
import { withDeadlines } from '../../../test/fixtures/deadlines';

import type { Appointment } from '../types';
import { agendaSections, filterAgenda, inPeriod, EMPTY_AGENDA_FILTERS } from './agenda';

const AHORA = new Date('2026-10-21T15:00:00Z'); // 21/10, 12:00 en Argentina

function turno(id: string, date: string, status: string, apellido = 'García'): Appointment {
  return withDeadlines({
    id,
    scheduledAt: `${date}T13:00:00Z`,
    date,
    startTime: '10:00',
    durationMinutes: 30,
    price: 10_000,
    currency: 'ARS',
    status,
    professional: { id: 'p', firstName: 'Ana', lastName: apellido },
    patient: null,
  });
}

describe('agendaSections', () => {
  it('pone arriba los próximos vigentes y después un grupo por mes, del más nuevo al más viejo', () => {
    const secciones = agendaSections(
      [
        turno('viejo', '2026-08-10', 'COMPLETADO'),
        turno('prox2', '2026-10-30', 'CONFIRMADO'),
        turno('prox1', '2026-10-25', 'RESERVADO_SIN_PAGAR'),
        turno('reciente', '2026-10-02', 'COMPLETADO'),
      ],
      AHORA,
    );

    expect(secciones.map((s) => s.title)).toEqual(['Próximos', 'Octubre 2026', 'Agosto 2026']);
    expect(secciones[0]?.data.map((t) => t.id)).toEqual(['prox1', 'prox2']);
    expect(secciones[0]?.kind).toBe('card');
    expect(secciones[1]?.kind).toBe('row');
  });

  it('un cancelado de la semana que viene no va a "Próximos": va a su mes', () => {
    const secciones = agendaSections([turno('c', '2026-10-28', 'CANCELADO')], AHORA);

    expect(secciones.map((s) => s.title)).toEqual(['Octubre 2026']);
  });
});

describe('filtros', () => {
  it('"Este mes" y "Mes pasado" usan el mes del calendario', () => {
    expect(inPeriod(turno('a', '2026-10-01', 'COMPLETADO'), 'este-mes', AHORA)).toBe(true);
    expect(inPeriod(turno('a', '2026-09-30', 'COMPLETADO'), 'este-mes', AHORA)).toBe(false);
    expect(inPeriod(turno('a', '2026-09-30', 'COMPLETADO'), 'mes-pasado', AHORA)).toBe(true);
  });

  it('"Últimos 3 meses" incluye este mes y los dos anteriores, y cruza el año', () => {
    const enero = new Date('2026-01-15T15:00:00Z');
    expect(inPeriod(turno('a', '2025-11-03', 'COMPLETADO'), 'ultimos-3-meses', enero)).toBe(true);
    expect(inPeriod(turno('a', '2025-10-31', 'COMPLETADO'), 'ultimos-3-meses', enero)).toBe(false);
  });

  it('busca por profesional sin importar tildes y filtra por estado', () => {
    const lista = [
      turno('a', '2026-10-01', 'COMPLETADO', 'Muñoz'),
      turno('b', '2026-10-02', 'CANCELADO', 'Muñoz'),
      turno('c', '2026-10-03', 'LIBERADO', 'Pérez'),
    ];

    expect(
      filterAgenda(lista, { ...EMPTY_AGENDA_FILTERS, search: 'munoz' }, AHORA).map((t) => t.id),
    ).toEqual(['a', 'b']);
    expect(
      filterAgenda(lista, { ...EMPTY_AGENDA_FILTERS, status: 'cancelados' }, AHORA).map(
        (t) => t.id,
      ),
    ).toEqual(['b']);
  });
});

describe('liberados y orden del historial', () => {
  const ahora = new Date('2026-11-14T15:00:00Z');
  const t = (id: string, status: string, scheduledAt: string) =>
    ({
      id,
      status,
      scheduledAt,
      date: scheduledAt.slice(0, 10),
      startTime: '10:00',
      durationMinutes: 30,
      professional: { firstName: 'Ana', lastName: 'García' },
    }) as unknown as Appointment;
  const turnos = [
    t('a', 'COMPLETADO', '2026-10-01T13:00:00Z'),
    t('b', 'LIBERADO', '2026-10-05T13:00:00Z'),
    t('c', 'CANCELADO', '2026-09-10T13:00:00Z'),
  ];

  it('sin filtro de estado no muestra los liberados; con su filtro, sí', () => {
    expect(filterAgenda(turnos, EMPTY_AGENDA_FILTERS, ahora).map((a) => a.id)).toEqual(['a', 'c']);
    expect(
      filterAgenda(turnos, { ...EMPTY_AGENDA_FILTERS, status: 'liberados' }, ahora).map(
        (a) => a.id,
      ),
    ).toEqual(['b']);
  });

  it('el historial se ordena de lo más reciente a lo más viejo, o al revés', () => {
    const ids = (order: 'recientes' | 'antiguos') =>
      agendaSections(turnos, ahora, order).flatMap((s) => s.data.map((a) => a.id));
    expect(ids('recientes')).toEqual(['b', 'a', 'c']);
    expect(ids('antiguos')).toEqual(['c', 'a', 'b']);
  });
});

describe('atajos de fecha (ENG-294)', () => {
  // AHORA = miércoles 21/10/2026.
  const turnos = [
    turno('lun', '2026-10-19', 'COMPLETADO'),
    turno('hoy', '2026-10-21', 'CONFIRMADO'),
    turno('dom', '2026-10-25', 'CONFIRMADO'),
    turno('mar', '2026-10-27', 'CONFIRMADO'),
  ];
  const ids = (period: (typeof EMPTY_AGENDA_FILTERS)['period']) =>
    filterAgenda(turnos, { ...EMPTY_AGENDA_FILTERS, period }, AHORA).map((t) => t.id);

  it('hoy, esta semana (lunes a domingo) y próximos 7 días', () => {
    expect(ids('hoy')).toEqual(['hoy']);
    expect(ids('esta-semana')).toEqual(['lun', 'hoy', 'dom']);
    expect(ids('proximos-7-dias')).toEqual(['hoy', 'dom', 'mar']);
  });
});
