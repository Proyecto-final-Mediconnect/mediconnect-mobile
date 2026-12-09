import { createNavigationContainerRef } from '@react-navigation/native';
import * as Notifications from 'expo-notifications';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import {
  messagePushData,
  pushGranted,
  pushTarget,
  registerForPush,
  registerGrantedPush,
  type MessagePushData,
  type PushTarget,
} from '../infrastructure/notifications/push';
import type { RootStackParamList } from './types';

/**
 * El navegador, accesible desde fuera de las pantallas: tocar una notificación
 * pasa fuera del árbol de React Navigation.
 */
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

type Route = { name: string; params?: object } | undefined;

/** Si el paciente está mirando justo esa conversación: ahí el aviso sobra. */
export function isViewingConversation(route: Route, conversationId: string): boolean {
  return (
    route?.name === 'Conversacion' &&
    (route.params as { conversationId?: string } | undefined)?.conversationId === conversationId
  );
}

/** A dónde lleva tocar el aviso de un mensaje: la conversación, no el inicio. */
export function conversationRoute(data: MessagePushData): RootStackParamList['Conversacion'] {
  return {
    contraparteId: data.contraparteId,
    nombre: data.nombre,
    conversationId: data.conversationId,
  };
}

// Con la app abierta, el aviso se muestra salvo que ya esté en esa conversación
// (ahí el mensaje llega solo). Va a nivel de módulo: el handler tiene que estar
// antes de que llegue el primer aviso.
//
// En la versión web (Expo web) no hay push: expo-notifications rechaza estas
// llamadas con "not available on web". Ninguna puede romper la app, así que
// todas atrapan su error.
const olvidarUltimoAviso = (): void => {
  Notifications.clearLastNotificationResponseAsync().catch(() => {});
};

try {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = messagePushData(notification.request.content.data);
      const hidden =
        data !== null &&
        isViewingConversation(navigationRef.getCurrentRoute(), data.conversationId);
      return {
        shouldShowBanner: !hidden,
        shouldShowList: !hidden,
        shouldPlaySound: !hidden,
        shouldSetBadge: false,
      };
    },
  });
} catch {
  // Sin push en esta plataforma.
}

/**
 * Registra el push al iniciar sesión y lleva a la conversación al tocar un
 * aviso, también si la app estaba cerrada (el aviso que la abrió).
 *
 * El toque puede llegar antes de que haya sesión o de que el navegador esté
 * listo (la app arranca desde el aviso): queda pendiente y se usa apenas se
 * pueda. Mientras la sesión se restaura no se navega: después del ingreso sí.
 *
 * Con `signedOut` (nadie ingresado) el aviso se descarta: era de la sesión
 * anterior, y el próximo que ingrese en el celular no tiene que terminar en esa
 * conversación.
 */
export function usePushNotifications(
  signedIn: boolean,
  navigationReady: boolean,
  signedOut: boolean,
): void {
  const pending = useRef<PushTarget | null>(null);
  // Los listeners se instalan una vez: leen el estado actual por estos refs.
  const listo = useRef(false);
  listo.current = signedIn && navigationReady;
  const sinSesion = useRef(false);
  sinSesion.current = signedOut;

  const openPending = useRef(() => {
    const target = pending.current;
    if (!target || !listo.current || !navigationRef.isReady()) return;
    pending.current = null;
    // Si no, al volver a abrir la app desde el ícono llevaría otra vez al mismo lugar.
    olvidarUltimoAviso();
    if (target.kind === 'conversacion') {
      navigationRef.navigate('Conversacion', conversationRoute(target.data));
    } else {
      // ENG-204: el aviso de un turno lleva a ese turno, donde están las opciones.
      navigationRef.navigate('Turno', { appointmentId: target.appointmentId });
    }
  }).current;

  useEffect(() => {
    if (signedIn) void registerForPush();
  }, [signedIn]);

  // ENG-232: si el paciente activa los avisos desde los ajustes del celular (el
  // "Abrir ajustes del celular" de Mi perfil, o por su cuenta), la app no se
  // entera sola. Al volver a primer plano se relee el permiso y, si pasó a
  // concedido, se registra el token.
  useEffect(() => {
    if (!signedIn) return;
    let vigente = true;
    let concedido: boolean | null = null;
    const revisar = async (): Promise<void> => {
      const ahora = await pushGranted();
      if (!vigente) return;
      if (concedido === false && ahora) void registerGrantedPush();
      concedido = ahora;
    };
    void revisar();
    const sub = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') void revisar();
    });
    return () => {
      vigente = false;
      sub.remove();
    };
  }, [signedIn]);

  useEffect(() => {
    let vigente = true;
    const recibir = (response: Notifications.NotificationResponse | null): void => {
      if (!vigente || !response) return;
      if (sinSesion.current) {
        olvidarUltimoAviso();
        return;
      }
      pending.current = pushTarget(response.notification.request.content.data);
      openPending();
    };
    Notifications.getLastNotificationResponseAsync()
      .then(recibir)
      .catch(() => {});
    const subscription = Notifications.addNotificationResponseReceivedListener(recibir);
    return () => {
      vigente = false;
      subscription.remove();
    };
  }, [openPending]);

  // Al cerrar sesión —o si la que se restauraba ya no vale— se olvida el aviso
  // pendiente, también el que abrió la app: si no, el próximo arranque lo usaría.
  useEffect(() => {
    if (!signedOut) return;
    pending.current = null;
    olvidarUltimoAviso();
  }, [signedOut]);

  // Recién con sesión y navegador listos se abre lo que quedó pendiente.
  useEffect(() => {
    openPending();
  }, [signedIn, navigationReady, openPending]);
}
