import { describe, expect, it } from 'vitest';

import { googleCalendarUrl } from './google-calendar';

describe('googleCalendarUrl', () => {
  it('lleva el horario del turno y la contraparte', () => {
    const url = googleCalendarUrl(
      { scheduledAt: '2026-12-15T13:00:00.000Z', durationMinutes: 30 },
      'Ana Gómez',
    );

    expect(url).toContain('dates=20261215T130000Z/20261215T133000Z');
    expect(url).toContain(encodeURIComponent('Consulta con Ana Gómez — MediConnect'));
  });
});
