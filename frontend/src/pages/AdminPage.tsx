import { Permission } from '../auth/PermissionGuard'
import { AdminAvailability } from '../components/AdminAvailability'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import {
  ApiError,
  getAdminAppointments,
  setAppointmentStatus,
  type AdminAppointment,
  getReceivablesAlerts,
  type Receivable,
} from '../services/api'
import { PageMetadata } from '../components/PageMetadata'
import { supabase } from '../auth/supabaseClient'

const appointmentCache = new Map<string, AdminAppointment[]>()
type AppointmentFilter = 'TODAS' | 'PENDIENTE' | 'PENDIENTE_CLIENTE' | 'CONFIRMADA' | 'COMPLETADA' | 'CANCELADA'

const appointmentFilters: Array<{ value: AppointmentFilter; label: string }> = [
  { value: 'TODAS', label: 'Todas' },
  { value: 'PENDIENTE', label: 'Pendientes' },
  { value: 'PENDIENTE_CLIENTE', label: 'Esperando al cliente' },
  { value: 'CONFIRMADA', label: 'Confirmadas' },
  { value: 'COMPLETADA', label: 'Completadas' },
  { value: 'CANCELADA', label: 'Canceladas' },
]

const statusLabel: Record<AppointmentFilter, string> = {
  TODAS: 'Todas',
  PENDIENTE: 'Pendiente',
  PENDIENTE_CLIENTE: 'Esperando al cliente',
  CONFIRMADA: 'Confirmada',
  COMPLETADA: 'Completada',
  CANCELADA: 'Cancelada',
}

function saveAppointmentsToCache(employeeId: string, appointments: AdminAppointment[]) {
  appointmentCache.delete(employeeId)
  appointmentCache.set(employeeId, appointments)
  if (appointmentCache.size > 10) {
    const oldestEmployeeId = appointmentCache.keys().next().value
    if (oldestEmployeeId) appointmentCache.delete(oldestEmployeeId)
  }
}

function customerWhatsApp(appointment: AdminAppointment, kind: 'cancelled' | 'rescheduled') {
  const digits = appointment.customer.phone.replace(/\D/g, '')
  const phone = digits.length === 8 ? `504${digits}` : digits.startsWith('504') && digits.length === 11 ? digits : null
  if (!phone) return null
  const date = new Intl.DateTimeFormat('es-HN', {
    timeZone: 'America/Tegucigalpa', dateStyle: 'long', timeStyle: 'short',
  }).format(new Date(appointment.requestedAt))
  const message = kind === 'cancelled'
    ? `Hola ${appointment.customer.name}. Te escribimos de Claros Auto para avisarte que la cita de ${appointment.service.name} fue cancelada. Si deseas otra fecha, respóndenos por aquí y con gusto revisamos la disponibilidad.`
    : `Hola ${appointment.customer.name}. Claros Auto te propone reprogramar tu cita de ${appointment.service.name} para el ${date} (hora de Honduras). Para confirmar el nuevo horario, abre este enlace y pulsa «Aceptar nueva fecha»:\n${new URL(`/citas/confirmar?id=${encodeURIComponent(appointment.id)}&token=${encodeURIComponent(appointment.confirmationToken ?? '')}`, import.meta.env.VITE_PUBLIC_SITE_URL ?? 'https://claros-auto.onrender.com').toString()}\nSi no puedes asistir, responde a este mensaje y buscaremos otra fecha.`
  if (kind === 'rescheduled' && !appointment.confirmationToken) return null
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
}

export function AdminPage() {
  const { session, employee, employeeLoading, loading: authLoading, signOut } = useAuth()
  const cachedAppointments = employee ? appointmentCache.get(employee.id) : undefined
  const [appointments, setAppointments] = useState<AdminAppointment[]>(() =>
    employee ? (appointmentCache.get(employee.id) ?? []) : [],
  )
  const [appointmentsEmployeeId, setAppointmentsEmployeeId] = useState(employee?.id ?? '')
  const [loadedEmployeeId, setLoadedEmployeeId] = useState('')
  const [loading, setLoading] = useState(true)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [showAvailability, setShowAvailability] = useState(false)
  const [rescheduleId, setRescheduleId] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ id: string; kind: 'cancelled' | 'rescheduled' | 'accepted' | 'customerAccepted' } | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [realtimeStatus, setRealtimeStatus] = useState<'connecting' | 'live' | 'offline'>(() =>
    supabase ? 'connecting' : 'offline',
  )
  const [receivableAlerts, setReceivableAlerts] = useState<Array<Receivable & { tipo: string }>>([])
  const [filter, setFilter] = useState<AppointmentFilter>('TODAS')
  const [search, setSearch] = useState('')
  const mutationVersion = useRef(0)
  const lastStatuses = useRef(new Map<string, AdminAppointment['status']>())
  const visibleAppointments = useMemo(() => employee
    ? appointmentsEmployeeId === employee.id
      ? appointments
      : (cachedAppointments ?? [])
    : [], [employee, appointmentsEmployeeId, appointments, cachedAppointments])
  const isLoading =
    employeeLoading ||
    Boolean(employee && !cachedAppointments && (loading || loadedEmployeeId !== employee.id))
  const appointmentCounts = useMemo(
    () => ({
      TODAS: visibleAppointments.length,
      PENDIENTE: visibleAppointments.filter((item) => item.status === 'PENDIENTE').length,
      PENDIENTE_CLIENTE: visibleAppointments.filter((item) => item.status === 'PENDIENTE_CLIENTE').length,
      CONFIRMADA: visibleAppointments.filter((item) => item.status === 'CONFIRMADA').length,
      COMPLETADA: visibleAppointments.filter((item) => item.status === 'COMPLETADA').length,
      CANCELADA: visibleAppointments.filter((item) => item.status === 'CANCELADA').length,
    }),
    [visibleAppointments],
  )
  const filteredAppointments = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('es-HN')
    return visibleAppointments
      .filter((appointment) => filter === 'TODAS' || appointment.status === filter)
      .filter((appointment) => {
        if (!query) return true
        const haystack = [
          appointment.customer.name,
          appointment.customer.phone,
          appointment.customer.email,
          appointment.vehicle.make,
          appointment.vehicle.model,
          appointment.vehicle.year,
          appointment.service.name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase('es-HN')
        return haystack.includes(query)
      })
      .sort(
        (left, right) =>
          (right.updatedAt ?? right.createdAt).localeCompare(left.updatedAt ?? left.createdAt) ||
          right.createdAt.localeCompare(left.createdAt) ||
          right.id.localeCompare(left.id),
      )
  }, [filter, search, visibleAppointments])

  const refreshAppointments = useCallback(async (silent = false) => {
    if (!session) return
    const version = mutationVersion.current
    if (!silent) setRefreshing(true)
    try {
      const result = await getAdminAppointments(session.access_token)
      if (version !== mutationVersion.current) return
      const accepted = result.find((item) => lastStatuses.current.get(item.id) === 'PENDIENTE_CLIENTE' && item.status === 'CONFIRMADA')
      lastStatuses.current = new Map(result.map((item) => [item.id, item.status]))
      if (accepted) setNotice({ id: accepted.id, kind: 'customerAccepted' })
      if (employee) {
        saveAppointmentsToCache(employee.id, result)
        setAppointmentsEmployeeId(employee.id)
      }
      setAppointments(result)
      if (!silent) setError('')
    } catch (cause) {
      if (version !== mutationVersion.current || silent) return
      setError(cause instanceof Error ? cause.message : 'No se pudieron actualizar las citas.')
    } finally {
      if (!silent) setRefreshing(false)
    }
  }, [session, employee])

  useEffect(() => {
    if (!session || employeeLoading) return
    const version = mutationVersion.current
    let active = true
    let refreshTimer: ReturnType<typeof setTimeout> | undefined
    let channel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null
    void (async () => {
      try {
        if (!active) return
        if (!employee) throw new Error('No se pudo verificar la cuenta del empleado.')
        if (employee.role === 'MECANICO')
          throw new ApiError('Tu cuenta no tiene permiso para el panel de recepción.', 403)

        if (supabase) {
          channel = supabase
            .channel('admin-appointments', { config: { private: true } })
            .on('broadcast', { event: 'appointment_changed' }, () => {
              if (refreshTimer) clearTimeout(refreshTimer)
              refreshTimer = setTimeout(() => void refreshAppointments(), 200)
            })
            .subscribe((status) => {
              if (!active) return
              if (status === 'SUBSCRIBED') {
                setRealtimeStatus('live')
              } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                setRealtimeStatus('offline')
              }
            })
        }

        const appointments = await getAdminAppointments(session.access_token)
        if (!active || version !== mutationVersion.current) return
        saveAppointmentsToCache(employee.id, appointments)
        lastStatuses.current = new Map(appointments.map((item) => [item.id, item.status]))
        setAppointmentsEmployeeId(employee.id)
        setLoadedEmployeeId(employee.id)
        setError('')
        setAppointments(appointments)
      } catch (cause) {
        if (!active) return
        if (employee) setLoadedEmployeeId(employee.id)
        setRealtimeStatus('offline')
        setError(
          cause instanceof ApiError && cause.status === 403
            ? 'Esta cuenta no tiene un rol de empleado autorizado. Contacta al administrador.'
            : cause instanceof Error
              ? cause.message
              : 'No se pudieron cargar las citas.',
        )
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    })()
    return () => {
      active = false
      if (refreshTimer) clearTimeout(refreshTimer)
      if (channel && supabase) void supabase.removeChannel(channel)
    }
  }, [session, employee, employeeLoading, refreshAppointments])

  useEffect(() => {
    if (!session || !employee) return
    const timer = setInterval(() => { void refreshAppointments(true) }, 15_000)
    return () => clearInterval(timer)
  }, [session, employee, refreshAppointments])

  useEffect(() => {
    if (!session || employee?.role !== 'ADMINISTRADOR') return
    let active = true
    void getReceivablesAlerts(session.access_token)
      .then((rows) => {
        if (active) setReceivableAlerts(rows)
      })
      .catch(() => {
        if (active) setReceivableAlerts([])
      })
    return () => {
      active = false
    }
  }, [session, employee?.role])

  if (authLoading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session) return <Navigate to="/login" replace state={{ from: { pathname: '/admin' } }} />

  async function updateStatus(appointment: AdminAppointment, status: 'CONFIRMADA' | 'CANCELADA') {
    if (!session) return
    const clienteAcepto = appointment.status === 'PENDIENTE_CLIENTE' && status === 'CONFIRMADA'
    if (clienteAcepto && !window.confirm('¿El cliente respondió que acepta este nuevo horario? La cita quedará confirmada.')) return
    if (status === 'CANCELADA' && !window.confirm('¿Cancelar esta cita? Si solo cambia el horario, usa Reprogramar. El cliente no recibirá un aviso automático; después podrás avisarle por WhatsApp o teléfono.')) return
    setPendingId(appointment.id)
    setError('')
    try {
      const updated = await setAppointmentStatus(session.access_token, appointment.id, status, clienteAcepto)
      mutationVersion.current += 1
      const next = visibleAppointments.map((item) =>
        item.id === updated.id ? { ...item, status: updated.status, updatedAt: updated.updatedAt } : item,
      )
      if (employee) {
        saveAppointmentsToCache(employee.id, next)
        setAppointmentsEmployeeId(employee.id)
      }
      setAppointments(next)
      if (status === 'CANCELADA') {
        setNotice({ id: appointment.id, kind: 'cancelled' })
        setRescheduleId(null)
      } else if (clienteAcepto) {
        setNotice({ id: appointment.id, kind: 'accepted' })
        setRescheduleId(null)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo actualizar la cita.')
    } finally {
      setPendingId(null)
    }
  }

  function applyRescheduled(id: string, requestedAt: string, updatedAt: string, status: AdminAppointment['status']) {
    mutationVersion.current += 1
    lastStatuses.current.set(id, status)
    const next = visibleAppointments.map((item) => item.id === id ? { ...item, requestedAt, updatedAt, status } : item)
    if (employee) {
      saveAppointmentsToCache(employee.id, next)
      setAppointmentsEmployeeId(employee.id)
    }
    setAppointments(next)
    setNotice(status === 'PENDIENTE_CLIENTE' ? { id, kind: 'rescheduled' } : null)
    void refreshAppointments()
  }

  return (
    <main className="min-h-screen bg-slate-50 px-5 py-10 text-slate-950 sm:px-8">
      <PageMetadata
        title="Panel administrativo"
        description="Panel privado para la gestión de citas de Claros Auto."
        indexable={false}
      />
      <div className="admin-dashboard mx-auto max-w-7xl">
        <AdminNavigation
          title="Agenda de citas"
          employee={employee}
          onSignOut={() => {
            if (employee) appointmentCache.delete(employee.id)
            void signOut()
          }}
        />
        <header className="admin-workspace-heading">
          <div>
            <h2>Solicitudes</h2>
            <p>Si cambia la disponibilidad, reprograma la cita. Si debes cancelarla, avisa al cliente después de guardar.</p>
          </div>
          <div className="admin-workspace-actions">
            <span className={`admin-live-state admin-live-state--${realtimeStatus}`}>
              <i aria-hidden="true" />
              {realtimeStatus === 'live'
                ? 'Actualizado al momento'
                : realtimeStatus === 'connecting'
                  ? 'Conectando…'
                  : 'Actualización pausada'}
            </span>
            <button
              type="button"
              onClick={() => void refreshAppointments()}
              disabled={refreshing}
              className="admin-refresh"
            >
              {refreshing ? 'Actualizando…' : 'Actualizar'}
            </button>
          </div>
        </header>
        <section className="admin-appointment-workspace" aria-label="Gestión de citas">
          <div className="admin-appointment-toolbar">
            <div className="admin-filter-list" role="group" aria-label="Filtrar citas por estado">
              {appointmentFilters.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={filter === item.value}
                  onClick={() => setFilter(item.value)}
                  className="admin-filter-tab"
                >
                  {item.label}
                  <span>{appointmentCounts[item.value]}</span>
                </button>
              ))}
            </div>
            <label className="admin-search">
              <span className="sr-only">Buscar citas</span>
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <circle cx="8.5" cy="8.5" r="5.5" />
                <path d="m13 13 4 4" />
              </svg>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cliente, vehículo, teléfono o servicio"
              />
            </label>
          </div>
          <div className="admin-appointment-list-heading">
            <h3>{filter === 'TODAS' ? 'Todas las solicitudes' : statusLabel[filter]}</h3>
            <button
              type="button"
              onClick={() => setShowAvailability((open) => !open)}
              aria-expanded={showAvailability}
              className="admin-availability-toggle"
            >
              {showAvailability ? 'Cerrar disponibilidad' : 'Ver disponibilidad y reprogramar'}
            </button>
          </div>
          {session && showAvailability && <AdminAvailability token={session.access_token} onRescheduled={applyRescheduled} />}
          {employee?.role === 'ADMINISTRADOR' && receivableAlerts.length > 0 && (
            <div className="admin-receivables-notice">
              <div>
                <strong>Seguimiento de cobros</strong>
                <span>
                  {receivableAlerts.length
                    ? `${receivableAlerts.length} cuenta${receivableAlerts.length === 1 ? '' : 's'} requiere${receivableAlerts.length === 1 ? '' : 'n'} atención`
                    : 'Sin cuentas que requieran atención'}
                </span>
              </div>
              <Link to="/admin/caja/cuentas-por-cobrar">Abrir cartera en caja</Link>
            </div>
          )}
          {error && (
            <p role="alert" className="admin-error">
              {error}
            </p>
          )}
          {notice?.kind === 'customerAccepted' && <p role="status" className="mb-4 rounded-md border border-green-300 bg-green-50 p-3 font-semibold text-green-900">El cliente aceptó el nuevo horario. La cita ya está confirmada.</p>}
          <div className="admin-appointment-column-headings" aria-hidden="true">
            <span>Cliente y vehículo</span>
            <span>Servicio</span>
            <span>Fecha solicitada</span>
            <span>Estado</span>
            <span>Acciones</span>
          </div>
          {isLoading ? (
            <p role="status" className="admin-list-message">
              Cargando solicitudes…
            </p>
          ) : error && visibleAppointments.length === 0 ? null : filteredAppointments.length ===
            0 ? (
            <div className="admin-list-message">
              <strong>
                {search || filter !== 'TODAS' ? 'No hay coincidencias' : 'Aún no hay solicitudes'}
              </strong>
              <span>
                {search || filter !== 'TODAS'
                  ? 'Prueba con otro término o cambia el filtro.'
                  : 'Las nuevas citas aparecerán aquí.'}
              </span>
            </div>
          ) : (
            <div className="admin-appointment-rows">
              {filteredAppointments.map((appointment) => (
                <article key={appointment.id} className="admin-appointment-row">
                  <div className="admin-appointment-customer">
                    <h4>{appointment.customer.name}</h4>
                    <p>
                      {appointment.vehicle.make} {appointment.vehicle.model} ·{' '}
                      {appointment.vehicle.year}
                    </p>
                    <p>
                      {appointment.customer.phone}
                      {appointment.customer.email ? ` · ${appointment.customer.email}` : ''}
                    </p>
                    {appointment.notes && (
                      <p className="admin-appointment-note">Observaciones: {appointment.notes}</p>
                    )}
                  </div>
                  <div className="admin-appointment-service">
                    <span className="admin-mobile-label">Servicio</span>
                    <strong>{appointment.service.name}</strong>
                  </div>
                  <div className="admin-appointment-date">
                    <span className="admin-mobile-label">Fecha solicitada</span>
                    <strong>
                      {new Intl.DateTimeFormat('es-HN', {
                        timeZone: 'America/Tegucigalpa',
                        dateStyle: 'medium',
                      }).format(new Date(appointment.requestedAt))}
                    </strong>
                    <span>
                      {new Intl.DateTimeFormat('es-HN', {
                        timeZone: 'America/Tegucigalpa',
                        hour: '2-digit',
                        minute: '2-digit',
                      }).format(new Date(appointment.requestedAt))}
                    </span>
                  </div>
                  <span
                    className={`admin-status-pill admin-status-pill--${appointment.status.toLowerCase()}`}
                  >
                    {statusLabel[appointment.status]}
                  </span>
                  <div className="admin-appointment-actions">
                    {appointment.status === 'PENDIENTE' || appointment.status === 'PENDIENTE_CLIENTE' || appointment.status === 'CONFIRMADA' ? (
                      <>
                        {appointment.status === 'PENDIENTE' && <Permission code="citas.editar">
                          <button
                            disabled={pendingId === appointment.id}
                            onClick={() => void updateStatus(appointment, 'CONFIRMADA')}
                            className="admin-confirm-button"
                          >
                            {pendingId === appointment.id ? 'Guardando…' : 'Confirmar'}
                          </button>
                        </Permission>}
                        <Permission code="citas.editar">
                          <button type="button" disabled={pendingId === appointment.id} onClick={() => setRescheduleId(rescheduleId === appointment.id ? null : appointment.id)} className="admin-cancel-button" aria-expanded={rescheduleId === appointment.id}>
                            Reprogramar
                          </button>
                        </Permission>
                        {appointment.status === 'PENDIENTE_CLIENTE' && <Permission code="citas.editar">{customerWhatsApp(appointment, 'rescheduled') ? (
                          <a href={customerWhatsApp(appointment, 'rescheduled') ?? undefined} target="_blank" rel="noopener noreferrer" className="admin-cancel-button inline-flex items-center">Enviar propuesta</a>
                        ) : <span className="text-sm text-slate-600">Preparando enlace de confirmación…</span>}</Permission>}
                        <Permission code="citas.cancelar">
                          <button
                            disabled={pendingId === appointment.id}
                            onClick={() => void updateStatus(appointment, 'CANCELADA')}
                            className="admin-cancel-button"
                          >
                            Cancelar
                          </button>
                        </Permission>
                      </>
                    ) : appointment.status === 'CANCELADA' ? (
                      customerWhatsApp(appointment, 'cancelled') ? (
                        <a href={customerWhatsApp(appointment, 'cancelled') ?? undefined} target="_blank" rel="noopener noreferrer" className="admin-cancel-button inline-flex items-center">Avisar al cliente</a>
                      ) : (
                        <a href={`tel:${appointment.customer.phone.replace(/[^\d+]/g, '')}`} className="admin-cancel-button inline-flex items-center">Llamar al cliente</a>
                      )
                    ) : (
                      <span className="admin-action-complete">Sin acciones</span>
                    )}
                  </div>
                  {rescheduleId === appointment.id && session && (
                    <div className="admin-appointment-followup">
                      <AdminAvailability
                        key={appointment.id}
                        token={session.access_token}
                        appointment={appointment}
                        onRescheduled={applyRescheduled}
                      />
                    </div>
                  )}
                  {notice?.id === appointment.id && (
                    <div className="admin-appointment-followup admin-appointment-followup--notice" role="status">
                      <strong>{notice.kind === 'cancelled' ? 'Cita cancelada.' : notice.kind === 'accepted' || notice.kind === 'customerAccepted' ? 'Cita confirmada.' : 'Nuevo horario reservado.'}</strong>{' '}
                      {notice.kind === 'accepted'
                        ? 'Registraste la aceptación del cliente.'
                        : notice.kind === 'customerAccepted'
                          ? 'El cliente aceptó el nuevo horario desde su enlace.'
                        : notice.kind === 'rescheduled'
                          ? 'Envía la propuesta por WhatsApp. La cita se confirmará cuando el cliente acepte desde el enlace.'
                          : 'Avisa al cliente; el sistema no envía mensajes automáticamente.'}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  )
}
