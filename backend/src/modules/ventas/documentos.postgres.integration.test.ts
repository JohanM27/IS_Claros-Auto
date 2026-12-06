import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const enabled = process.env.RUN_INVENTORY_PG_TESTS === '1'
const testDatabaseUrl = process.env.INVENTORY_TEST_DATABASE_URL
if (enabled && !testDatabaseUrl)
  throw new Error('Usa una base PostgreSQL aislada para las pruebas de documentos comerciales.')
if (testDatabaseUrl) process.env.DATABASE_URL = testDatabaseUrl

const { prisma } = await import('../../config/database.js')
const { Prisma } = await import('../../generated/prisma/client.js')
const { generarNumeroVenta } = await import('./ventas.number.js')
const { registrarCobro } = await import('./pagos.repository.js')
const {
  consultarDocumento,
  generarComprobanteCobro,
  generarComprobanteVenta,
  generarEstadoCuenta,
  guardarConfiguracionComercial,
} = await import('./documentos.repository.js')

const run = enabled ? describe : describe.skip

run('documentos comerciales con PostgreSQL aislado', () => {
  const created: Array<{ userId: string; customerId: string; saleIds: string[] }> = []

  beforeAll(async () => {
    await prisma.$queryRaw`SELECT 1`
  })
  afterEach(async () => {
    for (const fixture of created.splice(0)) {
      await prisma.documentoComercial.deleteMany({
        where: {
          OR: [
            { ventaId: { in: fixture.saleIds } },
            { operacionCobro: { ventaId: { in: fixture.saleIds } } },
            { creadoPor: fixture.userId },
          ],
        },
      })
      // Los cobros son inmutables en producción; desactivamos solo sus
      // triggers de inmutabilidad durante la limpieza de la BD aislada de CI.
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`ALTER TABLE "Pago" DISABLE TRIGGER "Pago_inmutable"`
        await tx.$executeRaw`ALTER TABLE "OperacionCobro" DISABLE TRIGGER "OperacionCobro_inmutable"`
        await tx.pago.deleteMany({ where: { ventaId: { in: fixture.saleIds } } })
        await tx.operacionCobro.deleteMany({ where: { ventaId: { in: fixture.saleIds } } })
        await tx.$executeRaw`ALTER TABLE "OperacionCobro" ENABLE TRIGGER "OperacionCobro_inmutable"`
        await tx.$executeRaw`ALTER TABLE "Pago" ENABLE TRIGGER "Pago_inmutable"`
      })
      await prisma.venta.deleteMany({ where: { id: { in: fixture.saleIds } } })
      await prisma.configuracionComercial.deleteMany({
        where: { id: 'TALLER', actualizadoPor: fixture.userId },
      })
      await prisma.staffProfile.deleteMany({ where: { userId: fixture.userId } })
      await prisma.$executeRaw`DELETE FROM "Customer" WHERE "id" = ${fixture.customerId}::uuid`
      await prisma.$executeRaw`DELETE FROM auth.users WHERE id = ${fixture.userId}::uuid`
    }
  })
  afterAll(async () => {
    await prisma.$disconnect()
  })

  async function fixture(total = '500.00') {
    const userId = randomUUID()
    const customerId = randomUUID()
    const saleId = randomUUID()
    created.push({ userId, customerId, saleIds: [saleId] })
    await prisma.$executeRaw`INSERT INTO auth.users (id) VALUES (${userId}::uuid) ON CONFLICT (id) DO NOTHING`
    await prisma.staffProfile.create({
      data: { userId, role: 'ADMINISTRADOR', displayName: 'Documentos de prueba' },
    })
    await prisma.customer.create({
      data: { id: customerId, name: 'Cliente comprobante', phone: `+504${Date.now()}` },
    })
    await prisma.venta.create({
      data: {
        id: saleId,
        numeroVenta: await generarNumeroVenta(),
        tipoVenta: 'VENTA_DIRECTA',
        clienteId: customerId,
        usuarioRegistroId: userId,
        estado: 'CONFIRMADA',
        moneda: 'HNL',
        subtotal: new Prisma.Decimal(total),
        descuentoTotal: 0,
        impuestoTotal: 0,
        total: new Prisma.Decimal(total),
        fechaConfirmacion: new Date(),
      },
    })
    return { userId, customerId, saleId }
  }

  it('conserva el primer comprobante de venta y no agrega pagos al reimprimir', async () => {
    const f = await fixture()
    await guardarConfiguracionComercial(
      { nombre: 'Claros Auto Test', direccion: 'Dirección de prueba' },
      f.userId,
    )
    const first = await generarComprobanteVenta(f.saleId, f.userId)
    await guardarConfiguracionComercial({ nombre: 'Nombre actualizado' }, f.userId)
    const reprinted = await generarComprobanteVenta(f.saleId, f.userId)
    if (!first || 'error' in first || !reprinted || 'error' in reprinted)
      throw new Error('La venta confirmada debe generar su comprobante.')
    expect(first?.id).toBe(reprinted?.id)
    expect(reprinted?.contenido.taller.nombre).toBe('Claros Auto Test')
    expect(await prisma.pago.count({ where: { ventaId: f.saleId } })).toBe(0)
    expect(await prisma.documentoComercial.count({ where: { ventaId: f.saleId } })).toBe(1)
  })

  it('guarda recibo de cobro con referencia protegida y crea estado de cuenta histórico', async () => {
    const f = await fixture()
    const operation = await registrarCobro(f.saleId, f.userId, {
      claveIdempotencia: randomUUID(),
      pagos: [{ metodoPago: 'TARJETA_CREDITO', monto: '200.00', referencia: '4111111111111111' }],
      efectivoRecibido: '0.00',
    })
    const receipt = await generarComprobanteCobro(operation.id, f.userId)
    if (!receipt || 'error' in receipt) throw new Error('El cobro debe generar su comprobante.')
    expect(JSON.stringify(receipt?.contenido)).not.toContain('4111111111111111')
    expect(JSON.stringify(receipt?.contenido)).toContain('1111')
    const statement = await generarEstadoCuenta(f.customerId, f.userId)
    if (!statement || 'error' in statement) throw new Error('El cliente debe generar su estado de cuenta.')
    expect(statement?.contenido.totales).toContainEqual({
      etiqueta: 'Saldo pendiente',
      valor: '300.00',
    })
    expect((await consultarDocumento(statement!.id))?.contenido.cliente.nombre).toBe(
      'Cliente comprobante',
    )
  })
})
