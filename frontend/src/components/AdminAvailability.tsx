import { useEffect, useState } from 'react'
import { usePermissions } from '../auth/PermissionGuard'
import {
  adminSettingsRequest,
  getAdminAppointments,
  getAvailability,
  getServices,
  type AdminAppointment,
  type Availability,
} from '../services/api'
import type { Service } from '../types/service'

function hondurasDate(value: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Tegucigalpa', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(value))
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

type Props = {
  token: string
  appointment?: AdminAppointment
  onRescheduled?: (id: string, requestedAt: string, updatedAt: string, status: AdminAppointment['status']) => void
}

export function AdminAvailability({ token, appointment, onRescheduled }: Props) {
  const { can } = usePermissions()
  const today = hondurasDate(new Date().toISOString())
  const [date, setDate] = useState(appointment
    ? [today, hondurasDate(appointment.requestedAt)].sort((a, b) => a.localeCompare(b)).at(-1) ?? today
    : '')
  const [service, setService] = useState(appointment?.service.id ?? '')
  const [services, setServices] = useState<Service[]>([])
  const [data, setData] = useState<Availability | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [completed, setCompleted] = useState(false)
  const [appointments, setAppointments] = useState<AdminAppointment[]>([])
  const [selected, setSelected] = useState(appointment?.id ?? '')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (appointment) return
    void getServices().then(setServices).catch((cause: Error) => setError(cause.message))
    void getAdminAppointments(token).then(setAppointments).catch((cause: Error) => setError(cause.message))
  }, [appointment, token])

  useEffect(() => {
    if (!date || !service) return
    let active = true
    void getAvailability(date, service, token)
      .then((result) => { if (active) { setData(result); setError('') } })
      .catch((cause: Error) => { if (active) { setData(null); setError(cause.message) } })
    return () => { active = false }
  }, [date, service, token])

  async function chooseSlot(requestedAt: string) {
    if (!selected || !window.confirm('¿Reprogramar la cita a este horario? Después debes avisar al cliente.')) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const updated = await adminSettingsRequest<{ id: string; requestedAt: string; updatedAt: string; status: AdminAppointment['status'] }>(
        `/configuracion/citas/${selected}/reprogramar`, token, 'PATCH', { requestedAt },
      )
      setCompleted(true)
      if (updated.status === 'PENDIENTE_CLIENTE') {
        setMessage('Nuevo horario reservado. Envía la propuesta por WhatsApp; el cliente podrá aceptarla desde el enlace.')
      } else {
        setError('El horario cambió, pero la cita no quedó pendiente de aceptación. Actualiza la lista y revisa su estado antes de avisar al cliente.')
      }
      onRescheduled?.(updated.id, updated.requestedAt, updated.updatedAt, updated.status)
      if (!appointment) {
        void getAdminAppointments(token).then(setAppointments).catch(() => {})
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo reprogramar la cita.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="my-4 rounded-lg border border-slate-200 bg-white p-5">
      <h2 className="text-lg font-bold">{appointment ? `Otra fecha para ${appointment.customer.name}` : 'Disponibilidad del taller'}</h2>
      <p className="mt-1 text-sm text-slate-600">Elige un horario disponible en Honduras. Quedará reservado mientras el cliente confirma si puede asistir.</p>
      <div className="my-4 flex flex-wrap gap-3">
        <label className="grid gap-1 text-sm font-semibold">Fecha
          <input type="date" min={today} value={date} onChange={(event) => { setDate(event.target.value); setData(null); setMessage(''); setCompleted(false) }} className="min-h-10 rounded border border-slate-300 px-2 font-normal" />
        </label>
        {appointment ? <p className="self-end pb-2 text-sm text-slate-600">{appointment.service.name}</p> : <>
          <label className="grid gap-1 text-sm font-semibold">Servicio
            <select value={service} onChange={(event) => { setService(event.target.value); setData(null); setCompleted(false) }} className="min-h-10 rounded border border-slate-300 px-2 font-normal">
              <option value="">Selecciona un servicio</option>
              {services.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">Cita a reprogramar
            <select value={selected} onChange={(event) => { setSelected(event.target.value); setCompleted(false) }} className="min-h-10 max-w-full rounded border border-slate-300 px-2 font-normal">
              <option value="">Consultar sin reprogramar</option>
              {appointments.filter((item) => ['PENDIENTE', 'PENDIENTE_CLIENTE', 'CONFIRMADA'].includes(item.status)).map((item) => <option key={item.id} value={item.id}>{item.customer.name} · {item.service.name}</option>)}
            </select>
          </label>
        </>}
      </div>
      {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="mb-3 text-sm text-green-800">{message}</p>}
      <div className="flex flex-wrap gap-2">
        {!completed && data?.horarios.map((slot) => <button
          key={slot.inicio}
          type="button"
          title={slot.motivo ?? 'Disponible'}
          disabled={!slot.disponible || busy || !selected || !can('citas.editar')}
          onClick={() => void chooseSlot(slot.inicio)}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm hover:border-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {new Intl.DateTimeFormat('es-HN', { timeZone: 'America/Tegucigalpa', hour: '2-digit', minute: '2-digit' }).format(new Date(slot.inicio))} · {slot.disponible ? 'Disponible' : slot.motivo}
        </button>)}
      </div>
      {data?.horarios.length === 0 && <p className="text-sm text-slate-600">No hay horarios para este día. Prueba otra fecha.</p>}
    </section>
  )
}
