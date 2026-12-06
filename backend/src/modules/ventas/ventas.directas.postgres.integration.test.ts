import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const enabled = process.env.RUN_INVENTORY_PG_TESTS === '1'
const testDatabaseUrl = process.env.INVENTORY_TEST_DATABASE_URL
if (enabled && !testDatabaseUrl)
  throw new Error('Las pruebas requieren una base PostgreSQL aislada.')
if (testDatabaseUrl) process.env.DATABASE_URL = testDatabaseUrl

const { prisma } = await import('../../config/database.js')
const { registrarMovimiento } = await import('../inventario/movimientos.repository.js')
const { crearBorradorVentaDirecta, confirmarBorradorVentaDirecta } =
  await import('./ventas.directas.repository.js')

type Fixture = { userId: string; categoryId: string; productId: string; saleIds: string[] }
const fixtures: Fixture[] = []

async function fixture(stock = '5.000') {
  const f: Fixture = {
    userId: randomUUID(),
    categoryId: randomUUID(),
    productId: randomUUID(),
    saleIds: [],
  }
  fixtures.push(f)
  await prisma.$executeRaw`
    INSERT INTO auth.users (id)
    VALUES (${f.userId}::uuid)
    ON CONFLICT (id) DO NOTHING
  `
  await prisma.staffProfile.create({
    data: { userId: f.userId, role: 'ADMINISTRADOR', displayName: 'Venta de prueba' },
  })
  await prisma.categoriaRepuesto.create({
    data: {
      id: f.categoryId,
      nombre: `Ventas ${f.categoryId.slice(0, 8)}`,
      nombreNormalizado: `ventas-${f.categoryId}`,
    },
  })
  const skuBase = BigInt(`0x${f.categoryId.replaceAll('-', '')}`) % 10_000_000_000_000n
  const product = await prisma.repuesto.create({
    data: {
      sku: `REP-${skuBase}`,
      nombre: `Repuesto ${f.categoryId.slice(0, 8)}`,
      categoriaId: f.categoryId,
      unidadMedida: 'UNIDAD',
      precioCompra: '120.00',
      precioVenta: '280.00',
      stockMinimo: '1.000',
      codigoBarras: `00${f.categoryId.slice(0, 8)}`,
    },
  })
  f.productId = product.id
  await registrarMovimiento(
    'ENTRADA',
    {
      repuestoId: product.id,
      cantidad: stock,
      motivo: 'INVENTARIO_INICIAL',
      costoUnitario: '120.00',
      claveIdempotencia: randomUUID(),
    },
    f.userId,
  )
  return f
}

async function createDraft(f: Fixture, qty: string) {
  const sale = await crearBorradorVentaDirecta(
    {
      clienteId: null,
      observaciones: null,
      detalles: [{ repuestoId: f.productId, cantidad: qty }],
    },
    f.userId,
    randomUUID(),
    true,
  )
  if (!sale) throw new Error('No se creó el borrador de prueba.')
  f.saleIds.push(sale.id)
  return sale
}

async function cleanup(f: Fixture) {
  await prisma.movimientoInventario.deleteMany({ where: { repuestoId: f.productId } })
  await prisma.detalleVenta.deleteMany({ where: { ventaId: { in: f.saleIds } } })
  await prisma.venta.deleteMany({ where: { id: { in: f.saleIds } } })
  await prisma.repuesto.deleteMany({ where: { id: f.productId } })
  await prisma.categoriaRepuesto.deleteMany({ where: { id: f.categoryId } })
  await prisma.staffProfile.deleteMany({ where: { userId: f.userId } })
  await prisma.$executeRaw`DELETE FROM auth.users WHERE id = ${f.userId}::uuid`
}

describe.skipIf(!enabled)('ventas directas con PostgreSQL aislado', () => {
  beforeAll(async () => {
    await prisma.$queryRaw`SELECT 1`
  })
  afterEach(async () => {
    for (const f of fixtures.splice(0)) await cleanup(f)
  })
  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('persiste el borrador sin tocar stock y confirma una sola salida vinculada al detalle', async () => {
    const f = await fixture()
    const draft = await createDraft(f, '2')
    expect(draft.estado).toBe('BORRADOR')
    expect(draft.total).toBe('560.00')
    expect(
      (await prisma.repuesto.findUniqueOrThrow({ where: { id: f.productId } })).stockActual.toFixed(
        3,
      ),
    ).toBe('5.000')
    expect(await prisma.movimientoInventario.count({ where: { repuestoId: f.productId } })).toBe(1)

    const key = randomUUID()
    const confirmed = await confirmarBorradorVentaDirecta(
      draft.id,
      f.userId,
      true,
      key,
      draft.fechaActualizacion,
      true,
    )
    expect(confirmed?.estado).toBe('CONFIRMADA')
    expect(
      (await prisma.repuesto.findUniqueOrThrow({ where: { id: f.productId } })).stockActual.toFixed(
        3,
      ),
    ).toBe('3.000')
    const movement = await prisma.movimientoInventario.findFirstOrThrow({
      where: { ventaId: draft.id },
    })
    expect(movement).toMatchObject({
      motivo: 'VENTA_DIRECTA',
      tipoMovimiento: 'SALIDA',
      referencia: draft.numeroVenta,
      detalleVentaId: draft.detalles[0]?.id,
    })

    await confirmarBorradorVentaDirecta(
      draft.id,
      f.userId,
      true,
      key,
      draft.fechaActualizacion,
      true,
    )
    expect(await prisma.movimientoInventario.count({ where: { ventaId: draft.id } })).toBe(1)
  })

  it('serializa ventas simultáneas contra el mismo stock y revierte la operación perdedora', async () => {
    const f = await fixture()
    const first = await createDraft(f, '4')
    const second = await createDraft(f, '3')
    const outcomes = await Promise.allSettled([
      confirmarBorradorVentaDirecta(
        first.id,
        f.userId,
        true,
        randomUUID(),
        first.fechaActualizacion,
        true,
      ),
      confirmarBorradorVentaDirecta(
        second.id,
        f.userId,
        true,
        randomUUID(),
        second.fechaActualizacion,
        true,
      ),
    ])
    expect(outcomes.filter((item) => item.status === 'fulfilled')).toHaveLength(1)
    expect(outcomes.filter((item) => item.status === 'rejected')).toHaveLength(1)
    const expectedRemainingStock = outcomes[0]?.status === 'fulfilled' ? '1.000' : '2.000'
    const stock = await prisma.repuesto.findUniqueOrThrow({
      where: { id: f.productId },
      select: { stockActual: true },
    })
    expect(stock.stockActual.toFixed(3)).toBe(expectedRemainingStock)
    expect(
      await prisma.movimientoInventario.count({
        where: { repuestoId: f.productId, motivo: 'VENTA_DIRECTA' },
      }),
    ).toBe(1)
  })

  it('actualiza el borrador y solicita revisar si cambió el precio de catálogo', async () => {
    const f = await fixture()
    const draft = await createDraft(f, '1')
    await prisma.repuesto.update({ where: { id: f.productId }, data: { precioVenta: '300.00' } })
    await expect(
      confirmarBorradorVentaDirecta(
        draft.id,
        f.userId,
        true,
        randomUUID(),
        draft.fechaActualizacion,
        true,
      ),
    ).rejects.toMatchObject({ code: 'SALE_PRICE_CHANGED', status: 409 })
    const refreshed = await prisma.venta.findUniqueOrThrow({
      where: { id: draft.id },
      include: { detalles: true },
    })
    expect(refreshed.estado).toBe('BORRADOR')
    expect(refreshed.total.toFixed(2)).toBe('300.00')
    expect(refreshed.detalles[0]?.precioUnitario.toFixed(2)).toBe('300.00')
    expect(await prisma.movimientoInventario.count({ where: { ventaId: draft.id } })).toBe(0)
  })
})
