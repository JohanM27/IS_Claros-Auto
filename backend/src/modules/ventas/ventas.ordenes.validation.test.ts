import { describe, expect, it } from 'vitest'
import {
  confirmarVentaOrdenSchema,
  filtrosOrdenesPendientesSchema,
} from './ventas.ordenes.validation.js'

describe('validación del flujo de facturación de órdenes', () => {
  it('acepta búsqueda, filtros de fecha y paginación acotada', () => {
    expect(
      filtrosOrdenesPendientesSchema.parse({
        q: ' OT-000041 ',
        placa: 'HAA-1234',
        fechaDesde: '2026-12-01',
        fechaHasta: '2026-12-05',
        page: '2',
      }),
    ).toMatchObject({ q: 'OT-000041', page: 2, pageSize: 10 })
  })

  it('rechaza rangos invertidos y parámetros desconocidos', () => {
    expect(
      filtrosOrdenesPendientesSchema.safeParse({
        fechaDesde: '2026-12-05',
        fechaHasta: '2026-12-01',
      }).success,
    ).toBe(false)
    expect(filtrosOrdenesPendientesSchema.safeParse({ estado: 'CANCELADA' }).success).toBe(false)
  })

  it('exige UUID de idempotencia y huella SHA-256 de la vista previa', () => {
    expect(
      confirmarVentaOrdenSchema.safeParse({
        idempotencyKey: '81aa683b-2060-40bb-a7d1-723ca96e4488',
        huellaVistaPrevia: 'a'.repeat(64),
      }).success,
    ).toBe(true)
    expect(
      confirmarVentaOrdenSchema.safeParse({
        idempotencyKey: '81aa683b-2060-40bb-a7d1-723ca96e4488',
        huellaVistaPrevia: 'no-valida',
      }).success,
    ).toBe(false)
  })
})
