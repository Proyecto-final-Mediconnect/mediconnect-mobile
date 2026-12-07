import type { PublicConfig } from '../../../shared/config/public-config';

/**
 * Detalle del importe que ve el paciente (ENG-212), igual que en la web.
 *
 * La comisión de MediConnect la paga el profesional (ADR-019 §2): el paciente
 * paga el precio publicado, así que el cargo de servicio va "Sin cargo" y el
 * total es el precio. Quién paga la comisión lo dice el backend (`GET /config`):
 * mientras no llegó, no se afirma nada y quedan solo consulta y total.
 */
export interface ChargeLine {
  label: string;
  amount: number;
  /** Texto en lugar del monto ("Sin cargo"). */
  display?: string;
  /** Renglón del total: se resalta. */
  isTotal?: boolean;
}

export function chargeLines(
  price: number,
  consultationLabel: string,
  commission: PublicConfig['commission'] | undefined,
  totalLabel = 'Total',
): ChargeLine[] {
  return [
    { label: consultationLabel, amount: price },
    ...(commission?.paidBy === 'PROFESIONAL'
      ? [{ label: 'Cargo de servicio', amount: 0, display: 'Sin cargo' }]
      : []),
    { label: totalLabel, amount: price, isTotal: true },
  ];
}
