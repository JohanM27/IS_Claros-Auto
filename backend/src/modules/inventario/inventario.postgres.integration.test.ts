import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const integrationEnabled = process.env.RUN_INVENTORY_PG_TESTS === '1'
const integrationDatabaseUrl = process.env.INVENTORY_TEST_DATABASE_URL
if (integrationEnabled && !integrationDatabaseUrl) {
  throw new Error('RUN_INVENTORY_PG_TESTS requiere INVENTORY_TEST_DATABASE_URL aislada.')
}
if (integrationDatabaseUrl) process.env.DATABASE_URL = integrationDatabaseUrl

const { prisma } = await import('../../config/database.js')
const { registrarMovimiento } = await import('./movimientos.repository.js')
const { listarMovimientos } = await import('./movimientos.repository.js')
const { consultarKardex, exportarKardex } = await import('./kardex.repository.js')
const { crearXlsx } = await import('./xlsx.js')
const { agregarRepuestoOrden, hashWorkOrderPartRequest, listarRepuestosOrden } = await import(
  '../ordenesTrabajo/ordenTrabajo.repuestos.repository.js'
)
const {
  confirmarRepuestosPendientes,
  devolverRepuestoOrden,
} = await import('../ordenesTrabajo/ordenTrabajo.inventario.repository.js')
const { cambiarEstadoOrdenTrabajo } = await import('../ordenesTrabajo/ordenTrabajo.repository.js')

type Fixture = {
  userId: string
  categoryId: string
  partIds: string[]
  customerId: string
  vehicleId: string
  orderIds: string[]
}

const fixtures: Fixture[] = []

async function createFixture(options: { products: Array<{ name: string; unit: 'UNIDAD' | 'LITRO' }> }) {
  const fixture: Fixture = {
    userId: randomUUID(),
    categoryId: randomUUID(),
    partIds: [],
    customerId: randomUUID(),
    vehicleId: randomUUID(),
    orderIds: [],
  }
  fixtures.push(fixture)

  await prisma.$executeRaw`
    INSERT INTO auth.users (id)
    VALUES (${fixture.userId}::uuid)
    ON CONFLICT (id) DO NOTHING
  `
  await prisma.staffProfile.create({
    data: { userId: fixture.userId, role: 'ADMINISTRADOR', displayName: 'Prueba de integración' },
  })
  await prisma.categoriaRepuesto.create({
    data: {
      id: fixture.categoryId,
      nombre: `Pruebas ${fixture.categoryId.slice(0, 8)}`,
      nombreNormalizado: `pruebas-${fixture.categoryId}`,
    },
  })
  const skuBase = BigInt(`0x${fixture.categoryId.replaceAll('-', '')}`) % 10_000_000_000_000n
  const parts = await Promise.all(
    options.products.map(({ name, unit }, index) =>
      prisma.repuesto.create({
        data: {
          sku: `REP-${skuBase * 10n + BigInt(index)}`,
          nombre: `${name} ${fixture.categoryId.slice(0, 8)}`,
          categoriaId: fixture.categoryId,
          unidadMedida: unit,
          precioCompra: unit === 'LITRO' ? '120.00' : '150.00',
          precioVenta: unit === 'LITRO' ? '200.00' : '280.00',
          stockMinimo: unit === 'LITRO' ? '10.000' : '5.000',
        },
      }),
    ),
  )
  fixture.partIds.push(...parts.map((part) => part.id))
  await prisma.customer.create({
    data: {
      id: fixture.customerId,
      name: `Cliente prueba ${fixture.categoryId.slice(0, 8)}`,
      phone: '0000000000',
    },
  })
  await prisma.vehicle.create({
    data: {
      id: fixture.vehicleId,
      customerId: fixture.customerId,
      make: 'Prueba',
      model: 'Inventario',
      year: 2025,
      plate: `T-${fixture.categoryId.slice(0, 6)}`,
    },
  })
  return { fixture, parts }
}

async function createOrder(fixture: Fixture, suffix: string) {
  const order = await prisma.workOrder.create({
    data: {
      numeroOrden: `TST-${fixture.categoryId.slice(0, 8)}-${suffix}`,
      clienteId: fixture.customerId,
      vehiculoId: fixture.vehicleId,
      descripcionProblema: 'Prueba de integración de inventario',
      estado: 'EN_PROCESO',
      idempotencyKey: randomUUID(),
      requestHash: 'a'.repeat(64),
    },
  })
  fixture.orderIds.push(order.id)
  return order
}

async function addInitialStock(partId: string, userId: string, cantidad: string, costoUnitario: string) {
  return registrarMovimiento(
    'ENTRADA',
    {
      repuestoId: partId,
      cantidad,
      motivo: 'INVENTARIO_INICIAL',
      costoUnitario,
      claveIdempotencia: randomUUID(),
    },
    userId,
  )
}

async function addOrderPart(orderId: string, partId: string, userId: string, cantidad: string) {
  const input = { repuestoId: partId, cantidad, observaciones: null }
  return agregarRepuestoOrden(orderId, userId, {
    ...input,
    idempotencyKey: randomUUID(),
    requestHash: hashWorkOrderPartRequest(input),
  })
}

async function cleanFixture(fixture: Fixture) {
  await prisma.movimientoInventario.deleteMany({ where: { repuestoId: { in: fixture.partIds } } })
  await prisma.workOrderRecordHistory.deleteMany({ where: { ordenTrabajoId: { in: fixture.orderIds } } })
  await prisma.workOrderStatusHistory.deleteMany({ where: { ordenTrabajoId: { in: fixture.orderIds } } })
  await prisma.ordenTrabajoRepuestoSolicitud.deleteMany({
    where: { repuestoOrden: { ordenTrabajoId: { in: fixture.orderIds } } },
  })
  await prisma.ordenTrabajoRepuesto.deleteMany({ where: { ordenTrabajoId: { in: fixture.orderIds } } })
  await prisma.operacionInventarioOrden.deleteMany({ where: { ordenTrabajoId: { in: fixture.orderIds } } })
  await prisma.trabajoRealizado.deleteMany({ where: { ordenTrabajoId: { in: fixture.orderIds } } })
  await prisma.workOrder.deleteMany({ where: { id: { in: fixture.orderIds } } })
  await prisma.vehicle.deleteMany({ where: { id: fixture.vehicleId } })
  await prisma.customer.deleteMany({ where: { id: fixture.customerId } })
  await prisma.repuesto.deleteMany({ where: { id: { in: fixture.partIds } } })
  await prisma.categoriaRepuesto.deleteMany({ where: { id: fixture.categoryId } })
  await prisma.staffProfile.deleteMany({ where: { userId: fixture.userId } })
  await prisma.$executeRaw`DELETE FROM auth.users WHERE id = ${fixture.userId}::uuid`
}

describe.skipIf(!integrationEnabled)('integración de inventario con PostgreSQL aislado', () => {
  beforeAll(async () => {
    await prisma.$queryRaw`SELECT 1`
  })

  afterEach(async () => {
    for (const fixture of fixtures.splice(0)) await cleanFixture(fixture)
  })

  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('recorre entrada, orden, consumo, devolución, total, historial, Kardex y exportación', async () => {
    const { fixture, parts } = await createFixture({
      products: [
        { name: 'Filtro de aceite', unit: 'UNIDAD' },
        { name: 'Aceite de motor', unit: 'LITRO' },
      ],
    })
    const filter = parts[0]!
    const oil = parts[1]!
    await addInitialStock(filter.id, fixture.userId, '20', '150.00')
    await addInitialStock(oil.id, fixture.userId, '50', '120.00')
    const order = await createOrder(fixture, 'FLUJO')
    await addOrderPart(order.id, filter.id, fixture.userId, '1')
    const oilLine = await addOrderPart(order.id, oil.id, fixture.userId, '4.5')

    await prisma.trabajoRealizado.create({
      data: {
        ordenTrabajoId: order.id,
        nombre: 'Mano de obra de prueba',
        cantidad: '1',
        precioUnitario: '350.00',
        usuarioRegistroId: fixture.userId,
        usuarioActualizacionId: fixture.userId,
        idempotencyKey: randomUUID(),
        requestHash: 'b'.repeat(64),
      },
    })
    await confirmarRepuestosPendientes(order.id, fixture.userId, randomUUID())
    await devolverRepuestoOrden(order.id, oilLine.repuesto.id, fixture.userId, {
      cantidad: '0.5',
      motivo: 'Devolución de producto sin abrir',
      observaciones: null,
      idempotencyKey: randomUUID(),
    })

    const [filterAfter, oilAfter, orderTotals, oilKardex, history, exported] = await Promise.all([
      prisma.repuesto.findUniqueOrThrow({ where: { id: filter.id }, select: { stockActual: true } }),
      prisma.repuesto.findUniqueOrThrow({ where: { id: oil.id }, select: { stockActual: true } }),
      listarRepuestosOrden(order.id),
      consultarKardex(oil.id, { page: 1, pageSize: 25, orden: 'asc' }),
      listarMovimientos({ page: 1, pageSize: 10 }),
      exportarKardex(oil.id, { page: 1, pageSize: 25, orden: 'asc' }),
    ])

    expect(filterAfter.stockActual.toString()).toBe('19')
    expect(oilAfter.stockActual.toString()).toBe('46')
    expect(orderTotals.totalConfirmadoRepuestos).toBe('1080.00')
    expect(orderTotals.totalManoObra).toBe('350.00')
    expect(orderTotals.totalFinal).toBe('1430.00')
    expect(orderTotals.repuestos.find((line) => line.id === oilLine.repuesto.id)?.cantidadNetaUtilizada).toBe('4.0')
    expect(oilKardex.resumen.saldoFinal).toBe('46')
    expect(oilKardex.resumen.historialVerificable).toBe(true)
    expect(oilKardex.movimientos.map((movement) => movement.motivo).sort()).toEqual(
      ['INVENTARIO_INICIAL', 'CONSUMO_ORDEN_TRABAJO', 'DEVOLUCION_ORDEN_TRABAJO'].sort(),
    )
    expect(history.data.some((movement) => movement.repuestoId === oil.id)).toBe(true)
    expect(exported.excedido).toBe(false)
    expect(crearXlsx('Kardex', [['Cantidad'], ['4.0']]).subarray(0, 2).toString()).toBe('PK')

    await cambiarEstadoOrdenTrabajo({
      ordenTrabajoId: order.id,
      estadoActualEsperado: 'EN_PROCESO',
      estadoNuevo: 'FINALIZADA',
      observaciones: null,
      usuarioId: fixture.userId,
      usuarioRol: 'ADMINISTRADOR',
    })
    await expect(addOrderPart(order.id, oil.id, fixture.userId, '0.5')).rejects.toMatchObject({
      code: 'WORK_ORDER_CLOSED',
    })
  })

  it('evita stock negativo cuando dos órdenes concurrentes consumen más de lo disponible', async () => {
    const { fixture, parts } = await createFixture({ products: [{ name: 'Filtro concurrente', unit: 'UNIDAD' }] })
    const part = parts[0]!
    await addInitialStock(part.id, fixture.userId, '10', '150.00')
    const orderA = await createOrder(fixture, 'CONC-A')
    const orderB = await createOrder(fixture, 'CONC-B')
    await addOrderPart(orderA.id, part.id, fixture.userId, '7')
    await addOrderPart(orderB.id, part.id, fixture.userId, '6')

    const outcomes = await Promise.allSettled([
      confirmarRepuestosPendientes(orderA.id, fixture.userId, randomUUID()),
      confirmarRepuestosPendientes(orderB.id, fixture.userId, randomUUID()),
    ])
    const successful = outcomes.filter((outcome) => outcome.status === 'fulfilled')
    const rejected = outcomes.filter((outcome) => outcome.status === 'rejected')
    expect(successful).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    const stock = await prisma.repuesto.findUniqueOrThrow({ where: { id: part.id }, select: { stockActual: true } })
    const movements = await prisma.movimientoInventario.findMany({ where: { repuestoId: part.id } })
    expect(stock.stockActual.greaterThanOrEqualTo(0)).toBe(true)
    expect(stock.stockActual.toString()).toMatch(/^(3|4)$/)
    expect(movements.filter((movement) => movement.motivo === 'CONSUMO_ORDEN_TRABAJO')).toHaveLength(1)
  })

  it('es idempotente bajo doble confirmación, limita devoluciones concurrentes y revierte transacciones fallidas', async () => {
    const { fixture, parts } = await createFixture({ products: [{ name: 'Filtro idempotente', unit: 'UNIDAD' }] })
    const part = parts[0]!
    await addInitialStock(part.id, fixture.userId, '10', '150.00')
    const order = await createOrder(fixture, 'IDEMP')
    const line = await addOrderPart(order.id, part.id, fixture.userId, '4')
    const confirmationKey = randomUUID()
    const confirmation = await Promise.all([
      confirmarRepuestosPendientes(order.id, fixture.userId, confirmationKey),
      confirmarRepuestosPendientes(order.id, fixture.userId, confirmationKey),
    ])
    expect(confirmation.filter((result) => result.duplicate)).toHaveLength(1)

    const returns = await Promise.allSettled([
      devolverRepuestoOrden(order.id, line.repuesto.id, fixture.userId, {
        cantidad: '3',
        motivo: 'Devolución concurrente A',
        observaciones: null,
        idempotencyKey: randomUUID(),
      }),
      devolverRepuestoOrden(order.id, line.repuesto.id, fixture.userId, {
        cantidad: '3',
        motivo: 'Devolución concurrente B',
        observaciones: null,
        idempotencyKey: randomUUID(),
      }),
    ])
    expect(returns.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(returns.filter((result) => result.status === 'rejected')).toHaveLength(1)

    const beforeFailure = await prisma.repuesto.findUniqueOrThrow({ where: { id: part.id }, select: { stockActual: true } })
    await expect(
      registrarMovimiento(
        'ENTRADA',
        { repuestoId: part.id, cantidad: '2', motivo: 'COMPRA', claveIdempotencia: randomUUID() },
        randomUUID(),
      ),
    ).rejects.toBeDefined()
    const [afterFailure, movementCount] = await Promise.all([
      prisma.repuesto.findUniqueOrThrow({ where: { id: part.id }, select: { stockActual: true } }),
      prisma.movimientoInventario.count({ where: { repuestoId: part.id } }),
    ])
    expect(afterFailure.stockActual.equals(beforeFailure.stockActual)).toBe(true)
    expect(movementCount).toBe(3)
  })

  it('serializa la finalización y la modificación simultánea de repuestos', async () => {
    const { fixture, parts } = await createFixture({ products: [{ name: 'Filtro cierre concurrente', unit: 'UNIDAD' }] })
    const part = parts[0]!
    await addInitialStock(part.id, fixture.userId, '10', '150.00')
    const order = await createOrder(fixture, 'CIERRE')
    const line = await addOrderPart(order.id, part.id, fixture.userId, '2')

    const outcomes = await Promise.allSettled([
      confirmarRepuestosPendientes(order.id, fixture.userId, randomUUID()),
      cambiarEstadoOrdenTrabajo({
        ordenTrabajoId: order.id,
        estadoActualEsperado: 'EN_PROCESO',
        estadoNuevo: 'FINALIZADA',
        observaciones: null,
        usuarioId: fixture.userId,
        usuarioRol: 'ADMINISTRADOR',
      }),
    ])
    const currentOrder = await prisma.workOrder.findUniqueOrThrow({
      where: { id: order.id },
      select: { estado: true },
    })
    const currentLine = await prisma.ordenTrabajoRepuesto.findUniqueOrThrow({
      where: { id: line.repuesto.id },
      select: { estadoInventario: true },
    })

    expect(outcomes[0]?.status).toBe('fulfilled')
    if (currentOrder.estado === 'FINALIZADA') {
      expect(currentLine.estadoInventario).not.toBe('PENDIENTE')
    } else {
      expect(currentOrder.estado).toBe('EN_PROCESO')
    }
  })
})
