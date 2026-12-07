import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { requireRoles } from '../auth/auth.middleware.js'
import type { EmployeeIdentity } from '../auth/auth.types.js'
import { HttpError } from '../../utils/httpError.js'
import { consultarConfiguracionComercial, guardarConfiguracionComercial, generarComprobanteVenta, generarComprobanteCobro, generarEstadoCuenta, consultarDocumento } from './documentos.repository.js'
import { crearPdfDocumento, esFormatoDocumento } from './documentos.pdf.js'
import { consultarResumenVentas, consultarVenta, listarVentas, consultarResumenFiltradoVentas, exportarVentas } from './ventas.repository.js'
import { crearXlsx } from '../inventario/xlsx.js'
import type { FiltrosVentas } from './ventas.validation.js'
import { filtrosVentasSchema } from './ventas.validation.js'
import {
  consultarOperacionCobro,
  consultarResumenCobros,
  consultarResumenPago,
  listarOperacionesCobro,
  listarPagosVenta,
  registrarCobro,
  asociarClienteAVenta,
} from './pagos.repository.js'
import { filtrosPagosSchema, registrarCobroSchema } from './pagos.validation.js'
import {
  actualizarBorradorVentaDirecta,
  buscarCatalogoVentas,
  confirmarBorradorVentaDirecta,
  consultarVentaDirecta,
  crearBorradorVentaDirecta,
  descartarBorradorVentaDirecta,
  listarCategoriasVentas,
  listarMovimientosVenta,
} from './ventas.directas.repository.js'
import {
  actualizarVentaDirectaSchema,
  buscarCatalogoVentasSchema,
  confirmarVentaDirectaSchema,
  crearVentaDirectaSchema,
  descartarVentaDirectaSchema,
} from './ventas.directas.validation.js'
import { buscarClientes } from '../ordenesTrabajo/ordenTrabajo.repository.js'
import {
  confirmarVentaDesdeOrden,
  listarOrdenesPendientesFacturacion,
  obtenerVentaDeOrden,
  obtenerVistaPreviaOrden,
} from './ventas.ordenes.repository.js'
import {
  confirmarVentaOrdenSchema,
  filtrosOrdenesPendientesSchema,
} from './ventas.ordenes.validation.js'

type ListSales = typeof listarVentas
type GetSale = typeof consultarVenta
type GetSalesSummary = typeof consultarResumenVentas

export function crearRutasVentas(
  authenticate: RequestHandler,
  dependencies: {
    list?: ListSales
    get?: GetSale
    summary?: GetSalesSummary
    pendingOrders?: typeof listarOrdenesPendientesFacturacion
    orderPreview?: typeof obtenerVistaPreviaOrden
    confirmOrderSale?: typeof confirmarVentaDesdeOrden
    getOrderSale?: typeof obtenerVentaDeOrden
    paymentSummary?: typeof consultarResumenPago
    listSalePayments?: typeof listarPagosVenta
    registerPayment?: typeof registrarCobro
    listPayments?: typeof listarOperacionesCobro
    getPayment?: typeof consultarOperacionCobro
    paymentsSummary?: typeof consultarResumenCobros
    getCommercialConfiguration?: typeof consultarConfiguracionComercial
    saveCommercialConfiguration?: typeof guardarConfiguracionComercial
    saleDocument?: typeof generarComprobanteVenta
    paymentDocument?: typeof generarComprobanteCobro
    statementDocument?: typeof generarEstadoCuenta
    document?: typeof consultarDocumento
    filteredSummary?: typeof consultarResumenFiltradoVentas
    exportSales?: typeof exportarVentas
  } = {},
) {
  const router = Router()
  const list = dependencies.list ?? listarVentas
  const get = dependencies.get ?? consultarVenta
  const summary = dependencies.summary ?? consultarResumenVentas
  const pendingOrders = dependencies.pendingOrders ?? listarOrdenesPendientesFacturacion
  const orderPreview = dependencies.orderPreview ?? obtenerVistaPreviaOrden
  const confirmOrderSale = dependencies.confirmOrderSale ?? confirmarVentaDesdeOrden
  const getOrderSale = dependencies.getOrderSale ?? obtenerVentaDeOrden
  const paymentSummary = dependencies.paymentSummary ?? consultarResumenPago
  const listSalePayments = dependencies.listSalePayments ?? listarPagosVenta
  const registerPayment = dependencies.registerPayment ?? registrarCobro
  const listPayments = dependencies.listPayments ?? listarOperacionesCobro
  const getPayment = dependencies.getPayment ?? consultarOperacionCobro
  const paymentsSummary = dependencies.paymentsSummary ?? consultarResumenCobros
  const getCommercialConfiguration = dependencies.getCommercialConfiguration ?? consultarConfiguracionComercial
  const saveCommercialConfiguration = dependencies.saveCommercialConfiguration ?? guardarConfiguracionComercial
  const saleDocument = dependencies.saleDocument ?? generarComprobanteVenta
  const paymentDocument = dependencies.paymentDocument ?? generarComprobanteCobro
  const statementDocument = dependencies.statementDocument ?? generarEstadoCuenta
  const getDocument = dependencies.document ?? consultarDocumento
  const filteredSummary = dependencies.filteredSummary ?? consultarResumenFiltradoVentas
  const exportSales = dependencies.exportSales ?? exportarVentas
  const associateCustomer = asociarClienteAVenta
  const authorize = [authenticate, requireRoles('ADMINISTRADOR', 'RECEPCIONISTA')]

  router.get('/configuracion-comercial', authenticate, requireRoles('ADMINISTRADOR'), async (_request, response, next) => {
    try {
      response.set('Cache-Control', 'no-store').json({ data: await getCommercialConfiguration() })
    } catch (error) { next(error) }
  })

  router.put('/configuracion-comercial', authenticate, requireRoles('ADMINISTRADOR'), async (request, response, next) => {
    try {
      const parsed = z.object({
        nombre: z.string().trim().min(1).max(150), rtn: z.string().trim().max(30).nullable().optional(),
        direccion: z.string().trim().max(500).nullable().optional(), telefono: z.string().trim().max(50).nullable().optional(),
        correo: z.email().max(254).nullable().optional(), mensajePie: z.string().trim().max(500).nullable().optional(),
      }).strict().safeParse(request.body)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los datos del taller no son válidos.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.set('Cache-Control', 'no-store').json({ data: await saveCommercialConfiguration(parsed.data, employee.userId) })
    } catch (error) { next(error) }
  })

  router.post('/:ventaId/comprobante', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.ventaId)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de venta no es válido.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const document = await saleDocument(id.data, employee.userId)
      if (!document) throw new HttpError(404, 'SALE_NOT_FOUND', 'No se encontró la venta solicitada.')
      if ('error' in document) throw new HttpError(409, document.error, 'Solo se emiten comprobantes de ventas confirmadas.')
      response.status(201).set('Cache-Control', 'no-store').json({ data: document })
    } catch (error) { next(error) }
  })

  router.post('/cobros/:cobroId/comprobante', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.cobroId)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador del cobro no es válido.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const document = await paymentDocument(id.data, employee.userId)
      if (!document) throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'No se encontró el cobro solicitado.')
      if ('error' in document) throw new HttpError(409, document.error, 'Solo se emiten comprobantes de ventas confirmadas.')
      response.status(201).set('Cache-Control', 'no-store').json({ data: document })
    } catch (error) { next(error) }
  })

  router.post('/clientes/:clienteId/estado-cuenta', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.clienteId)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador del cliente no es válido.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const document = await statementDocument(id.data, employee.userId)
      if (!document) throw new HttpError(404, 'CUSTOMER_NOT_FOUND', 'No se encontró el cliente solicitado.')
      response.status(201).set('Cache-Control', 'no-store').json({ data: document })
    } catch (error) { next(error) }
  })

  router.get('/documentos/:documentId', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.documentId)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador del documento no es válido.')
      const document = await getDocument(id.data)
      if (!document) throw new HttpError(404, 'DOCUMENT_NOT_FOUND', 'No se encontró el documento solicitado.')
      response.set('Cache-Control', 'no-store').json({ data: document })
    } catch (error) { next(error) }
  })

  router.get('/documentos/:documentId/pdf', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.documentId)
      const format = request.query.formato ?? 'CARTA'
      if (!id.success || !esFormatoDocumento(format)) throw new HttpError(400, 'VALIDATION_ERROR', 'El formato del documento no es válido.')
      const document = await getDocument(id.data)
      if (!document) throw new HttpError(404, 'DOCUMENT_NOT_FOUND', 'No se encontró el documento solicitado.')
      const pdf = crearPdfDocumento(document.contenido, format)
      const disposition = request.query.descargar === 'true' ? 'attachment' : 'inline'
      response.set({ 'Cache-Control': 'no-store', 'Content-Type': 'application/pdf', 'Content-Disposition': `${disposition}; filename="${document.id}-${format.toLowerCase()}.pdf"` }).send(pdf)
    } catch (error) { next(error) }
  })

  router.get('/pagos/resumen', authenticate, requireRoles('ADMINISTRADOR'), async (_request, response, next) => {
    try {
      response.set('Cache-Control', 'no-store').json({ data: await paymentsSummary() })
    } catch (error) {
      next(error)
    }
  })

  router.get('/pagos', ...authorize, async (request, response, next) => {
    try {
      const parsed = filtrosPagosSchema.safeParse(request.query)
      if (!parsed.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'Los filtros o la paginación no son válidos.', {
          fieldErrors: parsed.error.flatten().fieldErrors,
        })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const result = await listPayments(parsed.data, employee.role === 'ADMINISTRADOR' ? undefined : employee.userId)
      response.set('Cache-Control', 'no-store').json({ data: result.data, pagination: result.pagination })
    } catch (error) {
      next(error)
    }
  })

  router.get('/pagos/:id', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador del cobro no es válido.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const payment = await getPayment(id.data)
      if (!payment) throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'No se encontró el cobro solicitado.')
      if (employee.role !== 'ADMINISTRADOR' && payment.usuarioRegistro.userId !== employee.userId)
        throw new HttpError(403, 'INSUFFICIENT_PERMISSIONS', 'Solo puedes consultar cobros registrados por tu cuenta.')
      response.set('Cache-Control', 'no-store').json({ data: payment })
    } catch (error) {
      next(error)
    }
  })

  router.get('/:ventaId/resumen-pago', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.ventaId)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de venta no es válido.')
      response.set('Cache-Control', 'no-store').json({ data: await paymentSummary(id.data) })
    } catch (error) {
      next(error)
    }
  })

  router.get('/:ventaId/pagos', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.ventaId)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de venta no es válido.')
      response.set('Cache-Control', 'no-store').json({ data: await listSalePayments(id.data) })
    } catch (error) {
      next(error)
    }
  })

  router.post('/:ventaId/pagos', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.ventaId)
      const parsed = registrarCobroSchema.safeParse(request.body)
      if (!id.success || !parsed.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'La venta o los datos del cobro no son válidos.', {
          fieldErrors: parsed.success ? undefined : parsed.error.flatten().fieldErrors,
        })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const operation = await registerPayment(id.data, employee.userId, parsed.data)
      response.status(201).set('Cache-Control', 'no-store').json({ data: operation })
    } catch (error) {
      next(error)
    }
  })

  router.patch('/:ventaId/cliente', authenticate, requireRoles('ADMINISTRADOR'), async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.ventaId)
      const parsed = z.object({ clienteId: z.uuid(), motivo: z.string().trim().min(8).max(500) }).strict().safeParse(request.body)
      if (!id.success || !parsed.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'La venta, el cliente o el motivo de asociación no son válidos.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.set('Cache-Control', 'no-store').json({ data: await associateCustomer(id.data, parsed.data.clienteId, employee.userId, parsed.data.motivo) })
    } catch (error) { next(error) }
  })

  router.get('/ordenes-pendientes', ...authorize, async (request, response, next) => {
    try {
      const parsed = filtrosOrdenesPendientesSchema.safeParse(request.query)
      if (!parsed.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'Los filtros o la paginación no son válidos.', {
          fieldErrors: parsed.error.flatten().fieldErrors,
        })
      const result = await pendingOrders(parsed.data)
      response
        .set('Cache-Control', 'no-store')
        .json({ data: result.data, pagination: result.pagination })
    } catch (error) {
      next(error)
    }
  })

  router.get('/ordenes/:ordenId/vista-previa', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.ordenId)
      if (!id.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de la orden no es válido.')
      const employee = request.employeeIdentity
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response
        .set('Cache-Control', 'no-store')
        .json({ data: await orderPreview(id.data, employee.role === 'ADMINISTRADOR') })
    } catch (error) {
      next(error)
    }
  })

  router.post('/ordenes/:ordenId/confirmar', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.ordenId)
      const parsed = confirmarVentaOrdenSchema.safeParse(request.body)
      if (!id.success || !parsed.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'La orden o los datos de confirmación no son válidos.')
      const employee = request.employeeIdentity
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const sale = await confirmOrderSale(
        id.data,
        employee.userId,
        employee.role === 'ADMINISTRADOR',
        parsed.data.idempotencyKey,
        parsed.data.huellaVistaPrevia,
      )
      response.set('Cache-Control', 'no-store').json({ data: sale })
    } catch (error) {
      next(error)
    }
  })

  router.get('/ordenes/:ordenId/venta', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.ordenId)
      if (!id.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de la orden no es válido.')
      const employee = request.employeeIdentity
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const sale = await getOrderSale(id.data, employee.role === 'ADMINISTRADOR')
      if (!sale) throw new HttpError(404, 'SALE_NOT_FOUND', 'La orden todavía no tiene una venta asociada.')
      response.set('Cache-Control', 'no-store').json({ data: sale })
    } catch (error) {
      next(error)
    }
  })

  router.get('/directas/catalogo', ...authorize, async (request, response, next) => {
    try {
      const parsed = buscarCatalogoVentasSchema.safeParse(request.query)
      if (!parsed.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'Los filtros de productos no son válidos.', {
          fieldErrors: parsed.error.flatten().fieldErrors,
        })
      response
        .set('Cache-Control', 'no-store')
        .json({ data: await buscarCatalogoVentas(parsed.data) })
    } catch (error) {
      next(error)
    }
  })

  router.get('/directas/categorias', ...authorize, async (_request, response, next) => {
    try {
      response.set('Cache-Control', 'no-store').json({ data: await listarCategoriasVentas() })
    } catch (error) {
      next(error)
    }
  })

  router.get('/directas/clientes', ...authorize, async (request, response, next) => {
    try {
      const query = z.string().trim().min(2).max(100).safeParse(request.query.q)
      if (!query.success)
        throw new HttpError(
          400,
          'VALIDATION_ERROR',
          'Escribe al menos dos caracteres para buscar un cliente.',
        )
      response.set('Cache-Control', 'no-store').json({ data: await buscarClientes(query.data) })
    } catch (error) {
      next(error)
    }
  })

  router.post('/directas', ...authorize, async (request, response, next) => {
    try {
      const parsed = crearVentaDirectaSchema.safeParse(request.body)
      const key = z.uuid().safeParse(request.header('Idempotency-Key'))
      if (!parsed.success || !key.success)
        throw new HttpError(
          400,
          'VALIDATION_ERROR',
          'Revisa los datos y envía una clave de idempotencia UUID.',
          { fieldErrors: parsed.success ? undefined : parsed.error.flatten().fieldErrors },
        )
      const employee = request.employeeIdentity
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const sale = await crearBorradorVentaDirecta(
        parsed.data,
        employee.userId,
        key.data,
        employee.role === 'ADMINISTRADOR',
      )
      response.status(201).set('Cache-Control', 'no-store').json({ data: sale })
    } catch (error) {
      next(error)
    }
  })

  router.patch('/:id', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      const parsed = actualizarVentaDirectaSchema.safeParse(request.body)
      if (!id.success || !parsed.success)
        throw new HttpError(
          400,
          'VALIDATION_ERROR',
          'El identificador o los datos del borrador no son válidos.',
          { fieldErrors: parsed.success ? undefined : parsed.error.flatten().fieldErrors },
        )
      const employee = request.employeeIdentity
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const sale = await actualizarBorradorVentaDirecta(
        id.data,
        parsed.data,
        employee.userId,
        employee.role === 'ADMINISTRADOR',
        employee.role === 'ADMINISTRADOR',
      )
      response.set('Cache-Control', 'no-store').json({ data: sale })
    } catch (error) {
      next(error)
    }
  })

  router.post('/:id/confirmar', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      const parsed = confirmarVentaDirectaSchema.safeParse(request.body)
      if (!id.success || !parsed.success)
        throw new HttpError(
          400,
          'VALIDATION_ERROR',
          'El identificador o los datos de confirmación no son válidos.',
        )
      const employee = request.employeeIdentity
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const sale = await confirmarBorradorVentaDirecta(
        id.data,
        employee.userId,
        employee.role === 'ADMINISTRADOR',
        parsed.data.claveIdempotencia,
        parsed.data.fechaActualizacionEsperada,
        employee.role === 'ADMINISTRADOR',
      )
      response.set('Cache-Control', 'no-store').json({ data: sale })
    } catch (error) {
      next(error)
    }
  })

  router.post('/:id/descartar', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      const parsed = descartarVentaDirectaSchema.safeParse(request.body)
      if (!id.success || !parsed.success)
        throw new HttpError(
          400,
          'VALIDATION_ERROR',
          'El identificador o la fecha del borrador no son válidos.',
        )
      const employee = request.employeeIdentity
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response
        .set('Cache-Control', 'no-store')
        .json({
          data: await descartarBorradorVentaDirecta(
            id.data,
            employee.userId,
            employee.role === 'ADMINISTRADOR',
            parsed.data.fechaActualizacionEsperada,
          ),
        })
    } catch (error) {
      next(error)
    }
  })

  router.get('/:id/movimientos-inventario', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de venta no es válido.')
      const sale = await consultarVentaDirecta(id.data, false)
      if (!sale) throw new HttpError(404, 'SALE_NOT_FOUND', 'No se encontró la venta solicitada.')
      response
        .set('Cache-Control', 'no-store')
        .json({ data: await listarMovimientosVenta(id.data) })
    } catch (error) {
      next(error)
    }
  })

  router.get('/resumen', ...authorize, async (request, response, next) => {
    try {
      const employee = request.employeeIdentity
      response.set('Cache-Control', 'no-store').json({ data: await summary(employee?.role === 'ADMINISTRADOR') })
    } catch (error) {
      next(error)
    }
  })

  router.get('/historial/resumen', ...authorize, async (request, response, next) => {
    try {
      const parsed = filtrosVentasSchema.safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los filtros del resumen no son válidos.')
      response.set('Cache-Control', 'no-store').json({ data: await filteredSummary(parsed.data) })
    } catch (error) { next(error) }
  })

  router.get('/exportar', authenticate, requireRoles('ADMINISTRADOR'), async (request, response, next) => {
    try {
      const parsed = filtrosVentasSchema.safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los filtros de exportación no son válidos.')
      const result = await exportSales(parsed.data)
      if (result.excedido) throw new HttpError(413, 'EXPORT_LIMIT_EXCEEDED', 'Reduce los filtros: la exportación tiene un límite seguro de 5,000 ventas.')
      const employee = request.employeeIdentity
      const rows: unknown[][] = [
        ['Claros Auto', 'Historial de ventas'],
        ['Generado', new Date().toISOString()],
        ['Usuario', employee?.displayName ?? employee?.email ?? 'Administrador'],
        ['Zona horaria', 'America/Tegucigalpa'],
        ['Filtros', JSON.stringify({ ...parsed.data, page: undefined, pageSize: undefined })],
        [],
        ['Venta', 'Fecha de registro', 'Fecha de confirmación', 'Tipo', 'Estado', 'Cliente', 'Teléfono', 'Orden', 'Placa', 'Responsable', 'Condición', 'Estado de pago', 'Total HNL', 'Pagado HNL', 'Saldo HNL', 'Métodos de pago'],
        ...result.data.map((row) => [row.numeroVenta, row.fecha, row.confirmada, row.tipo, row.estado, row.cliente, row.telefono, row.orden, row.placa, row.responsable, row.condicionPago, row.estadoPago, row.total, row.pagado, row.saldo, row.metodosPago]),
      ]
      response.set({ 'Cache-Control': 'no-store', 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="claros-auto-historial-ventas.xlsx"' }).send(crearXlsx('Ventas', rows))
    } catch (error) { next(error) }
  })

  router.get('/:id', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de venta no es válido.')
      const employee = request.employeeIdentity as EmployeeIdentity | undefined
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const sale = await get(id.data, employee.role === 'ADMINISTRADOR')
      if (!sale) throw new HttpError(404, 'SALE_NOT_FOUND', 'No se encontró la venta solicitada.')
      response.set('Cache-Control', 'no-store').json({ data: sale })
    } catch (error) {
      next(error)
    }
  })

  router.get('/', ...authorize, async (request, response, next) => {
    try {
      const parsed = filtrosVentasSchema.safeParse(request.query)
      if (!parsed.success)
        throw new HttpError(
          400,
          'VALIDATION_ERROR',
          'Los filtros o la paginación no son válidos.',
          {
            fieldErrors: parsed.error.flatten().fieldErrors,
          },
        )
      const result = await list(parsed.data as FiltrosVentas)
      response
        .set('Cache-Control', 'no-store')
        .json({ data: result.data, pagination: result.pagination })
    } catch (error) {
      next(error)
    }
  })

  return router
}
