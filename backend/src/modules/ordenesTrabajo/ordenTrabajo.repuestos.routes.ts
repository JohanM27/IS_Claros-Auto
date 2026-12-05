import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { requireRoles } from '../auth/auth.middleware.js'
import type { EmployeeIdentity } from '../auth/auth.types.js'
import { HttpError } from '../../utils/httpError.js'
import {
  agregarRepuestoOrden,
  editarRepuestoOrden,
  hashWorkOrderPartRequest,
  listarRepuestosOrden,
  retirarRepuestoOrden,
} from './ordenTrabajo.repuestos.repository.js'
import {
  confirmarRepuestoOrden,
  confirmarRepuestosPendientes,
  devolverRepuestoOrden,
  listarMovimientosInventarioOrden,
} from './ordenTrabajo.inventario.repository.js'

const allowedRoles: EmployeeIdentity['role'][] = ['ADMINISTRADOR', 'RECEPCIONISTA']
const quantity = z
  .string()
  .regex(/^\d{1,9}(?:\.\d{1,3})?$/)
  .refine((value) => Number(value) > 0)
const note = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
  z.string().trim().max(1000).nullable().optional(),
)
const addSchema = z
  .object({
    repuestoId: z.uuid(),
    cantidad: quantity,
    observaciones: note,
    idempotencyKey: z.uuid(),
  })
  .strict()
const editSchema = z
  .object({
    cantidad: quantity,
    observaciones: note,
    fechaActualizacionEsperada: z.iso.datetime({ offset: true }),
  })
  .strict()
const removeSchema = z
  .object({ fechaActualizacionEsperada: z.iso.datetime({ offset: true }) })
  .strict()
const confirmSchema = z.object({ idempotencyKey: z.uuid() }).strict()
const returnSchema = z
  .object({
    idempotencyKey: z.uuid(),
    cantidad: quantity,
    motivo: z.string().trim().min(1).max(500),
    observaciones: note,
  })
  .strict()

function parseId(value: unknown) {
  const id = z.uuid().safeParse(value)
  if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador no es válido.')
  return id.data
}

export function crearRutasRepuestosOrdenTrabajo(
  authenticate: RequestHandler,
  dependencies: Partial<{
    list: typeof listarRepuestosOrden
    add: typeof agregarRepuestoOrden
    edit: typeof editarRepuestoOrden
    remove: typeof retirarRepuestoOrden
    confirm: typeof confirmarRepuestoOrden
    confirmPending: typeof confirmarRepuestosPendientes
    returnPart: typeof devolverRepuestoOrden
    movements: typeof listarMovimientosInventarioOrden
  }> = {},
) {
  const router = Router()
  const authorize = [authenticate, requireRoles(...allowedRoles)]
  const list = dependencies.list ?? listarRepuestosOrden
  const add = dependencies.add ?? agregarRepuestoOrden
  const edit = dependencies.edit ?? editarRepuestoOrden
  const remove = dependencies.remove ?? retirarRepuestoOrden
  const confirm = dependencies.confirm ?? confirmarRepuestoOrden
  const confirmPending = dependencies.confirmPending ?? confirmarRepuestosPendientes
  const returnPart = dependencies.returnPart ?? devolverRepuestoOrden
  const movements = dependencies.movements ?? listarMovimientosInventarioOrden

  router.post('/:id/repuestos/confirmar-pendientes', ...authorize, async (request, response, next) => {
    try {
      const orderId = parseId(request.params.id)
      const body = confirmSchema.safeParse(request.body)
      if (!body.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'Actualiza la orden e inténtalo de nuevo.', {
          fieldErrors: body.error.flatten().fieldErrors,
        })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const data = await confirmPending(orderId, employee.userId, body.data.idempotencyKey)
      response.set('Cache-Control', 'no-store').json({ data })
    } catch (error) {
      next(error)
    }
  })

  router.post('/:id/repuestos/:lineId/confirmar', ...authorize, async (request, response, next) => {
    try {
      const orderId = parseId(request.params.id)
      const lineId = parseId(request.params.lineId)
      const body = confirmSchema.safeParse(request.body)
      if (!body.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'Actualiza la orden e inténtalo de nuevo.', {
          fieldErrors: body.error.flatten().fieldErrors,
        })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const data = await confirm(orderId, lineId, employee.userId, body.data.idempotencyKey)
      response.set('Cache-Control', 'no-store').json({ data })
    } catch (error) {
      next(error)
    }
  })

  router.post('/:id/repuestos/:lineId/devolver', ...authorize, async (request, response, next) => {
    try {
      const orderId = parseId(request.params.id)
      const lineId = parseId(request.params.lineId)
      const body = returnSchema.safeParse(request.body)
      if (!body.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'Revisa la cantidad y el motivo de devolución.', {
          fieldErrors: body.error.flatten().fieldErrors,
        })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const data = await returnPart(orderId, lineId, employee.userId, {
        ...body.data,
        observaciones: body.data.observaciones ?? null,
      })
      response.set('Cache-Control', 'no-store').json({ data })
    } catch (error) {
      next(error)
    }
  })

  router.get('/:id/movimientos-inventario', ...authorize, async (request, response, next) => {
    try {
      const orderId = parseId(request.params.id)
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response
        .set('Cache-Control', 'no-store')
        .json({ data: await movements(orderId, employee.role === 'ADMINISTRADOR') })
    } catch (error) {
      next(error)
    }
  })

  router.get('/:id/repuestos', ...authorize, async (request, response, next) => {
    try {
      const employee = request.employeeIdentity
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response
        .set('Cache-Control', 'no-store')
        .json({ data: await list(parseId(request.params.id), employee.role === 'ADMINISTRADOR') })
    } catch (error) {
      next(error)
    }
  })

  router.post('/:id/repuestos', ...authorize, async (request, response, next) => {
    try {
      const orderId = parseId(request.params.id)
      const body = addSchema.safeParse(request.body)
      if (!body.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'Revisa los datos del repuesto.', {
          fieldErrors: body.error.flatten().fieldErrors,
        })
      const employee = request.employeeIdentity
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const normalized = { ...body.data, observaciones: body.data.observaciones ?? null }
      const result = await add(orderId, employee.userId, {
        ...normalized,
        requestHash: hashWorkOrderPartRequest(normalized),
      })
      const safeResult = { ...result, repuesto: { ...result.repuesto } }
      const { costoUnitarioReferencia, ...publicRepuesto } = safeResult.repuesto
      const data =
        employee.role === 'ADMINISTRADOR'
          ? { ...safeResult, repuesto: { ...publicRepuesto, costoUnitarioReferencia } }
          : { ...safeResult, repuesto: publicRepuesto }
      response
        .status(result.duplicate ? 200 : 201)
        .set('Cache-Control', 'no-store')
        .json({ data })
    } catch (error) {
      next(error)
    }
  })

  router.patch('/:id/repuestos/:lineId', ...authorize, async (request, response, next) => {
    try {
      const orderId = parseId(request.params.id)
      const lineId = parseId(request.params.lineId)
      const body = editSchema.safeParse(request.body)
      if (!body.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'Revisa la cantidad y las observaciones.', {
          fieldErrors: body.error.flatten().fieldErrors,
        })
      const employee = request.employeeIdentity
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const { fechaActualizacionEsperada, ...values } = body.data
      const data = await edit(
        orderId,
        lineId,
        employee.userId,
        new Date(fechaActualizacionEsperada),
        { cantidad: values.cantidad, observaciones: values.observaciones ?? null },
      )
      response.set('Cache-Control', 'no-store').json({ data })
    } catch (error) {
      next(error)
    }
  })

  router.patch('/:id/repuestos/:lineId/retirar', ...authorize, async (request, response, next) => {
    try {
      const orderId = parseId(request.params.id)
      const lineId = parseId(request.params.lineId)
      const body = removeSchema.safeParse(request.body)
      if (!body.success)
        throw new HttpError(
          400,
          'VALIDATION_ERROR',
          'Actualiza los datos del repuesto antes de retirarlo.',
          { fieldErrors: body.error.flatten().fieldErrors },
        )
      const employee = request.employeeIdentity
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const data = await remove(
        orderId,
        lineId,
        employee.userId,
        new Date(body.data.fechaActualizacionEsperada),
      )
      response.set('Cache-Control', 'no-store').json({ data })
    } catch (error) {
      next(error)
    }
  })

  return router
}
