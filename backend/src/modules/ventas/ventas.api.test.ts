import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../../app.js'
import { createAuthenticateEmployee } from '../auth/auth.middleware.js'

const userId = '914c4982-ab92-445f-a919-36d29a794b2b'
const pagination = { page: 1, pageSize: 10, total: 0, totalPages: 1 }
const summary = {
  ventasConfirmadas: 0,
  totalVendido: '0.00',
  ventasHoy: 0,
  totalVendidoHoy: '0.00',
  ventasMes: 0,
  totalVendidoMes: '0.00',
  totalCobrado: null,
  saldoPendiente: null,
  ventasPagadas: null,
  ventasPendientesPago: null,
  totalCobradoHoy: null,
  totalCobradoMes: null,
  pagosPorMetodoHoy: null,
  pagosPorMetodoMes: null,
  gananciaBrutaEstimada: null,
  pagosDisponibles: true,
  resumenFinancieroDisponible: false,
  moneda: 'HNL',
}

function makeApp(
  role: 'ADMINISTRADOR' | 'RECEPCIONISTA' | 'MECANICO',
  options: {
    list?: ReturnType<typeof vi.fn>
    get?: ReturnType<typeof vi.fn>
    summary?: ReturnType<typeof vi.fn>
    pendingOrders?: ReturnType<typeof vi.fn>
    orderPreview?: ReturnType<typeof vi.fn>
    confirmOrderSale?: ReturnType<typeof vi.fn>
    getOrderSale?: ReturnType<typeof vi.fn>
    paymentSummary?: ReturnType<typeof vi.fn>
    listSalePayments?: ReturnType<typeof vi.fn>
    registerPayment?: ReturnType<typeof vi.fn>
    listPayments?: ReturnType<typeof vi.fn>
    getPayment?: ReturnType<typeof vi.fn>
    paymentsSummary?: ReturnType<typeof vi.fn>
    getCommercialConfiguration?: ReturnType<typeof vi.fn>
    saveCommercialConfiguration?: ReturnType<typeof vi.fn>
    saleDocument?: ReturnType<typeof vi.fn>
    paymentDocument?: ReturnType<typeof vi.fn>
    statementDocument?: ReturnType<typeof vi.fn>
    document?: ReturnType<typeof vi.fn>
    filteredSummary?: ReturnType<typeof vi.fn>
    exportSales?: ReturnType<typeof vi.fn>
  } = {},
) {
  return createApp({
    authenticateEmployee: createAuthenticateEmployee({
      verifyAccessToken: vi.fn().mockResolvedValue({ id: userId, email: 'staff@example.test' }),
      findProfile: vi.fn().mockResolvedValue({ role, displayName: 'Empleado de prueba' }),
    }),
    ventas: {
      list: options.list ?? vi.fn().mockResolvedValue({ data: [], pagination }),
      get: options.get ?? vi.fn().mockResolvedValue(null),
      summary: options.summary ?? vi.fn().mockResolvedValue(summary),
      pendingOrders: options.pendingOrders ?? vi.fn().mockResolvedValue({ data: [], pagination }),
      orderPreview: options.orderPreview ?? vi.fn().mockResolvedValue({ huellaVistaPrevia: 'a'.repeat(64) }),
      confirmOrderSale: options.confirmOrderSale ?? vi.fn().mockResolvedValue({ id: userId }),
      getOrderSale: options.getOrderSale ?? vi.fn().mockResolvedValue({ id: userId }),
      paymentSummary: options.paymentSummary ?? vi.fn().mockResolvedValue({ id: userId, saldoPendiente: '20.00' }),
      listSalePayments: options.listSalePayments ?? vi.fn().mockResolvedValue([]),
      registerPayment: options.registerPayment ?? vi.fn().mockResolvedValue({ id: userId, numeroCobro: 'COB-000001' }),
      listPayments: options.listPayments ?? vi.fn().mockResolvedValue({ data: [], pagination }),
      getPayment: options.getPayment ?? vi.fn().mockResolvedValue(null),
      paymentsSummary: options.paymentsSummary ?? vi.fn().mockResolvedValue({ totalCobrado: '0.00' }),
      getCommercialConfiguration: options.getCommercialConfiguration ?? vi.fn().mockResolvedValue(null),
      saveCommercialConfiguration: options.saveCommercialConfiguration ?? vi.fn().mockResolvedValue({ nombre: 'Claros Auto' }),
      saleDocument: options.saleDocument ?? vi.fn().mockResolvedValue({ id: userId, tipo: 'COMPROBANTE_VENTA' }),
      paymentDocument: options.paymentDocument ?? vi.fn().mockResolvedValue({ id: userId, tipo: 'COMPROBANTE_COBRO' }),
      statementDocument: options.statementDocument ?? vi.fn().mockResolvedValue({ id: userId, tipo: 'ESTADO_CUENTA' }),
      document: options.document ?? vi.fn().mockResolvedValue({ id: userId, tipo: 'COMPROBANTE_VENTA', contenido: { titulo: 'Venta' } }),
      filteredSummary: options.filteredSummary ?? vi.fn().mockResolvedValue({ ventasConfirmadas: 1 }),
      exportSales: options.exportSales ?? vi.fn().mockResolvedValue({ data: [], excedido: false, total: 0 }),
    },
  })
}

describe('API inicial de ventas', () => {
  it('requiere sesión y no expone ventas a mecánicos', async () => {
    const unauthenticated = createApp({
      ventas: { list: vi.fn(), get: vi.fn(), summary: vi.fn() },
    })
    expect((await request(unauthenticated).get('/api/ventas')).status).toBe(401)
    const mechanic = makeApp('MECANICO')
    expect(
      (await request(mechanic).get('/api/ventas').set('Authorization', 'Bearer staff')).status,
    ).toBe(403)
  })

  it('lista registros reales con filtros validados y paginación desde el servidor', async () => {
    const list = vi.fn().mockResolvedValue({ data: [], pagination })
    const app = makeApp('RECEPCIONISTA', { list })
    const response = await request(app)
      .get('/api/ventas?q=VEN-000001&tipoVenta=VENTA_DIRECTA&page=2&pageSize=25')
      .set('Authorization', 'Bearer staff')
    expect(response.status).toBe(200)
    expect(response.body).toMatchObject({ data: [], pagination })
    expect(list).toHaveBeenCalledWith({
      q: 'VEN-000001',
      tipoVenta: 'VENTA_DIRECTA',
      page: 2,
      pageSize: 25,
      ordenarPor: 'fechaCreacion',
      orden: 'desc',
    })
    expect(response.headers['cache-control']).toBe('no-store')
  })

  it('rechaza filtros no válidos', async () => {
    const list = vi.fn()
    const response = await request(makeApp('ADMINISTRADOR', { list }))
      .get('/api/ventas?estado=PAGADA')
      .set('Authorization', 'Bearer staff')
    expect(response.status).toBe(400)
    expect(list).not.toHaveBeenCalled()
  })

  it('no presenta pagos como cero ni inventa ventas', async () => {
    const summaryQuery = vi.fn().mockResolvedValue(summary)
    const response = await request(makeApp('RECEPCIONISTA', { summary: summaryQuery }))
      .get('/api/ventas/resumen')
      .set('Authorization', 'Bearer staff')
    expect(response.status).toBe(200)
    expect(response.body.data).toEqual(summary)
    expect(summaryQuery).toHaveBeenCalledOnce()
  })

  it('reserva costos de referencia al administrador en la consulta detallada', async () => {
    const sale = {
      id: userId,
      numeroVenta: 'VEN-000001',
      detalles: [{ costoUnitarioReferencia: '10.00' }],
    }
    const adminGet = vi.fn().mockResolvedValue(sale)
    const receptionistGet = vi.fn().mockResolvedValue({ id: userId, numeroVenta: 'VEN-000001' })
    const adminResponse = await request(makeApp('ADMINISTRADOR', { get: adminGet }))
      .get(`/api/ventas/${userId}`)
      .set('Authorization', 'Bearer staff')
    const receptionistResponse = await request(makeApp('RECEPCIONISTA', { get: receptionistGet }))
      .get(`/api/ventas/${userId}`)
      .set('Authorization', 'Bearer staff')
    expect(adminGet).toHaveBeenCalledWith(userId, true)
    expect(receptionistGet).toHaveBeenCalledWith(userId, false)
    expect(adminResponse.body.data.detalles[0].costoUnitarioReferencia).toBe('10.00')
    expect(receptionistResponse.body.data).not.toHaveProperty('detalles.0.costoUnitarioReferencia')
  })

  it('valida identificadores y responde 404 sin filtrar errores internos', async () => {
    const get = vi.fn().mockResolvedValue(null)
    const app = makeApp('ADMINISTRADOR', { get })
    const malformed = await request(app)
      .get('/api/ventas/no-uuid')
      .set('Authorization', 'Bearer staff')
    const missing = await request(app)
      .get(`/api/ventas/${userId}`)
      .set('Authorization', 'Bearer staff')
    expect(malformed.status).toBe(400)
    expect(missing.status).toBe(404)
    expect(missing.body.error.code).toBe('SALE_NOT_FOUND')
  })

  it('mantiene fuera del alcance pagos, anulaciones y creación genérica en la ruta raíz', async () => {
    const app = makeApp('ADMINISTRADOR')
    const paths = [
      '/api/ventas',
      '/api/ventas/confirmar',
      '/api/ventas/cobrar',
      '/api/ventas/anular',
    ]
    for (const path of paths) {
      const response = await request(app).post(path).set('Authorization', 'Bearer staff').send({})
      expect(response.status).toBe(404)
    }
  })

  it('protege el catálogo y el flujo de venta directa detrás del rol administrativo', async () => {
    const app = makeApp('MECANICO')
    const catalog = await request(app)
      .get('/api/ventas/directas/catalogo')
      .set('Authorization', 'Bearer staff')
    const create = await request(app)
      .post('/api/ventas/directas')
      .set('Authorization', 'Bearer staff')
      .send({})
    expect(catalog.status).toBe(403)
    expect(create.status).toBe(403)
  })

  it('protege las órdenes facturables y valida filtros con paginación backend', async () => {
    const pendingOrders = vi.fn().mockResolvedValue({ data: [], pagination })
    const app = makeApp('RECEPCIONISTA', { pendingOrders })
    const response = await request(app)
      .get('/api/ventas/ordenes-pendientes?q=OT-000042&placa=HAA-1234&fechaDesde=2026-12-01&page=2')
      .set('Authorization', 'Bearer staff')
    expect(response.status).toBe(200)
    expect(response.body).toMatchObject({ data: [], pagination })
    expect(pendingOrders).toHaveBeenCalledWith({
      q: 'OT-000042',
      placa: 'HAA-1234',
      fechaDesde: '2026-12-01',
      page: 2,
      pageSize: 10,
    })
    const mechanic = await request(makeApp('MECANICO'))
      .get('/api/ventas/ordenes-pendientes')
      .set('Authorization', 'Bearer staff')
    expect(mechanic.status).toBe(403)
  })

  it('permite vista previa a recepcionista sin costos y confirma solo con huella e idempotencia', async () => {
    const orderPreview = vi.fn().mockResolvedValue({ huellaVistaPrevia: 'a'.repeat(64) })
    const confirmOrderSale = vi.fn().mockResolvedValue({ id: userId, estado: 'CONFIRMADA' })
    const app = makeApp('RECEPCIONISTA', { orderPreview, confirmOrderSale })
    const preview = await request(app)
      .get(`/api/ventas/ordenes/${userId}/vista-previa`)
      .set('Authorization', 'Bearer staff')
    expect(preview.status).toBe(200)
    expect(orderPreview).toHaveBeenCalledWith(userId, false)

    const invalid = await request(app)
      .post(`/api/ventas/ordenes/${userId}/confirmar`)
      .set('Authorization', 'Bearer staff')
      .send({ idempotencyKey: 'bad', huellaVistaPrevia: 'bad' })
    expect(invalid.status).toBe(400)
    expect(confirmOrderSale).not.toHaveBeenCalled()

    const valid = await request(app)
      .post(`/api/ventas/ordenes/${userId}/confirmar`)
      .set('Authorization', 'Bearer staff')
      .send({ idempotencyKey: '81aa683b-2060-40bb-a7d1-723ca96e4488', huellaVistaPrevia: 'a'.repeat(64) })
    expect(valid.status).toBe(200)
    expect(confirmOrderSale).toHaveBeenCalledWith(
      userId,
      userId,
      false,
      '81aa683b-2060-40bb-a7d1-723ca96e4488',
      'a'.repeat(64),
    )
  })

  it('valida el contrato de creación e idempotencia antes de escribir', async () => {
    const response = await request(makeApp('RECEPCIONISTA'))
      .post('/api/ventas/directas')
      .set('Authorization', 'Bearer staff')
      .send({ detalles: [] })
    expect(response.status).toBe(400)
    expect(response.body.error.code).toBe('VALIDATION_ERROR')
  })

  it('registra cobros completos desde el empleado autenticado y bloquea otros roles', async () => {
    const registerPayment = vi.fn().mockResolvedValue({ id: userId, numeroCobro: 'COB-000001' })
    const payload = {
      claveIdempotencia: '81aa683b-2060-40bb-a7d1-723ca96e4488',
      pagos: [{ metodoPago: 'EFECTIVO', monto: '20.00' }],
      efectivoRecibido: '25.00',
    }
    const receptionist = await request(makeApp('RECEPCIONISTA', { registerPayment }))
      .post(`/api/ventas/${userId}/pagos`)
      .set('Authorization', 'Bearer staff')
      .send(payload)
    expect(receptionist.status).toBe(201)
    expect(registerPayment).toHaveBeenCalledWith(userId, userId, payload)

    const mechanicRegister = vi.fn()
    const mechanic = await request(makeApp('MECANICO', { registerPayment: mechanicRegister }))
      .post(`/api/ventas/${userId}/pagos`)
      .set('Authorization', 'Bearer staff')
      .send(payload)
    expect(mechanic.status).toBe(403)
    expect(mechanicRegister).not.toHaveBeenCalled()
  })

  it('valida referencias y reserva el resumen global de cobros al administrador', async () => {
    const registerPayment = vi.fn()
    const invalidPayment = await request(makeApp('RECEPCIONISTA', { registerPayment }))
      .post(`/api/ventas/${userId}/pagos`)
      .set('Authorization', 'Bearer staff')
      .send({
        claveIdempotencia: '81aa683b-2060-40bb-a7d1-723ca96e4488',
        pagos: [{ metodoPago: 'TARJETA_DEBITO', monto: '20.00' }],
      })
    expect(invalidPayment.status).toBe(400)
    expect(registerPayment).not.toHaveBeenCalled()

    const paymentsSummary = vi.fn().mockResolvedValue({ totalCobrado: '20.00' })
    const admin = await request(makeApp('ADMINISTRADOR', { paymentsSummary }))
      .get('/api/ventas/pagos/resumen')
      .set('Authorization', 'Bearer staff')
    expect(admin.status).toBe(200)
    expect(admin.body.data.totalCobrado).toBe('20.00')
    const receptionist = await request(makeApp('RECEPCIONISTA', { paymentsSummary }))
      .get('/api/ventas/pagos/resumen')
      .set('Authorization', 'Bearer staff')
    expect(receptionist.status).toBe(403)
    expect(paymentsSummary).toHaveBeenCalledOnce()
  })

  it('permite comprobantes a recepcionistas y bloquea otros roles', async () => {
    const saleDocument = vi.fn().mockResolvedValue({ id: userId, tipo: 'COMPROBANTE_VENTA' })
    const response = await request(makeApp('RECEPCIONISTA', { saleDocument }))
      .post(`/api/ventas/${userId}/comprobante`).set('Authorization', 'Bearer staff')
    expect(response.status).toBe(201)
    expect(saleDocument).toHaveBeenCalledWith(userId, userId)
    const forbidden = await request(makeApp('MECANICO', { saleDocument }))
      .post(`/api/ventas/${userId}/comprobante`).set('Authorization', 'Bearer staff')
    expect(forbidden.status).toBe(403)
    expect(saleDocument).toHaveBeenCalledOnce()
  })

  it('reserva configuración comercial al administrador y valida los datos', async () => {
    const saveCommercialConfiguration = vi.fn().mockResolvedValue({ nombre: 'Claros Auto' })
    const forbidden = await request(makeApp('RECEPCIONISTA', { saveCommercialConfiguration }))
      .put('/api/ventas/configuracion-comercial').set('Authorization', 'Bearer staff').send({ nombre: 'Taller' })
    expect(forbidden.status).toBe(403)
    const invalid = await request(makeApp('ADMINISTRADOR', { saveCommercialConfiguration }))
      .put('/api/ventas/configuracion-comercial').set('Authorization', 'Bearer staff').send({ nombre: '' })
    expect(invalid.status).toBe(400)
    expect(saveCommercialConfiguration).not.toHaveBeenCalled()
    const valid = await request(makeApp('ADMINISTRADOR', { saveCommercialConfiguration }))
      .put('/api/ventas/configuracion-comercial').set('Authorization', 'Bearer staff').send({ nombre: 'Claros Auto' })
    expect(valid.status).toBe(200)
    expect(saveCommercialConfiguration).toHaveBeenCalledWith({ nombre: 'Claros Auto' }, userId)
  })

  it('valida los filtros del resumen de historial y limita la exportación a administradores', async () => {
    const filteredSummary = vi.fn().mockResolvedValue({ ventasConfirmadas: 1 })
    const summaryResponse = await request(makeApp('RECEPCIONISTA', { filteredSummary }))
      .get('/api/ventas/historial/resumen?fechaDesde=2026-12-01&fechaPagoDesde=2026-12-02&metodoPago=EFECTIVO')
      .set('Authorization', 'Bearer staff')
    expect(summaryResponse.status).toBe(200)
    expect(filteredSummary).toHaveBeenCalledWith(expect.objectContaining({ fechaDesde: '2026-12-01', fechaPagoDesde: '2026-12-02', metodoPago: 'EFECTIVO' }))

    const responsibleFilter = vi.fn().mockResolvedValue({ data: [], pagination })
    const responsibleResponse = await request(makeApp('RECEPCIONISTA', { list: responsibleFilter }))
      .get(`/api/ventas?responsableId=${userId}`)
      .set('Authorization', 'Bearer staff')
    expect(responsibleResponse.status).toBe(200)
    expect(responsibleFilter).toHaveBeenCalledWith(expect.objectContaining({ responsableId: userId }))

    const exportSales = vi.fn().mockResolvedValue({ data: [], excedido: false, total: 0 })
    const receptionist = await request(makeApp('RECEPCIONISTA', { exportSales })).get('/api/ventas/exportar').set('Authorization', 'Bearer staff')
    expect(receptionist.status).toBe(403)
    const admin = await request(makeApp('ADMINISTRADOR', { exportSales })).get('/api/ventas/exportar?ordenarPor=total&orden=asc').set('Authorization', 'Bearer staff')
    expect(admin.status).toBe(200)
    expect(admin.headers['content-type']).toContain('spreadsheetml.sheet')
    expect(exportSales).toHaveBeenCalledOnce()
  })
})
