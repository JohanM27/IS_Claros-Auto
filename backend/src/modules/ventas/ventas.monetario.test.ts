import { describe, expect, it } from 'vitest'
import {
  calcularSaldoPendienteVenta,
  calcularSubtotalDetalleVenta,
  redondearImporteVenta,
} from './ventas.monetario.js'

describe('importes monetarios de ventas', () => {
  it('usa Decimal y redondea a centavos con half up', () => {
    expect(calcularSubtotalDetalleVenta('4.5', '200.00').toFixed(2)).toBe('900.00')
    expect(redondearImporteVenta('1.005').toFixed(2)).toBe('1.01')
    expect(calcularSubtotalDetalleVenta('0.333', '10.00').toFixed(2)).toBe('3.33')
  })

  it('deja preparada la resta de pagos futuros sin registrar pagos ficticios', () => {
    expect(calcularSaldoPendienteVenta('5000.00', ['2000.00', '1000.00']).toFixed(2)).toBe(
      '2000.00',
    )
  })
})
