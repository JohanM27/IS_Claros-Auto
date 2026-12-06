import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, describe, expect, it } from 'vitest'

const enabled = process.env.RUN_INVENTORY_PG_TESTS === '1'
const testDatabaseUrl = process.env.INVENTORY_TEST_DATABASE_URL
if (enabled && !testDatabaseUrl) throw new Error('Usa una base PostgreSQL aislada para estas pruebas.')
if (testDatabaseUrl) process.env.DATABASE_URL = testDatabaseUrl

const { prisma } = await import('../../config/database.js')
const { confirmarVentaDesdeOrden, obtenerVistaPreviaOrden } = await import('./ventas.ordenes.repository.js')

type Fixture = {
  userId: string
  customerId: string
  vehicleId: string
  orderId: string
  categoryId: string
  productId: string
  partLineId: string
  taskId: string
  consumeOperationId: string
  returnOperationId: string
  saleId?: string
}
const fixtures: Fixture[] = []

async function createFixture(): Promise<Fixture> {
  const ids: Fixture = {
    userId: randomUUID(),
    customerId: randomUUID(),
    vehicleId: randomUUID(),
    orderId: randomUUID(),
    categoryId: randomUUID(),
    productId: randomUUID(),
    partLineId: randomUUID(),
    taskId: randomUUID(),
    consumeOperationId: randomUUID(),
    returnOperationId: randomUUID(),
  }
  fixtures.push(ids)
  await prisma.$executeRaw`INSERT INTO auth.users (id) VALUES (${ids.userId}::uuid) ON CONFLICT (id) DO NOTHING`
  await prisma.staffProfile.create({ data: { userId: ids.userId, role: 'ADMINISTRADOR', displayName: 'Facturación de prueba' } })
  await prisma.customer.create({ data: { id: ids.customerId, name: 'Cliente prueba', phone: '99990000' } })
  await prisma.vehicle.create({ data: { id: ids.vehicleId, customerId: ids.customerId, make: 'Toyota', model: 'Corolla', year: 2020, plate: `T-${ids.vehicleId.slice(0, 6)}` } })
  await prisma.categoriaRepuesto.create({ data: { id: ids.categoryId, nombre: `Facturación ${ids.categoryId.slice(0, 8)}`, nombreNormalizado: `facturacion-${ids.categoryId}` } })
  const skuBase = BigInt(`0x${ids.categoryId.replaceAll('-', '')}`) % 10_000_000_000_000n
  const product = await prisma.repuesto.create({ data: { id: ids.productId, sku: `REP-${skuBase}`, nombre: 'Filtro histórico', categoriaId: ids.categoryId, unidadMedida: 'UNIDAD', precioCompra: '150.00', precioVenta: '320.00', stockActual: '9.500', stockMinimo: '1.000' } })
  await prisma.workOrder.create({
    data: {
      id: ids.orderId,
      numeroOrden: `OT-${ids.orderId.slice(0, 8)}`,
      clienteId: ids.customerId,
      vehiculoId: ids.vehicleId,
      descripcionProblema: 'Prueba de facturación',
      mecanicoResponsable: 'Mecánico de prueba',
      kilometraje: 100000,
      idempotencyKey: randomUUID(),
      requestHash: 'a'.repeat(64),
      estado: 'FINALIZADA',
      historialEstados: {
        create: {
          estadoAnterior: 'EN_PROCESO',
          estadoNuevo: 'FINALIZADA',
          usuarioId: ids.userId,
        },
      },
    },
  })
  await prisma.operacionInventarioOrden.createMany({
    data: [
      {
        id: ids.consumeOperationId,
        ordenTrabajoId: ids.orderId,
        usuarioId: ids.userId,
        tipo: 'CONFIRMAR',
        idempotencyKey: randomUUID(),
        requestHash: 'e'.repeat(64),
      },
      {
        id: ids.returnOperationId,
        ordenTrabajoId: ids.orderId,
        usuarioId: ids.userId,
        tipo: 'DEVOLVER',
        idempotencyKey: randomUUID(),
        requestHash: 'f'.repeat(64),
      },
    ],
  })
  await prisma.ordenTrabajoRepuesto.create({
    data: {
      id: ids.partLineId,
      ordenTrabajoId: ids.orderId,
      repuestoId: product.id,
      skuHistorico: 'REP-HIST-1',
      nombreHistorico: 'Filtro a precio de orden',
      unidadMedidaHistorica: 'UNIDAD',
      cantidad: '1.000',
      precioUnitario: '280.00',
      costoUnitarioReferencia: '120.00',
      usuarioRegistroId: ids.userId,
      usuarioActualizacionId: ids.userId,
      estadoInventario: 'DEVUELTO_PARCIALMENTE',
      movimientosInventario: {
        create: [
          {
            repuestoId: product.id,
            operacionId: ids.consumeOperationId,
            tipoMovimiento: 'SALIDA',
            motivo: 'CONSUMO_ORDEN_TRABAJO',
            cantidad: '1.000',
            stockAnterior: '10.000',
            stockPosterior: '9.000',
            usuarioId: ids.userId,
            claveIdempotencia: randomUUID(),
            huellaSolicitud: 'b'.repeat(64),
          },
          {
            repuestoId: product.id,
            operacionId: ids.returnOperationId,
            tipoMovimiento: 'ENTRADA',
            motivo: 'DEVOLUCION_ORDEN_TRABAJO',
            cantidad: '0.500',
            stockAnterior: '9.000',
            stockPosterior: '9.500',
            usuarioId: ids.userId,
            movimientoOrigenId: undefined,
            claveIdempotencia: randomUUID(),
            huellaSolicitud: 'c'.repeat(64),
          },
        ],
      },
    },
  })
  const consumed = await prisma.movimientoInventario.findFirstOrThrow({ where: { repuestoOrdenId: ids.partLineId, motivo: 'CONSUMO_ORDEN_TRABAJO' }, select: { id: true } })
  await prisma.movimientoInventario.updateMany({ where: { repuestoOrdenId: ids.partLineId, motivo: 'DEVOLUCION_ORDEN_TRABAJO' }, data: { movimientoOrigenId: consumed.id } })
  await prisma.trabajoRealizado.create({
    data: {
      id: ids.taskId,
      ordenTrabajoId: ids.orderId,
      nombre: 'Cambio de filtro',
      cantidad: '1.00',
      precioUnitario: '350.00',
      usuarioRegistroId: ids.userId,
      usuarioActualizacionId: ids.userId,
      idempotencyKey: randomUUID(),
      requestHash: 'd'.repeat(64),
    },
  })
  return ids
}

async function cleanup(f: Fixture) {
  const sale = await prisma.venta.findUnique({ where: { ordenTrabajoId: f.orderId }, select: { id: true } })
  if (sale) {
    await prisma.detalleVenta.deleteMany({ where: { ventaId: sale.id } })
    await prisma.venta.delete({ where: { id: sale.id } })
  }
  await prisma.movimientoInventario.deleteMany({ where: { repuestoOrdenId: f.partLineId } })
  await prisma.trabajoRealizado.deleteMany({ where: { id: f.taskId } })
  await prisma.ordenTrabajoRepuesto.deleteMany({ where: { id: f.partLineId } })
  await prisma.operacionInventarioOrden.deleteMany({ where: { id: { in: [f.consumeOperationId, f.returnOperationId] } } })
  await prisma.workOrderStatusHistory.deleteMany({ where: { ordenTrabajoId: f.orderId } })
  await prisma.workOrder.deleteMany({ where: { id: f.orderId } })
  await prisma.repuesto.deleteMany({ where: { id: f.productId } })
  await prisma.categoriaRepuesto.deleteMany({ where: { id: f.categoryId } })
  await prisma.vehicle.deleteMany({ where: { id: f.vehicleId } })
  await prisma.customer.deleteMany({ where: { id: f.customerId } })
  await prisma.staffProfile.deleteMany({ where: { userId: f.userId } })
  await prisma.$executeRaw`DELETE FROM auth.users WHERE id = ${f.userId}::uuid`
}

describe.skipIf(!enabled)('facturación desde órdenes · PostgreSQL aislado', () => {
  afterEach(async () => {
    for (const fixture of fixtures.splice(0)) await cleanup(fixture)
  })
  afterAll(async () => { await prisma.$disconnect() })

  it('usa cantidades y precios históricos, descuenta devoluciones una vez y no crea movimientos', async () => {
    const f = await createFixture()
    const preview = await obtenerVistaPreviaOrden(f.orderId, false)
    expect(preview.totalRepuestos).toBe('140.00')
    expect(preview.totalManoObra).toBe('350.00')
    expect(preview.total).toBe('490.00')
    expect(preview.detalles.find((line) => line.tipoDetalle === 'REPUESTO')).toMatchObject({
      cantidad: '0.500',
      precioUnitario: '280.00',
    })

    const key = randomUUID()
    const sale = await confirmarVentaDesdeOrden(f.orderId, f.userId, false, key, preview.huellaVistaPrevia)
    const repeated = await confirmarVentaDesdeOrden(f.orderId, f.userId, false, key, preview.huellaVistaPrevia)
    expect(sale?.id).toBe(repeated?.id)
    expect(sale).toMatchObject({ tipoVenta: 'ORDEN_TRABAJO', estado: 'CONFIRMADA', total: '490.00' })
    expect(sale?.detalles).toHaveLength(2)
    expect(await prisma.movimientoInventario.count({ where: { repuestoOrdenId: f.partLineId } })).toBe(2)
    expect((await prisma.repuesto.findUniqueOrThrow({ where: { id: f.productId } })).stockActual.toFixed(3)).toBe('9.500')
    expect(await prisma.venta.count({ where: { ordenTrabajoId: f.orderId, estado: 'CONFIRMADA' } })).toBe(1)
      expect(sale?.estadoPago).toBe('PENDIENTE')
  })

  it('rechaza clave reutilizada con otra huella y evita facturar otra vez', async () => {
    const f = await createFixture()
    const preview = await obtenerVistaPreviaOrden(f.orderId, false)
    const key = randomUUID()
    await confirmarVentaDesdeOrden(f.orderId, f.userId, true, key, preview.huellaVistaPrevia)
    await expect(confirmarVentaDesdeOrden(f.orderId, f.userId, true, key, 'f'.repeat(64))).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' })
    await expect(confirmarVentaDesdeOrden(f.orderId, f.userId, true, randomUUID(), preview.huellaVistaPrevia)).rejects.toMatchObject({ code: 'WORK_ORDER_ALREADY_BILLED' })
    expect(await prisma.venta.count({ where: { ordenTrabajoId: f.orderId } })).toBe(1)
  })

  it('serializa confirmaciones concurrentes con claves diferentes y conserva una sola venta', async () => {
    const f = await createFixture()
    const preview = await obtenerVistaPreviaOrden(f.orderId, false)
    const results = await Promise.allSettled([
      confirmarVentaDesdeOrden(f.orderId, f.userId, false, randomUUID(), preview.huellaVistaPrevia),
      confirmarVentaDesdeOrden(f.orderId, f.userId, false, randomUUID(), preview.huellaVistaPrevia),
    ])

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1)
    expect(await prisma.venta.count({ where: { ordenTrabajoId: f.orderId, estado: 'CONFIRMADA' } })).toBe(1)
    expect(await prisma.movimientoInventario.count({ where: { repuestoOrdenId: f.partLineId } })).toBe(2)
    expect((await prisma.repuesto.findUniqueOrThrow({ where: { id: f.productId } })).stockActual.toFixed(3)).toBe('9.500')
  })
})
