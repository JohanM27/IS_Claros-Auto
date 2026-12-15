import { prisma } from '../../config/database.js'
import type { Prisma } from '../../generated/prisma/client.js'
import { HttpError } from '../../utils/httpError.js'
import { agendaSchema, conflicto, dayRange, intervalosDelDia, type Agenda } from './agenda.js'

export async function lockAgenda(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`WITH agenda_lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(81910001)) SELECT 1 FROM agenda_lock`
}
export async function readAgenda(tx: Prisma.TransactionClient = prisma) {
  const row = await tx.configuracionTaller.findUnique({where:{id:'principal'}})
  if (!row) throw new HttpError(503,'SCHEDULE_NOT_CONFIGURED','El taller debe configurar sus horarios antes de recibir reservas.')
  return { ...row, datos:agendaSchema.parse(row.datos) }
}
export async function saveAgenda(datos: Agenda, revision: number, userId: string, confirmarConflictos: boolean) {
  return prisma.$transaction(async tx => {
    await lockAgenda(tx)
    const old = await tx.configuracionTaller.findUnique({where:{id:'principal'}})
    if ((old?.revision ?? 0) !== revision) throw new HttpError(409,'CONFIG_CHANGED','La configuración cambió. Recarga antes de guardar.')
    const serviceIds = Object.keys(datos.duracionesServicio)
    if (serviceIds.length && await tx.service.count({where:{id:{in:serviceIds},isActive:true}}) !== serviceIds.length) throw new HttpError(400,'INVALID_SERVICE','Una duración hace referencia a un servicio inexistente o inactivo.')
    const appointments = await tx.appointment.findMany({where:{requestedAt:{gte:new Date()},status:{in:['PENDIENTE','PENDIENTE_CLIENTE','CONFIRMADA']}},select:{id:true,requestedAt:true,durationMinutes:true}})
    const conflictos = appointments.flatMap(row => { const motivo = conflicto(datos,row.requestedAt,row.durationMinutes,appointments.filter(x=>x.id!==row.id),new Date(),false,false); return motivo ? [{id:row.id,fecha:row.requestedAt.toISOString(),motivo}] : [] })
    if (conflictos.length && !confirmarConflictos) throw new HttpError(409,'EXISTING_BOOKING_CONFLICTS','Los cambios afectan reservas existentes. Revisa y confirma.',{conflictos,revision})
    const row = await tx.configuracionTaller.upsert({where:{id:'principal'},create:{datos,usuarioActualizacionId:userId},update:{datos,revision:{increment:1},usuarioActualizacionId:userId}})
    return {...row,conflictos}
  },{timeout:30000})
}
export async function availability(date: string, serviceId: string, publicBooking = true) {
  const config = await readAgenda()
  const service = await prisma.service.findFirst({where:{id:serviceId,isActive:true},select:{id:true,name:true}})
  if (!service) throw new HttpError(400,'INVALID_SERVICE','Selecciona un servicio activo.')
  const duration = config.datos.duracionesServicio[serviceId] ?? config.datos.duracionPredeterminadaCita
  const {from,to} = dayRange(date)
  const reservas = await prisma.appointment.findMany({where:{status:{in:['PENDIENTE','PENDIENTE_CLIENTE','CONFIRMADA']},requestedAt:{gte:new Date(from.getTime()-86400000),lt:to}},select:{requestedAt:true,durationMinutes:true}})
  const horarios = intervalosDelDia(config.datos,date).flatMap(interval => {
    const starts = [], end = new Date(`${date}T${interval.fin}:00-06:00`).getTime()
    for(let at = new Date(`${date}T${interval.inicio}:00-06:00`).getTime(); at+duration*60000 <= end; at+=15*60000) {
      const motivo = conflicto(config.datos,new Date(at),duration,reservas,new Date(),publicBooking)
      starts.push({inicio:new Date(at).toISOString(),disponible:motivo===null,motivo})
    }
    return starts
  })
  return {fecha:date,servicio:service,duracion:duration,zonaHoraria:config.datos.zonaHoraria,horarios,citasEnLineaActivas:config.datos.citasEnLineaActivas,mensaje:config.datos.citasEnLineaActivas?null:config.datos.mensajeCitasDeshabilitadas}
}

export async function reschedule(id:string,requestedAt:Date) {
 return prisma.$transaction(async tx=>{
  await lockAgenda(tx)
  const row=await tx.appointment.findUnique({where:{id}})
  if(!row||!['PENDIENTE','PENDIENTE_CLIENTE','CONFIRMADA'].includes(row.status))throw new HttpError(409,'APPOINTMENT_NOT_EDITABLE','La cita no puede reprogramarse.')
  if(row.requestedAt.getTime()===requestedAt.getTime())throw new HttpError(409,'SAME_APPOINTMENT_TIME','Selecciona un horario diferente al actual.')
  const config=await readAgenda(tx)
  const duration=config.datos.duracionesServicio[row.serviceId]??config.datos.duracionPredeterminadaCita
  const reservas=await tx.appointment.findMany({where:{id:{not:id},status:{in:['PENDIENTE','PENDIENTE_CLIENTE','CONFIRMADA']},requestedAt:{gte:new Date(requestedAt.getTime()-86400000),lt:new Date(requestedAt.getTime()+86400000)}},select:{requestedAt:true,durationMinutes:true}})
  const reason=conflicto(config.datos,requestedAt,duration,reservas,new Date(),false)
  if(reason)throw new HttpError(409,'SLOT_UNAVAILABLE',reason)
  return tx.appointment.update({where:{id},data:{requestedAt,durationMinutes:duration,status:'PENDIENTE_CLIENTE'},select:{id:true,requestedAt:true,updatedAt:true,status:true,durationMinutes:true}})
 })
}
