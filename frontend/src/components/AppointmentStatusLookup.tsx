import { useState, type FormEvent } from 'react'
import { getAppointmentStatus, type PublicAppointmentStatus } from '../services/api'

const statusText: Record<PublicAppointmentStatus['status'], string> = {
  PENDIENTE: 'Pendiente de confirmación',
  PENDIENTE_CLIENTE: 'Esperando tu respuesta',
  CONFIRMADA: 'Confirmada',
  CANCELADA: 'Cancelada',
  COMPLETADA: 'Completada',
}

export function AppointmentStatusLookup({ credentials }: { credentials?: { id: string; lookupToken: string } }) {
  const [id, setId] = useState(credentials?.id ?? '')
  const [token, setToken] = useState(credentials?.lookupToken ?? '')
  const [appointment, setAppointment] = useState<PublicAppointmentStatus | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLoading(true)
    setError('')
    setAppointment(null)
    try {
      setAppointment(await getAppointmentStatus(id.trim(), token.trim()))
    } catch {
      setError('No se pudo consultar la cita. Revisa el número y el token privado que recibiste al solicitarla.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <section id="consultar-cita" className="mt-8 rounded-xl border border-slate-200 bg-white p-6 sm:p-8" aria-labelledby="consultar-cita-title">
      <h2 id="consultar-cita-title" className="text-2xl font-bold">Consulta tu cita</h2>
      <p className="mt-2 text-slate-600">Usa el número de solicitud y el token privado que aparecen al enviarla. Aquí verás el estado y la fecha actual de tu cita.</p>
      <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="grid gap-2 text-sm font-semibold">
          Número de solicitud
          <input required type="text" autoComplete="off" value={id} onChange={(event) => setId(event.target.value)} className="min-h-11 rounded-md border border-slate-300 px-3 font-normal" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
        </label>
        <label className="grid gap-2 text-sm font-semibold">
          Token privado
          <input required type="password" autoComplete="off" value={token} onChange={(event) => setToken(event.target.value)} className="min-h-11 rounded-md border border-slate-300 px-3 font-normal" />
        </label>
        <button type="submit" disabled={loading} className="min-h-11 rounded-md bg-slate-900 px-5 font-semibold text-white disabled:opacity-60 sm:justify-self-start">
          {loading ? 'Consultando…' : 'Consultar estado'}
        </button>
      </form>
      {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
      {appointment && (
        <div role="status" className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-5">
          <p className="text-sm text-slate-600">{appointment.service.name}</p>
          <p className="mt-1 text-lg font-bold">{statusText[appointment.status]}</p>
          {appointment.status !== 'CANCELADA' && <p className="mt-2">Fecha: {new Intl.DateTimeFormat('es-HN', { timeZone: 'America/Tegucigalpa', dateStyle: 'long', timeStyle: 'short' }).format(new Date(appointment.requestedAt))}</p>}
          {appointment.status === 'CANCELADA' && <p className="mt-2">La visita ya no está programada. Puedes solicitar otra fecha en el formulario de esta página o comunicarte con el taller.</p>}
          {appointment.status === 'PENDIENTE' && <p className="mt-2 text-sm text-slate-600">El taller aún debe confirmar la disponibilidad.</p>}
          {appointment.status === 'PENDIENTE_CLIENTE' && <p className="mt-2 text-sm text-slate-600">El taller propuso este nuevo horario. Abre el enlace de confirmación que te enviaron por WhatsApp para aceptarlo.</p>}
        </div>
      )}
    </section>
  )
}
