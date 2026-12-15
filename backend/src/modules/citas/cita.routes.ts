import { z } from 'zod'
import { availability } from '../configuracion/configuracion.repository.js'
import { Router, type RequestHandler } from 'express'
import { crearControladorConsultaCita, crearControladorRegistroCita } from './cita.controller.js'
import { consultarSolicitudCita, registrarSolicitudCita } from './cita.service.js'
import type { CitaConsultable, CitaRegistrada } from './cita.types.js'
import type { CrearCitaInput } from './cita.schema.js'
import { acceptProposal, readProposal } from './cita.confirmacion.js'

type Registrar = (input: CrearCitaInput) => Promise<CitaRegistrada>
type Consultar = (id: string, token: string | undefined) => Promise<CitaConsultable>

export function crearRutasCitas(
  registrar: Registrar = registrarSolicitudCita,
  consultar: Consultar = consultarSolicitudCita,
  limitador: RequestHandler = (_request, _response, next) => next(),
  limitarConsultas: RequestHandler = (_request, _response, next) => next(),
) {
  const router = Router()
  router.post('/', limitador, crearControladorRegistroCita(registrar))
  router.get(['/disponibilidad', '/:id'], limitarConsultas)
  router.get('/:id/propuesta', limitarConsultas, async (req, res, next) => {
    try {
      const id = z.uuid().parse(req.params.id)
      res.set('Cache-Control', 'no-store').json({ data: await readProposal(id, req.get('authorization')?.replace(/^Bearer\s+/i, '')) })
    } catch (error) { next(error) }
  })
  router.post('/:id/propuesta/aceptar', limitarConsultas, async (req, res, next) => {
    try {
      const id = z.uuid().parse(req.params.id)
      res.set('Cache-Control', 'no-store').json({ data: await acceptProposal(id, req.get('authorization')?.replace(/^Bearer\s+/i, '')) })
    } catch (error) { next(error) }
  })
  router.get('/disponibilidad',async(req,res,next)=>{try{const q=z.object({fecha:z.iso.date(),serviceId:z.string().min(1).max(30)}).parse(req.query);res.set('Cache-Control','no-store').json({data:await availability(q.fecha,q.serviceId)})}catch(e){next(e)}})
  router.get('/:id', crearControladorConsultaCita(consultar))
  return router
}
