import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, describe, expect, it } from 'vitest'

const enabled = process.env.RUN_INVENTORY_PG_TESTS === '1'
const testDatabaseUrl = process.env.INVENTORY_TEST_DATABASE_URL
if (enabled && !testDatabaseUrl) throw new Error('Usa INVENTORY_TEST_DATABASE_URL para una base PostgreSQL aislada.')
if (testDatabaseUrl) process.env.DATABASE_URL = testDatabaseUrl

const { prisma } = await import('../../config/database.js')
const { Prisma } = await import('../../generated/prisma/client.js')
const { generarNumeroVenta } = await import('./ventas.number.js')
const { listarVentas, consultarResumenFiltradoVentas, exportarVentas } = await import('./ventas.repository.js')
const run = enabled ? describe : describe.skip
const userId = randomUUID()
const saleIds: string[] = []

async function createSale(state: 'CONFIRMADA' | 'BORRADOR' | 'ANULADA', total: string) {
  const id = randomUUID()
  saleIds.push(id)
  return prisma.venta.create({
    data: {
      id,
      numeroVenta: await generarNumeroVenta(),
      tipoVenta: 'VENTA_DIRECTA',
      usuarioRegistroId: userId,
      estado: state,
      moneda: 'HNL',
      subtotal: new Prisma.Decimal(total),
      total: new Prisma.Decimal(total),
      fechaCreacion: new Date('2026-12-05T16:00:00.000Z'),
      ...(state === 'CONFIRMADA' ? { fechaConfirmacion: new Date('2026-12-05T16:00:00.000Z') } : {}),
    },
  })
}

run('integración PostgreSQL del historial de ventas', () => {
  afterAll(async () => { await prisma.$disconnect() })
  afterEach(async () => {
    if (saleIds.length) await prisma.venta.deleteMany({ where: { id: { in: saleIds } } })
    saleIds.length = 0
    await prisma.staffProfile.deleteMany({ where: { userId } })
    await prisma.$executeRaw`DELETE FROM auth.users WHERE id = ${userId}::uuid`
  })

  it('busca por responsable, pagina ventas y limita el resumen a ventas confirmadas', async () => {
    await prisma.$executeRaw`INSERT INTO auth.users (id) VALUES (${userId}::uuid) ON CONFLICT (id) DO NOTHING`
    await prisma.staffProfile.create({ data: { userId, role: 'ADMINISTRADOR', displayName: 'Responsable Historial PG' } })
    await createSale('CONFIRMADA', '100.00')
    await createSale('BORRADOR', '50.00')
    await createSale('ANULADA', '20.00')

    const filters = {
      q: 'Responsable Historial PG', responsableId: userId, ordenarPor: 'fechaCreacion' as const,
      orden: 'desc' as const, page: 1, pageSize: 10,
    }
    const listed = await listarVentas(filters)
    expect(listed.pagination.total).toBe(3)
    expect(listed.data.map((sale) => sale.estado)).toContain('BORRADOR')
    const summary = await consultarResumenFiltradoVentas(filters)
    expect(summary).toMatchObject({ ventasEncontradas: 3, ventasConfirmadas: 1, ventasBorrador: 1, ventasAnuladas: 1, totalVentasConfirmadas: '100.00', saldoPendiente: '100.00', cobrosEnPeriodo: 0 })
    const pending = await consultarResumenFiltradoVentas({ ...filters, estadoPago: 'PENDIENTE' })
    expect(pending).toMatchObject({ ventasEncontradas: 3, ventasConfirmadas: 1, saldoPendiente: '100.00' })
    const exported = await exportarVentas(filters)
    expect(exported.excedido).toBe(false)
    expect(exported.data).toHaveLength(3)
    expect(exported.data[0]).not.toHaveProperty('costo')
  })
})
