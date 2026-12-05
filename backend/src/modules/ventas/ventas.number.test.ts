import { describe, expect, it } from 'vitest'
import { formatNumeroVenta } from './ventas.number.js'

describe('numeración interna de ventas', () => {
  it('formatea el número con prefijo VEN y seis dígitos', () => {
    expect(formatNumeroVenta(1n)).toBe('VEN-000001')
    expect(formatNumeroVenta(42n)).toBe('VEN-000042')
    expect(formatNumeroVenta(1_000_000n)).toBe('VEN-1000000')
  })

  it('rechaza secuencias no positivas', () => {
    expect(() => formatNumeroVenta(0n)).toThrow(RangeError)
    expect(() => formatNumeroVenta(-1n)).toThrow(RangeError)
  })
})
