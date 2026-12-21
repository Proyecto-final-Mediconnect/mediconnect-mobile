import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Alert, Linking } from 'react-native';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { __notifications } from '../../../test-stubs/expo-notifications';
import { excepcionesCapturadas } from '../../../test-stubs/sentry-react-native';
import { __secureStore } from '../../../test-stubs/expo-secure-store';
import { CONVERSACION_GARCIA, GARCIA_CHAT } from '../../test/fixtures/chat';
import { isViewingConversation } from '../../navigation/push-routing';
import { RootNavigator } from '../../navigation/RootNavigator';
import { API_URL, server } from '../../test/msw-server';
import { servirDatosDelPaciente } from '../../test/patient-api';
import { renderApp } from '../../test/render-app';
import { PACIENTE } from '../../test/session';
import { appointmentPushData, messagePushData } from './push';

/*
 * Push por mensajes nuevos (ENG-71), con la app entera: el permiso, el token en
 * el backend, el toque del aviso y el cierre de sesión.
 */

const AVISO = {
  tipo: 'NUEVO_MENSAJE',
  conversationId: CONVERSACION_GARCIA,
  contraparteId: GARCIA_CHAT.id,
  nombre: GARCIA_CHAT.nombre,
};

/** Registra lo que la app le pide al backend sobre los tokens de push. */
function backendDeTokens(): { registrados: unknown[]; borrados: string[] } {
  const registro = { registrados: [] as unknown[], borrados: [] as string[] };
  server.use(
    http.post(`${API_URL}/push-tokens`, async ({ request }) => {
      registro.registrados.push(await request.json());
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete(`${API_URL}/push-tokens/:token`, ({ params }) => {
      registro.borrados.push(decodeURIComponent(String(params.token)));
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return registro;
}

/** Cierra sesión desde el perfil y espera el ingreso. */
async function cerrarSesion(): Promise<void> {
  fireEvent.click(screen.getByRole('tab', { name: 'Perfil' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Sí, cerrar sesión' }));
  await screen.findByRole('heading', { name: 'Ingresá a tu cuenta' });
}

/** Contesta el diálogo que explica el permiso con el botón `respuesta`. */
function contestarExplicacion(respuesta: 'Activar' | 'Ahora no') {
  return vi.spyOn(Alert, 'alert').mockImplementation((_t, _m, botones) => {
    botones?.find((b) => b.text === respuesta)?.onPress?.();
  });
}

/**
 * Espía `Linking.openSettings`. React Native Web no lo trae: se agrega solo
 * para el test y se saca al terminar, así el `Linking` que comparten los demás
 * tests queda como estaba.
 */
function espiarAjustes() {
  const linking = Linking as { openSettings?: () => Promise<void> };
  const tenia = 'openSettings' in linking;
  linking.openSettings ??= async () => {};
  const espia = vi.spyOn(Linking, 'openSettings').mockResolvedValue();
  onTestFinished(() => {
    espia.mockRestore();
    if (!tenia) delete linking.openSettings;
  });
  return espia;
}

/** Vuelve a la app: React Native Web arma `AppState` con la visibilidad de la página. */
async function volverALaApp(): Promise<void> {
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((r) => setTimeout(r, 0));
  });
}

afterEach(() => {
  __notifications.reset();
  excepcionesCapturadas.length = 0;
  vi.restoreAllMocks();
});

describe('Notificaciones push (ENG-71)', () => {
  it('explica el permiso antes de pedirlo y registra el token del celular', async () => {
    const explicacion = contestarExplicacion('Activar');
    const backend = backendDeTokens();

    await renderApp();

    await waitFor(() =>
      expect(backend.registrados).toEqual([
        { token: 'ExponentPushToken[test-token-123]', platform: 'android' },
      ]),
    );
    expect(explicacion).toHaveBeenCalledWith(
      'Avisos de mensajes',
      expect.stringMatching(/quién te escribió, no lo que te escribió/),
      expect.any(Array),
      expect.any(Object),
    );
    expect(__notifications.state.requested).toBe(1);
  });

  it('con "Ahora no" no pide el permiso, no registra nada y no vuelve a preguntar', async () => {
    const explicacion = contestarExplicacion('Ahora no');
    const backend = backendDeTokens();

    await renderApp();
    await waitFor(() => expect(explicacion).toHaveBeenCalledTimes(1));

    expect(__notifications.state.requested).toBe(0);
    expect(backend.registrados).toEqual([]);
    expect(__secureStore.items.get('push-permiso-explicado')).toBe('1');
  });

  it('en Android 13+ el permiso arranca en "denied" pero se puede pedir: lo explica y lo pide', async () => {
    __notifications.state.status = 'denied';
    __notifications.state.canAskAgain = true;
    const explicacion = contestarExplicacion('Activar');
    const backend = backendDeTokens();

    await renderApp();

    await waitFor(() => expect(backend.registrados).toHaveLength(1));
    expect(explicacion).toHaveBeenCalledTimes(1);
    expect(__notifications.state.requested).toBe(1);
  });

  it('si el permiso está denegado, la app anda igual y no registra nada', async () => {
    __notifications.state.status = 'denied';
    __notifications.state.canAskAgain = false;
    const explicacion = contestarExplicacion('Activar');
    const backend = backendDeTokens();

    await renderApp();

    expect(explicacion).not.toHaveBeenCalled();
    expect(backend.registrados).toEqual([]);
  });

  it('tocar el aviso abre esa conversación', async () => {
    __notifications.state.status = 'denied';
    __notifications.state.canAskAgain = false;

    await renderApp();
    act(() => __notifications.tap(AVISO));

    expect(await screen.findByRole('heading', { name: 'Ana García' })).toBeInTheDocument();
  });

  it('el aviso que abrió la app lleva a su conversación al terminar de cargar', async () => {
    __notifications.state.status = 'denied';
    __notifications.state.canAskAgain = false;
    __notifications.state.lastResponse = {
      notification: { request: { content: { data: AVISO } } },
    };

    await renderApp();

    expect(await screen.findByRole('heading', { name: 'Ana García' })).toBeInTheDocument();
    // Ya usado: abrir la app de nuevo desde el ícono no vuelve a este chat.
    expect(__notifications.state.lastResponse).toBeNull();
  });

  it('cerrar sesión borra el token del backend antes de soltar la sesión', async () => {
    contestarExplicacion('Activar');
    const backend = backendDeTokens();

    await renderApp();
    await waitFor(() => expect(backend.registrados).toHaveLength(1));

    await cerrarSesion();

    await waitFor(() => expect(backend.borrados).toEqual(['ExponentPushToken[test-token-123]']));
  });

  it('si el registro falló al abrir la app, cerrar sesión igual borra el token del celular', async () => {
    // El backend puede tener el token de una sesión anterior en este celular.
    __notifications.state.status = 'granted';
    const backend = backendDeTokens();
    server.use(http.post(`${API_URL}/push-tokens`, () => HttpResponse.error()));
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await renderApp();
    await cerrarSesion();

    await waitFor(() => expect(backend.borrados).toEqual(['ExponentPushToken[test-token-123]']));
  });

  it('sin el permiso concedido, cerrar sesión no le pide nada al backend', async () => {
    __notifications.state.status = 'denied';
    __notifications.state.canAskAgain = false;
    const backend = backendDeTokens();

    await renderApp();
    await cerrarSesion();

    expect(backend.borrados).toEqual([]);
  });

  it('el aviso de una sesión anterior no lleva al próximo que ingresa a esa conversación', async () => {
    __notifications.state.status = 'denied';
    __notifications.state.canAskAgain = false;
    // La app se abre desde el aviso, pero no hay sesión guardada.
    __notifications.state.lastResponse = {
      notification: { request: { content: { data: AVISO } } },
    };
    servirDatosDelPaciente();
    server.use(
      http.post(`${API_URL}/auth/mobile/login`, () =>
        HttpResponse.json({
          user: { id: PACIENTE.id, email: PACIENTE.email },
          accessToken: 'access-login',
          refreshToken: 'refresh-login',
        }),
      ),
      http.get(`${API_URL}/me`, () => HttpResponse.json(PACIENTE)),
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <RootNavigator />
      </QueryClientProvider>,
    );

    await screen.findByRole('heading', { name: 'Ingresá a tu cuenta' });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: PACIENTE.email } });
    fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'Password1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ingresar' }));

    await screen.findByRole('heading', { name: /^Buen/ });
    expect(screen.queryByRole('heading', { name: 'Ana García' })).not.toBeInTheDocument();
    expect(__notifications.state.lastResponse).toBeNull();
  });
});

describe('qué avisos se entienden y cuándo se muestran', () => {
  it('solo se entiende el aviso de mensaje con todos sus datos', () => {
    expect(messagePushData(AVISO)).toEqual(AVISO);
    expect(messagePushData({ ...AVISO, tipo: 'OTRO' })).toBeNull();
    expect(messagePushData({ tipo: 'NUEVO_MENSAJE' })).toBeNull();
    expect(messagePushData(null)).toBeNull();
  });

  it('test_should_open_appointment_given_expired_reservation_push (ENG-295)', () => {
    const data = { tipo: 'RESERVA_VENCIDA', appointmentId: 'turno-1' };

    expect(appointmentPushData(data)).toEqual(data);
  });

  it('con la app abierta en esa conversación el aviso no se muestra; en otra pantalla sí', async () => {
    const enElChat = { name: 'Conversacion', params: { conversationId: CONVERSACION_GARCIA } };

    expect(isViewingConversation(enElChat, CONVERSACION_GARCIA)).toBe(true);
    expect(isViewingConversation(enElChat, 'otra')).toBe(false);
    expect(isViewingConversation({ name: 'Inicio' }, CONVERSACION_GARCIA)).toBe(false);

    const decidir = await __notifications.state.handler!.handleNotification({
      request: { content: { data: AVISO } },
    });
    // Sin navegador montado no está en ningún chat: se muestra.
    expect(decidir.shouldShowBanner).toBe(true);
  });
});

describe('Notificaciones listas para producción (ENG-232)', () => {
  /** Abre Mi perfil y espera la fila de los avisos. */
  async function abrirPerfil(): Promise<void> {
    fireEvent.click(screen.getByRole('tab', { name: 'Perfil' }));
    await screen.findByText('Avisos en este celular');
  }

  it('si el registro falla, llega a Sentry solo con la etapa', async () => {
    contestarExplicacion('Activar');
    server.use(http.post(`${API_URL}/push-tokens`, () => HttpResponse.error()));
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await renderApp();

    await waitFor(() => expect(excepcionesCapturadas).toHaveLength(1));
    expect(excepcionesCapturadas[0]?.context).toEqual({
      level: 'warning',
      tags: { push: 'registro' },
    });
  });

  it('después de "Ahora no", Mi perfil deja activarlos sin volver a explicar', async () => {
    const explicacion = contestarExplicacion('Ahora no');
    const backend = backendDeTokens();

    await renderApp();
    await waitFor(() => expect(explicacion).toHaveBeenCalledTimes(1));
    await abrirPerfil();
    expect(screen.getByText(/^Desactivadas/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Activar avisos' }));

    await waitFor(() => expect(backend.registrados).toHaveLength(1));
    expect(await screen.findByText(/^Activadas/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Activar avisos' })).toBeNull();
    expect(explicacion).toHaveBeenCalledTimes(1);
  });

  it('bloqueados en el sistema, el botón abre los ajustes del celular', async () => {
    __notifications.state.status = 'denied';
    __notifications.state.canAskAgain = false;
    const ajustes = espiarAjustes();

    await renderApp();
    await abrirPerfil();
    expect(screen.getByText('Bloqueadas en los ajustes del celular.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Abrir ajustes del celular' }));

    await waitFor(() => expect(ajustes).toHaveBeenCalledTimes(1));
    expect(__notifications.state.requested).toBe(0);
  });

  it('si los activa en los ajustes del celular, al volver a la app registra el token', async () => {
    __notifications.state.status = 'denied';
    __notifications.state.canAskAgain = false;
    const ajustes = espiarAjustes();
    const backend = backendDeTokens();

    await renderApp();
    await abrirPerfil();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir ajustes del celular' }));
    await waitFor(() => expect(ajustes).toHaveBeenCalledTimes(1));

    // Vuelve sin cambiar nada: no hay qué registrar.
    await volverALaApp();
    expect(backend.registrados).toHaveLength(0);

    // Los activa y vuelve.
    __notifications.state.status = 'granted';
    await volverALaApp();

    await waitFor(() => expect(backend.registrados).toHaveLength(1));
    expect(await screen.findByText(/^Activadas/)).toBeInTheDocument();
    expect(__notifications.state.requested).toBe(0);
  });
});
