import { Permission } from '../auth/PermissionGuard'
import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import { getCashSessions, getCashStatus, type CashSession, type CashStatus } from '../services/api'

const money = (value: string) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', minimumFractionDigits: 2 }).format(Number(value))
const datetime = (value: string) => new Intl.DateTimeFormat('es-HN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Tegucigalpa' }).format(new Date(value))

export function CashDeskPage() {
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const token = session?.access_token
  const allowed = employee?.role === 'ADMINISTRADOR' || employee?.role === 'RECEPCIONISTA'
  const [status, setStatus] = useState<CashStatus | null>(null)
  const [sessions, setSessions] = useState<CashSession[]>([])
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [now, setNow] = useState(0)

  useEffect(() => {
    if (!token || !allowed) return
    let active = true
    void Promise.all([getCashStatus(token), getCashSessions(token)])
      .then(([cashStatus, history]) => {
        if (!active) return
        setStatus(cashStatus)
        setSessions(history.data)
        setError('')
      })
      .catch((cause: unknown) => active && setError(cause instanceof Error ? cause.message : 'No se pudo cargar la caja.'))
    return () => { active = false }
  }, [allowed, refresh, token])

  useEffect(() => {
    const refreshOnFocus = () => setRefresh((value) => value + 1)
    window.addEventListener('focus', refreshOnFocus)
    return () => window.removeEventListener('focus', refreshOnFocus)
  }, [])

  useEffect(() => {
    if (!status?.sesionActiva) return
    const update = () => setNow(Date.now())
    update()
    const timer = window.setInterval(update, 60_000)
    return () => window.clearInterval(timer)
  }, [status?.sesionActiva])

  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session) return <Navigate to="/login" replace state={{ from: { pathname: '/admin/caja' } }} />
  if (employeeLoading) return <main className="p-10 text-center">Verificando permisos…</main>
  if (!allowed) return <main role="alert" className="p-10 text-center">Esta cuenta no tiene permiso para consultar caja.</main>

  const activeSession = status?.sesionActiva
  const values = activeSession ? [
    ['Fondo inicial', activeSession.fondoInicial], ['Ingresos', activeSession.ingresos],
    ['Egresos', activeSession.egresos], ['Saldo esperado', activeSession.saldoEsperado],
  ] : []

  return <main className="min-h-screen bg-slate-50 px-5 py-8 text-slate-950 sm:px-8">
    <PageMetadata title="Caja" description="Estado y sesiones de la caja principal de Claros Auto." indexable={false} />
    <div className="mx-auto max-w-6xl">
      <AdminNavigation title="Caja" employee={employee} onSignOut={() => void signOut()} />
      <section className="mb-6 border-y border-slate-300 py-4" aria-label="Operaciones de caja">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div><h2 className="text-xl font-bold">Operaciones y cobros</h2><p className="mt-1 text-slate-600">Productos, órdenes terminadas y saldos pendientes se atienden desde caja.</p></div>
          <div className="flex flex-wrap gap-2">
            <Permission code="ventas.crear"><Link to="/admin/caja/venta-directa" className="inline-flex min-h-11 items-center rounded-md bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-700">Vender productos</Link></Permission>
            <Permission code="ventas.confirmar"><Link to="/admin/caja/ordenes-finalizadas" className="inline-flex min-h-11 items-center rounded-md border border-slate-400 px-4 py-2 font-semibold hover:bg-white">Órdenes finalizadas por cobrar</Link></Permission>
            <Permission code="cuentas.ver"><Link to="/admin/caja/cuentas-por-cobrar" className="inline-flex min-h-11 items-center rounded-md border border-slate-400 px-4 py-2 font-semibold hover:bg-white">Saldos pendientes</Link></Permission>
          </div>
        </div>
      </section>
      <section className="mb-6 rounded-xl border bg-white p-5 shadow-sm" aria-label="Estado de caja">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="text-sm font-bold uppercase tracking-wide text-blue-700">{status?.caja.nombre ?? 'Caja principal'}</p><h2 className="mt-1 text-2xl font-bold">{activeSession ? 'Sesión abierta' : 'Sin sesión abierta'}</h2></div>
          {status && <span className={`rounded-full px-3 py-1 text-sm font-semibold ${activeSession ? 'bg-green-100 text-green-800' : 'bg-slate-100 text-slate-700'}`}>{activeSession ? 'ABIERTA' : 'CERRADA'}</span>}
        </div>
        {error && <p role="alert" className="mt-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">{error}</p>}
        {!status && !error && <p role="status" className="mt-4 text-slate-600">Cargando estado de caja…</p>}
        {activeSession && <><dl className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><div><dt className="text-sm text-slate-600">Sesión</dt><dd className="font-semibold">{activeSession.numeroSesion}</dd></div><div><dt className="text-sm text-slate-600">Responsable</dt><dd className="font-semibold">{activeSession.usuarioApertura.displayName ?? 'Empleado'}</dd></div><div><dt className="text-sm text-slate-600">Apertura</dt><dd className="font-semibold">{datetime(activeSession.fechaApertura)}</dd></div><div><dt className="text-sm text-slate-600">Tiempo transcurrido</dt><dd className="font-semibold">{now ? `${Math.max(0, Math.floor((now - new Date(activeSession.fechaApertura).getTime()) / 3_600_000))} horas` : '—'}</dd></div></dl><div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{values.map(([label, value]) => <article className="rounded-lg border bg-slate-50 p-4" key={label}><h3 className="text-sm text-slate-600">{label}</h3><p className="mt-2 text-xl font-bold">{money(value)}</p></article>)}</div><div className="mt-5 flex flex-wrap gap-3"><Permission code="caja.arqueo"><Link to="/admin/caja/arqueo" className="inline-flex min-h-11 items-center rounded-md border border-blue-700 px-4 py-2 font-semibold text-blue-800 hover:bg-blue-50">Realizar arqueo</Link></Permission><Permission code="caja.cerrar"><Link to="/admin/caja/cierre" className="inline-flex min-h-11 items-center rounded-md border border-red-700 px-4 py-2 font-semibold text-red-800 hover:bg-red-50">Cerrar caja</Link></Permission>{employee?.role === 'ADMINISTRADOR' && <Link to="/admin/caja/egresos" className="inline-flex min-h-11 items-center rounded-md border border-blue-700 px-4 py-2 font-semibold text-blue-800 hover:bg-blue-50">Registrar retiro o egreso</Link>}</div></>}
        {!activeSession && status && <div className="mt-4"><p className="text-slate-600">No hay una sesión de caja activa. La caja conserva el estado en el servidor entre días y sesiones.</p><Permission code="caja.abrir"><Link to="/admin/caja/apertura" className="mt-4 inline-flex min-h-11 items-center rounded-md bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800">Abrir caja</Link></Permission></div>}
      </section>
      <section className="rounded-xl border bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">Sesiones recientes</h2><div className="flex gap-2"><Link to="/admin/caja/historial" className="rounded border border-blue-700 px-4 py-2 font-semibold text-blue-800 hover:bg-blue-50">Ver historial completo</Link><Permission code="reportes.ver_operativos"><Link to="/admin/caja/reportes" className="rounded border border-blue-700 px-4 py-2 font-semibold text-blue-800 hover:bg-blue-50">Reportes financieros</Link></Permission></div></div>
        {sessions.length === 0 ? <p className="rounded bg-slate-50 p-4 text-slate-600">Todavía no hay sesiones registradas.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead><tr className="border-b text-slate-600"><th className="p-3">Sesión</th><th className="p-3">Apertura</th><th className="p-3">Responsable</th><th className="p-3">Fondo inicial</th><th className="p-3">Ingresos</th><th className="p-3">Egresos</th><th className="p-3">Saldo esperado</th><th className="p-3">Estado</th></tr></thead><tbody>{sessions.map((item) => <tr key={item.id} className="border-b"><td className="p-3 font-semibold">{item.numeroSesion}</td><td className="p-3">{datetime(item.fechaApertura)}</td><td className="p-3">{item.usuarioApertura.displayName ?? 'Empleado'}</td><td className="p-3">{money(item.fondoInicial)}</td><td className="p-3">{money(item.ingresos)}</td><td className="p-3">{money(item.egresos)}</td><td className="p-3 font-semibold">{money(item.saldoEsperado)}</td><td className="p-3">{item.estado}</td></tr>)}</tbody></table></div>}
      </section>
    </div>
  </main>
}
