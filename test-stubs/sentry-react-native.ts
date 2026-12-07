/*
 * Stub de `@sentry/react-native` para Vitest: el SDK real carga módulos nativos
 * que en jsdom no existen. Registra las llamadas a `init` para que los tests
 * puedan verificar si se inicializó y con qué opciones, y los mensajes capturados.
 */
export const llamadasAInit: unknown[] = [];

export function init(options: unknown): void {
  llamadasAInit.push(options);
}

export function wrap<T>(componente: T): T {
  return componente;
}

export const mensajesCapturados: { message: string; context: unknown }[] = [];

export function captureMessage(message: string, context?: unknown): string {
  mensajesCapturados.push({ message, context });
  return 'evento';
}

export const excepcionesCapturadas: { error: unknown; context: unknown }[] = [];

export function captureException(error: unknown, context?: unknown): string {
  excepcionesCapturadas.push({ error, context });
  return 'evento';
}
