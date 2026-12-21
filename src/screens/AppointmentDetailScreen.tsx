import { Ionicons } from '@expo/vector-icons';
import { enArgentina } from '../shared/lib/argentina-time';
import { reprogramHeadline, showsReason } from '../features/appointments/lib/reprogramCause';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { useState, type ComponentProps } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import {
  useCancelAppointment,
  useMyAppointments,
  useRequestFullRefund,
} from '../features/appointments/hooks/use-appointments';
import {
  awaitsPatientChoice,
  canCancel,
  canReschedule,
  formatLongDay,
  formatPrice,
  formatSentenceDay,
  isActive,
  professionalName,
  statusLabel,
  statusTone,
} from '../features/appointments/lib/appointments';
import { googleCalendarUrl } from '../features/appointments/lib/google-calendar';
import { joinStateOf } from '../features/appointments/lib/join-window';
import {
  appointmentTimeline,
  cuando,
  type TimelineStep,
} from '../features/appointments/lib/timeline';
import { ProfessionalAvatar } from '../features/catalog/components/ProfessionalAvatar';
import { getPaymentStatus } from '../features/payments/api';
import { AppointmentReview } from '../features/reviews/components/AppointmentReview';
import { usePendingReviews } from '../features/reviews/hooks/use-reviews';
import { canPay } from '../features/payments/lib/payment';
import { DeviceCheckButton } from '../features/video/components/DeviceCheckButton';
import { JoinConsultationButton } from '../features/video/components/JoinConsultationButton';
import type { RootStackParamList } from '../navigation/types';
import { refundOutcomeText } from '../features/cancellation-policy/policy';
import { useRefundNotice } from '../features/cancellation-policy/use-refund-notice';
import { useNow } from '../shared/hooks/use-now';
import { Button } from '../shared/ui/Button';
import { Chip } from '../shared/ui/Chip';
import { ConfirmSheet } from '../shared/ui/ConfirmSheet';
import { Notice } from '../shared/ui/Notice';
import { Screen, ScreenHeader } from '../shared/ui/Screen';
import { EmptyState, ErrorState, LoadingState } from '../shared/ui/StatusViews';
import { colors, fonts, fontSize, radius, spacing } from '../shared/ui/theme';
import { PaymentReceiptCard } from '../features/payments/components/PaymentReceiptCard';

type IconName = ComponentProps<typeof Ionicons>['name'];

/**
 * El detalle de un turno: con quién, cuándo, cuánto, qué pasó desde que se
 * reservó y qué se puede hacer ahora (pagar, entrar a la sala, cancelar o volver
 * a reservar con el mismo profesional).
 *
 * El turno sale de la lista de "Mis turnos", que ya está en caché; el pago se
 * consulta aparte y, si falla, la historia se arma igual sin ese dato.
 */
/**
 * Turnos que habilitan el chat con el profesional: los pagos, hayan pasado o no.
 * Es `CHAT_ENABLING_STATUSES` del backend, que rechaza el resto con 403.
 */
// `A_REPROGRAMAR` (ENG-204): el paciente pagó y el profesional canceló; es
// cuando más sirve poder escribirle.
const HABILITAN_CHAT = new Set(['CONFIRMADO', 'COMPLETADO', 'NO_ASISTIO', 'A_REPROGRAMAR']);

export function AppointmentDetailScreen(): React.JSX.Element {
  const navigation = useNavigation();
  const { params } = useRoute<RouteProp<RootStackParamList, 'Turno'>>();
  const turnos = useMyAppointments();
  const cancelar = useCancelAppointment();
  const reembolsar = useRequestFullRefund();
  const [pidiendoReembolso, setPidiendoReembolso] = useState(false);
  const ahora = useNow(60_000);
  const [confirmando, setConfirmando] = useState(false);

  const turno = turnos.data?.find((t) => t.id === params.appointmentId) ?? null;
  // Reseñable sin estar completado: el paciente entró a la sala y el
  // profesional todavía no cerró el turno (ENG-190). Eso lo sabe el backend.
  const pendientes = usePendingReviews(turno !== null);
  const pendiente = pendientes.data?.some((p) => p.appointmentId === params.appointmentId) ?? false;
  const devolucion = useRefundNotice(confirmando ? turno : null);
  /** Qué pasó con la devolución al cancelar desde acá (ENG-65). */
  const [resultadoDevolucion, setResultadoDevolucion] = useState<string | null>(null);
  // Un turno pagado se reprograma solo con la anticipación del reembolso total
  // (ENG-66). Hasta cuándo lo dice el turno (`fullRefundUntil`, ENG-229), con la
  // política congelada al reservar; el backend lo revalida igual.
  const reprogramable = turno !== null && canReschedule(turno, ahora);
  const reprogramacionCerrada =
    turno?.status === 'CONFIRMADO' &&
    turno.fullRefundUntil !== null &&
    ahora.getTime() > new Date(turno.fullRefundUntil).getTime();
  const pago = useQuery({
    queryKey: ['payment', params.appointmentId, 'detalle'],
    queryFn: () => getPaymentStatus(params.appointmentId),
    enabled: turno !== null,
    retry: false,
  });

  const header = <ScreenHeader title="Tu turno" onBack={() => navigation.goBack()} />;

  if (turnos.isPending) {
    return (
      <Screen scroll={false} header={header}>
        <LoadingState label="Buscando el turno…" />
      </Screen>
    );
  }
  if (turnos.isError) {
    return (
      <Screen scroll={false} header={header}>
        <ErrorState message={turnos.error.message} onRetry={() => void turnos.refetch()} />
      </Screen>
    );
  }
  if (!turno) {
    return (
      <Screen scroll={false} header={header}>
        <EmptyState
          icon="calendar-outline"
          title="No encontramos ese turno"
          description="Puede que se haya borrado o que no sea tuyo."
        />
      </Screen>
    );
  }

  const pasos = appointmentTimeline(turno, pago.data ?? null, ahora);
  const sala = joinStateOf(turno, ahora).kind;
  const salaAbierta = sala === 'OPEN';
  // Con la consulta por delante —abierta o por abrirse— se puede probar la
  // cámara y el micrófono antes, en una sala aparte.
  const puedeProbar = sala === 'OPEN' || sala === 'TOO_EARLY';
  const profesional = turno.professional;
  // ENG-204: el profesional canceló un turno pagado y falta que el paciente elija.
  const eligiendo = awaitsPatientChoice(turno);
  const plazo = cuando(turno.reprogramDeadline);

  return (
    <Screen header={header}>
      {resultadoDevolucion ? <Notice icon="cash-outline" message={resultadoDevolucion} /> : null}

      <View style={styles.card}>
        <View style={styles.quien}>
          {profesional ? (
            <ProfessionalAvatar professional={{ ...profesional, photoUrl: null }} size={52} />
          ) : null}
          <View style={styles.quienTextos}>
            <Text style={styles.nombre}>{professionalName(turno)}</Text>
            <Chip label={statusLabel(turno.status)} tone={statusTone(turno.status)} />
          </View>
        </View>

        <View style={styles.datos}>
          <Dato icon="calendar-outline" texto={capitalizar(formatLongDay(turno.date))} />
          <Dato
            icon="time-outline"
            texto={`${turno.startTime} · ${String(turno.durationMinutes)} min`}
          />
          <Dato icon="videocam-outline" texto="Videoconsulta" />
          <Dato icon="card-outline" texto={formatPrice(turno.price)} />
        </View>

        {salaAbierta || canPay(turno, ahora) ? (
          <View style={styles.accion}>
            {salaAbierta ? (
              <JoinConsultationButton appointmentId={turno.id} />
            ) : (
              <Button
                label="Pagar el turno"
                variant="accent"
                onPress={() => navigation.navigate('Pago', { appointmentId: turno.id })}
                fullWidth
              />
            )}
          </View>
        ) : null}

        {puedeProbar ? <DeviceCheckButton /> : null}

        {turno.status === 'CONFIRMADO' && new Date(turno.scheduledAt) > ahora ? (
          <Button
            label="Agregar al calendario"
            variant="secondary"
            onPress={() =>
              void Linking.openURL(googleCalendarUrl(turno, professionalName(turno))).catch(
                () => undefined,
              )
            }
            fullWidth
          />
        ) : null}
      </View>

      {eligiendo ? (
        <View style={styles.eleccion} accessibilityRole="summary">
          <Text style={styles.eleccionTitulo}>
            {reprogramHeadline(
              turno,
              profesional ? `${profesional.firstName} ${profesional.lastName}` : 'Tu profesional',
            )}
          </Text>
          {turno.cancellationReason && showsReason(turno) ? (
            <Text style={styles.eleccionTexto}>Motivo: “{turno.cancellationReason}”</Text>
          ) : null}
          <Text style={styles.eleccionTexto}>
            No pagás nada más ni perdés lo que pagaste: elegí otro horario o pedí el reembolso del
            100 %
            {plazo
              ? `. Si no elegís nada antes del ${plazo}, te lo devolvemos igual, automáticamente`
              : ''}
            .
          </Text>
          {profesional ? (
            <Button
              label="Elegir otro horario"
              variant="accent"
              onPress={() =>
                navigation.navigate('Reservar', {
                  professionalId: profesional.id,
                  rescheduleId: turno.id,
                })
              }
              fullWidth
            />
          ) : null}
          <Button
            label="Pedir el reembolso del 100 %"
            variant="secondary"
            onPress={() => setPidiendoReembolso(true)}
            fullWidth
          />
        </View>
      ) : null}
      {turno.status === 'CANCELADO' &&
      turno.cancelledBy !== 'PACIENTE' &&
      turno.cancellationReason ? (
        <Text style={styles.nota}>Motivo de la cancelación: “{turno.cancellationReason}”</Text>
      ) : null}

      {/* Solo una consulta que ya se hizo se puede reseñar (ENG-80): el backend
          rechaza las demás con 409. */}
      {turno.status === 'COMPLETADO' || pendiente ? (
        <AppointmentReview appointmentId={turno.id} professionalName={professionalName(turno)} />
      ) : null}

      {/* El comprobante del pago (ENG-199). */}
      {pago.data?.receipt ? (
        <PaymentReceiptCard
          titulo="PAGO"
          receipt={pago.data.receipt}
          confirmedAt={pago.data.confirmedAt}
          refund={turno.refundState}
        />
      ) : null}

      <Text style={styles.seccion}>QUÉ PASÓ</Text>
      <View style={[styles.card, styles.historia]}>
        {pasos.map((paso, i) => (
          <Paso key={paso.key} paso={paso} ultimo={i === pasos.length - 1} />
        ))}
      </View>

      <View style={styles.botones}>
        {/* Un turno a reprogramar se resuelve desde el aviso de arriba. */}
        {!isActive(turno) && !eligiendo && profesional ? (
          <Button
            label={`Volver a reservar con ${profesional.firstName}`}
            onPress={() => navigation.navigate('Profesional', { id: profesional.id })}
            fullWidth
          />
        ) : null}
        {profesional && HABILITAN_CHAT.has(turno.status) ? (
          <Button
            label={`Escribirle a ${profesional.firstName}`}
            variant="secondary"
            onPress={() =>
              navigation.navigate('Conversacion', {
                contraparteId: profesional.id,
                nombre: `${profesional.firstName} ${profesional.lastName}`.trim(),
              })
            }
            fullWidth
          />
        ) : null}
        {reprogramable && profesional && !reprogramacionCerrada ? (
          <Button
            label="Reprogramar"
            variant="secondary"
            onPress={() =>
              navigation.navigate('Reservar', {
                professionalId: profesional.id,
                rescheduleId: turno.id,
              })
            }
            fullWidth
          />
        ) : null}
        {reprogramable && reprogramacionCerrada && turno.fullRefundUntil ? (
          <Text style={styles.nota}>
            Se podía reprogramar hasta el {cuandoAR(turno.fullRefundUntil)}: si necesitás otro
            horario, cancelalo y reservá uno nuevo.
          </Text>
        ) : null}
        {canCancel(turno, ahora) ? (
          <Button
            label="Cancelar el turno"
            variant="secondary"
            onPress={() => setConfirmando(true)}
            fullWidth
          />
        ) : null}
      </View>

      <ConfirmSheet
        visible={pidiendoReembolso}
        title="¿Pedir el reembolso del 100 %?"
        message={`Te devolvemos ${formatPrice(turno.price)}, todo lo que pagaste, al mismo medio de pago. El turno queda cancelado.`}
        confirmLabel="Sí, quiero el reembolso"
        dismissLabel="Volver"
        pending={reembolsar.isPending}
        error={reembolsar.isError ? reembolsar.error.message : null}
        onDismiss={() => {
          setPidiendoReembolso(false);
          reembolsar.reset();
        }}
        onConfirm={() =>
          reembolsar.mutate(turno.id, {
            onSuccess: (resultado) => {
              setResultadoDevolucion(refundOutcomeText(resultado.refund));
              setPidiendoReembolso(false);
              void pago.refetch();
            },
          })
        }
      />

      <ConfirmSheet
        visible={confirmando}
        title="¿Cancelar el turno?"
        message={`Se cancela tu turno del ${formatSentenceDay(turno.date, turno.startTime)} con ${professionalName(turno)}, y el horario queda libre para otro paciente.${devolucion.texto ? `\n\n${devolucion.texto}` : ''}`}
        confirmLabel="Sí, cancelar el turno"
        dismissLabel="Mantener el turno"
        pending={cancelar.isPending}
        confirmDisabled={devolucion.cargando}
        error={cancelar.isError ? cancelar.error.message : null}
        onDismiss={() => {
          setConfirmando(false);
          cancelar.reset();
        }}
        onConfirm={() =>
          cancelar.mutate(turno.id, {
            onSuccess: (cancelado) => {
              setResultadoDevolucion(refundOutcomeText(cancelado.refund));
              setConfirmando(false);
              void pago.refetch();
            },
          })
        }
      />
    </Screen>
  );
}

function capitalizar(texto: string): string {
  return `${texto.charAt(0).toUpperCase()}${texto.slice(1)}`;
}

function Dato({ icon, texto }: { icon: IconName; texto: string }): React.JSX.Element {
  return (
    <View style={styles.dato}>
      <Ionicons name={icon} size={18} color={colors.brandHover} />
      <Text style={styles.datoTexto}>{texto}</Text>
    </View>
  );
}

const PUNTO: Record<TimelineStep['tone'], string> = {
  done: colors.brand,
  current: colors.warmDot,
  pending: colors.lineStrong,
  bad: colors.danger,
};

/** Un paso de la historia: un punto, la línea que lo une con el siguiente y el texto. */
function Paso({ paso, ultimo }: { paso: TimelineStep; ultimo: boolean }): React.JSX.Element {
  return (
    <View style={styles.paso}>
      <View style={styles.guia}>
        <View
          style={[
            styles.punto,
            { borderColor: PUNTO[paso.tone] },
            paso.tone !== 'pending' && { backgroundColor: PUNTO[paso.tone] },
          ]}
        />
        {ultimo ? null : <View style={styles.linea} />}
      </View>
      <View style={[styles.pasoTextos, !ultimo && styles.pasoSeparado]}>
        <Text style={[styles.pasoTitulo, paso.tone === 'pending' && styles.pasoPendiente]}>
          {paso.title}
        </Text>
        {paso.when ? <Text style={styles.pasoCuando}>{paso.when}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  eleccion: {
    gap: spacing.md,
    backgroundColor: colors.warm,
    borderRadius: radius.card,
    padding: spacing.lg,
  },
  eleccionTitulo: { fontFamily: fonts.bold, fontSize: fontSize.md, color: colors.warmInk },
  eleccionTexto: {
    fontFamily: fonts.medium,
    fontSize: fontSize.sm,
    lineHeight: 20,
    color: colors.warmInk,
  },
  nota: {
    fontFamily: fonts.medium,
    fontSize: fontSize.sm,
    lineHeight: 19,
    color: colors.muted,
    textAlign: 'center',
  },
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
    padding: spacing.lg,
    gap: spacing.lg,
  },
  quien: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  quienTextos: { flex: 1, gap: 6 },
  nombre: { fontFamily: fonts.bold, fontSize: fontSize.lg, color: colors.brandDeep },
  datos: {
    gap: spacing.md,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.lineSoft,
  },
  dato: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  datoTexto: { fontFamily: fonts.medium, fontSize: fontSize.md, color: colors.ink },
  accion: { marginTop: -spacing.xs },
  seccion: {
    marginTop: spacing.sm,
    marginLeft: spacing.xs,
    fontFamily: fonts.bold,
    fontSize: fontSize.xs,
    letterSpacing: 1,
    color: colors.mutedSoft,
  },
  historia: { gap: 0 },
  paso: { flexDirection: 'row', gap: spacing.md },
  guia: { alignItems: 'center', width: 14 },
  punto: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, marginTop: 3 },
  linea: { flex: 1, width: 2, marginVertical: 2, backgroundColor: colors.line },
  pasoTextos: { flex: 1, gap: 2 },
  pasoSeparado: { paddingBottom: spacing.lg },
  pasoTitulo: { fontFamily: fonts.semibold, fontSize: fontSize.md, color: colors.ink },
  pasoPendiente: { color: colors.muted },
  pasoCuando: { fontFamily: fonts.medium, fontSize: fontSize.sm, color: colors.muted },
  botones: { gap: spacing.sm, marginTop: spacing.sm },
});

/** Un instante ISO en hora argentina, para decirlo en una oración (ENG-229). */
function cuandoAR(iso: string): string {
  const { date, time } = enArgentina(new Date(iso));
  return formatSentenceDay(date, time);
}
