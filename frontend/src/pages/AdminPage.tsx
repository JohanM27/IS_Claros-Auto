import { Permission } from '../auth/PermissionGuard'
import { AdminAvailability } from '../components/AdminAvailability'
import { useCallback, useEffect, useState } from 'react'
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
  const visibleAppointments = employee
    ? appointmentsEmployeeId === employee.id
      ? appointments
      : (cachedAppointments ?? [])
    : []
  const isLoading =
    employeeLoading ||
    Boolean(employee && !cachedAppointments && (loading || loadedEmployeeId !== employee.id))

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
      <div className="admin-dashboard mx-auto max-w-6xl">
        <AdminNavigation
          title="Panel de citas"
          employee={employee}
          onSignOut={() => {
            if (employee) appointmentCache.delete(employee.id)
            void signOut()
          }}
        />
        <div className="admin-toolbar mb-5 flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className={realtimeStatus === 'live' ? 'text-green-800' : 'text-slate-600'}>
            {realtimeStatus === 'live'
              ? 'Citas actualizadas en tiempo real'
              : realtimeStatus === 'connecting'
                ? 'Conectando actualizaciones en tiempo real…'
                : 'Actualización en tiempo real no disponible.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowAvailability((open) => !open)}
              aria-expanded={showAvailability}
              className="rounded-md border border-slate-300 bg-white px-3 py-2 font-semibold"
            >
              {showAvailability ? 'Ocultar disponibilidad' : 'Disponibilidad y reprogramación'}
            </button>
            <button
              type="button"
              onClick={() => void refreshAppointments()}
              disabled={refreshing}
              className="rounded-md bg-slate-900 px-3 py-2 font-semibold text-white disabled:opacity-60"
            >
              {refreshing ? 'Actualizando…' : 'Actualizar citas'}
            </button>
          </div>
        </div>
        {session && showAvailability && (
          <div className="mb-5">
            <AdminAvailability token={session.access_token} />
          </div>
        )}
        {error && (
          <p
            role="alert"
            className="mb-5 rounded-md border border-red-300 bg-red-50 p-4 text-red-900"
          >
            {error}
          </p>
        )}
        {employee?.role === 'ADMINISTRADOR' && (
          <section className="admin-alerts mb-5 rounded-xl border border-amber-200 bg-amber-50 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">Alertas de cuentas por cobrar</h2>
              <Link
                className="font-semibold text-blue-700 underline"
                to="/admin/ventas/cuentas-por-cobrar"
              >
                Abrir cartera
              </Link>
            </div>
            {receivableAlerts.length ? (
              <ul className="mt-3 grid gap-2 md:grid-cols-2">
                {receivableAlerts.slice(0, 6).map((alert, index) => (
                  <li
                    key={`${alert.id}-${alert.tipo}-${index}`}
                    className="rounded border border-amber-200 bg-white p-3"
                  >
                    <Link
                      className="font-semibold text-blue-700 underline"
                      to={
                        alert.clienteId
                          ? `/admin/ventas/cuentas-por-cobrar/clientes/${alert.clienteId}`
                          : `/admin/ventas/${alert.id}`
                      }
                    >
                      {alert.numeroVenta} · {alert.cliente?.name ?? 'Sin cliente'}
                    </Link>
                    <p className="mt-1 text-sm text-slate-600">
                      {alert.tipo.replaceAll('_', ' ')} · saldo HNL {alert.saldoPendiente}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-slate-600">No hay alertas actualmente.</p>
            )}
          </section>
        )}
        {isLoading ? (
          <p role="status">Cargando citas…</p>
        ) : !error && visibleAppointments.length === 0 ? (
          <p className="admin-empty rounded-xl border border-slate-200 bg-white p-8 text-slate-600">
            Todavía no hay citas registradas.
          </p>
        ) : (
          <section aria-label="Solicitudes de cita" className="grid gap-4">
            {visibleAppointments.map((appointment) => (
              <article
                key={appointment.id}
                className="admin-appointment rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold">{appointment.customer.name}</h2>
                    <p className="text-sm text-slate-600">
                      {appointment.service.name} · {appointment.vehicle.make}{' '}
                      {appointment.vehicle.model} ({appointment.vehicle.year})
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      {appointment.customer.phone}
                      {appointment.customer.email ? ` · ${appointment.customer.email}` : ''}
                    </p>
                    <p className="mt-2 text-sm font-semibold">
                      Preferida:{' '}
                      {new Intl.DateTimeFormat('es-HN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      }).format(new Date(appointment.requestedAt))}
                    </p>
                    {appointment.notes && (
                      <p className="mt-2 text-sm">Notas: {appointment.notes}</p>
                    )}
                  </div>
                  <span
                    className={`admin-status-pill rounded-full px-3 py-1 text-sm font-bold admin-status-pill--${appointment.status.toLowerCase()}`}
                  >
                    {appointment.status}
                  </span>
                </div>
                {appointment.status === 'PENDIENTE' && (
                  <div className="mt-4 flex gap-3">
                    <Permission code="citas.editar">
                      <button
                        disabled={pendingId === appointment.id}
                        onClick={() => void updateStatus(appointment, 'CONFIRMADA')}
                        className="rounded-md bg-blue-700 px-4 py-2 font-bold text-white disabled:opacity-50"
                      >
                        Confirmar
                      </button>
                    </Permission>
                    <Permission code="citas.cancelar">
                      <button
                        disabled={pendingId === appointment.id}
                        onClick={() => void updateStatus(appointment, 'CANCELADA')}
                        className="rounded-md border border-red-300 px-4 py-2 font-bold text-red-800 disabled:opacity-50"
                      >
                        Cancelar
                      </button>
                    </Permission>
                  </div>
                )}
              </article>
            ))}
          </section>
        )}
      </div>
    </main>
  )
}
