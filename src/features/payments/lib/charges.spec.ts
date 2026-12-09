import { describe, expect, it } from 'vitest';

import { TEST_PUBLIC_CONFIG } from '../../../shared/config/test-public-config';
import { chargeLines } from './charges';

describe('chargeLines (ENG-212)', () => {
  it('test_should_show_free_service_fee_given_commission_paid_by_professional', () => {
    expect(chargeLines(18000, 'Consulta', TEST_PUBLIC_CONFIG.commission, 'Total pagado')).toEqual([
      { label: 'Consulta', amount: 18000 },
      { label: 'Cargo de servicio', amount: 0, display: 'Sin cargo' },
      { label: 'Total pagado', amount: 18000, isTotal: true },
    ]);
  });

  it('test_should_not_assert_fee_given_config_not_loaded', () => {
    expect(chargeLines(18000, 'Consulta', undefined)).toEqual([
      { label: 'Consulta', amount: 18000 },
      { label: 'Total', amount: 18000, isTotal: true },
    ]);
  });
});
