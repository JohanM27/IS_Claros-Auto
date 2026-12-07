import { z } from 'zod'

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const interval = z.object({ inicio: time, fin: time, capacidad: z.number().int().min(1).max(100) }).strict().refine(x => x.inicio < x.fin)
const intervals = z.array(interval).max(12).refine(xs => [...xs].sort((a,b) => a.inicio.localeCompare(b.inicio)).every((x,i,a) => !i || a[i-1].fin <= x.inicio), 'Los intervalos no pueden superponerse.')
export const agendaSchema = z.object({
  zonaHoraria: z.literal('America/Tegucigalpa'), moneda: z.literal('HNL'),
  citasEnLineaActivas: z.boolean(), duracionPredeterminadaCita: z.number().int().min(5).max(480),
  anticipacionMinimaMinutos: z.number().int().min(0).max(43200), anticipacionMaximaDias: z.number().int().min(1).max(365),
  limiteCitasDiarias: z.number().int().min(1).max(1000), confirmacionAutomaticaCitas: z.boolean(),
  cancelacionClientePermitida: z.boolean(), anticipacionMinimaCancelacion: z.number().int().min(0).max(43200), reprogramacionClientePermitida: z.boolean(),
  mensajeCitasDeshabilitadas: z.string().trim().min(1).max(500),
  formatoHora: z.enum(['12','24']), vistaCalendario: z.enum(['dia','semana','mes']), registrosPorPagina: z.union([z.literal(10),z.literal(25),z.literal(50)]), primerDiaSemana: z.union([z.literal(0),z.literal(1)]),
  semana: z.array(intervals).length(7),
  especiales: z.array(z.object({ fecha: z.iso.date(), intervalos: intervals }).strict()).max(366).refine(xs => new Set(xs.map(x => x.fecha)).size === xs.length),
  bloqueos: z.array(z.object({ id: z.uuid(), inicio: z.iso.datetime({ offset:true }), fin: z.iso.datetime({ offset:true }), motivo: z.string().trim().min(3).max(300), activo: z.boolean() }).strict().refine(x => new Date(x.inicio) < new Date(x.fin))).max(500),
  duracionesServicio: z.record(z.string().min(1).max(30), z.number().int().min(5).max(480)),
}).strict()
export type Agenda = z.infer<typeof agendaSchema>
export type Reserva = { id?: string; requestedAt: Date; durationMinutes: number }
export const dayText = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone:'America/Tegucigalpa' }).format(d)
export function dayRange(date: string) { const from = new Date(`${date}T00:00:00-06:00`); return { from, to:new Date(from.getTime()+86400000) } }
export function intervalosDelDia(config: Agenda, date: string) { return config.especiales.find(x => x.fecha === date)?.intervalos ?? config.semana[new Date(`${date}T12:00:00-06:00`).getUTCDay()] }
export function conflicto(config: Agenda, at: Date, duration: number, reservas: Reserva[], now = new Date(), publicBooking = true, checkLead = true): string | null {
  const start = at.getTime(), end = start + duration*60000
  if (publicBooking && !config.citasEnLineaActivas) return config.mensajeCitasDeshabilitadas
  if (checkLead && (start <= now.getTime() || start < now.getTime()+config.anticipacionMinimaMinutos*60000 || start > now.getTime()+config.anticipacionMaximaDias*86400000)) return 'La fecha está fuera de la anticipación permitida.'
  const date = dayText(at), range = dayRange(date)
  const interval = intervalosDelDia(config,date).find(x => start >= new Date(`${date}T${x.inicio}:00-06:00`).getTime() && end <= new Date(`${date}T${x.fin}:00-06:00`).getTime())
  if (!interval) return 'La cita no cabe en un intervalo laboral permitido.'
  if (config.bloqueos.some(x => x.activo && start < new Date(x.fin).getTime() && end > new Date(x.inicio).getTime())) return 'El horario está bloqueado.'
  if (reservas.filter(x => x.requestedAt >= range.from && x.requestedAt < range.to).length >= config.limiteCitasDiarias) return 'Se alcanzó el límite diario.'
  const events: [number,number][] = [[start,1],[end,-1]]
  for (const row of reservas) { const a = Math.max(start,row.requestedAt.getTime()), b = Math.min(end,row.requestedAt.getTime()+row.durationMinutes*60000); if(a < b) events.push([a,1],[b,-1]) }
  let count = 0
  for (const [,delta] of events.sort((a,b) => a[0]-b[0] || a[1]-b[1])) { count += delta; if(count > interval.capacidad) return 'El horario está agotado.' }
  return null
}
