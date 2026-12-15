import { createHash } from 'node:crypto'
import { lockAgenda, readAgenda } from '../configuracion/configuracion.repository.js'
import { conflicto } from '../configuracion/agenda.js'
import { HttpError } from '../../utils/httpError.js'
import { prisma } from '../../config/database.js'
import type { CrearCitaInput } from './cita.schema.js'

export async function crearRegistroCita(input: CrearCitaInput, lookupTokenHash: string, publicBooking = true) {
  const [service, existingCustomer] = await Promise.all([
    prisma.service.findFirst({
      where: { id: input.serviceId, isActive: true },
      select: { id: true, name: true },
    }),
    prisma.customer.findFirst({
      where: { name: input.name, phone: input.phone },
      select: { id: true, email: true },
    }),
  ])

  if (!service) return null

  return prisma.$transaction(
    async (transaction) => {
      await lockAgenda(transaction)
      const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex')
      if(input.reservationKey) {
        const prior=await transaction.appointment.findUnique({where:{reservationKey:input.reservationKey},include:{service:{select:{id:true,name:true}}}})
        if(prior){if(prior.reservationHash!==hash) throw new HttpError(409,'IDEMPOTENCY_CONFLICT','La solicitud cambió; inicia una reserva nueva.');return prior}
      }
      const config=await readAgenda(transaction)
      const durationMinutes=config.datos.duracionesServicio[input.serviceId]??config.datos.duracionPredeterminadaCita
      const reservations=await transaction.appointment.findMany({where:{status:{in:['PENDIENTE','PENDIENTE_CLIENTE','CONFIRMADA']},requestedAt:{gte:new Date(input.requestedAt.getTime()-86400000),lt:new Date(input.requestedAt.getTime()+86400000)}},select:{requestedAt:true,durationMinutes:true}})
      const reason=conflicto(config.datos,input.requestedAt,durationMinutes,reservations,new Date(),publicBooking)
      if(reason) throw new HttpError(409,'SLOT_UNAVAILABLE',reason)

      const customer = existingCustomer
        ? !publicBooking && input.email && input.email !== existingCustomer.email
          ? await transaction.customer.update({
              where: { id: existingCustomer.id },
              data: { email: input.email },
              select: { id: true },
            })
          : existingCustomer
        : await transaction.customer.create({
            data: {
              name: input.name,
              phone: input.phone,
              email: input.email || null,
            },
            select: { id: true },
          })
      const existingVehicle = await transaction.vehicle.findFirst({
        where: {
          customerId: customer.id,
          make: input.vehicleMake,
          model: input.vehicleModel,
          year: input.vehicleYear,
          plate: null,
        },
        select: { id: true },
      })
      const vehicle =
        existingVehicle ??
        (await transaction.vehicle.create({
          data: {
            customerId: customer.id,
            make: input.vehicleMake,
            model: input.vehicleModel,
            year: input.vehicleYear,
          },
          select: { id: true },
        }))
      const appointment = await transaction.appointment.create({
        data: {
          customerId: customer.id,
          vehicleId: vehicle.id,
          serviceId: service.id,
          requestedAt: input.requestedAt,
          notes: input.notes || null,
          status: config.datos.confirmacionAutomaticaCitas ? 'CONFIRMADA' : 'PENDIENTE',
          durationMinutes,reservationKey:input.reservationKey,reservationHash:hash,
          lookupTokenHash,
        },
        select: { id: true, status: true, requestedAt: true, createdAt: true },
      })

      return { ...appointment, service }
    },
    {
      maxWait: 15_000,
      timeout: 30_000,
    },
  )
}

export async function buscarCitaPorId(id: string) {
  return prisma.appointment.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      requestedAt: true,
      createdAt: true,
      service: { select: { name: true } },
    },
  })
}

export async function obtenerHashTokenCita(id: string) {
  const appointment = await prisma.appointment.findUnique({
    where: { id },
    select: { lookupTokenHash: true },
  })
  return appointment?.lookupTokenHash ?? null
}
