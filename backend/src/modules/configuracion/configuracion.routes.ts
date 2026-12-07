import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { requireRoles } from '../auth/auth.middleware.js'
import { agendaSchema } from './agenda.js'
import { availability, readAgenda, saveAgenda, reschedule } from './configuracion.repository.js'
import { crearCitaSchema } from '../citas/cita.schema.js'
import { registrarSolicitudCita } from '../citas/cita.service.js'
import { crearRegistroCita } from '../citas/cita.repository.js'

export function configuracionRouter(auth: RequestHandler) {
  const router = Router()
  router.use(auth, requireRoles('ADMINISTRADOR','RECEPCIONISTA'))
  router.get('/general',async (_req,res,next)=> { try { res.set('Cache-Control','no-store').json({data:await readAgenda()}) } catch(e){next(e)} })
  router.post('/citas',async(req,res,next)=>{try{const input=crearCitaSchema.parse(req.body);res.status(201).json({data:await registrarSolicitudCita(input,(i,t)=>crearRegistroCita(i,t,false))})}catch(e){next(e)}})
  router.patch('/citas/:id/reprogramar',async(req,res,next)=>{try{const id=z.uuid().parse(req.params.id);const body=z.object({requestedAt:z.iso.datetime({offset:true})}).strict().parse(req.body);res.json({data:await reschedule(id,new Date(body.requestedAt))})}catch(e){next(e)}})
  router.put('/general',requireRoles('ADMINISTRADOR'),async(req,res,next)=> {try {
    const body=z.object({datos:agendaSchema,revision:z.number().int().min(0),confirmarConflictos:z.boolean().default(false)}).strict().parse(req.body)
    res.json({data:await saveAgenda(body.datos,body.revision,req.employeeIdentity!.userId,body.confirmarConflictos)})
  }catch(e){next(e)}})
  router.get('/disponibilidad',async(req,res,next)=>{try{const q=z.object({fecha:z.iso.date(),serviceId:z.string().min(1).max(30)}).parse(req.query);res.set('Cache-Control','no-store').json({data:await availability(q.fecha,q.serviceId,false)})}catch(e){next(e)}})
  return router
}
