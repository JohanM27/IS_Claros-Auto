import { describe, expect, it } from 'vitest'
import { filtrosVentasSchema } from './ventas.validation.js'

describe('validación de consulta de ventas', () => {
  it('aplica paginación predeterminada y acepta tipos y estados comerciales válidos', () => {
    expect(filtrosVentasSchema.parse({})).toMatchObject({ pageSize: 10, ordenarPor: 'fechaCreacion', orden: 'desc' })
    expect(
      filtrosVentasSchema.parse({ tipoVenta: 'ORDEN_TRABAJO', estado: 'CONFIRMADA', page: '2' }),
    ).toMatchObject({ tipoVenta: 'ORDEN_TRABAJO', estado: 'CONFIRMADA', page: 2 })
  })

  it('valida estados comerciales y de pago, filtros inválidos y campos extra', () => {
    expect(filtrosVentasSchema.safeParse({ estado: 'PAGADA' }).success).toBe(false)
    expect(filtrosVentasSchema.safeParse({ tipoVenta: 'ORDEN' }).success).toBe(false)
    expect(filtrosVentasSchema.safeParse({ pageSize: '7' }).success).toBe(false)
    expect(filtrosVentasSchema.safeParse({ estadoPago: 'PAGADO', metodoPago: 'EFECTIVO', condicionPago: 'CREDITO' }).success).toBe(true)
    expect(filtrosVentasSchema.safeParse({ estadoPago: 'VENCIDA' }).success).toBe(false)
    expect(filtrosVentasSchema.safeParse({ responsableId: 'no-es-uuid' }).success).toBe(false)
    expect(filtrosVentasSchema.safeParse({ ordenarPor: 'costo' }).success).toBe(false)
  })

  it('rechaza rangos de fecha invertidos', () => {
    expect(
      filtrosVentasSchema.safeParse({ fechaDesde: '2026-12-20', fechaHasta: '2026-12-01' }).success,
    ).toBe(false)
  })

  it('valida de forma cruzada los períodos de cobro e importes', () => {
    expect(filtrosVentasSchema.safeParse({ fechaPagoDesde: '2026-12-20', fechaPagoHasta: '2026-12-01' }).success).toBe(false)
    expect(filtrosVentasSchema.safeParse({ montoMin: '500', montoMax: '100' }).success).toBe(false)
  })
})
