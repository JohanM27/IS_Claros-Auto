import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import { downloadCashClosePdf, downloadCashHistoryExport, getCashArqueoHistory, getCashDifferenceHistory, getCashIntegrity, getCashMovementHistory, getCashSessionDetail, getCashSessionHistory, type CashArqueo, type CashDifference, type CashHistoryFilters, type CashIntegrity, type CashMovement, type CashPage, type CashSession, type CashSessionDetail } from '../services/api'

type Tab = 'sesiones' | 'movimientos' | 'arqueos' | 'diferencias'
const money = (value: string) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', minimumFractionDigits: 2 }).format(Number(value))
const dateTime = (value: string | null) => value ? new Intl.DateTimeFormat('es-HN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Tegucigalpa' }).format(new Date(value)) : '—'
const localDate = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa' }).format(date)
const dayRange = (days: number) => {
  const today = new Date()
  const end = localDate(today)
  const startDate = new Date(`${end}T12:00:00-06:00`)
  startDate.setDate(startDate.getDate() - days)
  const start = localDate(startDate)
  return { desde: `${start}T00:00:00-06:00`, hasta: `${end}T23:59:59.999-06:00` }
}

export function CashHistoryPage() {
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const token = session?.access_token
  const allowed = employee?.role === 'ADMINISTRADOR' || employee?.role === 'RECEPCIONISTA'
  const [tab, setTab] = useState<Tab>('sesiones')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [filters, setFilters] = useState<CashHistoryFilters>({ orden: 'reciente' })
  const [draft, setDraft] = useState({ desde: '', hasta: '', numeroSesion: '', usuarioId: '', estado: '', tipoMovimiento: '', concepto: '', resultado: '', referencia: '' })
  const [rows, setRows] = useState<CashPage<CashSession | CashMovement | CashArqueo | CashDifference> | null>(null)
  const [detail, setDetail] = useState<CashSessionDetail | null>(null)
  const [integrity, setIntegrity] = useState<CashIntegrity | null>(null)
  const [integrityBusy, setIntegrityBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!token || !allowed) return
    let active = true
    const fetchHistory = tab === 'sesiones' ? getCashSessionHistory(token, page, pageSize, filters)
      : tab === 'movimientos' ? getCashMovementHistory(token, page, pageSize, filters)
        : tab === 'arqueos' ? getCashArqueoHistory(token, page, pageSize, filters)
          : getCashDifferenceHistory(token, page, pageSize, filters)
    void fetchHistory.then((response) => { if (active) setRows(response) }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'No se pudo cargar el historial.') })
    return () => { active = false }
  }, [allowed, filters, page, pageSize, tab, token])

  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session) return <Navigate to="/login" replace state={{ from: { pathname: '/admin/caja/historial' } }} />
  if (employeeLoading) return <main className="p-10 text-center">Verificando permisos…</main>
  if (!allowed) return <main role="alert" className="p-10 text-center">Esta cuenta no tiene permiso para consultar el historial de caja.</main>

  function applyFilters(next: Partial<CashHistoryFilters> = {}) {
    const merged: CashHistoryFilters = {
      desde: draft.desde ? `${draft.desde}T00:00:00-06:00` : undefined,
      hasta: draft.hasta ? `${draft.hasta}T23:59:59.999-06:00` : undefined,
      numeroSesion: draft.numeroSesion.trim() || undefined,
      usuarioId: employee?.role === 'ADMINISTRADOR' ? draft.usuarioId.trim() || undefined : undefined,
      estado: tab === 'sesiones' ? (draft.estado as CashHistoryFilters['estado'] || undefined) : undefined,
      tipoMovimiento: tab === 'movimientos' ? (draft.tipoMovimiento as CashHistoryFilters['tipoMovimiento'] || undefined) : undefined,
      concepto: tab === 'movimientos' ? (draft.concepto as CashHistoryFilters['concepto'] || undefined) : undefined,
      resultado: tab === 'arqueos' || tab === 'diferencias' ? (draft.resultado as CashHistoryFilters['resultado'] || undefined) : undefined,
      referencia: tab === 'movimientos' ? draft.referencia.trim() || undefined : undefined,
      orden: filters.orden ?? 'reciente', ...next,
    }
    setFilters(merged); setPage(1)
  }

  async function openDetail(id: string) {
    if (!token) return
    try { setDetail(await getCashSessionDetail(token, id)); setError('') }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo cargar el detalle de la sesión.') }
  }

  async function runIntegrity() {
    if (!token) return
    setIntegrityBusy(true); setError('')
    try { setIntegrity(await getCashIntegrity(token)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo revisar la integridad.') }
    finally { setIntegrityBusy(false) }
  }

  const tabs: [Tab, string][] = [['sesiones', 'Sesiones'], ['movimientos', 'Movimientos'], ['arqueos', 'Arqueos'], ['diferencias', 'Diferencias']]
  const pagination = rows?.pagination
  return <main className="min-h-screen bg-slate-50 px-5 py-8 text-slate-950 sm:px-8">
    <PageMetadata title="Historial de caja" description="Historial de sesiones, movimientos, arqueos y diferencias de caja." indexable={false} />
    <div className="mx-auto max-w-7xl">
      <AdminNavigation title="Historial de caja" employee={employee} onSignOut={() => void signOut()} />
      <div className="mb-5"><Link to="/admin/caja" className="font-semibold text-blue-800 underline">← Volver a caja</Link></div>
      {error && <p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">{error}</p>}
      <section className="rounded-xl border bg-white p-5 shadow-sm">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-2xl font-bold">Historial completo</h2><p className="mt-1 text-sm text-slate-600">Fechas y horas mostradas en America/Tegucigalpa. Los saldos no reconstruibles aparecen como —.</p></div><div className="flex flex-wrap gap-2">{employee?.role === 'ADMINISTRADOR' && <><button type="button" onClick={() => void downloadCashHistoryExport(token!, tab, 'xlsx', filters).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'No se pudo exportar.'))} className="rounded border px-3 py-2 font-semibold">Excel XLSX</button><button type="button" onClick={() => void downloadCashHistoryExport(token!, tab, 'pdf', filters).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'No se pudo exportar.'))} className="rounded border px-3 py-2 font-semibold">PDF</button><button type="button" onClick={() => void runIntegrity()} disabled={integrityBusy} className="rounded border border-blue-700 px-4 py-2 font-semibold text-blue-800 disabled:opacity-50">{integrityBusy ? 'Revisando…' : 'Revisar integridad'}</button></>}</div></div>
        <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Tipo de historial">{tabs.map(([value, label]) => <button key={value} role="tab" aria-selected={tab === value} onClick={() => { setTab(value); setPage(1); setDetail(null) }} className={`rounded px-4 py-2 font-semibold ${tab === value ? 'bg-blue-700 text-white' : 'border hover:bg-slate-50'}`}>{label}</button>)}</div>
        <form className="grid gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-4" onSubmit={(event) => { event.preventDefault(); applyFilters() }}>
          <label className="text-sm font-semibold">Desde<input type="date" value={draft.desde} onChange={(event) => setDraft({ ...draft, desde: event.target.value })} className="mt-1 min-h-10 w-full rounded border bg-white px-2" /></label>
          <label className="text-sm font-semibold">Hasta<input type="date" value={draft.hasta} onChange={(event) => setDraft({ ...draft, hasta: event.target.value })} className="mt-1 min-h-10 w-full rounded border bg-white px-2" /></label>
          <label className="text-sm font-semibold">Número de sesión<input value={draft.numeroSesion} onChange={(event) => setDraft({ ...draft, numeroSesion: event.target.value })} maxLength={20} className="mt-1 min-h-10 w-full rounded border bg-white px-2" /></label>
          {employee?.role === 'ADMINISTRADOR' && <label className="text-sm font-semibold">ID del responsable<input value={draft.usuarioId} onChange={(event) => setDraft({ ...draft, usuarioId: event.target.value })} className="mt-1 min-h-10 w-full rounded border bg-white px-2" /></label>}
          {tab === 'sesiones' && <label className="text-sm font-semibold">Estado<select value={draft.estado} onChange={(event) => setDraft({ ...draft, estado: event.target.value })} className="mt-1 min-h-10 w-full rounded border bg-white px-2"><option value="">Todos</option><option value="ABIERTA">Abierta</option><option value="CERRADA">Cerrada</option></select></label>}
          {tab === 'movimientos' && <><label className="text-sm font-semibold">Tipo<select value={draft.tipoMovimiento} onChange={(event) => setDraft({ ...draft, tipoMovimiento: event.target.value })} className="mt-1 min-h-10 w-full rounded border bg-white px-2"><option value="">Todos</option><option value="INGRESO">Ingreso</option><option value="EGRESO">Egreso</option></select></label><label className="text-sm font-semibold">Concepto<select value={draft.concepto} onChange={(event) => setDraft({ ...draft, concepto: event.target.value })} className="mt-1 min-h-10 w-full rounded border bg-white px-2"><option value="">Todos</option>{['COBRO_VENTA', 'COBRO_ABONO', 'RETIRO_EFECTIVO', 'DEPOSITO_BANCARIO', 'EGRESO_OPERATIVO'].map((item) => <option key={item}>{item}</option>)}</select></label><label className="text-sm font-semibold">Referencia<input value={draft.referencia} onChange={(event) => setDraft({ ...draft, referencia: event.target.value })} maxLength={150} className="mt-1 min-h-10 w-full rounded border bg-white px-2" /></label></>}
          {(tab === 'arqueos' || tab === 'diferencias') && <label className="text-sm font-semibold">Resultado<select value={draft.resultado} onChange={(event) => setDraft({ ...draft, resultado: event.target.value })} className="mt-1 min-h-10 w-full rounded border bg-white px-2"><option value="">Todos</option><option value="FALTANTE">Faltante</option><option value="SOBRANTE">Sobrante</option></select></label>}
          <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-4"><button className="min-h-10 rounded bg-blue-700 px-4 font-semibold text-white">Aplicar filtros</button><button type="button" onClick={() => { setDraft({ desde: '', hasta: '', numeroSesion: '', usuarioId: '', estado: '', tipoMovimiento: '', concepto: '', resultado: '', referencia: '' }); setFilters({ orden: 'reciente' }); setPage(1) }} className="min-h-10 rounded border px-4 font-semibold">Limpiar</button><span className="ml-auto text-sm text-slate-600">Atajos de período:</span>{[['Hoy', 0], ['7 días', 6], ['30 días', 29]].map(([label, days]) => <button key={label} type="button" onClick={() => applyFilters(dayRange(Number(days)))} className="min-h-10 rounded border bg-white px-3 text-sm font-semibold">{label}</button>)}</div>
        </form>
        {!rows && <p role="status" className="mt-4">Cargando historial…</p>}
        <div className="mt-5 overflow-x-auto">
          {tab === 'sesiones' && <table className="w-full min-w-[1050px] text-left text-sm"><thead><tr className="border-b text-slate-600">{['Sesión', 'Apertura', 'Cierre', 'Abrió', 'Cerró', 'Fondo', 'Ingresos', 'Egresos', 'Esperado', 'Contado', 'Diferencia', 'Estado', ''].map((x) => <th key={x} className="p-2">{x}</th>)}</tr></thead><tbody>{(rows?.data as CashSession[] | undefined)?.map((row) => <tr key={row.id} className="border-b"><td className="p-2 font-semibold">{row.numeroSesion}</td><td className="p-2">{dateTime(row.fechaApertura)}</td><td className="p-2">{dateTime(row.fechaCierre)}</td><td className="p-2">{row.usuarioApertura.displayName ?? row.usuarioApertura.userId}</td><td className="p-2">{row.usuarioCierre?.displayName ?? '—'}</td><td className="p-2">{money(row.fondoInicial)}</td><td className="p-2">{money(row.ingresos)}</td><td className="p-2">{money(row.egresos)}</td><td className="p-2">{money(row.estado === 'CERRADA' ? row.saldoEsperadoCierre : row.saldoEsperado)}</td><td className="p-2">{row.efectivoContadoCierre ? money(row.efectivoContadoCierre) : '—'}</td><td className="p-2">{row.diferenciaCierre && Number(row.diferenciaCierre) !== 0 ? money(row.diferenciaCierre) : '—'}</td><td className="p-2">{row.estado}</td><td className="p-2"><button onClick={() => void openDetail(row.id)} className="font-semibold text-blue-800 underline">Detalle</button></td></tr>)}</tbody></table>}
          {tab === 'movimientos' && <table className="w-full min-w-[950px] text-left text-sm"><thead><tr className="border-b text-slate-600">{['Fecha', 'Sesión', 'Tipo', 'Concepto', 'Importe', 'Saldo ant.', 'Saldo post.', 'Venta', 'Cobro', 'Usuario', 'Referencia / notas'].map((x) => <th key={x} className="p-2">{x}</th>)}</tr></thead><tbody>{(rows?.data as CashMovement[] | undefined)?.map((row) => <tr key={row.id} className="border-b"><td className="p-2">{dateTime(row.fechaRegistro)}</td><td className="p-2">{row.sesion.numeroSesion}</td><td className="p-2">{row.tipoMovimiento}</td><td className="p-2">{row.concepto}</td><td className="p-2">{money(row.monto)}</td><td className="p-2">{row.saldoAnterior ? money(row.saldoAnterior) : '—'}</td><td className="p-2">{row.saldoPosterior ? money(row.saldoPosterior) : '—'}</td><td className="p-2">{row.venta ? <Link className="text-blue-800 underline" to={`/admin/ventas/${row.venta.id}`}>{row.venta.numeroVenta}</Link> : '—'}</td><td className="p-2">{row.operacionCobro?.numeroCobro ?? '—'}</td><td className="p-2">{row.usuarioRegistro.displayName ?? row.usuarioRegistro.userId}</td><td className="p-2">{[row.referencia, row.observaciones].filter(Boolean).join(' · ') || '—'}</td></tr>)}</tbody></table>}
          {tab === 'arqueos' && <table className="w-full min-w-[850px] text-left text-sm"><thead><tr className="border-b text-slate-600">{['Arqueo', 'Fecha', 'Sesión', 'Responsable', 'Esperado', 'Contado', 'Diferencia', 'Resultado'].map((x) => <th key={x} className="p-2">{x}</th>)}</tr></thead><tbody>{(rows?.data as CashArqueo[] | undefined)?.map((row) => <tr key={row.id} className="border-b"><td className="p-2 font-semibold">{row.numeroArqueo}</td><td className="p-2">{dateTime(row.fechaRegistro)}</td><td className="p-2">{row.sesion.numeroSesion}</td><td className="p-2">{row.usuarioRegistro.displayName ?? row.usuarioRegistro.userId}</td><td className="p-2">{money(row.saldoEsperado)}</td><td className="p-2">{money(row.efectivoContado)}</td><td className="p-2">{money(row.diferencia)}</td><td className="p-2">{row.resultado}</td></tr>)}</tbody></table>}
          {tab === 'diferencias' && <table className="w-full min-w-[850px] text-left text-sm"><thead><tr className="border-b text-slate-600">{['Tipo', 'Fecha', 'Sesión', 'Responsable', 'Esperado', 'Contado', 'Diferencia', 'Resultado', 'Autorizó', 'Observaciones'].map((x) => <th key={x} className="p-2">{x}</th>)}</tr></thead><tbody>{(rows?.data as CashDifference[] | undefined)?.map((row, index) => <tr key={`${row.tipo}-${row.sesionCajaId}-${row.fecha}-${index}`} className="border-b"><td className="p-2">{row.tipo === 'CIERRE' ? 'Cierre definitivo' : 'Arqueo'}</td><td className="p-2">{dateTime(row.fecha)}</td><td className="p-2">{row.sesion}</td><td className="p-2">{row.responsable ?? '—'}</td><td className="p-2">{money(row.saldoEsperado)}</td><td className="p-2">{money(row.efectivoContado)}</td><td className="p-2">{money(row.diferencia)}</td><td className="p-2">{row.resultado}</td><td className="p-2">{row.autorizadoPor ?? '—'}</td><td className="p-2">{row.observaciones ?? '—'}</td></tr>)}</tbody></table>}
          {rows?.data.length === 0 && <p className="rounded bg-slate-50 p-4 text-slate-600">No hay registros con estos filtros.</p>}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4"><label className="text-sm">Registros por página <select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1) }} className="ml-2 rounded border px-2 py-2">{[10, 25, 50, 100].map((size) => <option key={size}>{size}</option>)}</select></label><div className="flex items-center gap-3"><button disabled={page <= 1 || !rows} onClick={() => setPage(page - 1)} className="rounded border px-3 py-2 disabled:opacity-40">Anterior</button><span className="text-sm">Página {page} de {Math.max(1, pagination?.totalPages ?? 1)} · {pagination?.total ?? 0} registros</span><button disabled={page >= (pagination?.totalPages ?? 1) || !rows} onClick={() => setPage(page + 1)} className="rounded border px-3 py-2 disabled:opacity-40">Siguiente</button><button onClick={() => setFilters({ ...filters, orden: filters.orden === 'antiguo' ? 'reciente' : 'antiguo' })} className="rounded border px-3 py-2">Orden: {filters.orden === 'antiguo' ? 'antiguo → reciente' : 'reciente → antiguo'}</button></div></div>
      </section>
      {detail && <section className="mt-5 rounded-xl border bg-white p-5 shadow-sm"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-bold text-blue-700">Sesión {detail.numeroSesion}</p><h2 className="text-xl font-bold">Detalle histórico · {detail.estado}</h2></div><div className="flex gap-3">{detail.estado === 'CERRADA' && <button type="button" onClick={() => token && void downloadCashClosePdf(token, detail.id, 'carta')} className="rounded border px-3 py-2 font-semibold text-blue-800">Descargar comprobante PDF</button>}<button onClick={() => setDetail(null)} className="rounded border px-3 py-2 font-semibold">Cerrar detalle</button></div></div><dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[['Abrió', detail.usuarioApertura.displayName ?? detail.usuarioApertura.userId], ['Apertura', dateTime(detail.fechaApertura)], ['Cerró', detail.usuarioCierre?.displayName ?? '—'], ['Cierre', dateTime(detail.fechaCierre)], ['Fondo inicial', money(detail.fondoInicial)], ['Ingresos', money(detail.ingresos)], ['Egresos', money(detail.egresos)], ['Saldo esperado', money(detail.estado === 'CERRADA' ? detail.saldoEsperadoCierre : detail.saldoEsperado)], ['Contado', detail.efectivoContadoCierre ? money(detail.efectivoContadoCierre) : '—'], ['Diferencia', detail.diferenciaCierre ? money(detail.diferenciaCierre) : '—'], ['Autorizó diferencia', detail.usuarioAutorizacionCierre?.displayName ?? '—'], ['Notas de apertura/cierre', [detail.observacionesApertura, detail.observacionesCierre].filter(Boolean).join(' · ') || '—']].map(([label, value]) => <div key={label}><dt className="text-sm text-slate-600">{label}</dt><dd className="font-semibold">{value}</dd></div>)}</dl><h3 className="mt-6 font-bold">Conteo inicial y final</h3>{detail.conteosEfectivo.length ? <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{detail.conteosEfectivo.map((item, index) => <li key={`${item.tipoConteo}-${item.denominacion}-${index}`} className="rounded bg-slate-50 p-2">{item.tipoConteo} · HNL {item.denominacion} × {item.cantidad} = {money(item.subtotal)}</li>)}</ul> : <p className="mt-2 text-slate-600">Sin conteos por denominación.</p>}<h3 className="mt-6 font-bold">Movimientos relacionados (máximo 100)</h3><div className="mt-2 overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead><tr className="border-b"><th className="p-2">Fecha</th><th className="p-2">Tipo / concepto</th><th className="p-2">Importe</th><th className="p-2">Referencia</th><th className="p-2">Registró</th></tr></thead><tbody>{detail.movimientos.map((item) => <tr key={item.id} className="border-b"><td className="p-2">{dateTime(item.fechaRegistro)}</td><td className="p-2">{item.tipoMovimiento} · {item.concepto}</td><td className="p-2">{money(item.monto)}</td><td className="p-2">{item.venta ? <Link to={`/admin/ventas/${item.venta.id}`} className="text-blue-800 underline">{item.venta.numeroVenta}</Link> : item.operacionCobro?.numeroCobro ?? item.referencia ?? '—'}</td><td className="p-2">{item.usuarioRegistro.displayName ?? item.usuarioRegistro.userId}</td></tr>)}</tbody></table></div><h3 className="mt-6 font-bold">Arqueos</h3><ul className="mt-2 space-y-2">{detail.arqueos.map((item) => <li key={item.id} className="rounded bg-slate-50 p-3">{dateTime(item.fechaRegistro)} · {item.resultado} · Esperado {money(item.saldoEsperado)} · Contado {money(item.efectivoContado)} · Diferencia {money(item.diferencia)}</li>)}</ul></section>}
      {integrity && <section className="mt-5 rounded-xl border bg-white p-5 shadow-sm"><div className="flex justify-between gap-4"><div><h2 className="text-xl font-bold">Auditoría de integridad</h2><p className="mt-1 text-sm text-slate-600">Solo lectura. El sistema no corrige registros automáticamente. Revisadas hasta {integrity.limiteSesionesRevisadas} sesiones. Control de efectivo desde {dateTime(integrity.fechaInicioControlEfectivo)}.</p></div><button onClick={() => setIntegrity(null)} className="h-fit rounded border px-3 py-2">Cerrar</button></div>{integrity.inconsistencias.length === 0 ? <p className="mt-4 rounded bg-green-50 p-3 text-green-900">No se encontraron inconsistencias dentro de los límites revisados.</p> : <ul className="mt-4 space-y-2">{integrity.inconsistencias.map((item, index) => <li key={`${item.tipo}-${item.id ?? item.referencia}-${index}`} className="rounded border border-amber-300 bg-amber-50 p-3"><strong>{item.tipo}</strong>{item.id && ` · ${item.id}`}{item.referencia && ` · Referencia: ${item.referencia}`}{item.fecha && ` · ${dateTime(item.fecha)}`}{item.monto && ` · HNL ${item.monto}`}{item.detalle && ` · ${item.detalle}`}</li>)}</ul>}</section>}
    </div>
  </main>
}
