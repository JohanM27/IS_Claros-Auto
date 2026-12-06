import { describe, expect, it } from 'vitest'
import { crearWhereVentas } from './ventas.repository.js'
import { filtrosVentasSchema } from './ventas.validation.js'

describe('filtros del historial de ventas', () => {
  it('combina búsqueda textual, responsable y rangos de ventas/cobros', () => {
    const filters = filtrosVentasSchema.parse({
      q: 'Johan',
      responsableId: '914c4982-ab92-445f-a919-36d29a794b2b',
      fechaDesde: '2026-12-01',
      fechaHasta: '2026-12-06',
      fechaPagoDesde: '2026-12-02',
      fechaPagoHasta: '2026-12-06',
      metodoPago: 'EFECTIVO',
      montoMin: '100',
      montoMax: '5000',
    })
    const where = crearWhereVentas(filters)
    const clauses = where.AND as Array<Record<string, unknown>>

    expect(clauses).toEqual(expect.arrayContaining([
      { usuarioRegistroId: filters.responsableId },
      { total: { gte: expect.anything(), lte: expect.anything() } },
      { fechaCreacion: { gte: expect.any(Date), lt: expect.any(Date) } },
      { pagos: { some: { metodoPago: 'EFECTIVO', fechaRegistro: { gte: expect.any(Date), lt: expect.any(Date) } } } },
    ]))
    const search = clauses.find((clause) => 'OR' in clause) as { OR: Array<Record<string, unknown>> }
    expect(search.OR).toEqual(expect.arrayContaining([
      { usuarioRegistro: { is: { displayName: { contains: 'Johan', mode: 'insensitive' } } } },
    ]))
  })
})
