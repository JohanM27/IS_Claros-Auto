import { Permission } from '../auth/PermissionGuard'
import { AdminAvailability } from '../components/AdminAvailability'
import { useCallback, useEffect, useMemo, useState } from 'react'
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
type AppointmentFilter = 'TODAS' | 'PENDIENTE' | 'CONFIRMADA' | 'COMPLETADA' | 'CANCELADA'

const appointmentFilters: Array<{ value: AppointmentFilter; label: string }> = [
  { value: 'TODAS', label: 'Todas' },
  { value: 'PENDIENTE', label: 'Pendientes' },
  { value: 'CONFIRMADA', label: 'Confirmadas' },
  { value: 'COMPLETADA', label: 'Completadas' },
  { value: 'CANCELADA', label: 'Canceladas' },
]

const statusLabel: Record<AppointmentFilter, string> = {
  TODAS: 'Todas',
  PENDIENTE: 'Pendiente',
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
  const [refreshing, setRefreshing] = useState(false)
  const [realtimeStatus, setRealtimeStatus] = useState<'connecting' | 'live' | 'offline'>(() =>
    supabase ? 'connecting' : 'offline',
  )
  const [receivableAlerts, setReceivableAlerts] = useState<Array<Receivable & { tipo: string }>>([])
  const [filter, setFilter] = useState<AppointmentFilter>('TODAS')
  const [search, setSearch] = useState('')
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
          new Date(left.requestedAt).getTime() - new Date(right.requestedAt).getTime(),
      )
  }, [filter, search, visibleAppointments])

  const refreshAppointments = useCallback(async () => {
    if (!session) return
    setRefreshing(true)
    try {
      const result = await getAdminAppointments(session.access_token)
      if (employee) {
        saveAppointmentsToCache(employee.id, result)
        setAppointmentsEmployeeId(employee.id)
      }
      setAppointments(result)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron actualizar las citas.')
    } finally {
      setRefreshing(false)
    }
  }, [session, employee])

  useEffect(() => {
    if (!session || employeeLoading) return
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
        if (!active) return
        saveAppointmentsToCache(employee.id, appointments)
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
    setPendingId(appointment.id)
    setError('')
    try {
      const updated = await setAppointmentStatus(session.access_token, appointment.id, status)
      const next = visibleAppointments.map((item) =>
        item.id === updated.id ? { ...item, status: updated.status } : item,
      )
      if (employee) {
        saveAppointmentsToCache(employee.id, next)
        setAppointmentsEmployeeId(employee.id)
      }
      setAppointments(next)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo actualizar la cita.')
    } finally {
      setPendingId(null)
    }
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
            <p>Revisa los datos y confirma cada visita con el cliente.</p>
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
          {session && showAvailability && <AdminAvailability token={session.access_token} />}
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
                    {appointment.status === 'PENDIENTE' ? (
                      <>
                        <Permission code="citas.editar">
                          <button
                            disabled={pendingId === appointment.id}
                            onClick={() => void updateStatus(appointment, 'CONFIRMADA')}
                            className="admin-confirm-button"
                          >
                            {pendingId === appointment.id ? 'Guardando…' : 'Confirmar'}
                          </button>
                        </Permission>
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
                    ) : (
                      <span className="admin-action-complete">Sin acciones</span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  )
}
