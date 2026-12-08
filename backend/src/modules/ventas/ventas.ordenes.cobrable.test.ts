import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Prisma } from '../../generated/prisma/client.js'
import {
  listarOrdenesPendientesFacturacion,
  obtenerVistaPreviaOrden,
} from './ventas.ordenes.repository.js'

const db = vi.hoisted(() => ({ findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn() }))
vi.mock('../../config/database.js', () => ({ prisma: { workOrder: db } }))

beforeEach(() => vi.resetAllMocks())

describe('importe cobrable de una orden', () => {
  it.each([
    { trabajos: [] },
    { trabajos: [{ cantidad: new Prisma.Decimal(1), precioUnitario: new Prisma.Decimal(0) }] },
  ])(
    'rechaza una orden finalizada sin importe positivo antes de generar vista previa',
    async ({ trabajos }) => {
      db.findUnique.mockResolvedValue({
        estado: 'FINALIZADA',
        venta: null,
        repuestos: [],
        trabajos,
      })
      await expect(obtenerVistaPreviaOrden('orden', false)).rejects.toMatchObject({
        code: 'WORK_ORDER_NOT_BILLABLE',
      })
    },
  )

  it('excluye órdenes vacías y con repuestos totalmente devueltos de la cola de caja', async () => {
    db.findMany.mockResolvedValue([])
    db.count.mockResolvedValue(0)
    await listarOrdenesPendientesFacturacion({ page: 1, pageSize: 20 })
    expect(db.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            {
              trabajos: { some: { activo: true, cantidad: { gt: 0 }, precioUnitario: { gt: 0 } } },
            },
            {
              repuestos: {
                some: expect.objectContaining({
                  activo: true,
                  estadoInventario: { in: ['DESCONTADO', 'DEVUELTO_PARCIALMENTE'] },
                  precioUnitario: { gt: 0 },
                }),
              },
            },
          ],
        }),
      }),
    )
  })
})
