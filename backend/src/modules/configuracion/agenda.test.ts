import { describe, expect, it } from 'vitest'
import { agendaSchema, conflicto, type Agenda } from './agenda.js'
const config:Agenda={zonaHoraria:'America/Tegucigalpa',moneda:'HNL',citasEnLineaActivas:true,duracionPredeterminadaCita:60,anticipacionMinimaMinutos:120,anticipacionMaximaDias:30,limiteCitasDiarias:10,confirmacionAutomaticaCitas:false,cancelacionClientePermitida:false,anticipacionMinimaCancelacion:120,reprogramacionClientePermitida:false,mensajeCitasDeshabilitadas:'No hay citas en línea.',formatoHora:'12',vistaCalendario:'semana',registrosPorPagina:25,primerDiaSemana:1,semana:[[],...Array.from({length:5},()=>[{inicio:'08:00',fin:'12:00',capacidad:2},{inicio:'13:00',fin:'17:00',capacidad:2}]),[{inicio:'08:00',fin:'12:00',capacidad:1}]],especiales:[],bloqueos:[],duracionesServicio:{}}
const now=new Date('2030-01-07T00:00:00-06:00')
const at=(time:string)=>new Date(`2030-01-07T${time}:00-06:00`)
describe('reglas de agenda',()=>{
 it('acepta un horario y rechaza apertura, almuerzo y cierre',()=>{
  expect(conflicto(config,at('09:00'),60,[],now)).toBeNull()
  for(const [time,duration] of [['07:00',60],['11:30',60],['12:00',30],['16:30',60]] as const)expect(conflicto(config,at(time),duration,[],now)).toBeTruthy()
 })
 it('respeta domingo, excepciones y bloqueos sobre excepciones',()=>{
  expect(conflicto(config,new Date('2030-01-13T09:00:00-06:00'),60,[],now)).toBeTruthy()
  const x=structuredClone(config);x.especiales=[{fecha:'2030-01-13',intervalos:[{inicio:'08:00',fin:'12:00',capacidad:1}]}]
  expect(conflicto(x,new Date('2030-01-13T09:00:00-06:00'),60,[],now)).toBeNull()
  x.bloqueos=[{id:'ba08949d-2a84-4ba2-acf3-c5c257d69d60',inicio:'2030-01-12T00:00:00-06:00',fin:'2030-01-15T00:00:00-06:00',activo:true,motivo:'Vacaciones'}]
  expect(conflicto(x,new Date('2030-01-13T09:00:00-06:00'),60,[],now)).toContain('bloqueado')
 })
 it('considera duración completa, no suma reservas disjuntas y libera al terminar',()=>{
  const rows=[{requestedAt:at('09:00'),durationMinutes:90},{requestedAt:at('10:00'),durationMinutes:90}]
  expect(conflicto(config,at('10:15'),30,rows,now)).toContain('agotado')
  expect(conflicto(config,at('11:30'),30,rows,now)).toBeNull()
  expect(conflicto(config,at('09:00'),120,[{requestedAt:at('09:00'),durationMinutes:60},{requestedAt:at('10:00'),durationMinutes:60}],now)).toBeNull()
 })
 it('limita cupos diarios, fechas pasadas y anticipación',()=>{
  expect(conflicto({...config,limiteCitasDiarias:1},at('10:00'),60,[{requestedAt:at('08:00'),durationMinutes:30}],now)).toContain('diario')
  expect(conflicto(config,at('09:00'),60,[],at('08:00'))).toBeTruthy()
  expect(conflicto(config,new Date('2029-01-01'),60,[],now)).toBeTruthy()
  expect(conflicto(config,new Date('2031-01-01'),60,[],now)).toBeTruthy()
 })
 it('deshabilita público y permite la reserva administrativa',()=>{
  const x={...config,citasEnLineaActivas:false};expect(conflicto(x,at('09:00'),60,[],now)).toBe(x.mensajeCitasDeshabilitadas);expect(conflicto(x,at('09:00'),60,[],now,false)).toBeNull()
 })
 it('valida el borrador y rechaza superposición y cambio de moneda',()=>{
  expect(agendaSchema.safeParse(config).success).toBe(true)
  expect(agendaSchema.safeParse({...config,moneda:'USD'}).success).toBe(false)
  const x=structuredClone(config);x.semana[1].push({inicio:'10:00',fin:'14:00',capacidad:1});expect(agendaSchema.safeParse(x).success).toBe(false)
 })
})
