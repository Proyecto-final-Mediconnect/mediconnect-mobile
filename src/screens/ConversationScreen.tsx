import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSessionUser } from '../features/auth/session';
import { Avatar } from '../features/chat/components/Avatar';
import { MessageAttachment } from '../features/chat/components/MessageAttachment';
import { TypingDots } from '../features/chat/components/TypingDots';
import {
  useConversations,
  useMarkConversationRead,
  useChatSignals,
  useConversationRealtime,
  useMessages,
  useSendAttachment,
  useSendMessage,
  useStartConversation,
} from '../features/chat/hooks/use-chat';
import { useTypingAnnouncement } from '../features/chat/hooks/use-typing-announcement';
import { formatHour, layoutMessages, type MessageRow } from '../features/chat/lib/chat';
import { UploadSourceSheet } from '../features/patient-documents/components/UploadSourceSheet';
import { formatSize } from '../features/patient-documents/lib/document-file';
import {
  discardPickedFile,
  pickFile,
  type PickSource,
} from '../features/patient-documents/lib/pick-file';
import type { PickedFile } from '../features/patient-documents/types';
import type { RootStackParamList } from '../navigation/types';
import { useKeyboardHeight } from '../shared/hooks/use-keyboard-height';
import { Screen, ScreenHeader } from '../shared/ui/Screen';
import { ErrorState, LoadingState } from '../shared/ui/StatusViews';
import { colors, fonts, fontSize, spacing } from '../shared/ui/theme';

/**
 * Un archivo que se está mandando o que no se pudo mandar (ENG-250). Vive como
 * burbuja propia abajo de la lista hasta que el backend lo confirma: así se ve
 * qué se está subiendo y, si falla, el motivo y el reintento quedan pegados al
 * archivo en lugar de en el compositor.
 */
interface Subida {
  file: PickedFile;
  contenido?: string;
  estado: 'enviando' | 'error';
  motivo?: string;
}

/** El mismo tope que el backend (`MESSAGE_MAX_LENGTH`): el contador avisa antes de que rechace. */
export const MESSAGE_MAX_LENGTH = 2000;
/** Desde cuántos caracteres se muestra cuánto queda. */
const MOSTRAR_CONTADOR_DESDE = 1800;

/**
 * Una conversación con un profesional (ENG-152).
 *
 * Se abre de dos formas: con una conversación que ya existe (`conversationId`)
 * o con alguien a quien todavía no se le escribió. En el segundo caso la
 * conversación se crea recién con el primer mensaje, como en la web.
 */
export function ConversationScreen(): React.JSX.Element {
  const navigation = useNavigation();
  const { params } = useRoute<RouteProp<RootStackParamList, 'Conversacion'>>();
  const { id: myId } = useSessionUser();
  const bandeja = useConversations();

  // Si se entró sin id —desde un turno, por ejemplo— pero ya hay conversación
  // con esa persona, se usa esa: si no, el primer mensaje intentaría abrir una
  // nueva y el backend devolvería la misma, pero la pantalla mostraría vacío un
  // chat que tiene historia.
  const conversationId =
    params.conversationId ??
    bandeja.data?.conversaciones.find((c) => c.contraparte.id === params.contraparteId)?.id;
  const esperandoBandeja = !params.conversationId && bandeja.isPending;

  const header = (
    <ScreenHeader title={params.nombre} subtitle="Profesional" onBack={() => navigation.goBack()} />
  );

  return (
    <Screen header={header} scroll={false} padded={false}>
      {esperandoBandeja ? (
        <LoadingState label="Abriendo la conversación…" />
      ) : conversationId ? (
        <Conversation key={conversationId} conversationId={conversationId} myId={myId} />
      ) : (
        <Draft
          contraparteId={params.contraparteId}
          nombre={params.nombre}
          onStarted={(id) => navigation.setParams({ conversationId: id })}
        />
      )}
    </Screen>
  );
}

function Conversation({
  conversationId,
  myId,
}: {
  conversationId: string;
  myId: string;
}): React.JSX.Element {
  const estado = useConversationRealtime(conversationId);
  const mensajes = useMessages(conversationId, estado === 'en-vivo');
  const { othersTyping, notifyTyping, notifyRead, notifyMessage, clearTyping } =
    useChatSignals(conversationId);
  const enviar = useSendMessage(conversationId);
  const enviarArchivo = useSendAttachment(conversationId);
  const marcarLeido = useMarkConversationRead(conversationId, myId);
  const [subida, setSubida] = useState<Subida | null>(null);
  const { mutate: mandarArchivo } = enviarArchivo;
  // Un doble toque en "Reintentar" llega antes de que la burbuja se vuelva a
  // dibujar: sin esta marca el archivo se subiría dos veces.
  const subiendo = useRef(false);

  const subir = useCallback(
    (file: PickedFile, contenido?: string): void => {
      if (subiendo.current) return;
      subiendo.current = true;
      setSubida({ file, contenido, estado: 'enviando' });
      // La copia del caché la borra `useSendAttachment` al confirmarse el envío.
      mandarArchivo(
        { file, contenido },
        {
          onSuccess: () => {
            subiendo.current = false;
            notifyMessage();
            setSubida(null);
          },
          onError: (err) => {
            subiendo.current = false;
            setSubida({ file, contenido, estado: 'error', motivo: err.message });
          },
        },
      );
    },
    [mandarArchivo, notifyMessage],
  );

  // Al salir del chat, un envío que falló ya no se puede reintentar: se borra su
  // copia. Si todavía estaba subiendo, la borra `useSendAttachment` al terminar.
  const subidaActual = useRef(subida);
  subidaActual.current = subida;
  useEffect(
    () => () => {
      const pendiente = subidaActual.current;
      if (pendiente?.estado === 'error') discardPickedFile(pendiente.file.uri);
    },
    [],
  );

  // Cuando hay algo de la otra persona sin leer —al abrir, o porque llegó con la
  // consulta periódica—, se marca. Una sola vez por mensaje: el `ref` guarda el
  // último que ya se pidió marcar, para no repetir el PATCH en cada render.
  const ultimoMarcado = useRef<string | null>(null);
  const sinLeer = mensajes.messages.filter((m) => m.autorId !== myId && m.leidoEl === null);
  const ultimoSinLeer = sinLeer.at(-1)?.id ?? null;
  const { mutate: marcar } = marcarLeido;
  useEffect(() => {
    if (!ultimoSinLeer || ultimoMarcado.current === ultimoSinLeer) return;
    ultimoMarcado.current = ultimoSinLeer;
    // Si el PATCH falla se libera la marca: se reintenta al reabrir la pantalla
    // o cuando llegue otro mensaje (sin bucle de reintentos inmediatos).
    marcar(undefined, {
      // Al otro le llega "leí" y ve el "Leído" al momento.
      onSuccess: notifyRead,
      onError: () => {
        ultimoMarcado.current = null;
      },
    });
  }, [ultimoSinLeer, marcar, notifyRead]);

  // Llegó lo que estaba escribiendo: la burbuja ya no tiene sentido.
  const ultimoAjeno = mensajes.messages.findLast((m) => m.autorId !== myId)?.id;
  useEffect(() => {
    if (ultimoAjeno) clearTyping();
  }, [ultimoAjeno, clearTyping]);

  // La lista va invertida —el último mensaje abajo y pegado al teclado—, así que
  // las filas van de la más nueva a la más vieja.
  const filas = useMemo(
    () => layoutMessages(mensajes.messages, myId).reverse(),
    [mensajes.messages, myId],
  );

  if (mensajes.isPending) return <LoadingState label="Cargando los mensajes…" />;
  if (mensajes.isError) {
    return <ErrorState message={mensajes.error.message} onRetry={() => void mensajes.refetch()} />;
  }

  return (
    <Chat
      filas={filas}
      vacio={null}
      cargandoAnteriores={mensajes.isFetchingNextPage}
      onLlegarAlPrincipio={() => {
        if (mensajes.hasNextPage && !mensajes.isFetchingNextPage) void mensajes.fetchNextPage();
      }}
      conversationId={conversationId}
      escribiendo={othersTyping}
      sinConexionEnVivo={estado === 'sin-conexion'}
      enviando={enviar.isPending || subida?.estado === 'enviando'}
      error={enviar.isError ? enviar.error.message : null}
      subida={subida}
      onReintentar={() => {
        if (subida) subir(subida.file, subida.contenido);
      }}
      onDescartar={(devolverTexto) => {
        if (!subida || subiendo.current) return;
        discardPickedFile(subida.file.uri);
        setSubida(null);
        // Se descarta el archivo, no lo que escribió: el comentario vuelve al campo.
        if (subida.contenido) devolverTexto(subida.contenido);
      }}
      onEnviar={(texto, limpiar) => {
        enviar.mutate(texto, {
          onSuccess: () => {
            notifyMessage();
            limpiar();
          },
        });
      }}
      onAdjuntar={(file, texto, limpiar) => {
        enviar.reset();
        // El archivo pasa del compositor a su burbuja: el campo queda libre.
        if (subida) discardPickedFile(subida.file.uri);
        limpiar();
        subir(file, texto || undefined);
      }}
      onEscribir={() => {
        notifyTyping();
        if (enviar.isError) enviar.reset();
      }}
    />
  );
}

function Draft({
  contraparteId,
  nombre,
  onStarted,
}: {
  contraparteId: string;
  nombre: string;
  onStarted: (conversationId: string) => void;
}): React.JSX.Element {
  const empezar = useStartConversation();

  return (
    <Chat
      filas={[]}
      vacio={
        <View style={styles.vacio}>
          <Avatar nombre={nombre} size={56} />
          <Text style={styles.vacioTitulo}>Escribile a {nombre}</Text>
          <Text style={styles.vacioTexto}>
            La conversación empieza con tu primer mensaje. Para una urgencia, no esperes la
            respuesta: llamá al 107.
          </Text>
        </View>
      }
      cargandoAnteriores={false}
      onLlegarAlPrincipio={() => {}}
      enviando={empezar.isPending}
      error={empezar.isError ? empezar.error.message : null}
      onEnviar={(texto, limpiar) =>
        empezar.mutate(
          { contraparteId, contenido: texto },
          {
            onSuccess: ({ conversation }) => {
              limpiar();
              onStarted(conversation.id);
            },
          },
        )
      }
      onEscribir={() => {
        if (empezar.isError) empezar.reset();
      }}
    />
  );
}

interface ChatProps {
  filas: MessageRow[];
  /** Lo que se ve sin mensajes: la presentación de un chat nuevo. */
  vacio: React.ReactNode;
  cargandoAnteriores: boolean;
  onLlegarAlPrincipio: () => void;
  enviando: boolean;
  error: string | null;
  /** Manda el texto. `limpiar` vacía el campo: solo se llama si el envío salió. */
  onEnviar: (texto: string, limpiar: () => void) => void;
  /**
   * Manda una foto o un PDF con el texto como comentario (ENG-102). Sin esto no
   * hay botón de adjuntar: un chat nuevo arranca con texto.
   */
  onAdjuntar?: (file: PickedFile, texto: string, limpiar: () => void) => void;
  onEscribir: () => void;
  /** Para pedir los archivos de los mensajes. Sin conversación todavía, no hay. */
  conversationId?: string;
  /** La otra persona está escribiendo (Realtime). */
  escribiendo?: boolean;
  /** Realtime no conectó: los mensajes llegan con la consulta de respaldo. */
  sinConexionEnVivo?: boolean;
  /** El archivo que se está mandando o que falló (ENG-250). */
  subida?: Subida | null;
  onReintentar?: () => void;
  /** Descarta el archivo que falló. `devolverTexto` pone su comentario de nuevo en el campo. */
  onDescartar?: (devolverTexto: (texto: string) => void) => void;
}

/** La lista de mensajes y el campo para escribir, sin saber si la conversación ya existe. */
function Chat({
  filas,
  vacio,
  cargandoAnteriores,
  onLlegarAlPrincipio,
  enviando,
  error,
  onEnviar,
  onAdjuntar,
  onEscribir,
  conversationId,
  escribiendo = false,
  sinConexionEnVivo = false,
  subida = null,
  onReintentar,
  onDescartar,
}: ChatProps): React.JSX.Element {
  const insets = useSafeAreaInsets();
  const { abierto: tecladoAbierto, margen, onLayout } = useKeyboardHeight();
  useTypingAnnouncement(escribiendo);
  const [texto, setTexto] = useState('');
  const [archivo, setArchivo] = useState<PickedFile | null>(null);
  // El elegido, al momento: para borrar su copia al reemplazarlo o al salir.
  const archivoActual = useRef<PickedFile | null>(null);
  const [eligiendo, setEligiendo] = useState(false);
  const [problemaArchivo, setProblemaArchivo] = useState<string | null>(null);
  const limpio = texto.trim();
  const puedeEnviar =
    (limpio.length > 0 || archivo !== null) && limpio.length <= MESSAGE_MAX_LENGTH && !enviando;

  /**
   * Cambia el archivo del compositor. `descartar`: el que había no se va a
   * mandar (lo quitó, lo reemplazó), así que se borra su copia del caché. Al
   * mandarlo no: pasa a la burbuja de la subida.
   */
  const ponerArchivo = useCallback((file: PickedFile | null, descartar: boolean): void => {
    const anterior = archivoActual.current;
    if (descartar && anterior && anterior.uri !== file?.uri) discardPickedFile(anterior.uri);
    archivoActual.current = file;
    setArchivo(file);
  }, []);

  // Si sale del chat con un archivo elegido sin mandar, su copia no queda en el caché.
  useEffect(
    () => () => {
      if (archivoActual.current) discardPickedFile(archivoActual.current.uri);
    },
    [],
  );

  const mandar = (): void => {
    if (!puedeEnviar) return;
    if (archivo && onAdjuntar) {
      onAdjuntar(archivo, limpio, () => {
        setTexto('');
        ponerArchivo(null, false);
      });
    } else {
      onEnviar(limpio, () => setTexto(''));
    }
  };

  async function elegir(source: PickSource): Promise<void> {
    setEligiendo(false);
    setProblemaArchivo(null);
    const resultado = await pickFile(source);
    if (resultado.status === 'picked') ponerArchivo(resultado.file, true);
    else if (resultado.status !== 'canceled') setProblemaArchivo(resultado.message);
  }

  const aviso = problemaArchivo ?? error;
  const pendiente = subida ? (
    <BurbujaSubida
      subida={subida}
      onReintentar={onReintentar}
      onDescartar={() =>
        onDescartar?.((comentario) =>
          setTexto((actual) => (actual.trim() ? `${comentario}\n${actual}` : comentario)),
        )
      }
    />
  ) : null;

  return (
    // El teclado tapa la pantalla y el campo sube con él. En Android, solo lo que
    // la ventana no se achicó sola (ver `useKeyboardHeight`), igual que en el ingreso.
    <Animated.View onLayout={onLayout} style={[styles.fill, { paddingBottom: margen }]}>
      {sinConexionEnVivo ? (
        <Text style={styles.sinConexion}>
          Sin conexión en vivo: los mensajes pueden tardar unos segundos.
        </Text>
      ) : null}
      {filas.length === 0 ? (
        <View style={styles.fill}>
          {vacio}
          {pendiente ? <View style={styles.lista}>{pendiente}</View> : null}
        </View>
      ) : (
        <FlatList
          inverted
          data={filas}
          keyExtractor={(fila) => fila.message.id}
          renderItem={({ item }) => <Burbuja fila={item} conversationId={conversationId} />}
          contentContainerStyle={styles.lista}
          onEndReached={onLlegarAlPrincipio}
          onEndReachedThreshold={0.3}
          keyboardShouldPersistTaps="handled"
          // Con la lista invertida, el encabezado queda abajo: ahí van los tres puntos de
          // "escribiendo", como en la web.
          ListHeaderComponent={
            pendiente || escribiendo ? (
              <>
                {pendiente}
                {escribiendo ? <TypingDots /> : null}
              </>
            ) : undefined
          }
          // Con la lista invertida, el "final" es arriba: el historial más viejo.
          ListFooterComponent={
            cargandoAnteriores ? (
              <ActivityIndicator style={styles.anteriores} color={colors.brandHover} />
            ) : undefined
          }
        />
      )}

      <View
        style={[
          styles.compositor,
          { paddingBottom: (tecladoAbierto ? 0 : insets.bottom) + spacing.sm },
        ]}
      >
        {aviso ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {aviso}
          </Text>
        ) : null}
        {archivo ? (
          <View style={styles.adjunto}>
            <Ionicons
              name={
                archivo.mimeType === 'application/pdf' ? 'document-text-outline' : 'image-outline'
              }
              size={16}
              color={colors.brandHover}
            />
            <Text style={styles.adjuntoNombre} numberOfLines={1}>
              {archivo.name}
            </Text>
            {archivo.sizeBytes !== null ? (
              <Text style={styles.adjuntoTamano}>{formatSize(archivo.sizeBytes)}</Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Quitar ${archivo.name}`}
              hitSlop={spacing.sm}
              disabled={enviando}
              onPress={() => ponerArchivo(null, true)}
            >
              <Ionicons name="close" size={18} color={colors.muted} />
            </Pressable>
          </View>
        ) : null}
        {limpio.length >= MOSTRAR_CONTADOR_DESDE ? (
          <Text
            style={[styles.contador, limpio.length > MESSAGE_MAX_LENGTH && styles.contadorExcedido]}
          >
            {limpio.length} / {MESSAGE_MAX_LENGTH}
          </Text>
        ) : null}
        <View style={styles.compositorFila}>
          {onAdjuntar ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Adjuntar una foto o un PDF"
              disabled={enviando}
              onPress={() => setEligiendo(true)}
              style={({ pressed }) => [styles.clip, pressed && styles.clipPresionado]}
            >
              <Ionicons name="attach" size={22} color={colors.muted} />
            </Pressable>
          ) : null}
          <TextInput
            accessibilityLabel="Mensaje"
            placeholder={archivo ? 'Agregá un comentario (opcional)' : 'Escribí un mensaje'}
            placeholderTextColor={colors.mutedSoft}
            value={texto}
            onChangeText={(valor) => {
              setTexto(valor);
              onEscribir();
            }}
            multiline
            style={styles.campo}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Enviar"
            accessibilityState={{ disabled: !puedeEnviar, busy: enviando }}
            disabled={!puedeEnviar}
            onPress={mandar}
            style={({ pressed }) => [
              styles.enviar,
              !puedeEnviar && styles.enviarDeshabilitado,
              pressed && styles.enviarPresionado,
            ]}
          >
            {enviando ? (
              <ActivityIndicator color={colors.inkDeep} />
            ) : (
              <Ionicons name="send" size={18} color={colors.inkDeep} />
            )}
          </Pressable>
        </View>
      </View>

      {onAdjuntar ? (
        <UploadSourceSheet
          visible={eligiendo}
          title="Mandar un archivo"
          description="Una foto o un PDF de hasta 10 MB: un estudio, una receta, una foto de lo que te pasa. Solo lo ven vos y tu profesional."
          conResumen={false}
          onDismiss={() => setEligiendo(false)}
          onPick={(source) => void elegir(source)}
        />
      ) : null}
    </Animated.View>
  );
}

/**
 * El archivo mientras sube, o el aviso de que no salió (ENG-250). Fetch no
 * informa el avance de la subida, así que el indicador es de espera, no un
 * porcentaje.
 */
function BurbujaSubida({
  subida,
  onReintentar,
  onDescartar,
}: {
  subida: Subida;
  onReintentar?: () => void;
  onDescartar?: () => void;
}): React.JSX.Element {
  const { file, contenido, estado, motivo } = subida;
  const fallo = estado === 'error';
  return (
    <View style={[styles.inicioGrupo, styles.burbujaFila, styles.derecha]}>
      <View
        style={[styles.burbuja, fallo ? styles.subidaFallida : styles.subiendo]}
        accessibilityLabel={fallo ? `No se pudo enviar ${file.name}` : `Enviando ${file.name}`}
      >
        <View style={styles.subidaArchivo}>
          {fallo ? (
            <Ionicons name="alert-circle" size={18} color={colors.danger} />
          ) : (
            <ActivityIndicator size="small" color={colors.white} />
          )}
          <Text style={[styles.adjuntoNombre, !fallo && styles.contenidoMio]} numberOfLines={1}>
            {file.name}
          </Text>
        </View>
        {contenido ? (
          <Text style={[styles.contenido, !fallo && styles.contenidoMio, styles.conAdjunto]}>
            {contenido}
          </Text>
        ) : null}
      </View>
      {fallo ? (
        <View style={styles.subidaError}>
          <Text accessibilityRole="alert" style={styles.error}>
            No se pudo enviar. {motivo}
          </Text>
          <View style={styles.subidaAcciones}>
            <Pressable accessibilityRole="button" hitSlop={spacing.sm} onPress={onDescartar}>
              <Text style={styles.subidaAccion}>Descartar</Text>
            </Pressable>
            <Pressable accessibilityRole="button" hitSlop={spacing.sm} onPress={onReintentar}>
              <Text style={[styles.subidaAccion, styles.subidaReintentar]}>Reintentar</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <Text style={[styles.meta, styles.metaMia]}>Enviando…</Text>
      )}
    </View>
  );
}

function Burbuja({
  fila,
  conversationId,
}: {
  fila: MessageRow;
  conversationId?: string;
}): React.JSX.Element {
  const { message, mine, dayLabel, groupStart, groupEnd } = fila;

  return (
    // La lista invertida da vuelta el orden de las filas, no lo que hay dentro de
    // cada una: el separador de día queda arriba de su burbuja.
    <View style={groupStart && styles.inicioGrupo}>
      {dayLabel ? (
        <Text style={styles.dia} accessibilityRole="header">
          {dayLabel}
        </Text>
      ) : null}
      <View style={[styles.burbujaFila, mine ? styles.derecha : styles.izquierda]}>
        <View style={[styles.burbuja, mine ? styles.mia : styles.suya]}>
          {message.adjunto && conversationId ? (
            <MessageAttachment
              conversationId={conversationId}
              messageId={message.id}
              attachment={message.adjunto}
              mine={mine}
            />
          ) : null}
          {message.contenido ? (
            <Text
              style={[
                styles.contenido,
                mine && styles.contenidoMio,
                message.adjunto ? styles.conAdjunto : null,
              ]}
              selectable
            >
              {message.contenido}
            </Text>
          ) : null}
        </View>
        {groupEnd ? (
          <Text style={[styles.meta, mine && styles.metaMia]}>
            {formatHour(message.enviadoEl)}
            {mine ? (message.leidoEl ? ' · Leído' : ' · Enviado') : ''}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sinConexion: {
    padding: spacing.sm,
    textAlign: 'center',
    fontFamily: fonts.medium,
    fontSize: fontSize.xs,
    color: colors.warmInk,
    backgroundColor: colors.warm,
  },
  fill: { flex: 1 },
  lista: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  anteriores: { marginVertical: spacing.md },
  vacio: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
  },
  vacioTitulo: {
    marginTop: spacing.sm,
    fontFamily: fonts.display,
    fontSize: fontSize.lg,
    color: colors.brandDeep,
    textAlign: 'center',
  },
  vacioTexto: {
    fontFamily: fonts.medium,
    fontSize: fontSize.sm,
    color: colors.muted,
    textAlign: 'center',
    lineHeight: 19,
  },
  inicioGrupo: { marginTop: spacing.md },
  dia: {
    alignSelf: 'center',
    marginBottom: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: colors.lineSoft,
    overflow: 'hidden',
    fontFamily: fonts.semibold,
    fontSize: fontSize.xs,
    color: colors.muted,
  },
  burbujaFila: { marginTop: 3, maxWidth: '82%' },
  derecha: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  izquierda: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  burbuja: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: 16 },
  mia: { backgroundColor: colors.brandDeep, borderBottomRightRadius: 4 },
  suya: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderBottomLeftRadius: 4,
  },
  contenido: {
    fontFamily: fonts.regular,
    fontSize: fontSize.md,
    color: colors.ink,
    lineHeight: 21,
  },
  contenidoMio: { color: colors.white },
  conAdjunto: { marginTop: spacing.sm },
  subiendo: { backgroundColor: colors.brandDeep, borderBottomRightRadius: 4, opacity: 0.75 },
  subidaFallida: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.danger,
    borderBottomRightRadius: 4,
  },
  subidaArchivo: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  subidaError: { marginTop: 4, alignItems: 'flex-end', gap: 4 },
  subidaAcciones: { flexDirection: 'row', gap: spacing.lg },
  subidaAccion: { fontFamily: fonts.semibold, fontSize: fontSize.sm, color: colors.muted },
  subidaReintentar: { color: colors.brandHover },
  adjunto: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  adjuntoNombre: {
    flexShrink: 1,
    fontFamily: fonts.semibold,
    fontSize: fontSize.sm,
    color: colors.ink,
  },
  adjuntoTamano: { fontFamily: fonts.medium, fontSize: fontSize.xs, color: colors.muted },
  clip: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clipPresionado: { backgroundColor: colors.surface },
  meta: {
    marginTop: 3,
    marginHorizontal: spacing.xs,
    fontFamily: fonts.medium,
    fontSize: fontSize.xs,
    color: colors.mutedSoft,
  },
  metaMia: { textAlign: 'right' },
  compositor: {
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  compositorFila: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  campo: {
    flex: 1,
    minHeight: 42,
    maxHeight: 120,
    paddingHorizontal: spacing.md,
    paddingTop: 11,
    paddingBottom: 11,
    borderWidth: 1,
    borderColor: colors.lineStrong,
    borderRadius: 21,
    backgroundColor: colors.surface,
    fontFamily: fonts.regular,
    fontSize: fontSize.md,
    color: colors.ink,
  },
  enviar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.brand,
  },
  enviarDeshabilitado: { opacity: 0.4 },
  enviarPresionado: { backgroundColor: colors.brandBright },
  error: { fontFamily: fonts.semibold, fontSize: fontSize.sm, color: colors.danger },
  contador: {
    alignSelf: 'flex-end',
    fontFamily: fonts.medium,
    fontSize: fontSize.xs,
    color: colors.muted,
  },
  contadorExcedido: { color: colors.danger },
});
