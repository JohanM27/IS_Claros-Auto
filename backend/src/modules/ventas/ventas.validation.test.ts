import { describe, expect, it } from 'vitest'
import { filtrosVentasSchema } from './ventas.validation.js'

describe('validación de consulta de ventas', () => {
  it('aplica paginación predeterminada y acepta tipos y estados comerciales válidos', () => {
    expect(filtrosVentasSchema.parse({}).pageSize).toBe(10)
    expect(
      filtrosVentasSchema.parse({ tipoVenta: 'ORDEN_TRABAJO', estado: 'CONFIRMADA', page: '2' }),
    ).toMatchObject({ tipoVenta: 'ORDEN_TRABAJO', estado: 'CONFIRMADA', page: 2 })
  })

  it('rechaza estados de pago como estado comercial, filtros inválidos y campos extra', () => {
    expect(filtrosVentasSchema.safeParse({ estado: 'PAGADA' }).success).toBe(false)
    expect(filtrosVentasSchema.safeParse({ tipoVenta: 'ORDEN' }).success).toBe(false)
    expect(filtrosVentasSchema.safeParse({ pageSize: '7' }).success).toBe(false)
    expect(filtrosVentasSchema.safeParse({ estadoPago: 'PAGADO' }).success).toBe(false)
  })

  it('rechaza rangos de fecha invertidos', () => {
    expect(
      filtrosVentasSchema.safeParse({ fechaDesde: '2026-12-20', fechaHasta: '2026-12-01' }).success,
    ).toBe(false)
  })
})
