import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { requireRoles } from '../auth/auth.middleware.js'
import type { EmployeeIdentity } from '../auth/auth.types.js'
import { HttpError } from '../../utils/httpError.js'
import { consultarResumenVentas, consultarVenta, listarVentas } from './ventas.repository.js'
import type { FiltrosVentas } from './ventas.validation.js'
import { filtrosVentasSchema } from './ventas.validation.js'

type ListSales = typeof listarVentas
type GetSale = typeof consultarVenta
type GetSalesSummary = typeof consultarResumenVentas

export function crearRutasVentas(
  authenticate: RequestHandler,
  dependencies: {
    list?: ListSales
    get?: GetSale
    summary?: GetSalesSummary
  } = {},
) {
  const router = Router()
  const list = dependencies.list ?? listarVentas
  const get = dependencies.get ?? consultarVenta
  const summary = dependencies.summary ?? consultarResumenVentas
  const authorize = [authenticate, requireRoles('ADMINISTRADOR', 'RECEPCIONISTA')]

  router.get('/resumen', ...authorize, async (_request, response, next) => {
    try {
      response.set('Cache-Control', 'no-store').json({ data: await summary() })
    } catch (error) {
      next(error)
    }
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
