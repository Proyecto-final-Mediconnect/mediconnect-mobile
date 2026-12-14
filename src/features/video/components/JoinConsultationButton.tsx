import { Ionicons } from '@expo/vector-icons';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { navigationRef } from '../../../navigation/push-routing';
import { Button } from '../../../shared/ui/Button';
import { colors, fonts, fontSize, radius, spacing } from '../../../shared/ui/theme';
import { ApiError } from '../../../shared/lib/api-client';
import { decideRecordingConsent, getRecordingConsent } from '../api';
import { openRoom, useJoinConsultation } from '../hooks/use-join-consultation';
import type { RecordingConsent, VideoConsultationAccess } from '../types';

interface JoinConsultationButtonProps {
  appointmentId: string;
}

/**
 * "Entrar a la sala" (ENG-131): pide la sala al backend y la abre en el
 * navegador dentro de la app.
 *
 * Va solo donde la sala está abierta —quien lo usa ya lo decidió con
 * `joinStateOf`—, pero el backend tiene la última palabra: si responde que la
 * sala todavía no abrió o ya terminó, se muestra su mensaje acá mismo.
 *
 * Antes de pedir la sala se pregunta por la grabación (ENG-268), con el mismo
 * texto que en la web: sin esto el consentimiento quedaba pendiente y la
 * consulta no se grababa. Se vuelve a preguntar en cada ingreso mientras se
 * pueda cambiar, que es la forma de revocarlo. Si la consulta del estado falla,
 * se entra igual: sin consentimiento registrado no se graba.
 *
 * Si ya no se puede cambiar y la consulta se graba, se avisa antes de entrar y
 * se entra solo si el paciente lo confirma: no puede enterarse adentro de la sala.
 */
export function JoinConsultationButton({
  appointmentId,
}: JoinConsultationButtonProps): React.JSX.Element {
  const unirse = useJoinConsultation();
  // La sala que espera que el paciente acepte la grabación. Vive solo en
  // memoria, mientras se muestra el aviso.
  const [conGrabacion, setConGrabacion] = useState<VideoConsultationAccess | null>(null);
  const [errorApertura, setErrorApertura] = useState<string | null>(null);
  // El texto del consentimiento mientras el paciente decide.
  const [pregunta, setPregunta] = useState<RecordingConsent | null>(null);
  const [consultando, setConsultando] = useState(false);
  const decision = useMutation({
    mutationFn: (input: { accepted: boolean; version: string }) =>
      decideRecordingConsent(appointmentId, input),
  });

  async function abrir(acceso: VideoConsultationAccess): Promise<void> {
    try {
      await openRoom(acceso);
    } catch {
      setErrorApertura('No pudimos abrir el navegador. Probá de nuevo.');
      return;
    }
    // Volvió de la sala: la pantalla de cierre le pide la reseña ahí mismo
    // (ENG-190). Por la ref y no por `useNavigation` porque el botón también
    // se usa fuera de una pantalla (las tarjetas del inicio y de "Turnos").
    if (acceso.role === 'PACIENTE' && navigationRef.isReady()) {
      navigationRef.navigate('CierreConsulta', {
        appointmentId: acceso.appointmentId,
        professionalName: acceso.counterpart
          ? `${acceso.counterpart.firstName} ${acceso.counterpart.lastName}`
          : 'tu profesional',
      });
    }
  }

  /** @param decidio Acaba de decidir sobre la grabación: no se le vuelve a avisar. */
  function pedirSala(decidio: boolean): void {
    unirse.mutate(appointmentId, {
      onSuccess: (acceso) => {
        if (acceso.recording.enabled && !decidio) setConGrabacion(acceso);
        else void abrir(acceso);
      },
    });
  }

  /** Lo que el paciente todavía puede decidir, o `null` si no hay nada que preguntar. */
  async function consultarConsentimiento(): Promise<RecordingConsent | null> {
    const consent = await getRecordingConsent(appointmentId).catch(() => null);
    return consent?.available && consent.canChange ? consent : null;
  }

  async function entrar(): Promise<void> {
    setConGrabacion(null);
    setErrorApertura(null);
    decision.reset();
    setConsultando(true);
    const consent = await consultarConsentimiento();
    setConsultando(false);
    if (consent) setPregunta(consent);
    else pedirSala(false);
  }

  function decidir(accepted: boolean): void {
    if (!pregunta) return;
    decision.mutate(
      { accepted, version: pregunta.version },
      {
        onSuccess: () => {
          setPregunta(null);
          pedirSala(true);
        },
        // Un 409 es que cambió el texto o que la consulta ya empezó: se vuelve
        // a leer. Con la versión nueva se decide de nuevo; si ya no se puede
        // cambiar, se sigue a la sala.
        onError: (error) => {
          if (!(error instanceof ApiError) || error.status !== 409) return;
          void consultarConsentimiento().then((consent) => {
            if (consent) {
              decision.reset();
              setPregunta(consent);
            } else {
              setPregunta(null);
              pedirSala(false);
            }
          });
        },
      },
    );
  }

  if (pregunta) {
    return (
      <View style={styles.consentimiento}>
        <Text style={styles.consentimientoTitulo} accessibilityRole="header">
          ¿Permitís grabar el audio de la consulta?
        </Text>
        {pregunta.text.map((parrafo) => (
          <Text key={parrafo} style={styles.consentimientoTexto}>
            {parrafo}
          </Text>
        ))}
        {pregunta.status !== 'PENDING' && (
          <Text style={styles.consentimientoActual}>
            Tu decisión actual:{' '}
            {pregunta.status === 'GRANTED' ? 'permitís grabar' : 'sin grabación'}.
          </Text>
        )}
        {decision.isError && (
          <View accessibilityRole="alert" style={styles.error}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <Text style={styles.errorTexto}>{decision.error.message}</Text>
          </View>
        )}
        <Button
          label="Permitir y entrar"
          variant="accent"
          fullWidth
          loading={decision.isPending && decision.variables?.accepted === true}
          disabled={decision.isPending}
          onPress={() => decidir(true)}
        />
        <Button
          label="Entrar sin grabación"
          variant="ghost"
          fullWidth
          loading={decision.isPending && decision.variables?.accepted === false}
          disabled={decision.isPending}
          onPress={() => decidir(false)}
        />
      </View>
    );
  }

  if (conGrabacion) {
    return (
      <View style={styles.grabacion} accessibilityRole="alert">
        <View style={styles.grabacionFila}>
          <Ionicons name="mic-outline" size={18} color={colors.warmInk} />
          <Text style={styles.grabacionTexto}>
            Se graba el audio de esta consulta para la transcripción y el resumen clínico, que
            revisa tu profesional.
          </Text>
        </View>
        <Button
          label="Entrar a la sala"
          variant="accent"
          fullWidth
          onPress={() => {
            const acceso = conGrabacion;
            setConGrabacion(null);
            void abrir(acceso);
          }}
        />
        <Button label="Ahora no" variant="ghost" fullWidth onPress={() => setConGrabacion(null)} />
      </View>
    );
  }

  return (
    <View style={styles.contenedor}>
      <Button
        label="Entrar a la sala"
        variant="accent"
        onPress={() => void entrar()}
        loading={consultando || unirse.isPending}
        fullWidth
      />
      {unirse.isError || errorApertura ? (
        <View accessibilityRole="alert" style={styles.error}>
          <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
          <Text style={styles.errorTexto}>{errorApertura ?? unirse.error?.message}</Text>
        </View>
      ) : (
        <Text style={styles.ayuda}>
          Se abre en el navegador y te va a pedir la cámara y el micrófono.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  contenedor: { gap: spacing.sm },
  ayuda: {
    fontFamily: fonts.medium,
    fontSize: fontSize.xs,
    color: colors.muted,
    textAlign: 'center',
  },
  error: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  errorTexto: { flex: 1, fontFamily: fonts.semibold, fontSize: fontSize.sm, color: colors.danger },
  grabacion: {
    gap: spacing.sm,
    backgroundColor: colors.warm,
    borderRadius: radius.card,
    padding: spacing.md,
  },
  consentimiento: {
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
  },
  consentimientoTitulo: {
    fontFamily: fonts.bold,
    fontSize: fontSize.lg,
    color: colors.ink,
  },
  consentimientoTexto: {
    fontFamily: fonts.regular,
    fontSize: fontSize.sm,
    lineHeight: 20,
    color: colors.muted,
  },
  consentimientoActual: {
    fontFamily: fonts.semibold,
    fontSize: fontSize.sm,
    color: colors.ink,
  },
  grabacionFila: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grabacionTexto: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontSize: fontSize.sm,
    lineHeight: 19,
    color: colors.warmInk,
  },
});
