import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { requireRoles } from '../auth/auth.middleware.js'
import type { EmployeeIdentity } from '../auth/auth.types.js'
import { HttpError } from '../../utils/httpError.js'
import { cajaRepository } from './caja.repository.js'
import { abrirCajaSchema, registrarArqueoCajaSchema, registrarEgresoCajaSchema } from './caja.validation.js'

type CajaService = Partial<typeof cajaRepository>

const pageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().refine((value) => [10, 25, 50, 100].includes(value)).default(25),
})

export function crearRutasCaja(authenticate: RequestHandler, dependencies: CajaService = {}) {
  const router = Router()
  const authorize = [authenticate, requireRoles('ADMINISTRADOR', 'RECEPCIONISTA')]
  const state = dependencies.consultarEstadoCaja ?? cajaRepository.consultarEstadoCaja
  const summary = dependencies.consultarResumenCaja ?? cajaRepository.consultarResumenCaja
  const active = dependencies.consultarSesionActiva ?? cajaRepository.consultarSesionActiva
  const sessions = dependencies.listarSesionesCaja ?? cajaRepository.listarSesionesCaja
  const getSession = dependencies.consultarSesionCaja ?? cajaRepository.consultarSesionCaja
  const openSession = dependencies.abrirSesionCaja ?? cajaRepository.abrirSesionCaja
  const denominations = dependencies.listarDenominaciones ?? cajaRepository.listarDenominaciones
  const registerExpense = dependencies.registrarEgresoCaja ?? cajaRepository.registrarEgresoCaja
  const previewCount = dependencies.consultarPreviaArqueo ?? cajaRepository.consultarPreviaArqueo
  const registerCount = dependencies.registrarArqueoCaja ?? cajaRepository.registrarArqueoCaja
  const listCounts = dependencies.listarArqueosCaja ?? cajaRepository.listarArqueosCaja
  const getCount = dependencies.consultarArqueoCaja ?? cajaRepository.consultarArqueoCaja
  const listSessionCounts = dependencies.listarArqueosSesion ?? cajaRepository.listarArqueosSesion

  router.get('/denominaciones', ...authorize, (_request, response) => {
    response.set('Cache-Control', 'no-store').json({ data: denominations() })
  })

  router.post('/apertura', ...authorize, async (request, response, next) => {
    try {
      const parsed = abrirCajaSchema.safeParse(request.body)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los datos de apertura no son válidos.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const result = await openSession(employee, parsed.data)
      response.set('Cache-Control', 'no-store').status(result.duplicate ? 200 : 201).json({ data: result.sesion, duplicate: result.duplicate })
    } catch (error) { next(error) }
  })

  router.post('/egresos', authenticate, requireRoles('ADMINISTRADOR'), async (request, response, next) => {
    try {
      const parsed = registrarEgresoCajaSchema.safeParse(request.body)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los datos del egreso no son válidos.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity as EmployeeIdentity | undefined
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const result = await registerExpense(employee, parsed.data)
      response.set('Cache-Control', 'no-store').status(result.duplicate ? 200 : 201).json({ data: result.movimiento, duplicate: result.duplicate })
    } catch (error) { next(error) }
  })

  router.get('/arqueos/previa', ...authorize, async (request, response, next) => {
    try {
      const parsed = z.object({ sesionCajaId: z.uuid() }).strict().safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Indica una sesión de caja válida.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.set('Cache-Control', 'no-store').json({ data: await previewCount(parsed.data.sesionCajaId, employee) })
    } catch (error) { next(error) }
  })

  router.post('/arqueos', ...authorize, async (request, response, next) => {
    try {
      const parsed = registrarArqueoCajaSchema.safeParse(request.body)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los datos del arqueo no son válidos.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const result = await registerCount(employee, parsed.data)
      response.set('Cache-Control', 'no-store').status(result.duplicate ? 200 : 201).json({ data: result.arqueo, duplicate: result.duplicate })
    } catch (error) { next(error) }
  })

  router.get('/arqueos', ...authorize, async (request, response, next) => {
    try {
      const parsed = pageSchema.safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'La paginación no es válida.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      response.set('Cache-Control', 'no-store').json(await listCounts(employee, parsed.data.page, parsed.data.pageSize))
    } catch (error) { next(error) }
  })

  router.get('/arqueos/:id', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de arqueo no es válido.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const item = await getCount(id.data, employee)
      if (!item) throw new HttpError(404, 'CASH_COUNT_NOT_FOUND', 'No se encontró el arqueo solicitado.')
      response.set('Cache-Control', 'no-store').json({ data: item })
    } catch (error) { next(error) }
  })

  router.get('/sesiones/:id/arqueos', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de sesión no es válido.')
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const items = await listSessionCounts(id.data, employee)
      if (!items) throw new HttpError(404, 'CASH_SESSION_NOT_FOUND', 'No se encontró la sesión solicitada.')
      response.set('Cache-Control', 'no-store').json({ data: items })
    } catch (error) { next(error) }
  })

  router.get('/', ...authorize, async (_request, response, next) => {
    try { response.set('Cache-Control', 'no-store').json({ data: await state() }) } catch (error) { next(error) }
  })

  router.get('/estado', ...authorize, async (_request, response, next) => {
    try { response.set('Cache-Control', 'no-store').json({ data: await state() }) } catch (error) { next(error) }
  })

  router.get('/resumen', ...authorize, async (_request, response, next) => {
    try { response.set('Cache-Control', 'no-store').json({ data: await summary() }) } catch (error) { next(error) }
  })

  router.get('/sesion-activa', ...authorize, async (_request, response, next) => {
    try { response.set('Cache-Control', 'no-store').json({ data: await active() }) } catch (error) { next(error) }
  })

  router.get('/sesiones', ...authorize, async (request, response, next) => {
    try {
      const parsed = pageSchema.safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'La paginación no es válida.', { fieldErrors: parsed.error.flatten().fieldErrors })
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const result = await sessions(employee, parsed.data.page, parsed.data.pageSize)
      response.set('Cache-Control', 'no-store').json(result)
    } catch (error) { next(error) }
  })

  router.get('/sesiones/:id', ...authorize, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de sesión no es válido.')
      const employee = request.employeeIdentity as EmployeeIdentity | undefined
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const session = await getSession(id.data, employee)
      if (!session) throw new HttpError(404, 'CASH_SESSION_NOT_FOUND', 'No se encontró la sesión de caja solicitada.')
      response.set('Cache-Control', 'no-store').json({ data: session })
    } catch (error) { next(error) }
  })

  return router
}
