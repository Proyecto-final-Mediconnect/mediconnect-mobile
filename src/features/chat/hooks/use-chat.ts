import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { ApiError } from '../../../shared/lib/api-client';
import {
  getMessages,
  getMyConversations,
  markConversationRead,
  openConversation,
  sendAttachment,
  sendMessage,
} from '../api';
import { mergeMessages } from '../lib/chat';
import {
  isInboxLive,
  subscribeToChatSignals,
  subscribeToConversation,
  subscribeToInbox,
  type ChatSignals,
  type RealtimeStatus,
} from '../lib/realtime';
import { discardPickedFile } from '../../patient-documents/lib/pick-file';
import type { PickedFile } from '../../patient-documents/types';
import type { ChatMessage, MessagesPage } from '../types';

/**
 * Datos del chat en la app (ENG-152).
 *
 * ## Tiempo real y consulta de respaldo
 *
 * Con `EXPO_PUBLIC_SUPABASE_URL` y `EXPO_PUBLIC_SUPABASE_ANON_KEY` cargadas, la
 * conversación abierta se conecta a Supabase Realtime (ADR-011): mensajes en
 * vivo, "escribiendo…" y "Leído" al momento, igual que la web. El socket se abre
 * recién al entrar a un chat (`supabase-js` se importa en diferido).
 *
 * La consulta cada `POLL_INTERVAL_MS` **sigue siendo el respaldo**: sin esas
 * variables es el único camino, y con el socket en vivo baja a
 * `LIVE_RECONCILE_MS`, porque un stream puede perder un evento. Es el mismo HTTP
 * con Bearer que usa el resto de la app.
 *
 * Los mensajes que la app manda le llegan a la web en vivo igual: Realtime
 * escucha los INSERT de la tabla, no importa quién los hizo.
 */

export const CHAT_INBOX_KEY = ['chat', 'inbox'] as const;
const messagesKey = (conversationId: string) => ['chat', 'messages', conversationId] as const;

/** Cada cuánto se buscan mensajes nuevos de la conversación abierta. */
export const POLL_INTERVAL_MS = 4_000;
/** Cada cuánto se refresca la bandeja sin Realtime, para que el contador de no leídos no quede viejo. */
export const INBOX_REFRESH_MS = 15_000;
/** Con el canal de la bandeja en vivo, la consulta es solo respaldo: no duplica el tráfico. */
export const INBOX_LIVE_REFRESH_MS = 30_000;
/** Varias señales seguidas (INSERT, "mensaje", "leí") releen la bandeja una sola vez. */
export const INBOX_INVALIDATE_MS = 400;
/** Como mucho un pedido de mensajes por este tiempo por los avisos "leí"/"mensaje". */
export const SIGNAL_REFETCH_MS = 1_000;
/** Con el socket en vivo, la consulta es solo una reconciliación de fondo. */
export const LIVE_RECONCILE_MS = 15_000;
/** Cuánto sigue la burbuja de "escribiendo" sin un aviso nuevo. */
export const TYPING_VISIBLE_MS = 4_000;

/** Un 4xx no se arregla reintentando: ni una conversación ajena ni un id que no existe. */
const retryUnlessClientError = (failureCount: number, error: Error): boolean =>
  !(error instanceof ApiError && error.status >= 400 && error.status < 500) && failureCount < 1;

/** La app en primer plano: con la pantalla apagada no se consulta nada. */
const appActive = (): boolean => AppState.currentState === 'active';

/**
 * El socket no tiene sentido en segundo plano: iOS lo corta a los pocos segundos
 * y en Android el heartbeat despierta la radio. `inactive` (selector de apps,
 * un diálogo del sistema) todavía cuenta como visible.
 */
const visible = (): boolean => AppState.currentState !== 'background';

/** Si la app se ve; cambia al pasar a segundo plano y al volver. */
function useAppVisible(): boolean {
  const [esVisible, setEsVisible] = useState(visible);
  useEffect(() => {
    setEsVisible(visible());
    const sub = AppState.addEventListener('change', (estado) =>
      setEsVisible(estado !== 'background'),
    );
    return () => sub.remove();
  }, []);
  return esVisible;
}

let inboxTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Relee la bandeja, pero juntando los pedidos: un mensaje nuevo la dispara desde
 * el canal de la bandeja, el de la conversación y los avisos a la vez, y la
 * bandeja se bajaría entera varias veces. El primero abre una ventana corta y
 * todos los demás entran en ese mismo pedido.
 */
export function invalidateInboxSoon(queryClient: QueryClient): void {
  if (inboxTimer) return;
  inboxTimer = setTimeout(() => {
    inboxTimer = undefined;
    void queryClient.invalidateQueries({ queryKey: CHAT_INBOX_KEY });
  }, INBOX_INVALIDATE_MS);
}

/** Mis conversaciones y con quién puedo abrir una nueva. */
export function useConversations() {
  return useQuery({
    queryKey: CHAT_INBOX_KEY,
    queryFn: getMyConversations,
    refetchInterval: () =>
      appActive() ? (isInboxLive() ? INBOX_LIVE_REFRESH_MS : INBOX_REFRESH_MS) : false,
    retry: retryUnlessClientError,
  });
}

/**
 * Los mensajes de una conversación, de a páginas: la primera es la más reciente
 * y `fetchNextPage` trae las anteriores.
 *
 * La consulta periódica pide solo la página más reciente y la funde con lo que
 * hay: un `refetch` del `useInfiniteQuery` volvería a pedir, una por una, todas
 * las páginas que el paciente fue abriendo para atrás.
 */
export function useMessages(conversationId: string | undefined, live = false) {
  const queryClient = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: messagesKey(conversationId ?? ''),
    queryFn: ({ pageParam }) => getMessages(conversationId!, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.hayMas ? last.mensajes[0]?.id : undefined),
    enabled: Boolean(conversationId),
    retry: retryUnlessClientError,
  });

  useEffect(() => {
    if (!conversationId) return;
    let detenido = false;
    // Un 403/404 persistente (conversación ajena o borrada) no se arregla
    // esperando: se corta la consulta periódica en vez de repetirla cada 4 s.
    const alFallar = () => {
      detenido = true;
      clearInterval(timer);
    };
    const timer = setInterval(
      () => {
        if (appActive()) reconcileLatest(queryClient, conversationId, alFallar);
      },
      live ? LIVE_RECONCILE_MS : POLL_INTERVAL_MS,
    );
    // Al volver a primer plano no se espera al próximo ciclo: lo que llegó
    // mientras el teléfono estaba bloqueado aparece apenas se lo desbloquea.
    const alVolver = AppState.addEventListener('change', (estado) => {
      if (estado === 'active' && !detenido) reconcileLatest(queryClient, conversationId, alFallar);
    });
    return () => {
      clearInterval(timer);
      alVolver.remove();
    };
  }, [conversationId, live, queryClient]);

  const messages = useMemo(
    () => mergeMessages([], query.data?.pages.flatMap((page) => page.mensajes) ?? []),
    [query.data],
  );

  return { ...query, messages };
}

/**
 * Con un pedido en vuelo no se manda otro: se anota y se repite una sola vez al
 * terminar. Con el backend de Render despertando, un pedido puede tardar más que
 * el intervalo, y sin esto se apilarían.
 */
const inFlight = new Map<string, { again: boolean }>();

function reconcileLatest(
  queryClient: QueryClient,
  conversationId: string,
  onFatal: () => void,
): void {
  const running = inFlight.get(conversationId);
  if (running) {
    running.again = true;
    return;
  }
  const state = { again: false };
  inFlight.set(conversationId, state);
  getMessages(conversationId)
    .then((page) => {
      const conocidos = new Set(
        queryClient
          .getQueryData<InfiniteData<MessagesPage, string | undefined>>(messagesKey(conversationId))
          ?.pages[0]?.mensajes.map((m) => m.id),
      );
      addToCache(queryClient, conversationId, page.mensajes);
      // Un mensaje nuevo cambia el último mensaje y los no leídos de la bandeja.
      if (page.mensajes.some((m) => !conocidos.has(m.id))) invalidateInboxSoon(queryClient);
    })
    // Un fallo de red no pisa lo que ya se ve: se reintenta en el próximo ciclo.
    // Un 403/404 no es de red: la conversación ya no es accesible y se corta.
    .catch((error: unknown) => {
      if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
        state.again = false;
        onFatal();
      }
    })
    .finally(() => {
      inFlight.delete(conversationId);
      if (state.again) reconcileLatest(queryClient, conversationId, onFatal);
    });
}

/** Suma mensajes a la página más reciente de la caché, sin duplicarlos. */
function addToCache(
  queryClient: QueryClient,
  conversationId: string,
  incoming: ChatMessage[],
): void {
  queryClient.setQueryData<InfiniteData<MessagesPage, string | undefined>>(
    messagesKey(conversationId),
    (data) => {
      if (!data || data.pages.length === 0) return data;
      const [latest, ...older] = data.pages;
      // Sin mensajes nuevos ni cambios de lectura se devuelve la misma
      // referencia: React Query no notifica y no hay re-render ni reorden.
      const actuales = new Map(latest!.mensajes.map((m) => [m.id, m]));
      const hayCambios = incoming.some((m) => {
        const actual = actuales.get(m.id);
        return !actual || actual.leidoEl !== m.leidoEl;
      });
      if (!hayCambios) return data;
      return {
        ...data,
        pages: [{ ...latest!, mensajes: mergeMessages(latest!.mensajes, incoming) }, ...older],
      };
    },
  );
}

/**
 * Escucha la conversación abierta por Realtime y devuelve el estado del socket.
 * Al quedar suscripto pide **solo lo último** (`reconcileLatest`): lo que llegó
 * entre la carga inicial y la suscripción no viene por el socket, y un
 * `invalidateQueries` releería todas las páginas cargadas.
 *
 * En segundo plano se desuscribe (sin canales, supabase-js cierra el socket) y
 * el estado vuelve a `conectando`: al volver se une de nuevo y recién con el
 * `SUBSCRIBED` pasa a `en-vivo` y se sincroniza.
 */
export function useConversationRealtime(conversationId: string | undefined): RealtimeStatus {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<RealtimeStatus>('conectando');
  const visibleAhora = useAppVisible();

  useEffect(() => {
    if (!conversationId) return;
    if (!visibleAhora) {
      setStatus('conectando');
      return;
    }
    return subscribeToConversation(
      conversationId,
      (message) => {
        addToCache(queryClient, conversationId, [message]);
        invalidateInboxSoon(queryClient);
      },
      (next) => {
        setStatus(next);
        if (next === 'en-vivo') reconcileLatest(queryClient, conversationId, () => {});
      },
      // Un evento ilegible no se pierde: se pide lo último al backend.
      () => reconcileLatest(queryClient, conversationId, () => {}),
    );
  }, [conversationId, queryClient, visibleAhora]);

  return status;
}

/**
 * La bandeja en vivo: un mensaje nuevo mío, de cualquier conversación (incluida
 * una que todavía no existía para mí), actualiza la lista y el contador sin
 * esperar la consulta periódica.
 *
 * Se puede llamar desde varias pantallas a la vez: comparten un solo canal.
 * En segundo plano se baja, y al volver se relee la bandeja una vez.
 */
export function useInboxRealtime(): void {
  const queryClient = useQueryClient();
  const visibleAhora = useAppVisible();
  const estuvoOculta = useRef(false);

  useEffect(() => {
    if (!visibleAhora) {
      estuvoOculta.current = true;
      return;
    }
    if (estuvoOculta.current) {
      // Lo que llegó con el socket cerrado no vuelve a pasar por él.
      estuvoOculta.current = false;
      invalidateInboxSoon(queryClient);
    }
    return subscribeToInbox(() => invalidateInboxSoon(queryClient));
  }, [queryClient, visibleAhora]);
}

/**
 * Los avisos en vivo entre los dos dispositivos: "escribiendo…" (se apaga solo
 * si dejan de llegar), "leí" (mis "Leído" aparecen al momento) y "mandé un
 * mensaje" (el otro lo pide al backend sin esperar a Postgres Changes).
 */
export function useChatSignals(conversationId: string | undefined) {
  const queryClient = useQueryClient();
  const [othersTyping, setOthersTyping] = useState(false);
  const signals = useRef<ChatSignals | null>(null);
  const visibleAhora = useAppVisible();

  useEffect(() => {
    if (!conversationId || !visibleAhora) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let trailing: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    const correr = () => {
      trailing = undefined;
      last = Date.now();
      reconcileLatest(queryClient, conversationId, () => {});
      invalidateInboxSoon(queryClient);
    };
    // "leí" y "mensaje" llegan en ráfaga: se pide enseguida el primero y el resto
    // se junta en un único pedido al terminar la ventana.
    const pedir = () => {
      const falta = last + SIGNAL_REFETCH_MS - Date.now();
      if (falta <= 0) correr();
      else trailing ??= setTimeout(correr, falta);
    };
    signals.current = subscribeToChatSignals(conversationId, {
      onTyping: () => {
        setOthersTyping(true);
        clearTimeout(timer);
        timer = setTimeout(() => setOthersTyping(false), TYPING_VISIBLE_MS);
      },
      onRead: pedir,
      onMessage: pedir,
    });
    return () => {
      clearTimeout(timer);
      clearTimeout(trailing);
      signals.current?.stop();
      signals.current = null;
      setOthersTyping(false);
    };
  }, [conversationId, queryClient, visibleAhora]);

  const notifyTyping = useCallback(() => signals.current?.notifyTyping(), []);
  const notifyRead = useCallback(() => signals.current?.notifyRead(), []);
  const notifyMessage = useCallback(() => signals.current?.notifyMessage(), []);
  const clearTyping = useCallback(() => setOthersTyping(false), []);

  return { othersTyping, notifyTyping, notifyRead, notifyMessage, clearTyping };
}

export function useSendMessage(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (contenido: string) => sendMessage(conversationId, contenido),
    onSuccess: (message) => {
      addToCache(queryClient, conversationId, [message]);
      invalidateInboxSoon(queryClient);
    },
  });
}

/**
 * Manda una foto o un PDF con un texto opcional (ENG-102).
 *
 * La copia del archivo en el caché del celular no está cifrada y son datos
 * médicos: se borra acá y no en la pantalla, porque estos callbacks corren
 * aunque el paciente haya salido del chat a mitad de la subida. Enviado, se
 * borra siempre; si falla, solo con la pantalla cerrada: abierta, el archivo
 * queda para "Reintentar" y lo borra "Descartar".
 */
export function useSendAttachment(conversationId: string) {
  const queryClient = useQueryClient();
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);
  return useMutation({
    mutationFn: ({ file, contenido }: { file: PickedFile; contenido?: string }) =>
      sendAttachment(conversationId, file, contenido),
    onSuccess: (message, { file }) => {
      discardPickedFile(file.uri);
      addToCache(queryClient, conversationId, [message]);
      invalidateInboxSoon(queryClient);
    },
    onError: (_err, { file }) => {
      if (!montado.current) discardPickedFile(file.uri);
    },
  });
}

/**
 * Marca leído lo que mandó la otra persona y actualiza la caché en el lugar: si
 * esperara a la próxima consulta, la pantalla seguiría viendo mensajes sin leer
 * y volvería a pedir la marca.
 */
export function useMarkConversationRead(conversationId: string, myId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => markConversationRead(conversationId),
    onSuccess: () => {
      const now = new Date().toISOString();
      queryClient.setQueryData<InfiniteData<MessagesPage, string | undefined>>(
        messagesKey(conversationId),
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              mensajes: page.mensajes.map((m) =>
                m.autorId !== myId && m.leidoEl === null ? { ...m, leidoEl: now } : m,
              ),
            })),
          },
      );
      invalidateInboxSoon(queryClient);
    },
  });
}

/**
 * Arranca una conversación con el primer mensaje: recién ahí se crea en el
 * backend, así abrir el chat con alguien y arrepentirse no deja una conversación
 * vacía en ninguna de las dos bandejas. Es el mismo criterio que la web.
 *
 * Limitación conocida: son dos pedidos (abrir y enviar). Si el segundo falla,
 * la conversación ya existe en el backend y queda vacía en la bandeja; al
 * reintentar, `openConversation` devuelve la misma, así que no se duplica.
 */
export function useStartConversation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      contraparteId,
      contenido,
    }: {
      contraparteId: string;
      contenido: string;
    }) => {
      const conversation = await openConversation(contraparteId);
      const message = await sendMessage(conversation.id, contenido);
      return { conversation, message };
    },
    onSuccess: ({ conversation, message }) => {
      // La conversación recién creada arranca con el mensaje que se acaba de
      // mandar, sin pasar por "Cargando los mensajes…": el paciente lo escribió
      // hace un instante y no tiene por qué dejar de verlo.
      queryClient.setQueryData<InfiniteData<MessagesPage, string | undefined>>(
        messagesKey(conversation.id),
        (data) =>
          data ?? { pages: [{ mensajes: [message], hayMas: false }], pageParams: [undefined] },
      );
      return queryClient.invalidateQueries({ queryKey: CHAT_INBOX_KEY });
    },
  });
}
