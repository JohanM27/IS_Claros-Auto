import { describe, expect, it } from 'vitest'
import { registrarCobroSchema } from './pagos.validation.js'

const key = 'e4b29f59-54af-4c13-bab8-ed1d65b2e9b1'

describe('registrarCobroSchema', () => {
  it('acepta efectivo y aplica moneda de servidor', () => {
    const parsed = registrarCobroSchema.safeParse({
      claveIdempotencia: key,
      pagos: [{ metodoPago: 'EFECTIVO', monto: '1430.00' }],
      efectivoRecibido: '1500.00',
    })
    expect(parsed.success).toBe(true)
    if (parsed.success) expect(parsed.data.efectivoRecibido).toBe('1500.00')
  })

  it.each(['0', '-1', '1.001', '1,00', 'NaN', '1000000000000'])('rechaza importe inválido: %s', (monto) => {
    expect(registrarCobroSchema.safeParse({ claveIdempotencia: key, pagos: [{ metodoPago: 'EFECTIVO', monto }] }).success).toBe(false)
  })

  it('requiere referencia de tarjeta y de transferencia', () => {
    for (const metodoPago of ['TARJETA_DEBITO', 'TARJETA_CREDITO', 'TRANSFERENCIA_BANCARIA'] as const) {
      expect(registrarCobroSchema.safeParse({ claveIdempotencia: key, pagos: [{ metodoPago, monto: '20.00' }] }).success).toBe(false)
    }
  })

  it('requiere banco para una transferencia', () => {
    expect(registrarCobroSchema.safeParse({
      claveIdempotencia: key,
      pagos: [{ metodoPago: 'TRANSFERENCIA_BANCARIA', monto: '20.00', referencia: 'TRX-1' }],
    }).success).toBe(false)
  })

  it('rechaza efectivo recibido sin línea de efectivo y múltiples líneas en efectivo', () => {
    expect(registrarCobroSchema.safeParse({ claveIdempotencia: key, pagos: [{ metodoPago: 'TARJETA_DEBITO', monto: '20.00', referencia: 'A-1' }], efectivoRecibido: '20.00' }).success).toBe(false)
    expect(registrarCobroSchema.safeParse({ claveIdempotencia: key, pagos: [{ metodoPago: 'EFECTIVO', monto: '10.00' }, { metodoPago: 'EFECTIVO', monto: '10.00' }] }).success).toBe(false)
  })

  it('acepta combinación con cada método y referencia independiente', () => {
    const parsed = registrarCobroSchema.safeParse({
      claveIdempotencia: key,
      pagos: [
        { metodoPago: 'EFECTIVO', monto: '1000.00' },
        { metodoPago: 'TARJETA_DEBITO', monto: '730.00', referencia: 'POS-73', entidadBancaria: 'Banco A' },
        { metodoPago: 'TRANSFERENCIA_BANCARIA', monto: '500.00', referencia: 'TRX-500', entidadBancaria: 'Banco B' },
      ],
      efectivoRecibido: '1200.00',
    })
    expect(parsed.success).toBe(true)
  })
})
