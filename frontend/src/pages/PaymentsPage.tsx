import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import { getPayments, getPaymentsSummary, type PaymentHistoryPage, type PaymentMethod } from '../services/api'

const methodNames: Record<PaymentMethod, string> = { EFECTIVO: 'Efectivo', TARJETA_DEBITO: 'Débito', TARJETA_CREDITO: 'Crédito', TRANSFERENCIA_BANCARIA: 'Transferencia' }
const money = (value: string) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', minimumFractionDigits: 2 }).format(Number(value))
const date = (value: string) => new Intl.DateTimeFormat('es-HN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Tegucigalpa' }).format(new Date(value))
const pageSize = 10

export function PaymentsPage() {
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const token = session?.access_token
  const allowed = employee?.role === 'ADMINISTRADOR' || employee?.role === 'RECEPCIONISTA'
  const isAdmin = employee?.role === 'ADMINISTRADOR'
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [method, setMethod] = useState<PaymentMethod | ''>('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [pageNumber, setPage] = useState(1)
  const [result, setResult] = useState<PaymentHistoryPage | null>(null)
  const [loadedKey, setLoadedKey] = useState('')
  const [error, setError] = useState('')
  const [summary, setSummary] = useState<{ totalCobrado: string; cobrosHoy: string; cobrosMes: string; saldoPendiente: string } | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)

  useEffect(() => { const timer = window.setTimeout(() => setSearch(query.trim()), 250); return () => window.clearTimeout(timer) }, [query])
  const filters = useMemo(() => ({ q: search || undefined, metodoPago: method || undefined, fechaDesde: from || undefined, fechaHasta: to || undefined, page: pageNumber, pageSize }), [from, method, pageNumber, search, to])
  const key = JSON.stringify(filters)
  useEffect(() => {
    if (!token || !allowed) return
    let active = true
    void getPayments(token, filters).then((value) => { if (active) { setError(''); setResult(value); setLoadedKey(key) } }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'No se pudieron cargar los cobros.') })
    return () => { active = false }
  }, [allowed, filters, key, token])
  useEffect(() => {
    if (!token || !isAdmin) return
    let active = true
    void getPaymentsSummary(token).then((value) => active && setSummary(value)).catch(() => active && setSummary(null))
    return () => { active = false }
  }, [isAdmin, token])

  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session) return <Navigate to="/login" replace state={{ from: { pathname: '/admin/caja/cobros' } }} />
  if (employeeLoading) return <main className="p-10 text-center">Verificando permisos…</main>
  if (!allowed) return <main role="alert" className="p-10 text-center">Esta cuenta no tiene permiso para consultar cobros.</main>

  const resultPage = loadedKey === key ? result : null
  return <main className="min-h-screen bg-slate-50 px-5 py-8 text-slate-950 sm:px-8"><PageMetadata title="Historial de cobros" description="Consulta los cobros registrados en Claros Auto." indexable={false} /><div className="mx-auto max-w-6xl">
    <AdminNavigation title="Historial de cobros" employee={employee} onSignOut={() => void signOut()} />
    <div className="mb-5"><Link to="/admin/caja" className="font-semibold text-blue-700 underline">← Volver a caja</Link></div>
    {isAdmin && <section aria-label="Resumen financiero de cobros" className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[['Total cobrado', summary?.totalCobrado], ['Cobros de hoy', summary?.cobrosHoy], ['Cobros del mes', summary?.cobrosMes], ['Saldo pendiente', summary?.saldoPendiente]].map(([label, value]) => <article key={label} className="rounded-xl border bg-white p-4 shadow-sm"><h2 className="font-semibold">{label}</h2><p className="mt-2 text-lg font-bold">{value ? money(value) : 'Cargando…'}</p></article>)}</section>}
    {!isAdmin && <p className="mb-4 rounded border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950">Se muestran los cobros registrados por tu cuenta. El resumen financiero general está reservado a administración.</p>}
    <section className="rounded-xl border bg-white p-5 shadow-sm"><h2 className="mb-4 text-xl font-bold">Operaciones registradas</h2>
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><label>Buscar cobro, venta o cliente<input className="mt-1 block w-full rounded border px-3 py-2" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} placeholder="COB-000001" /></label><label>Método<select className="mt-1 block w-full rounded border px-3 py-2" value={method} onChange={(event) => { setMethod(event.target.value as PaymentMethod | ''); setPage(1) }}><option value="">Todos</option>{Object.entries(methodNames).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label><label>Desde<input type="date" className="mt-1 block w-full rounded border px-3 py-2" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1) }} /></label><label>Hasta<input type="date" className="mt-1 block w-full rounded border px-3 py-2" value={to} onChange={(event) => { setTo(event.target.value); setPage(1) }} /></label></div>
      {error && <p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">{error}</p>}
      {!resultPage ? <p role="status">Cargando historial…</p> : resultPage.data.length === 0 ? <p className="rounded bg-slate-50 p-5 text-slate-600">No hay cobros que coincidan con esos filtros.</p> : <>
        <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead><tr className="border-b text-slate-600"><th className="p-3">Cobro</th><th className="p-3">Venta / cliente</th><th className="p-3">Fecha</th><th className="p-3">Métodos</th><th className="p-3">Total</th><th className="p-3">Responsable</th><th className="p-3">Detalle</th></tr></thead><tbody>{resultPage.data.map((operation) => <Fragment key={operation.id}><tr className="border-b"><td className="p-3 font-bold">{operation.numeroCobro}</td><td className="p-3"><Link to={`/admin/caja/ventas/${operation.venta.id}`} className="font-semibold text-blue-700 underline">{operation.venta.numeroVenta}</Link><span className="block text-slate-600">{operation.venta.cliente?.name ?? 'Sin cliente'}</span></td><td className="p-3">{date(operation.fechaRegistro)}</td><td className="p-3">{operation.metodosPago.map((item) => methodNames[item]).join(' + ')}</td><td className="p-3 font-semibold">{money(operation.totalCobrado)}</td><td className="p-3">{operation.usuarioRegistro.displayName ?? 'Empleado'}</td><td className="p-3"><button className="font-semibold text-blue-700 underline" onClick={() => setExpanded((current) => current === operation.id ? null : operation.id)}>{expanded === operation.id ? 'Ocultar' : 'Ver detalle'}</button></td></tr>{expanded === operation.id && <tr className="border-b bg-slate-50"><td colSpan={7} className="p-4"><div className="grid gap-3 sm:grid-cols-2">{operation.pagos.map((payment) => <article key={payment.id} className="rounded border bg-white p-3"><p className="font-semibold">{methodNames[payment.metodoPago]} · {money(payment.monto)}</p>{payment.referencia && <p>Referencia: {payment.referencia}</p>}{payment.entidadBancaria && <p>Banco/procesador: {payment.entidadBancaria}</p>}<p className="text-sm text-slate-600">Registró: {payment.usuarioRegistro.displayName ?? 'Empleado'} · {date(payment.fechaRegistro)}</p>{payment.observaciones && <p className="text-sm">{payment.observaciones}</p>}</article>)}</div>{Number(operation.efectivoRecibido) > 0 && <p className="mt-3 text-sm">Efectivo recibido: {money(operation.efectivoRecibido)} · Cambio: {money(operation.cambioEntregado)}</p>}{operation.observaciones && <p className="mt-2 text-sm">Observaciones: {operation.observaciones}</p>}</td></tr>}</Fragment>)}</tbody></table></div>
        <div className="mt-4 flex items-center justify-between gap-3"><p className="text-sm text-slate-600">{resultPage.pagination.total} registros · página {resultPage.pagination.page} de {resultPage.pagination.totalPages}</p><div className="flex gap-2"><button className="rounded border px-3 py-2 disabled:opacity-50" disabled={pageNumber <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>Anterior</button><button className="rounded border px-3 py-2 disabled:opacity-50" disabled={pageNumber >= resultPage.pagination.totalPages} onClick={() => setPage((current) => current + 1)}>Siguiente</button></div></div>
      </>}
    </section>
  </div></main>
}
