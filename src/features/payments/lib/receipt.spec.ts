import { describe, expect, it } from 'vitest';

import { formatRestante, paymentMethodLabel, receiptStatus, restanteParaPagar } from './receipt';

describe('comprobante y espera del pago (ENG-199)', () => {
  it('nombra el medio de MercadoPago y nunca lo deja vacío', () => {
    expect(paymentMethodLabel('account_money')).toBe('Dinero en cuenta de MercadoPago');
    expect(paymentMethodLabel('debit_card')).toBe('Tarjeta de débito');
    expect(paymentMethodLabel('otra_cosa')).toBe('MercadoPago');
    expect(paymentMethodLabel(null)).toBe('MercadoPago');
  });

  it('cuenta hasta el plazo que manda el backend en el turno (ENG-229)', () => {
    const vence = '2026-11-17T12:15:00.000Z';
    expect(restanteParaPagar(vence, new Date('2026-11-17T12:03:00.000Z'))).toBe(12 * 60_000);
    expect(restanteParaPagar(vence, new Date('2026-11-17T12:30:00.000Z'))).toBe(0);
    expect(restanteParaPagar(null, new Date())).toBeNull();
    expect(restanteParaPagar(undefined, new Date())).toBeNull();
    expect(formatRestante(65_500)).toBe('1:06');
  });
});

describe('receiptStatus (ENG-288)', () => {
  it('sin devolución dice Acreditado', () => {
    expect(receiptStatus(100, null)).toEqual({ label: 'Acreditado', tone: 'ok' });
  });

  it('devuelto entero dice Devuelto; en parte, Devuelto en parte', () => {
    expect(receiptStatus(100, { amount: 100, status: 'PROCESADO' }).label).toBe('Devuelto');
    expect(receiptStatus(100, { amount: 50, status: 'PROCESADO' }).label).toBe('Devuelto en parte');
  });

  it('en curso dice Devolución en curso', () => {
    expect(receiptStatus(100, { amount: 100, status: 'PENDIENTE' }).label).toBe(
      'Devolución en curso',
    );
  });

  it('rechazado: Devuelto si se devolvió a mano, si no sigue Acreditado', () => {
    expect(
      receiptStatus(100, { amount: 100, status: 'RECHAZADO', returnedManually: true }).label,
    ).toBe('Devuelto');
    expect(receiptStatus(100, { amount: 100, status: 'RECHAZADO' }).label).toBe('Acreditado');
  });
});
