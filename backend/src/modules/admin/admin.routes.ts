import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireRoles } from '../auth/auth.middleware.js'
import type { EmployeeIdentity } from '../auth/auth.types.js'
import { HttpError } from '../../utils/httpError.js'
import { confirmationToken } from '../citas/cita.confirmacion.js'

const roles: EmployeeIdentity['role'][] = ['ADMINISTRADOR', 'RECEPCIONISTA']
const statusSchema = z.object({
  status: z.enum(['CONFIRMADA', 'CANCELADA']),
  clienteAcepto: z.boolean().optional(),
}).strict()

export function assertAppointmentTransition(current: string, next: 'CONFIRMADA' | 'CANCELADA', clienteAcepto = false) {
  if (current === 'PENDIENTE') return next
  if (current === 'PENDIENTE_CLIENTE' && next === 'CONFIRMADA' && !clienteAcepto) {
    throw new HttpError(409, 'CLIENT_ACCEPTANCE_REQUIRED', 'Confirma primero que el cliente aceptó el nuevo horario.')
  }
  if (current === 'PENDIENTE_CLIENTE' && (next === 'CANCELADA' || clienteAcepto)) return next
  if (current === 'CONFIRMADA' && next === 'CANCELADA') return next
  throw new HttpError(409, 'APPOINTMENT_STATUS_CONFLICT', 'Esta cita ya no permite ese cambio de estado.')
}

async function listAppointments() {
  return prisma.appointment.findMany({
    orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      status: true,
      requestedAt: true,
      createdAt: true,
      updatedAt: true,
      notes: true,
      lookupTokenHash: true,
      customer: { select: { name: true, phone: true, email: true } },
      vehicle: { select: { make: true, model: true, year: true } },
      service: { select: { id: true, name: true } },
    },
  })
}

async function updateAppointmentStatus(id: string, status: 'CONFIRMADA' | 'CANCELADA', clienteAcepto = false) {
  const result = await prisma.appointment.updateMany({
    where: { id, status: status === 'CANCELADA'
      ? { in: ['PENDIENTE', 'PENDIENTE_CLIENTE', 'CONFIRMADA'] }
      : { in: clienteAcepto ? ['PENDIENTE', 'PENDIENTE_CLIENTE'] : ['PENDIENTE'] } },
    data: { status },
  })
  if (result.count === 0) {
    const existing = await prisma.appointment.findUnique({
      where: { id },
      select: { status: true },
    })
    if (!existing) throw new HttpError(404, 'APPOINTMENT_NOT_FOUND', 'No se encontró la cita.')
    assertAppointmentTransition(existing.status, status, clienteAcepto)
  }
  return prisma.appointment.findUniqueOrThrow({
    where: { id },
    select: { id: true, status: true, requestedAt: true, createdAt: true, updatedAt: true },
  })
}

export function createAdminRouter(
  authenticate: RequestHandler,
  dependencies: {
    list?: typeof listAppointments
    update?: typeof updateAppointmentStatus
  } = {},
) {
  const router = Router()
  const list = dependencies.list ?? listAppointments
  const update = dependencies.update ?? updateAppointmentStatus
  router.get('/citas', authenticate, requireRoles(...roles), async (_request, response, next) => {
    try {
      const queryStartedAt = performance.now()
      const appointments = await list()
      if (process.env.NODE_ENV === 'development') {
        console.info(
          `[perf] GET /admin/citas query=${Math.round(performance.now() - queryStartedAt)}ms rows=${appointments.length}`,
        )
      }
      response.set('Cache-Control', 'no-store').json({ data: appointments.map(({ lookupTokenHash, ...appointment }) => ({
        ...appointment,
        confirmationToken: appointment.status === 'PENDIENTE_CLIENTE'
          ? confirmationToken({ ...appointment, lookupTokenHash }) : null,
      })) })
    } catch (error) {
      next(error)
    }
  })
  router.patch(
    '/citas/:id/estado',
    authenticate,
    requireRoles(...roles),
    async (request, response, next) => {
      try {
        const parsedId = z.uuid().safeParse(request.params.id)
        const parsedBody = statusSchema.safeParse(request.body)
        if (!parsedId.success || !parsedBody.success) {
          throw new HttpError(400, 'VALIDATION_ERROR', 'La cita o el estado no son válidos.')
        }
        const appointment = await update(parsedId.data, parsedBody.data.status, parsedBody.data.clienteAcepto)
        response.set('Cache-Control', 'no-store').json({ data: appointment })
      } catch (error) {
        next(error)
      }
    },
  )
  return router
}
