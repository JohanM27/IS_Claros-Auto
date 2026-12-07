import { createHash, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const enabled = process.env.RUN_INVENTORY_PG_TESTS === '1'
const testDatabaseUrl = process.env.INVENTORY_TEST_DATABASE_URL
if (enabled && !testDatabaseUrl) throw new Error('Usa una base PostgreSQL aislada para las pruebas de cobros.')
if (testDatabaseUrl) process.env.DATABASE_URL = testDatabaseUrl

const { prisma } = await import('../../config/database.js')
const { Prisma } = await import('../../generated/prisma/client.js')
const { generarNumeroVenta } = await import('./ventas.number.js')
const { asociarClienteAVenta, consultarResumenPago, listarPagosVenta, registrarCobro } = await import('./pagos.repository.js')

async function saleFixture(total: string, estado: 'CONFIRMADA' | 'BORRADOR' | 'ANULADA' = 'CONFIRMADA', clienteId?: string) {
  const userId = randomUUID()
  await prisma.$executeRaw`INSERT INTO auth.users (id) VALUES (${userId}::uuid) ON CONFLICT (id) DO NOTHING`
  await prisma.staffProfile.create({ data: { userId, role: 'ADMINISTRADOR', displayName: 'Cobros de prueba' } })
  const sale = await prisma.venta.create({
    data: {
      numeroVenta: await generarNumeroVenta(),
      tipoVenta: 'VENTA_DIRECTA',
      usuarioRegistroId: userId,
      clienteId,
      estado,
      moneda: 'HNL',
      subtotal: new Prisma.Decimal(total),
      descuentoTotal: new Prisma.Decimal(0),
      impuestoTotal: new Prisma.Decimal(0),
      total: new Prisma.Decimal(total),
    },
  })
  return { userId, sale }
}

const run = enabled ? describe : describe.skip

run('integración PostgreSQL de cobros', () => {
  beforeAll(async () => {
    const userId = randomUUID()
    await prisma.$executeRaw`INSERT INTO auth.users (id) VALUES (${userId}::uuid) ON CONFLICT (id) DO NOTHING`
    await prisma.staffProfile.create({ data: { userId, role: 'ADMINISTRADOR', displayName: 'Apertura de caja de prueba' } })
    const cashbox = await prisma.caja.upsert({
      where: { codigo: 'CAJA-PRINCIPAL' },
      create: { id: randomUUID(), codigo: 'CAJA-PRINCIPAL', nombre: 'Caja principal', activo: true },
      update: {},
    })
    const active = await prisma.sesionCaja.findFirst({ where: { cajaId: cashbox.id, estado: 'ABIERTA' }, select: { id: true } })
    if (!active) {
      const sequence = await prisma.$queryRaw<Array<{ value: bigint }>>`SELECT nextval('"SesionCaja_numeroSesion_seq"') AS value`
      const claveIdempotencia = randomUUID()
      const huellaSolicitud = createHash('sha256').update(`integration-cash-session:${claveIdempotencia}`).digest('hex')
      await prisma.sesionCaja.create({ data: {
        id: randomUUID(), cajaId: cashbox.id, numeroSesion: `CAJ-${sequence[0]!.value.toString().padStart(6, '0')}`,
        usuarioAperturaId: userId, fondoInicial: new Prisma.Decimal(0), estado: 'ABIERTA', claveIdempotencia, huellaSolicitud,
      } })
    }
  })

  afterAll(async () => { await prisma.$disconnect() })

  it('concilia L 500 en efectivo y L 930 por transferencia sin duplicar efectivo', async () => {
    const customer = await prisma.customer.create({
      data: { name: 'Cliente conciliación de prueba', phone: `+504${Date.now()}` },
    })
    const { userId, sale } = await saleFixture('1430.00', 'CONFIRMADA', customer.id)
    const before = await prisma.movimientoCaja.aggregate({
      where: { tipoMovimiento: 'INGRESO', concepto: { in: ['COBRO_VENTA', 'COBRO_ABONO'] } },
      _sum: { monto: true },
    })
    const cash = await registrarCobro(sale.id, userId, {
      claveIdempotencia: randomUUID(),
      pagos: [{ metodoPago: 'EFECTIVO', monto: '500.00' }],
      efectivoRecibido: '500.00',
    })
    expect(cash.totalCobrado).toBe('500.00')
    expect((await consultarResumenPago(sale.id)).saldoPendiente).toBe('930.00')

    const transfer = await registrarCobro(sale.id, userId, {
      claveIdempotencia: randomUUID(),
      efectivoRecibido: '0.00',
      pagos: [{ metodoPago: 'TRANSFERENCIA_BANCARIA', monto: '930.00', referencia: 'TRX-PRUEBA', entidadBancaria: 'Banco de prueba' }],
    })
    expect(transfer.totalCobrado).toBe('930.00')
    expect((await consultarResumenPago(sale.id))).toMatchObject({
      totalPagado: '1430.00', saldoPendiente: '0.00', estadoPago: 'PAGADO',
    })
    const movements = await prisma.movimientoCaja.findMany({ where: { ventaId: sale.id } })
    expect(movements).toHaveLength(1)
    expect(movements[0]?.monto.toFixed(2)).toBe('500.00')
    const after = await prisma.movimientoCaja.aggregate({
      where: { tipoMovimiento: 'INGRESO', concepto: { in: ['COBRO_VENTA', 'COBRO_ABONO'] } },
      _sum: { monto: true },
    })
    expect(after._sum.monto!.minus(before._sum.monto ?? 0).toFixed(2)).toBe('500.00')
    expect(await prisma.movimientoInventario.count({ where: { ventaId: sale.id } })).toBe(0)
  })

  it('registra el efectivo como importe asignado y calcula el cambio', async () => {
    const { userId, sale } = await saleFixture('1430.00')
    const operation = await registrarCobro(sale.id, userId, {
      claveIdempotencia: randomUUID(),
      pagos: [{ metodoPago: 'EFECTIVO', monto: '1430.00' }],
      efectivoRecibido: '1500.00',
    })
    expect(operation.numeroCobro).toMatch(/^COB-\d{6,}$/)
    expect(operation.totalCobrado).toBe('1430.00')
    expect(operation.cambioEntregado).toBe('70.00')
    const cashPayment = operation.pagos.find((payment) => payment.metodoPago === 'EFECTIVO')!
    const movement = await prisma.movimientoCaja.findUnique({ where: { pagoId: cashPayment.id } })
    expect(movement).toMatchObject({ tipoMovimiento: 'INGRESO', concepto: 'COBRO_VENTA', sesionCajaId: expect.any(String) })
    expect(movement?.monto.toFixed(2)).toBe('1430.00')
    expect((await consultarResumenPago(sale.id)).saldoPendiente).toBe('0.00')
    expect((await consultarResumenPago(sale.id)).estadoPago).toBe('PAGADO')
  })

  it('registra los tres métodos combinados en una sola operación sin movimientos de inventario', async () => {
    const { userId, sale } = await saleFixture('2230.00')
    const operation = await registrarCobro(sale.id, userId, {
      claveIdempotencia: randomUUID(),
      pagos: [
        { metodoPago: 'EFECTIVO', monto: '1000.00' },
        { metodoPago: 'TARJETA_DEBITO', monto: '730.00', referencia: 'POS-730', entidadBancaria: 'Banco A' },
        { metodoPago: 'TRANSFERENCIA_BANCARIA', monto: '500.00', referencia: 'TRX-500', entidadBancaria: 'Banco B' },
      ],
      efectivoRecibido: '1200.00',
    })
    expect(operation).toMatchObject({ totalCobrado: '2230.00', cambioEntregado: '200.00' })
    expect(operation.pagos).toHaveLength(3)
    expect(await prisma.operacionCobro.count({ where: { ventaId: sale.id } })).toBe(1)
    expect(await prisma.movimientoInventario.count({ where: { ventaId: sale.id } })).toBe(0)
    expect(await prisma.pago.count({ where: { ventaId: sale.id } })).toBe(3)
    expect(await prisma.movimientoCaja.count({ where: { ventaId: sale.id } })).toBe(1)
  })

  it('devuelve el cobro original para una repetición idempotente y rechaza la misma clave con datos distintos', async () => {
    const { userId, sale } = await saleFixture('500.00')
    const claveIdempotencia = randomUUID()
    const input = { claveIdempotencia, pagos: [{ metodoPago: 'EFECTIVO' as const, monto: '500.00' }], efectivoRecibido: '500.00' }
    const first = await registrarCobro(sale.id, userId, input)
    const repeated = await registrarCobro(sale.id, userId, input)
    expect(repeated.numeroCobro).toBe(first.numeroCobro)
    await expect(registrarCobro(sale.id, userId, { ...input, pagos: [{ metodoPago: 'EFECTIVO', monto: '400.00' }] })).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' })
    expect(await prisma.operacionCobro.count({ where: { ventaId: sale.id } })).toBe(1)
  })

  it('recupera el mismo resultado cuando la misma clave se confirma concurrentemente', async () => {
    const { userId, sale } = await saleFixture('350.00')
    const input = {
      claveIdempotencia: randomUUID(),
      pagos: [{ metodoPago: 'EFECTIVO' as const, monto: '350.00' }],
      efectivoRecibido: '350.00',
    }
    const results = await Promise.all([
      registrarCobro(sale.id, userId, input),
      registrarCobro(sale.id, userId, input),
    ])
    expect(results[0]?.numeroCobro).toBe(results[1]?.numeroCobro)
    expect(await prisma.operacionCobro.count({ where: { ventaId: sale.id } })).toBe(1)
    expect(await prisma.pago.count({ where: { ventaId: sale.id } })).toBe(1)
  })

  it('serializa dos intentos simultáneos y no permite cobrar más que el saldo', async () => {
    const { userId, sale } = await saleFixture('2000.00')
    const create = () => registrarCobro(sale.id, userId, {
      claveIdempotencia: randomUUID(),
      pagos: [{ metodoPago: 'EFECTIVO', monto: '2000.00' }],
      efectivoRecibido: '2000.00',
    })
    const results = await Promise.allSettled([create(), create()])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1)
    expect((await consultarResumenPago(sale.id)).totalPagado).toBe('2000.00')
    expect(await prisma.pago.count({ where: { ventaId: sale.id } })).toBe(1)
  })

  it('rechaza abonos, ventas no confirmadas y efectivo insuficiente sin insertar registros', async () => {
    const { userId, sale } = await saleFixture('100.00')
    await expect(registrarCobro(sale.id, userId, { claveIdempotencia: randomUUID(), pagos: [{ metodoPago: 'EFECTIVO', monto: '50.00' }], efectivoRecibido: '50.00' })).rejects.toMatchObject({ code: 'PARTIAL_PAYMENT_CLIENT_REQUIRED' })
    await expect(registrarCobro(sale.id, userId, { claveIdempotencia: randomUUID(), pagos: [{ metodoPago: 'EFECTIVO', monto: '101.00' }], efectivoRecibido: '101.00' })).rejects.toMatchObject({ code: 'PAYMENT_EXCEEDS_BALANCE' })
    await expect(registrarCobro(sale.id, userId, { claveIdempotencia: randomUUID(), pagos: [{ metodoPago: 'EFECTIVO', monto: '100.00' }], efectivoRecibido: '99.00' })).rejects.toMatchObject({ code: 'CASH_RECEIVED_INSUFFICIENT' })
    const draft = await saleFixture('50.00', 'BORRADOR')
    await expect(registrarCobro(draft.sale.id, draft.userId, { claveIdempotencia: randomUUID(), pagos: [{ metodoPago: 'EFECTIVO', monto: '50.00' }], efectivoRecibido: '50.00' })).rejects.toMatchObject({ code: 'SALE_NOT_PAYABLE' })
    expect(await prisma.pago.count({ where: { ventaId: sale.id } })).toBe(0)
    expect(await prisma.operacionCobro.count({ where: { ventaId: sale.id } })).toBe(0)
  })

  it('registra abonos sucesivos, deriva saldos y conserva una operación por abono', async () => {
    const customer = await prisma.customer.create({ data: { name: 'Cliente abonos de prueba', phone: `+504${Date.now()}` } })
    const { userId, sale } = await saleFixture('5000.00', 'CONFIRMADA', customer.id)
    const first = await registrarCobro(sale.id, userId, { claveIdempotencia: randomUUID(), pagos: [{ metodoPago: 'EFECTIVO', monto: '2000.00' }], efectivoRecibido: '2050.00' })
    expect(first.cambioEntregado).toBe('50.00')
    expect(await consultarResumenPago(sale.id)).toMatchObject({ estadoPago: 'PAGO_PARCIAL', totalPagado: '2000.00', saldoPendiente: '3000.00', porcentajePagado: '40.00' })
    await registrarCobro(sale.id, userId, { claveIdempotencia: randomUUID(), pagos: [{ metodoPago: 'EFECTIVO', monto: '1500.00' }], efectivoRecibido: '1500.00' })
    await registrarCobro(sale.id, userId, { claveIdempotencia: randomUUID(), pagos: [{ metodoPago: 'EFECTIVO', monto: '1500.00' }], efectivoRecibido: '1500.00' })
    expect(await consultarResumenPago(sale.id)).toMatchObject({ estadoPago: 'PAGADO', totalPagado: '5000.00', saldoPendiente: '0.00', porcentajePagado: '100.00' })
    const history = await listarPagosVenta(sale.id)
    expect(history).toHaveLength(3)
    expect(history.map((item) => [item.saldoAnterior, item.saldoPosterior])).toEqual([
      ['1500.00', '0.00'], ['3000.00', '1500.00'], ['5000.00', '3000.00'],
    ])
    expect(await prisma.operacionCobro.count({ where: { ventaId: sale.id } })).toBe(3)
  })

  it('exige cliente para dejar saldo, registra una asociación auditada y trata ventas de total cero como pagadas', async () => {
    const { userId, sale } = await saleFixture('120.00')
    const customer = await prisma.customer.create({ data: { name: 'Cliente asociado de prueba', phone: `+505${Date.now()}` } })
    const partial = { claveIdempotencia: randomUUID(), pagos: [{ metodoPago: 'EFECTIVO' as const, monto: '20.00' }], efectivoRecibido: '20.00' }
    await expect(registrarCobro(sale.id, userId, partial)).rejects.toMatchObject({ code: 'PARTIAL_PAYMENT_CLIENT_REQUIRED' })
    await asociarClienteAVenta(sale.id, customer.id, userId, 'Identificación confirmada en mostrador.')
    await registrarCobro(sale.id, userId, { ...partial, claveIdempotencia: randomUUID() })
    expect(await prisma.ventaClienteAudit.count({ where: { ventaId: sale.id, clienteId: customer.id } })).toBe(1)
    expect((await consultarResumenPago(sale.id)).cliente?.id).toBe(customer.id)
    const zeroSale = await saleFixture('0.00')
    expect((await consultarResumenPago(zeroSale.sale.id)).estadoPago).toBe('PAGADO')
  })

  it('agrupa el historial por cobro y conserva referencias y responsables', async () => {
    const { userId, sale } = await saleFixture('80.00')
    const operation = await registrarCobro(sale.id, userId, {
      claveIdempotencia: randomUUID(),
      pagos: [{ metodoPago: 'TARJETA_CREDITO', monto: '80.00', referencia: 'AUTH-80', entidadBancaria: 'Banco C' }],
      efectivoRecibido: '0',
    })
    const history = await listarPagosVenta(sale.id)
    expect(history).toHaveLength(1)
    expect(history[0]?.numeroCobro).toBe(operation.numeroCobro)
    expect(history[0]?.pagos[0]).toMatchObject({ metodoPago: 'TARJETA_CREDITO', referencia: 'AUTH-80', monto: '80.00' })
  })
})
