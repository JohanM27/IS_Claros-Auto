import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { requireRoles } from '../auth/auth.middleware.js'
import { HttpError } from '../../utils/httpError.js'
import {
  actualizarVencimiento, autorizarCredito, consultarAlertas, consultarAntiguedad,
  consultarCarteraCliente, consultarResumenCartera, listarCuentasPorCobrar,
} from './cuentas.repository.js'
import { fechaCreditoSchema, filtrosCarteraSchema, rangoCobrosSchema } from './cuentas.validation.js'

export function crearRutasCuentasPorCobrar(authenticate: RequestHandler) {
  const router = Router()
  const allowed = [authenticate, requireRoles('ADMINISTRADOR', 'RECEPCIONISTA')]

  router.get('/', ...allowed, async (request, response, next) => {
    try {
      const parsed = filtrosCarteraSchema.safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los filtros de cartera no son válidos.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const result = await listarCuentasPorCobrar(parsed.data, employee.role === 'ADMINISTRADOR' ? undefined : employee.userId)
      response.set('Cache-Control', 'no-store').json({ data: result })
    } catch (error) { next(error) }
  })

  router.get('/resumen', authenticate, requireRoles('ADMINISTRADOR'), async (request, response, next) => {
    try {
      const parsed = rangoCobrosSchema.safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El rango de cobros no es válido.')
      response.set('Cache-Control', 'no-store').json({ data: await consultarResumenCartera(undefined, parsed.data) })
    }
    catch (error) { next(error) }
  })

  router.get('/antiguedad', ...allowed, async (request, response, next) => {
    try {
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.set('Cache-Control', 'no-store').json({ data: await consultarAntiguedad(employee.role === 'ADMINISTRADOR' ? undefined : employee.userId) })
    } catch (error) { next(error) }
  })

  router.get('/alertas', ...allowed, async (request, response, next) => {
    try {
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.set('Cache-Control', 'no-store').json({ data: await consultarAlertas(employee.role === 'ADMINISTRADOR' ? undefined : employee.userId) })
    } catch (error) { next(error) }
  })

  router.get('/clientes/:clienteId', ...allowed, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.clienteId)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador del cliente no es válido.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.set('Cache-Control', 'no-store').json({ data: await consultarCarteraCliente(id.data, employee.role === 'ADMINISTRADOR' ? undefined : employee.userId) })
    } catch (error) { next(error) }
  })

  router.post('/ventas/:ventaId/autorizar-credito', authenticate, requireRoles('ADMINISTRADOR'), async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.ventaId)
      const parsed = fechaCreditoSchema.safeParse(request.body)
      if (!id.success || !parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'La venta, vencimiento o motivo no son válidos.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.status(201).set('Cache-Control', 'no-store').json({ data: await autorizarCredito(id.data, parsed.data.fechaVencimiento, employee.userId, parsed.data.motivo) })
    } catch (error) { next(error) }
  })

  router.patch('/ventas/:ventaId/vencimiento', authenticate, requireRoles('ADMINISTRADOR'), async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.ventaId)
      const parsed = fechaCreditoSchema.safeParse(request.body)
      if (!id.success || !parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'La venta, vencimiento o motivo no son válidos.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.set('Cache-Control', 'no-store').json({ data: await actualizarVencimiento(id.data, parsed.data.fechaVencimiento, employee.userId, parsed.data.motivo) })
    } catch (error) { next(error) }
  })
  return router
}
