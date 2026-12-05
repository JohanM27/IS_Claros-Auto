import { describe, expect, it } from 'vitest'
import {
  entradaInventarioSchema,
  filtrosMovimientosSchema,
  kardexQuerySchema,
  salidaInventarioSchema,
} from './movimientos.validation.js'
import { crearHuellaMovimiento, permiteFracciones } from './movimientos.repository.js'

const base = {
  repuestoId: 'a4f76ce5-b2ee-4d3e-b8b1-d85768831e6d',
  cantidad: '1.5',
  referencia: null,
  observaciones: null,
  movimientoOrigenId: null,
  claveIdempotencia: '1218d43a-1e71-4f80-aef0-227d53d52968',
}

describe('validación de movimientos de inventario', () => {
  it('acepta una entrada de compra con cantidad fraccionaria y costo conocido', () => {
    expect(
      entradaInventarioSchema.parse({ ...base, motivo: 'COMPRA', costoUnitario: '180.00' }),
    ).toMatchObject({ motivo: 'COMPRA', costoUnitario: '180.00' })
  })

  it('distingue costo desconocido y costo igual a cero', () => {
    expect(
      entradaInventarioSchema.parse({ ...base, motivo: 'COMPRA' }).costoUnitario,
    ).toBeUndefined()
    expect(
      entradaInventarioSchema.parse({ ...base, motivo: 'COMPRA', costoUnitario: '0' })
        .costoUnitario,
    ).toBe('0')
    expect(
      entradaInventarioSchema.parse({ ...base, motivo: 'COMPRA', costoUnitario: '' }).costoUnitario,
    ).toBeNull()
  })

  it('requiere observaciones para OTRO y motivos de ajuste', () => {
    expect(entradaInventarioSchema.safeParse({ ...base, motivo: 'OTRO' }).success).toBe(false)
    expect(entradaInventarioSchema.safeParse({ ...base, motivo: 'AJUSTE_POSITIVO' }).success).toBe(
      false,
    )
    expect(
      salidaInventarioSchema.safeParse({
        ...base,
        motivo: 'AJUSTE_NEGATIVO',
        observaciones: 'Corrección',
      }).success,
    ).toBe(true)
    expect(
      salidaInventarioSchema.safeParse({ ...base, motivo: 'OTRO', observaciones: 'Daño reportado' })
        .success,
    ).toBe(true)
  })

  it('rechaza motivos incompatibles con el sentido del movimiento', () => {
    expect(entradaInventarioSchema.safeParse({ ...base, motivo: 'PERDIDA' }).success).toBe(false)
    expect(salidaInventarioSchema.safeParse({ ...base, motivo: 'COMPRA' }).success).toBe(false)
  })

  it('rechaza cantidades cero, negativas, inválidas o fuera de precisión', () => {
    for (const cantidad of ['0', '-1', '1.0001', 'abc']) {
      expect(
        entradaInventarioSchema.safeParse({ ...base, cantidad, motivo: 'COMPRA' }).success,
      ).toBe(false)
    }
  })

  it('rechaza costos negativos y entradas con campos de stock manipulados', () => {
    expect(
      entradaInventarioSchema.safeParse({ ...base, motivo: 'COMPRA', costoUnitario: '-1' }).success,
    ).toBe(false)
    expect(
      entradaInventarioSchema.safeParse({ ...base, motivo: 'COMPRA', stockPosterior: '99' })
        .success,
    ).toBe(false)
  })

  it('exige la clave idempotente y valida la relación a una corrección', () => {
    expect(
      entradaInventarioSchema.safeParse({ ...base, motivo: 'COMPRA', claveIdempotencia: 'invalid' })
        .success,
    ).toBe(false)
    expect(
      entradaInventarioSchema.safeParse({
        ...base,
        motivo: 'COMPRA',
        movimientoOrigenId: base.claveIdempotencia,
      }).success,
    ).toBe(false)
    expect(
      entradaInventarioSchema.safeParse({
        ...base,
        motivo: 'AJUSTE_POSITIVO',
        observaciones: 'Corrección',
        movimientoOrigenId: base.claveIdempotencia,
      }).success,
    ).toBe(true)
  })

  it('permite fracciones solo en unidades fraccionables', () => {
    for (const unit of ['LITRO', 'GALON', 'MILILITRO', 'KILOGRAMO', 'GRAMO', 'METRO']) {
      expect(permiteFracciones(unit)).toBe(true)
    }
    for (const unit of ['UNIDAD', 'JUEGO', 'PAR', 'CAJA', 'BOTELLA']) {
      expect(permiteFracciones(unit)).toBe(false)
    }
  })

  it('pagina por defecto a diez y rechaza rangos de fecha invertidos', () => {
    expect(filtrosMovimientosSchema.parse({}).pageSize).toBe(10)
    expect(
      filtrosMovimientosSchema.safeParse({ fechaDesde: '2026-11-20', fechaHasta: '2026-11-19' })
        .success,
    ).toBe(false)
    expect(filtrosMovimientosSchema.safeParse({ pageSize: '60' }).success).toBe(false)
    expect(filtrosMovimientosSchema.parse({ pageSize: '100' }).pageSize).toBe(100)
    expect(filtrosMovimientosSchema.parse({ motivo: 'CONSUMO_ORDEN_TRABAJO' }).motivo).toBe('CONSUMO_ORDEN_TRABAJO')
  })

  it('valida rangos del Kardex y conserva el orden cronológico elegido', () => {
    expect(kardexQuerySchema.parse({ fechaDesde: '2026-12-01', pageSize: '100', orden: 'desc' })).toMatchObject({ page: 1, pageSize: 100, orden: 'desc' })
    expect(kardexQuerySchema.safeParse({ fechaDesde: '2026-12-02', fechaHasta: '2026-12-01' }).success).toBe(false)
    expect(kardexQuerySchema.safeParse({ pageSize: '500' }).success).toBe(false)
  })

  it('construye una huella estable para reintentos idénticos y distinta para cambios', () => {
    const first = { ...base, motivo: 'COMPRA' as const, costoUnitario: '3.5' }
    const retry = { ...base, cantidad: '1.500', motivo: 'COMPRA' as const, costoUnitario: '3.50' }
    expect(crearHuellaMovimiento('ENTRADA', first)).toBe(crearHuellaMovimiento('ENTRADA', retry))
    expect(crearHuellaMovimiento('ENTRADA', first)).not.toBe(
      crearHuellaMovimiento('ENTRADA', { ...retry, observaciones: 'Diferente' }),
    )
    expect(crearHuellaMovimiento('ENTRADA', first)).not.toBe(crearHuellaMovimiento('SALIDA', first))
  })
})
