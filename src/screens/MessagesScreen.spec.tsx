import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

import { POLL_INTERVAL_MS } from '../features/chat/hooks/use-chat';
import { CONVERSACION_GARCIA, chatDemo } from '../test/fixtures/chat';
import { __documentos } from '../../test-stubs/expo-document-picker';
import { __disco } from '../../test-stubs/expo-file-system';
import { __abiertas } from '../../test-stubs/expo-web-browser';
import { __fotos } from '../../test-stubs/expo-image-picker';
import { API_URL } from '../test/msw-server';
import { multipartFields } from '../test/multipart';
import { renderApp } from '../test/render-app';

/** El chat con los profesionales desde la app (ENG-152). */

async function abrirMensajes(...respuestas: Parameters<typeof renderApp>): Promise<void> {
  await renderApp(...respuestas);
  fireEvent.click(await screen.findByRole('button', { name: 'Mensajes' }));
  await screen.findByRole('heading', { name: 'Mensajes' });
}

async function abrirConversacionConGarcia(): Promise<void> {
  await abrirMensajes();
  fireEvent.click(
    await screen.findByRole('button', { name: /Conversación con Ana García, 2 mensajes sin leer/ }),
  );
  // El primer mensaje de hoy: el último también está en la vista previa de la bandeja.
  await screen.findByText('Los vi, está todo bien.');
}

describe('Mensajes (ENG-152)', () => {
  it('el inicio avisa cuántos mensajes hay sin leer', async () => {
    await renderApp();

    const acceso = await screen.findByRole('button', { name: 'Mensajes' });
    expect(await within(acceso).findByText('2 mensajes sin leer')).toBeInTheDocument();
  });

  it('la bandeja muestra la conversación y con quién se puede empezar una', async () => {
    await abrirMensajes();

    const fila = await screen.findByRole('button', {
      name: /Conversación con Ana García, 2 mensajes sin leer/,
    });
    expect(
      within(fila).getByText('Seguí con la misma dosis y nos vemos en el control.'),
    ).toBeInTheDocument();
    expect(screen.getByText('EMPEZAR UNA CONVERSACIÓN')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Escribirle a Valeria Ocampo' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Escribirle a Martín Olivares' }),
    ).toBeInTheDocument();
  });

  it('sin turnos pagos no hay con quién hablar, y lo dice', async () => {
    await abrirMensajes(
      http.get(`${API_URL}/conversations/me`, () =>
        HttpResponse.json({ conversaciones: [], disponibles: [] }),
      ),
    );

    expect(
      await screen.findByRole('heading', { name: 'Todavía no tenés mensajes' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sacar un turno' })).toBeInTheDocument();
  });

  it('si la bandeja falla, ofrece reintentar', async () => {
    await abrirMensajes(
      http.get(`${API_URL}/conversations/me`, () =>
        HttpResponse.json({ message: 'No pudimos cargar tus mensajes.' }, { status: 500 }),
      ),
    );

    expect(await screen.findByText('No pudimos cargar tus mensajes.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument();
  });
});

describe('Una conversación (ENG-152)', () => {
  it('muestra los mensajes con sus días y marca leído lo que mandó la profesional', async () => {
    let marcados = 0;
    await renderApp(
      http.patch(`${API_URL}/conversations/:id/read`, ({ params }) => {
        marcados += 1;
        chatDemo.marcarLeido(String(params.id));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Mensajes' }));
    fireEvent.click(await screen.findByRole('button', { name: /Conversación con Ana García/ }));

    expect(await screen.findByText('Los vi, está todo bien.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ayer' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Hoy' })).toBeInTheDocument();
    await waitFor(() => expect(marcados).toBe(1));
  });

  it('manda un mensaje, vacía el campo y lo muestra como enviado', async () => {
    await abrirConversacionConGarcia();
    const campo = screen.getByLabelText('Mensaje');
    const enviar = screen.getByRole('button', { name: 'Enviar' });

    expect(enviar).toBeDisabled();
    fireEvent.change(campo, { target: { value: '  Gracias, doctora  ' } });
    fireEvent.click(enviar);

    expect(await screen.findByText('Gracias, doctora')).toBeInTheDocument();
    expect(campo).toHaveValue('');
    expect(screen.getByText(/· Enviado/)).toBeInTheDocument();
  });

  it('si el envío falla, avisa y no borra lo escrito', async () => {
    await abrirConversacionConGarcia();
    const campo = screen.getByLabelText('Mensaje');

    // El handler se cambia recién acá: si no, la carga inicial también fallaría.
    const { server } = await import('../test/msw-server');
    server.use(
      http.post(`${API_URL}/conversations/:id/messages`, () =>
        HttpResponse.json({ message: 'No pudimos enviar el mensaje.' }, { status: 500 }),
      ),
    );
    fireEvent.change(campo, { target: { value: 'Una pregunta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos enviar el mensaje.');
    expect(campo).toHaveValue('Una pregunta');
  });

  it(
    'trae sola la respuesta de la profesional, sin recargar',
    async () => {
      await abrirConversacionConGarcia();

      chatDemo.recibir(CONVERSACION_GARCIA, '¿Cómo seguiste con la presión?');

      // Con relojes reales: el intervalo de la consulta periódica ya está
      // corriendo cuando llega el mensaje, así que se espera un ciclo entero.
      // Aparece en la conversación y, al refrescarse, en la vista previa de la
      // bandeja de atrás.
      await waitFor(
        () =>
          expect(screen.getAllByText('¿Cómo seguiste con la presión?').length).toBeGreaterThan(0),
        { timeout: POLL_INTERVAL_MS + 2_000 },
      );
    },
    POLL_INTERVAL_MS + 6_000,
  );

  it('al volver de segundo plano trae enseguida lo que llegó', async () => {
    await abrirConversacionConGarcia();
    chatDemo.recibir(CONVERSACION_GARCIA, 'Te mandé la receta.');

    // React Native Web arma `AppState` con la visibilidad de la página.
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect((await screen.findAllByText('Te mandé la receta.')).length).toBeGreaterThan(0);
  });

  it('un chat nuevo se crea con el primer mensaje', async () => {
    await abrirMensajes();
    fireEvent.click(await screen.findByRole('button', { name: 'Escribirle a Valeria Ocampo' }));

    expect(await screen.findByText('Escribile a Valeria Ocampo')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Mensaje'), { target: { value: 'Hola doctora' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));

    await waitFor(() => expect(screen.getByText('Hola doctora')).toBeInTheDocument());
    expect(chatDemo.bandeja().conversaciones.map((c) => c.contraparte.nombre)).toContain(
      'Valeria Ocampo',
    );
  });

  it('desde un turno pago se le puede escribir a la profesional, en la conversación que ya existe', async () => {
    await renderApp();
    fireEvent.click(screen.getByRole('tab', { name: 'Turnos' }));
    const lista = within(await screen.findByTestId('lista-turnos'));
    const completado = lista
      .getAllByRole('button', { name: /^Ver el turno con Ana García, el / })
      .find((b) => within(b).queryByText('Completado'))!;
    fireEvent.click(completado);
    fireEvent.click(await screen.findByRole('button', { name: 'Escribirle a Ana' }));

    expect(await screen.findByText('Los vi, está todo bien.')).toBeInTheDocument();
  });
});

describe('Archivos en el chat (ENG-102)', () => {
  it('manda un PDF con un comentario: se ve en la conversación y el campo queda limpio', async () => {
    let campos: Record<string, string> = {};
    await renderApp(
      http.post(`${API_URL}/conversations/:id/attachments`, async ({ params, request }) => {
        campos = await multipartFields(request);
        const enviado = chatDemo.enviarArchivo(
          String(params.id),
          { tipo: 'application/pdf', tamano: 245_000 },
          campos.contenido ?? '',
        );
        return HttpResponse.json(enviado, { status: 201 });
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Mensajes' }));
    fireEvent.click(await screen.findByRole('button', { name: /Conversación con Ana García/ }));
    await screen.findByText('Los vi, está todo bien.');

    fireEvent.click(screen.getByRole('button', { name: 'Adjuntar una foto o un PDF' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Elegir un PDF' }));
    expect(await screen.findByText('Hemograma_marzo.pdf')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Mensaje'), { target: { value: 'El hemograma' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));

    expect(await screen.findByRole('button', { name: 'Abrir pdf (239 KB)' })).toBeInTheDocument();
    expect(screen.getByText('El hemograma')).toBeInTheDocument();
    expect(screen.queryByText('Hemograma_marzo.pdf')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Mensaje')).toHaveValue('');
    expect(campos.contenido).toBe('El hemograma');
  });

  it('un archivo que no se puede mandar avisa antes de subirlo', async () => {
    await abrirConversacionConGarcia();
    __fotos.proxima = {
      uri: 'file:///cache/foto.heic',
      width: 1,
      height: 1,
      fileName: 'foto.heic',
      mimeType: 'image/heic',
    };

    fireEvent.click(screen.getByRole('button', { name: 'Adjuntar una foto o un PDF' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Elegir de la galería' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/HEIC/);
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeDisabled();
  });

  it('una foto de la profesional se ve en miniatura y al tocarla se abre', async () => {
    await renderApp();
    // Después de montar: `renderApp` arranca con el chat de ejemplo recién armado.
    const id = chatDemo.recibirFoto(CONVERSACION_GARCIA)!;
    fireEvent.click(await screen.findByRole('button', { name: 'Mensajes' }));
    fireEvent.click(await screen.findByRole('button', { name: /Conversación con Ana García/ }));

    const foto = await screen.findByRole('button', { name: 'Abrir foto (340 KB)' });
    fireEvent.click(foto);

    await waitFor(() => expect(__abiertas.at(-1)).toBe(`https://storage.test/${id}`));
  });
});

describe('Estado del archivo al mandarlo (ENG-250)', () => {
  /** Abre el chat con García con `handlers` extra y elige el PDF del stub. */
  async function elegirPdf(...handlers: Parameters<typeof renderApp>): Promise<void> {
    await renderApp(...handlers);
    fireEvent.click(await screen.findByRole('button', { name: 'Mensajes' }));
    fireEvent.click(await screen.findByRole('button', { name: /Conversación con Ana García/ }));
    await screen.findByText('Los vi, está todo bien.');
    fireEvent.click(screen.getByRole('button', { name: 'Adjuntar una foto o un PDF' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Elegir un PDF' }));
    await screen.findByText('Hemograma_marzo.pdf');
  }

  it('test_should_send_multipart_attachment_given_picked_pdf: mientras sube se ve la burbuja con el nombre', async () => {
    let soltar: () => void = () => {};
    const respuesta = new Promise<void>((r) => (soltar = r));
    let campos: Record<string, string> = {};
    await elegirPdf(
      http.post(`${API_URL}/conversations/:id/attachments`, async ({ params, request }) => {
        campos = await multipartFields(request);
        await respuesta;
        return HttpResponse.json(
          chatDemo.enviarArchivo(
            String(params.id),
            { tipo: 'application/pdf', tamano: 245_000 },
            '',
          ),
          { status: 201 },
        );
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));

    expect(await screen.findByLabelText('Enviando Hemograma_marzo.pdf')).toBeInTheDocument();
    expect(screen.getByText('Enviando…')).toBeInTheDocument();
    // El archivo pasó del compositor a la burbuja.
    expect(screen.queryByRole('button', { name: 'Quitar Hemograma_marzo.pdf' })).toBeNull();

    act(() => soltar());

    expect(await screen.findByRole('button', { name: 'Abrir pdf (239 KB)' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Enviando Hemograma_marzo.pdf')).toBeNull();
    expect(campos.file).toBeDefined();
  });

  it('test_should_show_backend_reason_given_rejected_attachment: muestra el motivo y deja reintentar', async () => {
    let intentos = 0;
    await elegirPdf(
      http.post(`${API_URL}/conversations/:id/attachments`, ({ params }) => {
        intentos++;
        if (intentos === 1) {
          return HttpResponse.json(
            { statusCode: 400, message: 'El PDF tiene contenido activo y no se puede subir.' },
            { status: 400 },
          );
        }
        return HttpResponse.json(
          chatDemo.enviarArchivo(
            String(params.id),
            { tipo: 'application/pdf', tamano: 245_000 },
            '',
          ),
          { status: 201 },
        );
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo enviar. El PDF tiene contenido activo y no se puede subir.',
    );
    expect(screen.getByLabelText('No se pudo enviar Hemograma_marzo.pdf')).toBeInTheDocument();
    // No queda colgado: se puede seguir escribiendo.
    expect(screen.getByLabelText('Mensaje')).not.toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('button', { name: 'Abrir pdf (239 KB)' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(intentos).toBe(2);
  });

  it('un envío que falló se puede descartar', async () => {
    await elegirPdf(
      http.post(`${API_URL}/conversations/:id/attachments`, () => HttpResponse.error()),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await screen.findByLabelText('No se pudo enviar Hemograma_marzo.pdf');
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));

    expect(screen.queryByLabelText('No se pudo enviar Hemograma_marzo.pdf')).toBeNull();
  });

  it('el chat no ofrece el resumen de salud (IPS): solo acepta fotos y PDF', async () => {
    await elegirPdf();
    fireEvent.click(screen.getByRole('button', { name: 'Adjuntar una foto o un PDF' }));

    expect(await screen.findByRole('button', { name: 'Elegir un PDF' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resumen de salud (IPS)' })).toBeNull();
  });

  it('test_should_reject_before_upload_given_file_over_10mb', async () => {
    let subidas = 0;
    __documentos.proximo = {
      name: 'Resonancia.pdf',
      size: 11 * 1024 * 1024,
      uri: 'file:///cache/DocumentPicker/Resonancia.pdf',
      mimeType: 'application/pdf',
      lastModified: 0,
    };
    await renderApp(
      http.post(`${API_URL}/conversations/:id/attachments`, () => {
        subidas++;
        return new HttpResponse(null, { status: 500 });
      }),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Mensajes' }));
    fireEvent.click(await screen.findByRole('button', { name: /Conversación con Ana García/ }));
    await screen.findByText('Los vi, está todo bien.');

    fireEvent.click(screen.getByRole('button', { name: 'Adjuntar una foto o un PDF' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Elegir un PDF' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El archivo no puede pasar los 10 MB.',
    );
    expect(screen.queryByText('Resonancia.pdf')).toBeNull();
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeDisabled();
    expect(subidas).toBe(0);
  });
});

describe('La copia del archivo en el caché del celular (ENG-250)', () => {
  const PDF = 'file:///cache/DocumentPicker/Hemograma_marzo.pdf';
  const FOTO = 'file:///cache/ImagePicker/estudio.jpg';

  /** Abre el chat con García con `handlers` extra. */
  async function abrirChat(...handlers: Parameters<typeof renderApp>): Promise<void> {
    await renderApp(...handlers);
    fireEvent.click(await screen.findByRole('button', { name: 'Mensajes' }));
    fireEvent.click(await screen.findByRole('button', { name: /Conversación con Ana García/ }));
    await screen.findByText('Los vi, está todo bien.');
  }

  async function elegir(origen: 'Elegir un PDF' | 'Elegir de la galería'): Promise<void> {
    fireEvent.click(screen.getByRole('button', { name: 'Adjuntar una foto o un PDF' }));
    fireEvent.click(await screen.findByRole('button', { name: origen }));
  }

  /** Un backend que contesta la subida recién cuando el test lo suelta. */
  function subidaEnEspera(ok: boolean) {
    let soltar: () => void = () => {};
    const respuesta = new Promise<void>((r) => (soltar = r));
    const handler = http.post(`${API_URL}/conversations/:id/attachments`, async ({ params }) => {
      await respuesta;
      if (!ok) return HttpResponse.error();
      return HttpResponse.json(
        chatDemo.enviarArchivo(String(params.id), { tipo: 'application/pdf', tamano: 245_000 }, ''),
        { status: 201 },
      );
    });
    return { handler, soltar: () => act(() => soltar()) };
  }

  it('enviado el archivo, borra su copia', async () => {
    const subida = subidaEnEspera(true);
    await abrirChat(subida.handler);
    await elegir('Elegir un PDF');
    await screen.findByText('Hemograma_marzo.pdf');

    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await screen.findByLabelText('Enviando Hemograma_marzo.pdf');
    expect(__disco.borrados).not.toContain(PDF);
    subida.soltar();

    await screen.findByRole('button', { name: 'Abrir pdf (239 KB)' });
    expect(__disco.borrados).toEqual([PDF]);
  });

  it.each([
    ['termina bien', true],
    ['falla', false],
  ])('si sale del chat a mitad de la subida y la subida %s, borra la copia', async (_, ok) => {
    const subida = subidaEnEspera(ok);
    await abrirChat(subida.handler);
    await elegir('Elegir un PDF');
    await screen.findByText('Hemograma_marzo.pdf');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await screen.findByLabelText('Enviando Hemograma_marzo.pdf');

    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    await screen.findByRole('heading', { name: 'Mensajes' });
    expect(__disco.borrados).not.toContain(PDF);
    subida.soltar();

    await waitFor(() => expect(__disco.borrados).toEqual([PDF]));
  });

  it('si sale del chat con un envío que falló, borra la copia', async () => {
    await abrirChat(
      http.post(`${API_URL}/conversations/:id/attachments`, () => HttpResponse.error()),
    );
    await elegir('Elegir un PDF');
    await screen.findByText('Hemograma_marzo.pdf');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await screen.findByLabelText('No se pudo enviar Hemograma_marzo.pdf');
    // Mientras se puede reintentar, el archivo sigue ahí.
    expect(__disco.borrados).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));

    await waitFor(() => expect(__disco.borrados).toEqual([PDF]));
  });

  it('quitar o reemplazar el archivo elegido borra su copia', async () => {
    await abrirChat();
    await elegir('Elegir un PDF');
    await screen.findByText('Hemograma_marzo.pdf');

    await elegir('Elegir de la galería');
    await screen.findByRole('button', { name: /^Quitar foto/ });
    expect(screen.queryByText('Hemograma_marzo.pdf')).toBeNull();
    expect(__disco.borrados).toEqual([PDF]);

    fireEvent.click(screen.getByRole('button', { name: /^Quitar foto/ }));

    expect(__disco.borrados).toEqual([PDF, FOTO]);
  });

  it('si sale del chat con un archivo elegido sin mandar, borra su copia', async () => {
    await abrirChat();
    await elegir('Elegir un PDF');
    await screen.findByText('Hemograma_marzo.pdf');

    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));

    await waitFor(() => expect(__disco.borrados).toEqual([PDF]));
  });

  it('descartar un envío que falló borra la copia y devuelve el comentario al campo', async () => {
    await abrirChat(
      http.post(`${API_URL}/conversations/:id/attachments`, () => HttpResponse.error()),
    );
    await elegir('Elegir un PDF');
    await screen.findByText('Hemograma_marzo.pdf');
    fireEvent.change(screen.getByLabelText('Mensaje'), { target: { value: 'El hemograma' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await screen.findByLabelText('No se pudo enviar Hemograma_marzo.pdf');
    expect(screen.getByLabelText('Mensaje')).toHaveValue('');

    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));

    expect(screen.queryByLabelText('No se pudo enviar Hemograma_marzo.pdf')).toBeNull();
    expect(screen.getByLabelText('Mensaje')).toHaveValue('El hemograma');
    expect(__disco.borrados).toEqual([PDF]);
  });

  it('un doble toque en "Reintentar" sube el archivo una sola vez', async () => {
    let intentos = 0;
    await abrirChat(
      http.post(`${API_URL}/conversations/:id/attachments`, ({ params }) => {
        intentos++;
        if (intentos === 1) return HttpResponse.error();
        return HttpResponse.json(
          chatDemo.enviarArchivo(
            String(params.id),
            { tipo: 'application/pdf', tamano: 245_000 },
            '',
          ),
          { status: 201 },
        );
      }),
    );
    await elegir('Elegir un PDF');
    await screen.findByText('Hemograma_marzo.pdf');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await screen.findByLabelText('No se pudo enviar Hemograma_marzo.pdf');

    // Los dos toques antes de que React vuelva a dibujar, como en el celular.
    const reintentar = screen.getByRole('button', { name: 'Reintentar' });
    act(() => {
      reintentar.click();
      reintentar.click();
    });

    await screen.findByRole('button', { name: 'Abrir pdf (239 KB)' });
    expect(intentos).toBe(2);
    expect(__disco.borrados).toEqual([PDF]);
  });
});
