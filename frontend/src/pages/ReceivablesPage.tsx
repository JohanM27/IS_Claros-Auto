import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import {
  authorizeSaleCredit, getCustomerReceivables, getReceivables, getReceivablesAging,
  getReceivablesAlerts, getReceivablesSummary, updateSaleDueDate,
  type Receivable, type ReceivablesPage,
} from '../services/api'

const money = (value: string | number) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', minimumFractionDigits: 2 }).format(Number(value))
const dateLabel = (value: string | null) => value ? new Intl.DateTimeFormat('es-HN', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`)) : 'Sin vencimiento'
const vencimientoLabel: Record<string, string> = { SIN_VENCIMIENTO: 'Sin vencimiento', POR_VENCER: 'Por vencer', VENCE_HOY: 'Vence hoy', VENCIDA: 'Vencida', AL_DIA: 'Al día' }

export function ReceivablesPage() {
  const { clienteId } = useParams()
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const token = session?.access_token
  const [list, setList] = useState<ReceivablesPage | null>(null)
  const [detail, setDetail] = useState<Awaited<ReturnType<typeof getCustomerReceivables>> | null>(null)
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof getReceivablesSummary>> | null>(null)
  const [aging, setAging] = useState<Record<string, { cantidad: number; saldo: string }>>({})
  const [alerts, setAlerts] = useState<Array<Receivable & { tipo: string }>>([])
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [condition, setCondition] = useState('')
  const [sort, setSort] = useState<'SALDO_DESC' | 'SALDO_ASC' | 'VENCIMIENTO_ASC' | 'CLIENTE_ASC'>('SALDO_DESC')
  const [period, setPeriod] = useState<'HOY' | 'ULTIMOS_7' | 'ULTIMOS_30' | 'MES_ACTUAL' | 'PERSONALIZADO'>('MES_ACTUAL')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const isAdmin = employee?.role === 'ADMINISTRADOR'

  const refresh = useCallback(async () => {
    if (!token) return
    setBusy(true); setError('')
    try {
      if (clienteId) {
        setDetail(await getCustomerReceivables(token, clienteId))
        return
      }
      const [rows, alertRows, ages] = await Promise.all([
        getReceivables(token, { q, vencimiento: status ? status as Receivable['estadoVencimiento'] : undefined, condicionPago: condition ? condition as 'CONTADO' | 'CREDITO' : undefined, orden: sort, page, pageSize: 25 }),
        getReceivablesAlerts(token), getReceivablesAging(token),
      ])
      setList(rows); setAlerts(alertRows); setAging(ages)
      if (isAdmin && (period !== 'PERSONALIZADO' || (dateFrom && dateTo))) setSummary(await getReceivablesSummary(token, { periodo: period, ...(period === 'PERSONALIZADO' ? { desde: dateFrom, hasta: dateTo } : {}) }))
      else setSummary(null)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo cargar la cartera.') }
    finally { setBusy(false) }
  }, [token, clienteId, q, status, condition, sort, page, isAdmin, period, dateFrom, dateTo])

  useEffect(() => {
    let active = true
    queueMicrotask(() => { if (active) void refresh() })
    return () => { active = false }
  }, [refresh])

  async function changeDueDate(sale: Receivable) {
    if (!token) return
    const newDate = window.prompt(`Fecha de vencimiento para ${sale.numeroVenta} (AAAA-MM-DD):`, sale.fechaVencimiento ?? '')
    if (!newDate) return
    const reason = window.prompt('Motivo obligatorio para la auditoría del vencimiento:')
    if (!reason) return
    try {
      if (sale.condicionPago === 'CREDITO') await updateSaleDueDate(token, sale.id, { fechaVencimiento: newDate, motivo: reason })
      else await authorizeSaleCredit(token, sale.id, { fechaVencimiento: newDate, motivo: reason })
      await refresh()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo guardar el vencimiento.') }
  }

  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session) return <Navigate to="/login" replace state={{ from: { pathname: clienteId ? `/admin/caja/cuentas-por-cobrar/clientes/${clienteId}` : '/admin/caja/cuentas-por-cobrar' } }} />
  if (employeeLoading) return <main className="p-10 text-center">Verificando permisos…</main>
  if (!employee || employee.role === 'MECANICO') return <main role="alert" className="p-10 text-center">Esta cuenta no tiene permiso para consultar cuentas por cobrar.</main>

  return <main className="min-h-screen bg-slate-50 px-5 py-8 text-slate-950 sm:px-8">
    <PageMetadata title={clienteId ? 'Estado de cuenta del cliente' : 'Cuentas por cobrar'} description="Saldos pendientes derivados de las ventas confirmadas de Claros Auto." indexable={false} />
    <div className="mx-auto max-w-7xl">
      <AdminNavigation title={clienteId ? 'Estado de cuenta' : 'Cuentas por cobrar'} employee={employee} onSignOut={() => void signOut()} />
      <div className="mb-5 flex flex-wrap justify-between gap-3"><Link className="font-semibold text-blue-700 underline" to={clienteId ? '/admin/caja/cuentas-por-cobrar' : '/admin/caja'}>← {clienteId ? 'Volver a la cartera' : 'Volver a caja'}</Link><button type="button" onClick={() => void refresh()} disabled={busy} className="rounded border bg-white px-3 py-2 font-semibold">{busy ? 'Actualizando…' : 'Actualizar cartera'}</button></div>
      {error && <p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">{error}</p>}
      {clienteId && detail ? <>
        <section className="mb-5 rounded-xl border bg-white p-5 shadow-sm"><h2 className="text-2xl font-bold">{detail.cliente.name}</h2><p>{detail.cliente.phone}{detail.cliente.email ? ` · ${detail.cliente.email}` : ''}</p><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[
          ['Ventas confirmadas', String(detail.resumen.ventasConfirmadas)], ['Total vendido', money(detail.resumen.totalVendido)], ['Total pagado histórico', money(detail.resumen.totalPagado)], ['Saldo actual pendiente', money(detail.resumen.saldoPendiente)], ['Saldo vencido', money(detail.resumen.saldoVencido)], ['Ventas pendientes', String(detail.resumen.ventasPendientes)], ['Ventas pagadas', String(detail.resumen.ventasPagadas)], ['Último pago', detail.resumen.ultimoPago ? new Intl.DateTimeFormat('es-HN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Tegucigalpa' }).format(new Date(detail.resumen.ultimoPago)) : 'Sin pagos'],
        ].map(([label, value]) => <div key={label} className="rounded border bg-slate-50 p-3"><p className="text-sm text-slate-600">{label}</p><p className="text-lg font-bold">{value}</p></div>)}</div></section>
        <section className="mb-5 rounded-xl border bg-white p-5"><h2 className="text-xl font-bold">Ventas con saldo</h2>{detail.ventasPendientes.length ? <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead><tr className="border-b"><th className="p-2">Venta</th><th className="p-2">Condición</th><th className="p-2">Vencimiento</th><th className="p-2">Estado</th><th className="p-2">Saldo</th><th className="p-2">Acción</th></tr></thead><tbody>{detail.ventasPendientes.map((sale) => <tr key={sale.id} className="border-b"><td className="p-2"><Link className="font-semibold text-blue-700 underline" to={`/admin/caja/ventas/${sale.id}`}>{sale.numeroVenta}</Link><div>{sale.tipoVenta.replaceAll('_', ' ')}</div></td><td className="p-2">{sale.condicionPago}</td><td className="p-2">{dateLabel(sale.fechaVencimiento)}</td><td className="p-2">{vencimientoLabel[sale.estadoVencimiento]}</td><td className="p-2 font-semibold">{money(sale.saldoPendiente)}</td><td className="p-2"><Link className="rounded bg-blue-700 px-3 py-2 font-semibold text-white" to={`/admin/caja/ventas/${sale.id}/cobrar`}>Registrar abono en caja</Link>{isAdmin && <button className="ml-2 underline" onClick={() => void changeDueDate(sale)}>{sale.condicionPago === 'CREDITO' ? 'Cambiar vencimiento' : 'Autorizar crédito'}</button>}</td></tr>)}</tbody></table></div> : <p className="mt-3 text-slate-600">El cliente no tiene ventas pendientes. El historial de operaciones permanece en el registro de ventas.</p>}</section>
        <section className="rounded-xl border bg-white p-5"><h2 className="text-xl font-bold">Historial de abonos</h2>{detail.historialAbonos.length ? <div className="mt-3 space-y-3">{detail.historialAbonos.map((payment) => <article key={payment.id} className="rounded border bg-slate-50 p-3"><p className="font-semibold">{payment.numeroCobro} · {payment.numeroVenta} · {money(payment.totalCobrado)} · {new Intl.DateTimeFormat('es-HN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Tegucigalpa' }).format(new Date(payment.fechaRegistro))}</p><p>{payment.pagos.map((line) => `${line.metodoPago.replaceAll('_', ' ')} ${money(line.monto)}${line.referencia ? ` (Ref. ${line.referencia})` : ''}`).join(' · ')}</p><p className="text-sm text-slate-600">{payment.usuarioRegistro.displayName ?? 'Empleado'}{payment.observaciones ? ` · ${payment.observaciones}` : ''}</p></article>)}</div> : <p className="mt-3 text-slate-600">No hay abonos registrados.</p>}</section>
        <section className="mt-5 rounded-xl border bg-white p-5"><h2 className="text-xl font-bold">Autorizaciones y cambios de crédito</h2>{detail.historialCredito.length ? <div className="mt-3 space-y-3">{detail.historialCredito.map((audit) => <article key={audit.id} className="rounded border bg-slate-50 p-3"><p className="font-semibold">{audit.numeroVenta} · {audit.accion.replaceAll('_', ' ')} · {new Intl.DateTimeFormat('es-HN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Tegucigalpa' }).format(new Date(audit.fechaCambio))}</p><p>Vencimiento anterior: {dateLabel(audit.fechaVencimientoAnterior)} · nuevo: {dateLabel(audit.fechaVencimientoNueva)}</p><p className="text-sm text-slate-600">{audit.usuario.displayName ?? 'Administrador'} · {audit.motivo}</p></article>)}</div> : <p className="mt-3 text-slate-600">No hay autorizaciones ni cambios de vencimiento registrados.</p>}</section>
      </> : !clienteId && list ? <>
        {isAdmin && <section className="mb-5 rounded-xl border bg-white p-4"><label>Período de cobros<select value={period} onChange={(event) => setPeriod(event.target.value as typeof period)} className="ml-2 rounded border px-3 py-2"><option value="HOY">Hoy</option><option value="ULTIMOS_7">Últimos 7 días</option><option value="ULTIMOS_30">Últimos 30 días</option><option value="MES_ACTUAL">Mes actual</option><option value="PERSONALIZADO">Rango personalizado</option></select></label>{period === 'PERSONALIZADO' && <div className="mt-3 flex flex-wrap gap-3"><label>Desde<input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} className="ml-2 rounded border px-3 py-2" /></label><label>Hasta<input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} className="ml-2 rounded border px-3 py-2" /></label></div>}{summary && <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[
          ['Saldo pendiente actual', money(summary.saldoPendiente)], ['Saldo a clientes identificados', money(summary.saldoAsignadoAClientes)], ['Saldo vencido actual', money(summary.saldoVencido)], ['Saldo a crédito', money(summary.saldoCredito)], ['Por vencer en 7 días', money(summary.porVencer)], ['Vence hoy', money(summary.venceHoy)], ['Ventas sin cliente', String(summary.sinCliente)], ['Cobros en período seleccionado', money(summary.cobrosPeriodo)],
        ].map(([label, value]) => <article key={label} className="rounded-xl border bg-slate-50 p-4"><p className="text-sm text-slate-600">{label}</p><p className="mt-1 text-xl font-bold">{value}</p></article>)}</div>}{period === 'PERSONALIZADO' && (!dateFrom || !dateTo) && <p className="mt-2 text-sm text-slate-600">Indica ambas fechas para consultar los cobros del rango. Los saldos actuales no se filtran por fecha.</p>}</section>}
        {isAdmin && summary && <section className="mb-5 rounded-xl border bg-white p-5"><h2 className="text-xl font-bold">Clientes con mayor saldo pendiente</h2>{summary.principalesClientes.length ? <ol className="mt-3 grid gap-2 md:grid-cols-2">{summary.principalesClientes.slice(0, 10).map((customer, index) => <li key={customer.clienteId} className="flex items-center justify-between gap-3 rounded border bg-slate-50 p-3"><span><strong>{index + 1}. </strong><Link className="font-semibold text-blue-700 underline" to={`/admin/caja/cuentas-por-cobrar/clientes/${customer.clienteId}`}>{customer.cliente}</Link><span className="ml-2 text-sm text-slate-600">{customer.ventasPendientes} ventas</span></span><strong>{money(customer.saldoPendiente)}</strong></li>)}</ol> : <p className="mt-2 text-slate-600">No hay clientes con saldo pendiente.</p>}</section>}
        <section className="mb-5 rounded-xl border bg-white p-5"><h2 className="text-xl font-bold">Alertas internas</h2>{alerts.length ? <ul className="mt-3 grid gap-2 md:grid-cols-2">{alerts.slice(0, 12).map((alert, index) => <li key={`${alert.id}-${alert.tipo}-${index}`} className={`rounded border p-3 ${alert.tipo === 'VENCIDA' ? 'border-red-200 bg-red-50' : 'border-amber-200 bg-amber-50'}`}><Link className="font-semibold underline" to={alert.clienteId ? `/admin/caja/cuentas-por-cobrar/clientes/${alert.clienteId}` : `/admin/caja/ventas/${alert.id}`}>{alert.numeroVenta} · {alert.cliente?.name ?? 'Sin cliente'}</Link><p>{alert.tipo.replaceAll('_', ' ')} · saldo {money(alert.saldoPendiente)}{alert.fechaVencimiento ? ` · ${dateLabel(alert.fechaVencimiento)}` : ''}</p></li>)}</ul> : <p className="mt-2 text-slate-600">No hay alertas de cartera.</p>}</section>
        <section className="mb-5 rounded-xl border bg-white p-5"><h2 className="text-xl font-bold">Antigüedad de saldos</h2><div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{Object.entries({ SIN_VENCIMIENTO: 'Sin vencimiento', NO_VENCIDO: 'No vencido', DIAS_1_30: '1 a 30 días vencidos', DIAS_31_60: '31 a 60 días vencidos', DIAS_61_90: '61 a 90 días vencidos', MAS_90: 'Más de 90 días vencidos' }).map(([key, label]) => <div key={key} className="rounded border bg-slate-50 p-3"><p>{label}</p><p className="font-bold">{money(aging[key]?.saldo ?? '0')} · {aging[key]?.cantidad ?? 0} ventas</p></div>)}</div></section>
        <section className="rounded-xl border bg-white p-5"><div className="flex flex-wrap items-end gap-3"><label className="min-w-56 flex-1">Buscar cliente o venta<input value={q} onChange={(event) => { setQ(event.target.value); setPage(1) }} className="mt-1 block w-full rounded border px-3 py-2" /></label><label>Vencimiento<select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }} className="mt-1 block rounded border px-3 py-2"><option value="">Todos</option>{Object.entries(vencimientoLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Condición<select value={condition} className="mt-1 block rounded border px-3 py-2" onChange={(event) => { setCondition(event.target.value); setPage(1) }}><option value="">Todas</option><option value="CONTADO">Contado</option><option value="CREDITO">Crédito</option></select></label><label>Ordenar<select value={sort} className="mt-1 block rounded border px-3 py-2" onChange={(event) => setSort(event.target.value as typeof sort)}><option value="SALDO_DESC">Mayor saldo</option><option value="SALDO_ASC">Menor saldo</option><option value="VENCIMIENTO_ASC">Vencimiento próximo</option><option value="CLIENTE_ASC">Cliente A-Z</option></select></label></div>
          {list.data.length ? <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead><tr className="border-b"><th className="p-2">Cliente / venta</th><th className="p-2">Condición</th><th className="p-2">Total</th><th className="p-2">Abonado</th><th className="p-2">Saldo</th><th className="p-2">Vencimiento</th><th className="p-2">Estado</th><th className="p-2">Acciones</th></tr></thead><tbody>{list.data.map((sale) => <tr key={sale.id} className="border-b"><td className="p-2"><Link className="font-semibold text-blue-700 underline" to={sale.clienteId ? `/admin/caja/cuentas-por-cobrar/clientes/${sale.clienteId}` : '#'}>{sale.cliente?.name ?? 'Sin cliente'}</Link><div><Link className="text-blue-700 underline" to={`/admin/caja/ventas/${sale.id}`}>{sale.numeroVenta}</Link></div></td><td className="p-2">{sale.condicionPago}</td><td className="p-2">{money(sale.total)}</td><td className="p-2">{money(sale.totalPagado)}</td><td className="p-2 font-bold">{money(sale.saldoPendiente)}</td><td className="p-2">{dateLabel(sale.fechaVencimiento)}</td><td className="p-2">{vencimientoLabel[sale.estadoVencimiento]}</td><td className="p-2"><Link className="rounded bg-blue-700 px-3 py-2 font-semibold text-white" to={`/admin/caja/ventas/${sale.id}/cobrar`}>Abonar en caja</Link>{isAdmin && <button className="ml-2 whitespace-nowrap underline" onClick={() => void changeDueDate(sale)}>{sale.condicionPago === 'CREDITO' ? 'Vencimiento' : 'Autorizar crédito'}</button>}</td></tr>)}</tbody></table><div className="mt-4 flex items-center justify-between"><span>Página {list.pagination.page} de {list.pagination.totalPages} · {list.pagination.total} cuentas</span><div className="flex gap-2"><button disabled={page <= 1} onClick={() => setPage((current) => current - 1)} className="rounded border px-3 py-2 disabled:opacity-50">Anterior</button><button disabled={page >= list.pagination.totalPages} onClick={() => setPage((current) => current + 1)} className="rounded border px-3 py-2 disabled:opacity-50">Siguiente</button></div></div></div> : <p className="mt-4 text-slate-600">No hay ventas con saldo para estos filtros.</p>}
        </section>
      </> : <p role="status">Cargando información de cartera…</p>}
    </div>
  </main>
}
