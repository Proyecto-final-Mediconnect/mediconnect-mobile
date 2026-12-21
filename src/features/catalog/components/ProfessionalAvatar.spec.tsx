import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { perfilDe } from '../../../test/fixtures/catalog';
import { API_URL, server } from '../../../test/msw-server';
import { iniciarSesionGuardada } from '../../../test/session';
import { ProfessionalAvatar } from './ProfessionalAvatar';

/** ENG-302: el avatar de un turno, que llega sin foto, la busca en el perfil. */

function renderAvatar(professional: Parameters<typeof ProfessionalAvatar>[0]['professional']) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ProfessionalAvatar professional={professional} />
    </QueryClientProvider>,
  );
}

const ANA = { id: 'pro-ocampo', firstName: 'Ana', lastName: 'García' };

describe('ProfessionalAvatar (ENG-302)', () => {
  beforeEach(async () => {
    await iniciarSesionGuardada();
  });

  it('si la foto no vino, la toma del perfil público y deja de mostrar las iniciales', async () => {
    const pedidos: string[] = [];
    server.use(
      http.get(`${API_URL}/professionals/:id`, ({ params }) => {
        pedidos.push(String(params.id));
        return HttpResponse.json({
          ...perfilDe('pro-ocampo'),
          photoUrl: 'https://fotos.mediconnect.test/ana.jpg',
        });
      }),
    );

    renderAvatar(ANA);

    expect(screen.getByText('AG')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('AG')).not.toBeInTheDocument());
    expect(pedidos).toEqual(['pro-ocampo']);
  });

  it('si el perfil no tiene foto, o falla, quedan las iniciales', async () => {
    let pedidos = 0;
    server.use(
      http.get(`${API_URL}/professionals/:id`, () => {
        pedidos += 1;
        return HttpResponse.json({ message: 'Ese profesional no existe.' }, { status: 404 });
      }),
    );

    renderAvatar(ANA);

    await waitFor(() => expect(pedidos).toBe(1));
    expect(screen.getByText('AG')).toBeInTheDocument();
  });

  it('con la foto ya resuelta (null o una URL) no pide nada', () => {
    // Sin handler: un pedido haría fallar el test.
    renderAvatar({ ...ANA, photoUrl: null });

    expect(screen.getByText('AG')).toBeInTheDocument();
  });
});
