import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  createEmergencyCard,
  disableEmergencyCard,
  fetchEmergencyCard,
  fetchAccesses,
  fetchHistory,
  fetchMyCode,
  fetchScope,
  fetchVitalBlock,
  revokeAccess,
  saveScope,
} from '../api';
import type { MediPassScope } from '../types';
import { proximaConsultaDelCodigo } from '../lib/medipass';

export const CODIGO_KEY = ['medipass', 'code'] as const;
const ACCESOS_KEY = ['medipass', 'accesses'] as const;
const HISTORIAL_KEY = ['medipass', 'historial'] as const;

/**
 * El código vigente (ENG-72). Se vuelve a pedir justo cuando vence, así el QR
 * nunca muestra uno que ya no sirve. `enabled` en falso mientras está oculto:
 * con la app en segundo plano o en otra pestaña no hay nada que mostrar ni que
 * renovar.
 *
 * El vencimiento se compara con el reloj del teléfono. Los teléfonos lo
 * sincronizan por red, así que el desfase es de segundos; y quien decide si un
 * código vale es el backend al canjearlo, no la app.
 */
export function useMyMediPassCode(enabled: boolean) {
  return useQuery({
    queryKey: CODIGO_KEY,
    queryFn: fetchMyCode,
    enabled,
    // Nada de guardarlo después de dejar de mostrarlo (ENG-117).
    gcTime: 0,
    refetchInterval: (query) =>
      proximaConsultaDelCodigo(
        query.state.status === 'error' ? null : (query.state.data?.expiraEl ?? null),
        new Date(),
      ),
  });
}

export function useVitalBlock() {
  return useQuery({ queryKey: ['medipass', 'vital'], queryFn: fetchVitalBlock });
}

/**
 * Quién está mirando el MediPass (ENG-74). Se refresca cada 30 segundos
 * mientras la pantalla está abierta: es "en tiempo real" en la medida en que
 * importa, sin tener un socket abierto para una lista de dos o tres filas.
 */
export function useAccesses() {
  return useQuery({ queryKey: ACCESOS_KEY, queryFn: fetchAccesses, refetchInterval: 30_000 });
}

export function useRevokeAccess() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: revokeAccess,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ACCESOS_KEY });
      // El historial muestra el acceso recién cortado como "Lo cortaste vos".
      void queryClient.invalidateQueries({ queryKey: HISTORIAL_KEY });
    },
  });
}

const SCOPE_KEY = ['medipass', 'scope'] as const;

/** Qué bloques ve un consultante externo (ENG-149). */
export function useScope() {
  return useQuery({ queryKey: SCOPE_KEY, queryFn: fetchScope });
}

/** Cambia el scope al instante y lo guarda; si falla, vuelve atrás. */
export function useSaveScope() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: saveScope,
    onMutate: async (nuevo: MediPassScope) => {
      await queryClient.cancelQueries({ queryKey: SCOPE_KEY });
      const anterior = queryClient.getQueryData<MediPassScope>(SCOPE_KEY);
      queryClient.setQueryData(SCOPE_KEY, nuevo);
      return { anterior };
    },
    onError: (_error, _nuevo, contexto) => {
      if (contexto?.anterior) queryClient.setQueryData(SCOPE_KEY, contexto.anterior);
    },
    onSuccess: (guardado) => queryClient.setQueryData(SCOPE_KEY, guardado),
    // Al final, falle o no, se relee: si el PUT falló o cambió desde la web, la
    // caché vuelve a ser lo que dice el servidor.
    onSettled: () => queryClient.invalidateQueries({ queryKey: SCOPE_KEY }),
  });
}

const TARJETA_KEY = ['medipass', 'emergency-card'] as const;

/** Si hay una tarjeta de emergencia activa (ENG-176). */
export function useEmergencyCard() {
  return useQuery({ queryKey: TARJETA_KEY, queryFn: fetchEmergencyCard });
}

/**
 * Genera (o regenera) la tarjeta. `gcTime: 0`: el token no se queda en la caché
 * de mutaciones, vive solo en el componente que lo muestra. Regenerar corta los
 * accesos abiertos con la anterior, así que también se relee la lista.
 */
export function useCreateEmergencyCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createEmergencyCard,
    gcTime: 0,
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: TARJETA_KEY }),
        queryClient.invalidateQueries({ queryKey: ACCESOS_KEY }),
      ]),
  });
}

/** Desactiva la tarjeta; también corta lo que había abierto. */
export function useDisableEmergencyCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: disableEmergencyCard,
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: TARJETA_KEY }),
        queryClient.invalidateQueries({ queryKey: ACCESOS_KEY }),
      ]),
  });
}

/**
 * El historial de accesos (ENG-76), de a páginas: `fetchNextPage` trae los
 * anteriores. Se refresca con los accesos de ahora, para que el que se abre o
 * se cierra mientras se mira aparezca sin salir de la pantalla.
 */
export function useHistory(desde = '') {
  return useInfiniteQuery({
    // ENG-294: con `desde`, solo los accesos desde ese día (los atajos de fecha).
    queryKey: [...HISTORIAL_KEY, desde],
    queryFn: ({ pageParam }) => fetchHistory(pageParam, desde),
    initialPageParam: 1,
    getNextPageParam: (ultima) => (ultima.hayMas ? ultima.pagina + 1 : undefined),
    refetchInterval: 30_000,
  });
}
