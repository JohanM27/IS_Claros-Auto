import { describe, expect, it, vi } from 'vitest'
import { Prisma } from '../../generated/prisma/client.js'
import {
  crearWhereOrdenesTrabajo,
  cambiarEstadoOrdenTrabajo,
  tieneRepuestosProcesadosInconsistentes,
} from './ordenTrabajo.repository.js'

describe('filtros de órdenes de trabajo', () => {
  it('busca por número de orden, cliente o placa', () => {
    const where = crearWhereOrdenesTrabajo({ q: 'ford', page: 1, pageSize: 10 })
    const search = (where.AND as Array<{ OR?: unknown[] }>)[0]

    expect(search.OR).toHaveLength(3)
    expect(search.OR).toEqual([
      { numeroOrden: { contains: 'ford', mode: 'insensitive' } },
      { cliente: { name: { contains: 'ford', mode: 'insensitive' } } },
      { vehiculo: { plate: { contains: 'ford', mode: 'insensitive' } } },
    ])
  })

  it('combina estado, mecánico y rango inclusivo de fechas', () => {
    const where = crearWhereOrdenesTrabajo({
      estado: 'EN_PROCESO',
      mecanico: 'Carlos',
      fechaDesde: '2026-11-01',
      fechaHasta: '2026-11-30',
      page: 2,
      pageSize: 10,
    })
    const filters = where.AND as Array<Record<string, unknown>>

    expect(filters).toHaveLength(3)
    expect(filters[0]).toEqual({ estado: 'EN_PROCESO' })
    expect(filters[1]).toEqual({
      mecanicoResponsable: { contains: 'Carlos', mode: 'insensitive' },
    })
    expect(filters[2]).toEqual({
      fechaIngreso: {
        gte: new Date('2026-11-01T00:00:00.000Z'),
        lt: new Date('2026-12-01T00:00:00.000Z'),
      },
    })
  })
})

describe('actualización transaccional de estado', () => {
  function createHarness(
    options: {
      historyFails?: boolean
      updateCount?: number
      pendingParts?: number
      initialState?: string
      laborPrice?: string
      partPrice?: string
      returned?: boolean
    } = {},
  ) {
    let persistedState = options.initialState ?? 'ABIERTA'
    let persistedHistory: unknown[] = []
    const transaction = {
      $queryRaw: vi.fn(async () => []),
      workOrder: {
        findUnique: vi.fn(async () => ({ estado: persistedState })),
        updateMany: vi.fn(async ({ data }: { data: { estado: string } }) => {
          if (options.updateCount === 0) return { count: 0 }
          persistedState = data.estado
          return { count: 1 }
        }),
        findUniqueOrThrow: vi.fn(async () => ({ id: 'order-1', estado: persistedState })),
      },
      workOrderStatusHistory: {
        create: vi.fn(async ({ data }: { data: unknown }) => {
          if (options.historyFails) throw new Error('audit insert failed')
          persistedHistory = [...persistedHistory, data]
          return data
        }),
      },
      ordenTrabajoRepuesto: {
        count: vi.fn(async () => options.pendingParts ?? 0),
        findMany: vi.fn(async () =>
          options.pendingParts
            ? [{ estadoInventario: 'PENDIENTE', movimientosInventario: [] }]
            : options.partPrice === undefined ? [] : [{
              estadoInventario: options.returned ? 'DEVUELTO' : 'DESCONTADO',
              cantidad: new Prisma.Decimal(1),
              precioUnitario: new Prisma.Decimal(options.partPrice),
              movimientosInventario: [
                { motivo: 'CONSUMO_ORDEN_TRABAJO', cantidad: new Prisma.Decimal(1) },
                ...(options.returned ? [{ motivo: 'DEVOLUCION_ORDEN_TRABAJO', cantidad: new Prisma.Decimal(1) }] : []),
              ],
            }],
        ),
      },
      trabajoRealizado: {
        findMany: vi.fn(async () => options.laborPrice === undefined ? [] : [
          { cantidad: new Prisma.Decimal(1), precioUnitario: new Prisma.Decimal(options.laborPrice) },
        ]),
      },
    } as unknown as Prisma.TransactionClient

    const transactionRunner = async <T>(
      operation: (client: Prisma.TransactionClient) => Promise<T>,
    ) => {
      const previousState = persistedState
      const previousHistory = [...persistedHistory]
      try {
        return await operation(transaction)
      } catch (error) {
        persistedState = previousState
        persistedHistory = previousHistory
        throw error
      }
    }

    return {
      transaction,
      transactionRunner,
      readState: () => persistedState,
      readHistory: () => persistedHistory,
    }
  }

  const input = {
    ordenTrabajoId: 'order-1',
    estadoActualEsperado: 'ABIERTA' as const,
    estadoNuevo: 'EN_DIAGNOSTICO' as const,
    observaciones: 'Revisión inicial',
    usuarioId: 'staff-1',
    usuarioRol: 'ADMINISTRADOR' as const,
  }

  it('cambia el estado y registra el actor autenticado dentro de una transacción', async () => {
    const harness = createHarness()

    await cambiarEstadoOrdenTrabajo(input, harness.transactionRunner)

    expect(harness.readState()).toBe('EN_DIAGNOSTICO')
    expect(harness.readHistory()).toEqual([
      expect.objectContaining({
        ordenTrabajoId: 'order-1',
        estadoAnterior: 'ABIERTA',
        estadoNuevo: 'EN_DIAGNOSTICO',
        usuarioId: 'staff-1',
      }),
    ])
  })

  it('rechaza una actualización concurrente si el estado ya cambió', async () => {
    const harness = createHarness({ updateCount: 0 })

    await expect(cambiarEstadoOrdenTrabajo(input, harness.transactionRunner)).rejects.toMatchObject(
      {
        code: 'WORK_ORDER_CHANGED_CONCURRENTLY',
      },
    )
    expect(harness.transaction.workOrderStatusHistory.create).not.toHaveBeenCalled()
  })

  it('revierte el cambio de estado cuando falla la escritura del historial', async () => {
    const harness = createHarness({ historyFails: true })

    await expect(cambiarEstadoOrdenTrabajo(input, harness.transactionRunner)).rejects.toThrow(
      'audit insert failed',
    )
    expect(harness.readState()).toBe('ABIERTA')
    expect(harness.readHistory()).toEqual([])
  })

  it('impide finalizar con repuestos activos y revierte el cambio de estado', async () => {
    const harness = createHarness({ initialState: 'EN_PROCESO', pendingParts: 1 })
    await expect(
      cambiarEstadoOrdenTrabajo(
        { ...input, estadoActualEsperado: 'EN_PROCESO', estadoNuevo: 'FINALIZADA' },
        harness.transactionRunner,
      ),
    ).rejects.toMatchObject({
      code: 'WORK_ORDER_PARTS_PENDING',
    })
    expect(harness.readState()).toBe('EN_PROCESO')
    expect(harness.readHistory()).toEqual([])
  })

  it.each([undefined, '0'])('impide finalizar una orden sin importe cobrable (%s)', async (laborPrice) => {
    const harness = createHarness({ initialState: 'EN_PROCESO', laborPrice })
    await expect(cambiarEstadoOrdenTrabajo(
      { ...input, estadoActualEsperado: 'EN_PROCESO', estadoNuevo: 'FINALIZADA' },
      harness.transactionRunner,
    )).rejects.toMatchObject({ code: 'WORK_ORDER_NOT_BILLABLE' })
    expect(harness.readState()).toBe('EN_PROCESO')
    expect(harness.readHistory()).toEqual([])
  })

  it('permite finalizar una reparación que solo cobra mano de obra', async () => {
    const harness = createHarness({ initialState: 'EN_PROCESO', laborPrice: '350' })
    await cambiarEstadoOrdenTrabajo(
      { ...input, estadoActualEsperado: 'EN_PROCESO', estadoNuevo: 'FINALIZADA' },
      harness.transactionRunner,
    )
    expect(harness.readState()).toBe('FINALIZADA')
  })

  it('permite finalizar con repuestos consumidos y cobrables', async () => {
    const harness = createHarness({ initialState: 'EN_PROCESO', partPrice: '120' })
    await cambiarEstadoOrdenTrabajo(
      { ...input, estadoActualEsperado: 'EN_PROCESO', estadoNuevo: 'FINALIZADA' },
      harness.transactionRunner,
    )
    expect(harness.readState()).toBe('FINALIZADA')
  })

  it.each([{ partPrice: '0' }, { partPrice: '120', returned: true }])(
    'rechaza repuestos sin importe neto cobrable (%j)', async (options) => {
      const harness = createHarness({ initialState: 'EN_PROCESO', ...options })
      await expect(cambiarEstadoOrdenTrabajo(
        { ...input, estadoActualEsperado: 'EN_PROCESO', estadoNuevo: 'FINALIZADA' },
        harness.transactionRunner,
      )).rejects.toMatchObject({ code: 'WORK_ORDER_NOT_BILLABLE' })
      expect(harness.readState()).toBe('EN_PROCESO')
    },
  )
})

describe('integridad de repuestos antes de finalizar', () => {
  const movement = (motivo: 'CONSUMO_ORDEN_TRABAJO' | 'DEVOLUCION_ORDEN_TRABAJO', cantidad: string) => ({
    motivo,
    cantidad: new Prisma.Decimal(cantidad),
  })

  it('acepta cantidades consumidas y devueltas que cuadran con el estado', () => {
    expect(
      tieneRepuestosProcesadosInconsistentes([
        {
          estadoInventario: 'DESCONTADO',
          cantidad: new Prisma.Decimal('4'),
          movimientosInventario: [movement('CONSUMO_ORDEN_TRABAJO', '4')],
        },
        {
          estadoInventario: 'DEVUELTO_PARCIALMENTE',
          cantidad: new Prisma.Decimal('5'),
          movimientosInventario: [
            movement('CONSUMO_ORDEN_TRABAJO', '5'),
            movement('DEVOLUCION_ORDEN_TRABAJO', '2'),
          ],
        },
        {
          estadoInventario: 'DEVUELTO',
          cantidad: new Prisma.Decimal('2'),
          movimientosInventario: [
            movement('CONSUMO_ORDEN_TRABAJO', '2'),
            movement('DEVOLUCION_ORDEN_TRABAJO', '2'),
          ],
        },
      ]),
    ).toBe(false)
  })

  it('rechaza pendientes y estados cuyo total de movimientos no corresponde', () => {
    expect(
      tieneRepuestosProcesadosInconsistentes([
        { estadoInventario: 'PENDIENTE', cantidad: new Prisma.Decimal('1'), movimientosInventario: [] },
      ]),
    ).toBe(true)
    expect(
      tieneRepuestosProcesadosInconsistentes([
        {
          estadoInventario: 'DESCONTADO',
          cantidad: new Prisma.Decimal('4'),
          movimientosInventario: [movement('CONSUMO_ORDEN_TRABAJO', '3')],
        },
      ]),
    ).toBe(true)
  })
})
