import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { __secureStore } from '../../../test-stubs/expo-secure-store';
import { readSessionTokens } from '../../infrastructure/secure-store/session-tokens';
import { RootNavigator } from '../../navigation/RootNavigator';
import { API_URL, server } from '../../test/msw-server';
import { servirDatosDelPaciente } from '../../test/patient-api';
import { iniciarSesionGuardada, PACIENTE, TOKENS } from '../../test/session';
import type { SessionUser } from './types';

/*
 * La sesión de punta a punta (ENG-114): la app entera con el navegador real,
 * el secure store en memoria y la API respondida por MSW.
 */

const PROFESIONAL: SessionUser = {
  id: 'pro-1',
  email: 'medico@mediconnect.test',
  role: 'PROFESIONAL',
  firstName: 'Julián',
  lastName: 'Ríos',
};

const NUEVOS = { accessToken: 'access-login', refreshToken: 'refresh-login' };

/** `POST /auth/mobile/login` que emite `NUEVOS`, y `GET /me` que responde `user` a ese token. */
function loginQueResponde(user: SessionUser = PACIENTE): void {
  server.use(
    http.post(`${API_URL}/auth/mobile/login`, () =>
      HttpResponse.json({ user: { id: user.id, email: user.email }, ...NUEVOS }),
    ),
    http.get(`${API_URL}/me`, ({ request }) =>
      request.headers.get('Authorization') === `Bearer ${NUEVOS.accessToken}`
        ? HttpResponse.json(user)
        : HttpResponse.json({ message: 'Token inválido o expirado.' }, { status: 401 }),
    ),
  );
}

async function abrirApp(): Promise<void> {
  // Lo que piden las pantallas de la app una vez adentro.
  servirDatosDelPaciente();
  // Las pantallas de la app piden sus datos con TanStack Query.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <RootNavigator />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(screen.queryByLabelText(/^Abriendo/)).not.toBeInTheDocument());
}

function completarYEnviar(email: string, password: string): void {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Ingresar' }));
}

describe('sesión del paciente', () => {
  describe('ingreso', () => {
    it('sin sesión guardada, la app abre en el ingreso', async () => {
      await abrirApp();

      expect(screen.getByRole('heading', { name: 'Ingresá a tu cuenta' })).toBeVisible();
      expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    });

    it('con email y contraseña correctos entra a la app y guarda los tokens', async () => {
      loginQueResponde();
      await abrirApp();

      completarYEnviar('paciente.demo@mediconnect.test', 'Password1');

      expect(await screen.findByRole('heading', { name: /, Marina$/ })).toBeVisible();
      expect(await readSessionTokens()).toEqual(NUEVOS);
    });

    it('con credenciales inválidas muestra el mensaje genérico y no guarda nada', async () => {
      server.use(
        http.post(`${API_URL}/auth/mobile/login`, () =>
          HttpResponse.json({ message: 'Email o contraseña incorrectos.' }, { status: 401 }),
        ),
      );
      await abrirApp();

      completarYEnviar('alguien@mail.com', 'incorrecta');

      expect(await screen.findByRole('alert')).toHaveTextContent('Email o contraseña incorrectos.');
      expect(__secureStore.items.size).toBe(0);
      expect(screen.getByRole('button', { name: 'Ingresar' })).not.toBeDisabled();
    });

    // El panel profesional está en la web. La sesión de un profesional no llega
    // a guardarse en el dispositivo.
    it('a un profesional le explica que la app es para pacientes, sin guardar su sesión', async () => {
      loginQueResponde(PROFESIONAL);
      await abrirApp();

      completarYEnviar(PROFESIONAL.email, 'Password1');

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'La app de MediConnect es para pacientes. Si sos profesional o administrás la plataforma, ingresá desde la web.',
      );
      expect(__secureStore.items.size).toBe(0);
      expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    });

    // ENG-240: el administrador tampoco usa la app.
    it('a un administrador le da el mismo aviso, sin guardar su sesión', async () => {
      const admin: SessionUser = { ...PROFESIONAL, id: 'adm-1', role: 'ADMINISTRADOR' };
      loginQueResponde(admin);
      await abrirApp();

      completarYEnviar(admin.email, 'Password1');

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Si sos profesional o administrás la plataforma, ingresá desde la web.',
      );
      expect(__secureStore.items.size).toBe(0);
    });

    it('valida el formulario antes de mandarlo', async () => {
      await abrirApp();

      completarYEnviar('no-es-un-email', '');

      expect(await screen.findByText('El email no tiene un formato válido')).toBeVisible();
      expect(screen.getByText('Ingresá tu contraseña')).toBeVisible();
      // Sin handler de login: si se hubiera mandado, MSW haría fallar el test.
    });

    it('sin conexión lo dice, en lugar de un error genérico', async () => {
      server.use(http.post(`${API_URL}/auth/mobile/login`, () => HttpResponse.error()));
      await abrirApp();

      completarYEnviar('paciente.demo@mediconnect.test', 'Password1');

      expect(await screen.findByRole('alert')).toHaveTextContent(/Revisá tu conexión/);
    });
  });

  describe('verificación en dos pasos (ENG-88)', () => {
    /** Login que pide el código, y el segundo paso que emite `NUEVOS` con el código correcto. */
    function loginConCodigo(): { codigos: string[] } {
      const codigos: string[] = [];
      loginQueResponde();
      server.use(
        http.post(`${API_URL}/auth/mobile/login`, () =>
          HttpResponse.json({
            user: { id: PACIENTE.id, email: PACIENTE.email },
            mfaRequired: true,
            mfaToken: 'token-primer-paso',
          }),
        ),
        http.post(`${API_URL}/auth/mobile/mfa/verify`, async ({ request }) => {
          const { mfaToken, code } = (await request.json()) as { mfaToken: string; code: string };
          codigos.push(code);
          return mfaToken === 'token-primer-paso' && code === '123456'
            ? HttpResponse.json({ user: { id: PACIENTE.id }, ...NUEVOS })
            : HttpResponse.json(
                { message: 'El código no es válido o ya venció.' },
                { status: 400 },
              );
        }),
      );
      return { codigos };
    }

    it('pide el código y recién con él entra y guarda la sesión', async () => {
      const { codigos } = loginConCodigo();
      await abrirApp();

      completarYEnviar('paciente.demo@mediconnect.test', 'Password1');

      expect(
        await screen.findByRole('heading', { name: 'Verificación en dos pasos' }),
      ).toBeVisible();
      // Sin el código no hay nada guardado en el dispositivo.
      expect(await readSessionTokens()).toBeNull();

      fireEvent.change(screen.getByLabelText('Código'), { target: { value: '123 456' } });
      fireEvent.click(screen.getByRole('button', { name: 'Verificar e ingresar' }));

      expect(await screen.findByRole('heading', { name: /, Marina$/ })).toBeVisible();
      expect(await readSessionTokens()).toEqual(NUEVOS);
      expect(codigos).toEqual(['123456']);
    });

    it('un código equivocado lo dice y no guarda nada', async () => {
      loginConCodigo();
      await abrirApp();

      completarYEnviar('paciente.demo@mediconnect.test', 'Password1');
      fireEvent.change(await screen.findByLabelText('Código'), { target: { value: '000000' } });
      fireEvent.click(screen.getByRole('button', { name: 'Verificar e ingresar' }));

      expect(await screen.findByText('El código no es válido o ya venció.')).toBeVisible();
      expect(await readSessionTokens()).toBeNull();
    });

    it('"Volver" regresa al email y la contraseña', async () => {
      loginConCodigo();
      await abrirApp();

      completarYEnviar('paciente.demo@mediconnect.test', 'Password1');
      fireEvent.click(await screen.findByRole('button', { name: 'Volver' }));

      expect(screen.getByLabelText('Email')).toBeVisible();
      // La contraseña no queda cargada al volver: hay que escribirla de nuevo.
      expect(screen.getByLabelText('Contraseña')).toHaveValue('');
    });

    it('si el token del primer paso venció, vuelve al email y la contraseña con un aviso', async () => {
      loginConCodigo();
      server.use(
        http.post(`${API_URL}/auth/mobile/mfa/verify`, () =>
          HttpResponse.json({ message: 'Token inválido o expirado.' }, { status: 401 }),
        ),
      );
      await abrirApp();

      completarYEnviar('paciente.demo@mediconnect.test', 'Password1');
      fireEvent.change(await screen.findByLabelText('Código'), { target: { value: '123456' } });
      fireEvent.click(screen.getByRole('button', { name: 'Verificar e ingresar' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Tu verificación venció. Ingresá de nuevo con tu email y contraseña.',
      );
      expect(screen.queryByRole('heading', { name: 'Verificación en dos pasos' })).toBeNull();
      expect(screen.getByLabelText('Email')).toHaveValue('paciente.demo@mediconnect.test');
      expect(screen.getByLabelText('Contraseña')).toHaveValue('');
      expect(await readSessionTokens()).toBeNull();
    });
  });

  describe('al volver a abrir la app', () => {
    it('con la sesión guardada entra directo, sin pedir la contraseña', async () => {
      await iniciarSesionGuardada();

      await abrirApp();

      expect(await screen.findByRole('heading', { name: /, Marina$/ })).toBeVisible();
      expect(screen.queryByLabelText('Contraseña')).not.toBeInTheDocument();
    });

    it('si el access token venció, lo renueva sin que el paciente lo note', async () => {
      await iniciarSesionGuardada();
      server.use(
        http.get(`${API_URL}/me`, ({ request }) =>
          request.headers.get('Authorization') === 'Bearer access-2'
            ? HttpResponse.json(PACIENTE)
            : HttpResponse.json({ message: 'Token inválido o expirado.' }, { status: 401 }),
        ),
        http.post(`${API_URL}/auth/mobile/refresh`, () =>
          HttpResponse.json({
            user: { id: PACIENTE.id },
            accessToken: 'access-2',
            refreshToken: 'refresh-2',
          }),
        ),
      );

      await abrirApp();

      expect(await screen.findByRole('heading', { name: /, Marina$/ })).toBeVisible();
      expect(await readSessionTokens()).toEqual({
        accessToken: 'access-2',
        refreshToken: 'refresh-2',
      });
    });

    it('si la sesión ya no se puede renovar, vuelve al ingreso y avisa por qué', async () => {
      await iniciarSesionGuardada();
      server.use(
        http.get(`${API_URL}/me`, () =>
          HttpResponse.json({ message: 'Token inválido o expirado.' }, { status: 401 }),
        ),
        http.post(`${API_URL}/auth/mobile/refresh`, () =>
          HttpResponse.json({ message: 'Sesión inválida.' }, { status: 401 }),
        ),
      );

      await abrirApp();

      expect(await screen.findByText('Tu sesión terminó. Iniciá sesión de nuevo.')).toBeVisible();
      expect(__secureStore.items.size).toBe(0);
    });

    // Sin señal no es lo mismo que sin sesión: mandarlo al login le haría
    // escribir la contraseña por un problema de conexión.
    it('sin conexión no cierra la sesión: ofrece reintentar', async () => {
      await iniciarSesionGuardada();
      server.use(http.get(`${API_URL}/me`, () => HttpResponse.error()));

      await abrirApp();

      expect(await screen.findByText(/Revisá tu conexión/)).toBeVisible();
      expect(await readSessionTokens()).toEqual(TOKENS);

      server.use(http.get(`${API_URL}/me`, () => HttpResponse.json(PACIENTE)));
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByRole('heading', { name: /, Marina$/ })).toBeVisible();
    });

    it('una sesión guardada que no es de un paciente se descarta y avisa por qué', async () => {
      await iniciarSesionGuardada(PROFESIONAL);

      await abrirApp();

      expect(screen.getByRole('heading', { name: 'Ingresá a tu cuenta' })).toBeVisible();
      expect(await screen.findByText(/La app de MediConnect es para pacientes/)).toBeVisible();
      expect(__secureStore.items.size).toBe(0);
    });
  });

  describe('cerrar sesión', () => {
    it('borra los tokens del dispositivo y vuelve al ingreso', async () => {
      await iniciarSesionGuardada();
      await abrirApp();
      await screen.findByRole('heading', { name: /, Marina$/ });

      fireEvent.click(screen.getByRole('tab', { name: 'Perfil' }));
      expect(await screen.findByText(PACIENTE.email)).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Sí, cerrar sesión' }));

      expect(await screen.findByRole('heading', { name: 'Ingresá a tu cuenta' })).toBeVisible();
      expect(__secureStore.items.size).toBe(0);
      expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    });

    // Si la app dijera que cerró sesión con los tokens todavía en el Keystore,
    // el paciente creería que salió y la sesión volvería al abrir la app. En un
    // celular compartido eso expone turnos e historia clínica.
    it('si no se pueden borrar los tokens, no dice que cerró sesión', async () => {
      await iniciarSesionGuardada();
      await abrirApp();
      await screen.findByRole('heading', {
        name: /^(Buen día|Buenas tardes|Buenas noches), Marina$/,
      });
      __secureStore.failDeletesOf('mediconnect.session.refreshToken');

      fireEvent.click(screen.getByRole('tab', { name: 'Perfil' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Sí, cerrar sesión' }));

      expect(await screen.findByText('No pudimos cerrar tu sesión. Probá de nuevo.')).toBeVisible();
      // Sigue adentro, y el token que no se pudo borrar sigue donde estaba.
      expect(screen.getByRole('tab', { name: 'Perfil' })).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Ingresá a tu cuenta' }),
      ).not.toBeInTheDocument();
      expect(__secureStore.items.has('mediconnect.session.refreshToken')).toBe(true);
    });

    it('pide confirmación y "Seguir en la app" no la cierra', async () => {
      await iniciarSesionGuardada();
      await abrirApp();
      await screen.findByRole('heading', { name: /, Marina$/ });

      fireEvent.click(screen.getByRole('tab', { name: 'Perfil' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
      expect(await screen.findByText('¿Cerrar sesión?')).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Seguir en la app' }));
      // La salida del modal es una animación que jsdom no termina: se verifica
      // el efecto, no que el modal desaparezca.
      expect(await readSessionTokens()).toEqual(TOKENS);
      expect(screen.getByRole('tab', { name: 'Perfil' })).toBeInTheDocument();
    });

    // Un celular compartido: el que entra después no puede ver, ni por un
    // instante, los turnos del anterior que quedaron en la caché.
    it('no deja los datos del paciente anterior para el siguiente', async () => {
      await iniciarSesionGuardada();
      await abrirApp();
      expect(await screen.findByRole('button', { name: 'Entrar a la sala' })).toBeVisible();

      fireEvent.click(screen.getByRole('tab', { name: 'Perfil' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Sí, cerrar sesión' }));
      await screen.findByRole('heading', { name: 'Ingresá a tu cuenta' });

      const otro: SessionUser = { ...PACIENTE, id: 'otro', firstName: 'Tomás' };
      loginQueResponde(otro);
      server.use(
        http.get(
          `${API_URL}/appointments/me`,
          // Una respuesta que no llega: si la pantalla muestra un turno, salió
          // de la caché.
          () => new Promise<never>(() => undefined),
        ),
      );
      completarYEnviar(otro.email, 'Password1');

      expect(await screen.findByRole('heading', { name: /, Tomás$/ })).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Entrar a la sala' })).not.toBeInTheDocument();
      expect(screen.getByText('Buscando tu próximo turno…')).toBeInTheDocument();
    });
  });
});
