import { StyleSheet, Text, View } from 'react-native';

import { formatPrice } from '../../appointments/lib/appointments';
import { cuando } from '../../appointments/lib/timeline';
import { Chip } from '../../../shared/ui/Chip';
import { colors, fonts, fontSize, radius, spacing } from '../../../shared/ui/theme';
import { usePublicConfig } from '../../../shared/config/public-config';
import { chargeLines } from '../lib/charges';
import { paymentMethodLabel, receiptStatus, type ReceiptRefund } from '../lib/receipt';
import type { PaymentReceipt } from '../types';

/**
 * El comprobante del pago (ENG-199): importe, medio, cuándo se acreditó y el
 * número de operación de MercadoPago, al pie y seleccionable para copiarlo en
 * un reclamo. Lo usan la confirmación del pago y el detalle del turno.
 */
export function PaymentReceiptCard({
  receipt,
  confirmedAt,
  titulo = 'COMPROBANTE',
  refund,
}: {
  receipt: PaymentReceipt;
  confirmedAt: string | null | undefined;
  titulo?: string;
  /** ENG-288: la devolución del turno, si hubo. Cambia "Acreditado" por "Devuelto". */
  refund?: ReceiptRefund | null;
}): React.JSX.Element {
  const estado = receiptStatus(receipt.amount, refund);
  const fecha = cuando(confirmedAt);
  const commission = usePublicConfig()?.commission;

  return (
    <View accessibilityLabel="Comprobante del pago" style={styles.card}>
      <View style={styles.cabecera}>
        <Text style={styles.titulo}>{titulo}</Text>
        <Chip label={estado.label} tone={estado.tone} />
      </View>
      {/* ENG-212: el mismo desglose que en el pago y en la web. */}
      {chargeLines(receipt.amount, 'Consulta', commission, 'Total pagado').map((linea) => (
        <Fila key={linea.label} rotulo={linea.label}>
          <Text style={linea.isTotal ? styles.monto : styles.valor}>
            {linea.display ?? formatPrice(linea.amount)}
          </Text>
        </Fila>
      ))}
      <Fila rotulo="Medio">
        <Text style={styles.valor}>{paymentMethodLabel(receipt.method)}</Text>
      </Fila>
      {fecha ? (
        <Fila rotulo="Fecha">
          <Text style={styles.valor}>{fecha}</Text>
        </Fila>
      ) : null}
      {/* Al pie y en gris: no compite con el importe, pero está para un reclamo y
          coincide con el "Operación #…" del comprobante de MercadoPago. */}
      {receipt.operationId ? (
        <Text selectable style={styles.operacion}>
          N.º de operación de MercadoPago: {receipt.operationId}
        </Text>
      ) : null}
    </View>
  );
}

function Fila({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <View style={styles.fila}>
      <Text style={styles.rotulo}>{rotulo}</Text>
      <View style={styles.valorCaja}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.md,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.card,
    padding: spacing.lg,
  },
  cabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.lineSoft,
  },
  titulo: {
    fontFamily: fonts.bold,
    fontSize: fontSize.xs,
    letterSpacing: 1,
    color: colors.mutedSoft,
  },
  fila: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  rotulo: { fontFamily: fonts.medium, fontSize: fontSize.sm, color: colors.muted },
  valorCaja: { flexShrink: 1, alignItems: 'flex-end' },
  valor: {
    fontFamily: fonts.semibold,
    fontSize: fontSize.sm,
    color: colors.ink,
    textAlign: 'right',
  },
  operacion: {
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.lineSoft,
    fontFamily: fonts.medium,
    fontSize: fontSize.xs,
    color: colors.mutedSoft,
  },
  monto: { fontFamily: fonts.bold, fontSize: fontSize.md, color: colors.brandDeep },
});
