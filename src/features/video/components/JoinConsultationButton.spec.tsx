import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Linking } from 'react-native';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { __abiertas, __control } from '../../../../test-stubs/expo-web-browser';
import { API_URL, server } from '../../../test/msw-server';
import { iniciarSesionGuardada } from '../../../test/session';
import type { RecordingConsent, VideoConsultationAccess } from '../types';
import { JoinConsultationButton } from './JoinConsultationButton';

const TURNO = '3f2b8c1a-5d4e-4f6a-9b7c-1e2d3c4b5a69';
const SALA = 'https://mediconnect.daily.co/consulta-1?t=token-del-paciente';

function acceso(overrides: Partial<VideoConsultationAccess> = {}): VideoConsultationAccess {
  return {
    appointmentId: TURNO,
    role: 'PACIENTE',
    roomUrl: SALA,
    expiresAt: '2026-10-01T22:00:00.000Z',
    counterpart: { firstName: 'Valeria', lastName: 'Ocampo' },
    recording: { enabled: false, mode: 'off' },
    ...overrides,
  };
}

const TEXTO = ['Se graba solo el audio.', 'Es opcional: podés entrar sin grabación.'];

function consentimiento(overrides: Partial<RecordingConsent> = {}): RecordingConsent {
  return {
    available: true,
    version: '2026-12-10',
    text: TEXTO,
    status: 'PENDING',
    canChange: true,
    recording: false,
    ...overrides,
  };
}

function consentimientoQueResponde(respuesta: () => Response): void {
  server.use(http.get(`${API_URL}/appointments/${TURNO}/recording-consent`, respuesta));
}

// Por defecto no hay nada que preguntar: el entorno no graba.
beforeEach(() => {
  consentimientoQueResponde(() => HttpResponse.json(consentimiento({ available: false })));
});

function salaQueResponde(respuesta: () => Response): void {
  server.use(http.post(`${API_URL}/appointments/${TURNO}/video`, respuesta));
}

async function montar(): Promise<QueryClient> {
  await iniciarSesionGuardada();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <JoinConsultationButton appointmentId={TURNO} />
    </QueryClientProvider>,
  );
  return queryClient;
}

describe('Entrar a la sala (ENG-131)', () => {
  it('pide la sala del turno y la abre en el navegador', async () => {
    salaQueResponde(() => HttpResponse.json(acceso()));
    await montar();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar a la sala' }));

    await waitFor(() => expect(__abiertas).toEqual([SALA]));
  });

  it('si no hay navegador in-app, la abre con el del sistema', async () => {
    salaQueResponde(() => HttpResponse.json(acceso()));
    const sistema = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    __control.fallarProxima = true;
    await montar();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar a la sala' }));

    await waitFor(() => expect(sistema).toHaveBeenCalledWith(SALA));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    sistema.mockRestore();
  });

  it('si no se puede abrir de ninguna forma, lo dice', async () => {
    salaQueResponde(() => HttpResponse.json(acceso()));
    const sistema = vi.spyOn(Linking, 'openURL').mockRejectedValue(new Error('sin navegador'));
    __control.fallarProxima = true;
    await montar();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar a la sala' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos abrir el navegador');
    sistema.mockRestore();
  });

  // El backend tiene la última palabra sobre la ventana de la sala.
  it('muestra el mensaje del backend si la sala no está abierta', async () => {
    salaQueResponde(() =>
      HttpResponse.json(
        { message: 'La sala se abre 10 minutos antes del turno.' },
        { status: 409 },
      ),
    );
    await montar();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar a la sala' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La sala se abre 10 minutos antes del turno.',
    );
    expect(__abiertas).toEqual([]);
  });

  // El paciente no puede enterarse de la grabación adentro de la sala.
  it('si la consulta se graba, avisa y entra solo si el paciente confirma', async () => {
    consentimientoQueResponde(() =>
      HttpResponse.json(consentimiento({ status: 'GRANTED', canChange: false, recording: true })),
    );
    salaQueResponde(() =>
      HttpResponse.json(acceso({ recording: { enabled: true, mode: 'browser' } })),
    );
    await montar();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar a la sala' }));

    expect(await screen.findByText(/se graba el audio/i)).toBeInTheDocument();
    expect(__abiertas).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Entrar a la sala' }));
    expect(__abiertas).toEqual([SALA]);
  });

  it('"Ahora no" no entra a la sala', async () => {
    consentimientoQueResponde(() =>
      HttpResponse.json(consentimiento({ status: 'GRANTED', canChange: false, recording: true })),
    );
    salaQueResponde(() =>
      HttpResponse.json(acceso({ recording: { enabled: true, mode: 'browser' } })),
    );
    await montar();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar a la sala' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ahora no' }));

    expect(screen.getByRole('button', { name: 'Entrar a la sala' })).toBeInTheDocument();
    expect(__abiertas).toEqual([]);
  });

  // La URL lleva un meeting token: no puede quedar en la caché de consultas.
  it('no guarda la URL de la sala en la caché', async () => {
    salaQueResponde(() => HttpResponse.json(acceso()));
    const queryClient = await montar();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar a la sala' }));
    await waitFor(() => expect(__abiertas).toEqual([SALA]));

    const cache = JSON.stringify(
      queryClient
        .getQueryCache()
        .getAll()
        .map((q) => q.state.data),
    );
    expect(cache).not.toContain('token-del-paciente');
  });
});

describe('Consentimiento de grabación antes de entrar (ENG-268)', () => {
  it('test_should_ask_with_backend_text_given_consent_pending', async () => {
    consentimientoQueResponde(() => HttpResponse.json(consentimiento()));
    salaQueResponde(() => HttpResponse.json(acceso()));
    await montar();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar a la sala' }));

    expect(
      await screen.findByText('¿Permitís grabar el audio de la consulta?'),
    ).toBeInTheDocument();
    expect(screen.getByText('Se graba solo el audio.')).toBeInTheDocument();
    expect(__abiertas).toEqual([]);
  });

  it('test_should_save_consent_and_enter_given_patient_accepts', async () => {
    let guardado: unknown = null;
    consentimientoQueResponde(() => HttpResponse.json(consentimiento()));
    server.use(
      http.put(`${API_URL}/appointments/${TURNO}/recording-consent`, async ({ request }) => {
        guardado = await request.json();
        return HttpResponse.json(consentimiento({ status: 'GRANTED', recording: true }));
      }),
    );
    salaQueResponde(() =>
      HttpResponse.json(acceso({ recording: { enabled: true, mode: 'browser' } })),
    );
    await montar();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar a la sala' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Permitir y entrar' }));

    // Acaba de decidir: entra directo, sin el aviso de grabación.
    await waitFor(() => expect(__abiertas).toEqual([SALA]));
    expect(guardado).toEqual({ accepted: true, version: '2026-12-10' });
  });

  it('test_should_save_decline_and_enter_given_patient_declines', async () => {
    let guardado: unknown = null;
    consentimientoQueResponde(() => HttpResponse.json(consentimiento()));
    server.use(
      http.put(`${API_URL}/appointments/${TURNO}/recording-consent`, async ({ request }) => {
        guardado = await request.json();
        return HttpResponse.json(consentimiento({ status: 'DECLINED' }));
      }),
    );
    salaQueResponde(() => HttpResponse.json(acceso()));
    await montar();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar a la sala' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Entrar sin grabación' }));

    await waitFor(() => expect(__abiertas).toEqual([SALA]));
    expect(guardado).toEqual({ accepted: false, version: '2026-12-10' });
  });

  it('test_should_ask_again_with_new_version_given_text_changed', async () => {
    let lecturas = 0;
    consentimientoQueResponde(() => {
      lecturas++;
      return HttpResponse.json(
        consentimiento(lecturas === 1 ? {} : { version: '2027-01-01', text: ['Texto nuevo.'] }),
      );
    });
    server.use(
      http.put(`${API_URL}/appointments/${TURNO}/recording-consent`, () =>
        HttpResponse.json({ message: 'El texto del consentimiento cambió.' }, { status: 409 }),
      ),
    );
    salaQueResponde(() => HttpResponse.json(acceso()));
    await montar();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar a la sala' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Permitir y entrar' }));

    expect(await screen.findByText('Texto nuevo.')).toBeInTheDocument();
    expect(__abiertas).toEqual([]);
  });

  it('test_should_show_previous_decision_given_patient_reenters', async () => {
    consentimientoQueResponde(() => HttpResponse.json(consentimiento({ status: 'DECLINED' })));
    salaQueResponde(() => HttpResponse.json(acceso()));
    await montar();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar a la sala' }));

    expect(await screen.findByText(/Tu decisión actual: sin grabación/)).toBeInTheDocument();
  });

  it('test_should_enter_without_asking_given_consent_check_fails', async () => {
    consentimientoQueResponde(() => HttpResponse.json({ message: 'error' }, { status: 500 }));
    salaQueResponde(() => HttpResponse.json(acceso()));
    await montar();

    fireEvent.click(screen.getByRole('button', { name: 'Entrar a la sala' }));

    await waitFor(() => expect(__abiertas).toEqual([SALA]));
  });
});
