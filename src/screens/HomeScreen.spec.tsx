import { fireEvent, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { __abiertas } from '../../test-stubs/expo-web-browser';
import { API_URL } from '../test/msw-server';
import { renderApp } from '../test/render-app';

describe('Inicio', () => {
  it('saluda por nombre, según la hora', async () => {
    await renderApp();

    expect(
      screen.getByRole('heading', { name: /^(Buen día|Buenas tardes|Buenas noches), Marina$/ }),
    ).toBeInTheDocument();
  });

  // Los datos de ejemplo traen, después de la próxima consulta, el turno sin
  // pagar con Aliaga y el de la noche con Olivares; el cancelado no va.
  it('lista los turnos que siguen y lleva a "Mis turnos"', async () => {
    await renderApp();

    expect(await screen.findByText('DESPUÉS')).toBeInTheDocument();
    expect(screen.getAllByText('Martín Olivares').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Ver todos' }));
    expect(await screen.findByRole('heading', { name: 'Mis turnos' })).toBeVisible();
  });

  it('ofrece volver a consultar con quien ya lo atendió', async () => {
    await renderApp();

    expect(
      await screen.findByRole('button', { name: 'Volver a consultar con Ana García' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Volver a consultar con Valeria Ocampo' }),
    ).toBeInTheDocument();
  });

  // Los datos de ejemplo traen una consulta a los 8 minutos: la sala abre 10
  // antes, así que el botón tiene que estar.
  it('con la consulta por empezar ofrece entrar a la sala', async () => {
    await renderApp();

    expect(await screen.findByRole('button', { name: 'Entrar a la sala' })).toBeInTheDocument();
    expect(screen.getAllByText('Valeria Ocampo').length).toBeGreaterThan(0);
  });

  it('sin nadie mirando el MediPass, debajo del saludo no hay nada', async () => {
    await renderApp(http.get(`${API_URL}/medipass/me/accesses`, () => HttpResponse.json([])));

    expect(screen.queryByText(/viendo tu MediPass/)).not.toBeInTheDocument();
  });

  it('debajo del saludo avisa solo si alguien está viendo el MediPass ahora', async () => {
    await renderApp();

    // Los datos de ejemplo traen dos accesos vigentes.
    expect(
      await screen.findByText('2 personas están viendo tu MediPass ahora.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Tu próximo turno es/)).not.toBeInTheDocument();
  });

  it('avisa del turno que falta pagar', async () => {
    await renderApp();

    expect(await screen.findByText(/con Tomás Aliaga todavía no está pagado/)).toBeInTheDocument();
  });

  // Cada lectura de la HC queda auditada: abrir la app no puede ser una.
  it('no muestra contenido de la historia clínica', async () => {
    await renderApp();
    await screen.findByRole('button', { name: 'Entrar a la sala' });

    expect(screen.queryByText(/Enalapril/)).not.toBeInTheDocument();
  });

  // Sin los turnos no se sabe si hay una consulta por empezar.
  it('si no se pudieron cargar los turnos lo dice, en vez de decir que no hay', async () => {
    await renderApp(
      http.get(`${API_URL}/appointments/me`, () =>
        HttpResponse.json({ message: 'No se pudieron cargar tus turnos.' }, { status: 500 }),
      ),
    );

    expect(await screen.findByText('No se pudieron cargar tus turnos.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
    expect(screen.queryByText('No tenés turnos próximos')).not.toBeInTheDocument();
  });

  it('"Entrar a la sala" abre la sala de la próxima consulta (ENG-131)', async () => {
    await renderApp(
      http.post(`${API_URL}/appointments/turno-sala/video`, () =>
        HttpResponse.json({
          appointmentId: 'turno-sala',
          role: 'PACIENTE',
          roomUrl: 'https://mediconnect.daily.co/turno-sala?t=token',
          expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
          counterpart: { firstName: 'Valeria', lastName: 'Ocampo' },
          recording: { enabled: false, mode: 'off' },
        }),
      ),
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Entrar a la sala' }));

    await waitFor(() =>
      expect(__abiertas).toEqual(['https://mediconnect.daily.co/turno-sala?t=token']),
    );
  });

  describe('pedido de reseña (ENG-190)', () => {
    const PENDIENTE = {
      appointmentId: '3f2b8c1a-5d4e-4f6a-9b7c-1e2d3c4b5a69',
      scheduledAt: '2026-11-20T15:00:00.000Z',
      professional: { id: 'pro-1', firstName: 'Ana', lastName: 'García', photoUrl: null },
    };

    it('muestra la tarjeta y la cruz la descarta', async () => {
      let pendientes = [PENDIENTE];
      let descartado: string | null = null;
      await renderApp(
        http.get(`${API_URL}/reviews/pending`, () => HttpResponse.json(pendientes)),
        http.post(`${API_URL}/reviews/pending/:id/dismiss`, ({ params }) => {
          descartado = String(params.id);
          pendientes = [];
          return new HttpResponse(null, { status: 204 });
        }),
      );

      expect(await screen.findByText('CALIFICÁ TU CONSULTA')).toBeInTheDocument();
      fireEvent.click(
        screen.getByRole('button', { name: 'No calificar la consulta con Ana García' }),
      );

      await waitFor(() =>
        expect(screen.queryByText('CALIFICÁ TU CONSULTA')).not.toBeInTheDocument(),
      );
      expect(descartado).toBe(PENDIENTE.appointmentId);
    });

    it('sin pendientes no muestra nada', async () => {
      await renderApp();
      await screen.findByText('DESPUÉS');
      expect(screen.queryByText('CALIFICÁ TU CONSULTA')).not.toBeInTheDocument();
    });
  });

  // ENG-198: los mismos números que la web, y cada tarjeta lleva a su detalle.
  it('muestra el resumen del período y lleva a los turnos', async () => {
    await renderApp();

    expect(await screen.findByText('TU RESUMEN')).toBeInTheDocument();
    // El título aparece mientras el resumen todavía carga: hay que esperar los
    // números, no darlos por llegados (fallaba en CI cuando la respuesta tardaba).
    expect(await screen.findByRole('button', { name: 'Pagaste: $54.000' })).toBeInTheDocument();
    expect(screen.getByText('Por 4 turnos · 1 pendiente')).toBeInTheDocument();
    expect(screen.getByText('2 al MediPass · 5 a tu historia')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Consultas realizadas: 3' }));
    expect(await screen.findByRole('heading', { name: 'Mis turnos' })).toBeVisible();
  });

  it('cambia de período y pide el año en curso', async () => {
    let pedido = '';
    await renderApp(
      http.get(`${API_URL}/patients/me/summary`, ({ request }) => {
        pedido = new URL(request.url).searchParams.get('from') ?? '';
        return HttpResponse.json({
          from: pedido,
          to: '2026-11-14',
          currency: 'ARS',
          consultas: { realizadas: 0, profesionales: 0 },
          pagos: { pagado: 0, reembolsado: 0, neto: 0, turnos: 0, porVenir: 0 },
          accesos: { medipass: 0, historiaClinica: 0, total: 0 },
        });
      }),
    );

    expect(await screen.findByText(/Sin actividad en los últimos 30 días/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Este año' }));
    await waitFor(() => expect(pedido).toMatch(/^\d{4}-01-01$/));
    expect(await screen.findByText(/Sin actividad este año/)).toBeInTheDocument();
  });

  it('la próxima consulta y las filas de "Después" abren el detalle del turno', async () => {
    await renderApp();

    fireEvent.click(
      await screen.findByRole('button', { name: /^Ver el turno con Valeria Ocampo, el / }),
    );
    expect(await screen.findByText('Cancelar el turno')).toBeInTheDocument();
  });

  it('una fila de "Después" abre su turno', async () => {
    await renderApp();

    fireEvent.click(
      (
        await screen.findAllByRole('button', { name: /^Ver el turno con Martín Olivares, el / })
      )[0]!,
    );
    expect(await screen.findByText('Cancelar el turno')).toBeInTheDocument();
  });
});
