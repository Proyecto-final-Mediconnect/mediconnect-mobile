import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { avisosDemo } from '../../../test/fixtures/notifications';
import { API_URL } from '../../../test/msw-server';
import { renderApp } from '../../../test/render-app';

/** La campanita de avisos en la app, la misma que la web (ENG-69). */

async function abrirAvisos(...respuestas: Parameters<typeof renderApp>): Promise<void> {
  await renderApp(...respuestas);
  fireEvent.click(await screen.findByRole('button', { name: /^Avisos/ }));
  await screen.findByRole('heading', { name: 'Avisos' });
  // El desplegable, no otra pantalla: el inicio sigue debajo.
  expect(screen.getByRole('heading', { name: /^Buen/ })).toBeInTheDocument();
}

describe('Avisos (ENG-69)', () => {
  it('la campanita del inicio dice cuántos avisos hay sin leer', async () => {
    await renderApp();

    const campanita = await screen.findByRole('button', { name: 'Avisos, 2 sin leer' });
    // El número se busca dentro de la campanita: el inicio puede mostrar otro
    // "2" según la fecha, y entonces `getByText` encuentra dos.
    expect(within(campanita).getByText('2')).toBeInTheDocument();
  });

  it('sin avisos sin leer, la campanita no muestra número', async () => {
    await renderApp(
      http.get(`${API_URL}/notifications/me`, () =>
        HttpResponse.json({ unreadCount: 0, notifications: [] }),
      ),
    );

    expect(await screen.findByRole('button', { name: 'Avisos' })).toBeInTheDocument();
  });

  it('despliega los avisos con su texto y cuándo llegaron, los sin leer marcados', async () => {
    await abrirAvisos();

    expect(screen.getByText('2 sin leer')).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: /^Sin leer: Abrieron tu MediPass\. Alguien que dijo ser/,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /^Sin leer: Pago acreditado\./ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Publicamos tu reseña\./ })).toBeInTheDocument();
    expect(screen.getByText('recién')).toBeInTheDocument();
    expect(screen.getByText('hace 1 hora')).toBeInTheDocument();
  });

  it('el acceso al MediPass lleva a donde se le puede cortar, y queda leído', async () => {
    await abrirAvisos();

    fireEvent.click(screen.getByRole('button', { name: /Abrieron tu MediPass/ }));

    expect(await screen.findByText('Dra. Valeria Ocampo')).toBeInTheDocument();
    await waitFor(() => expect(avisosDemo.bandeja().unreadCount).toBe(1));
  });

  it('el aviso de un turno lleva al detalle de ese turno', async () => {
    await abrirAvisos();

    fireEvent.click(screen.getByRole('button', { name: /Pago acreditado/ }));

    expect(await screen.findByText('Tu turno')).toBeInTheDocument();
    expect(screen.getAllByText(/Martín Olivares/).length).toBeGreaterThan(0);
  });

  it('tocar afuera lo cierra', async () => {
    await abrirAvisos();

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar avisos' }));

    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Avisos' })).not.toBeInTheDocument(),
    );
  });

  it('sin avisos lo dice', async () => {
    await abrirAvisos(
      http.get(`${API_URL}/notifications/me`, () =>
        HttpResponse.json({ unreadCount: 0, notifications: [] }),
      ),
    );

    expect(screen.getByText('No tenés avisos todavía')).toBeInTheDocument();
  });

  it('si falla, muestra el error y deja reintentar', async () => {
    await abrirAvisos(
      http.get(`${API_URL}/notifications/me`, () => HttpResponse.json({}, { status: 500 })),
    );

    expect(await screen.findByText('No pudimos cargar tus avisos.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  });

  it('"Marcar todas como leídas" deja el contador en 0 (ENG-264)', async () => {
    await abrirAvisos();

    fireEvent.click(screen.getByRole('button', { name: 'Marcar todas como leídas' }));

    await waitFor(() => expect(avisosDemo.bandeja().unreadCount).toBe(0));
    expect(screen.queryByText('2 sin leer')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Marcar todas como leídas' }),
    ).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Avisos' })).toBeInTheDocument();
  });
});
