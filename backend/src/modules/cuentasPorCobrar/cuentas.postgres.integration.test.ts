import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'

const enabled = process.env.RUN_INVENTORY_PG_TESTS === '1'
const testDatabaseUrl = process.env.INVENTORY_TEST_DATABASE_URL
if (enabled && !testDatabaseUrl) throw new Error('Usa una base PostgreSQL aislada para las pruebas de cuentas por cobrar.')
if (testDatabaseUrl) process.env.DATABASE_URL = testDatabaseUrl

const { prisma } = await import('../../config/database.js')
const { Prisma } = await import('../../generated/prisma/client.js')
const { generarNumeroVenta } = await import('../ventas/ventas.number.js')
const { registrarCobro } = await import('../ventas/pagos.repository.js')
const {
  actualizarVencimiento, autorizarCredito, consultarAlertas, consultarAntiguedad,
  consultarCarteraCliente, consultarResumenCartera, listarCuentasPorCobrar,
} = await import('./cuentas.repository.js')

async function saleFixture(total: string, clienteId?: string) {
  const userId = randomUUID()
  await prisma.$executeRaw`INSERT INTO auth.users (id) VALUES (${userId}::uuid) ON CONFLICT (id) DO NOTHING`
  await prisma.staffProfile.create({ data: { userId, role: 'ADMINISTRADOR', displayName: 'Cartera de prueba' } })
  const sale = await prisma.venta.create({ data: {
    numeroVenta: await generarNumeroVenta(), tipoVenta: 'VENTA_DIRECTA', usuarioRegistroId: userId,
    clienteId, estado: 'CONFIRMADA', moneda: 'HNL', subtotal: new Prisma.Decimal(total),
    descuentoTotal: new Prisma.Decimal(0), impuestoTotal: new Prisma.Decimal(0), total: new Prisma.Decimal(total),
    fechaConfirmacion: new Date(),
  } })
  return { userId, sale }
}

function dateAfter(days: number) {
  const now = new Date()
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  const value = new Date(`${today}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

const run = enabled ? describe : describe.skip

run('integración PostgreSQL de cuentas por cobrar', () => {
  afterAll(async () => { await prisma.$disconnect() })

  it('requiere cliente, autoriza crédito y audita cambios de vencimiento', async () => {
    const withoutCustomer = await saleFixture('125.00')
    await expect(autorizarCredito(withoutCustomer.sale.id, dateAfter(5), withoutCustomer.userId, 'Plazo aprobado en recepción.')).rejects.toMatchObject({ code: 'CREDIT_CUSTOMER_REQUIRED' })

    const customer = await prisma.customer.create({ data: { name: 'Cliente cartera prueba', phone: `+506${Date.now()}` } })
    const { userId, sale } = await saleFixture('5000.00', customer.id)
    await autorizarCredito(sale.id, dateAfter(5), userId, 'Crédito aprobado por administración.')
    expect((await prisma.venta.findUniqueOrThrow({ where: { id: sale.id }, select: { condicionPago: true, fechaVencimiento: true } })).condicionPago).toBe('CREDITO')
    await actualizarVencimiento(sale.id, dateAfter(20), userId, 'Cliente solicitó nuevo plazo autorizado.')
    expect(await prisma.ventaCreditoAudit.count({ where: { ventaId: sale.id } })).toBe(2)

    await registrarCobro(sale.id, userId, { claveIdempotencia: randomUUID(), pagos: [{ metodoPago: 'TRANSFERENCIA_BANCARIA', monto: '3000.00', referencia: randomUUID(), entidadBancaria: 'Banco de prueba' }], efectivoRecibido: '0.00' })
    const rows = await listarCuentasPorCobrar({ q: customer.name, page: 1, pageSize: 25 })
    expect(rows.data).toHaveLength(1)
    expect(rows.data[0]).toMatchObject({ saldoPendiente: '2000.00', totalPagado: '3000.00', condicionPago: 'CREDITO', fechaVencimiento: dateAfter(20) })
    const statement = await consultarCarteraCliente(customer.id)
    expect(statement.resumen).toMatchObject({ ventasConfirmadas: 1, totalVendido: '5000.00', totalPagado: '3000.00', saldoPendiente: '2000.00', ventasPendientes: 1 })
    expect(statement.historialAbonos).toHaveLength(1)
  })

  it('separa saldos no vencidos y sin vencimiento, excluye ventas pagadas y calcula cobros reales', async () => {
    const before = await consultarResumenCartera(undefined, { periodo: 'HOY' })
    const agingBefore = await consultarAntiguedad()
    const customer = await prisma.customer.create({ data: { name: 'Cliente resumen prueba', phone: `+507${Date.now()}` } })
    const credit = await saleFixture('800.00', customer.id)
    const cash = await saleFixture('400.00', customer.id)
    await autorizarCredito(credit.sale.id, dateAfter(0), credit.userId, 'Vence el día de autorización.')
    await registrarCobro(credit.sale.id, credit.userId, { claveIdempotencia: randomUUID(), pagos: [{ metodoPago: 'TRANSFERENCIA_BANCARIA', monto: '300.00', referencia: randomUUID(), entidadBancaria: 'Banco de prueba' }], efectivoRecibido: '0.00' })
    await registrarCobro(cash.sale.id, cash.userId, { claveIdempotencia: randomUUID(), pagos: [{ metodoPago: 'TRANSFERENCIA_BANCARIA', monto: '400.00', referencia: randomUUID(), entidadBancaria: 'Banco de prueba' }], efectivoRecibido: '0.00' })
    const summary = await consultarResumenCartera(undefined, { periodo: 'HOY' })
    expect(new Prisma.Decimal(summary.saldoPendiente).minus(before.saldoPendiente).toFixed(2)).toBe('500.00')
    expect(new Prisma.Decimal(summary.saldoVencido).minus(before.saldoVencido).toFixed(2)).toBe('0.00')
    expect(new Prisma.Decimal(summary.cobrosPeriodo).minus(before.cobrosPeriodo).toFixed(2)).toBe('700.00')
    const aging = await consultarAntiguedad()
    expect(new Prisma.Decimal(aging.NO_VENCIDO?.saldo ?? '0').minus(agingBefore.NO_VENCIDO?.saldo ?? '0').toFixed(2)).toBe('500.00')
    expect((await consultarAlertas()).some((alert) => alert.tipo === 'VENCE_HOY' && alert.id === credit.sale.id)).toBe(true)
  })
})
