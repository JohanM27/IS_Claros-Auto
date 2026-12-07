import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import { downloadCashReport, getCashComparison, getCashReport, type CashComparison, type CashReport } from '../services/api'

const money = (value: string) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', minimumFractionDigits: 2 }).format(Number(value))
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa' }).format(new Date())
const shiftDate = (date: string, days: number) => { const shifted = new Date(`${date}T12:00:00-06:00`); shifted.setUTCDate(shifted.getUTCDate() + days); return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa' }).format(shifted) }

export function CashReportsPage() {
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const token = session?.access_token
  const allowed = employee?.role === 'ADMINISTRADOR' || employee?.role === 'RECEPCIONISTA'
  const [from, setFrom] = useState(today())
  const [to, setTo] = useState(today())
  const [report, setReport] = useState<CashReport | null>(null)
  const [comparison, setComparison] = useState<CashComparison | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    if (!token || !allowed) return
    setBusy(true); setError('')
    try {
      const [nextReport, nextComparison] = await Promise.all([getCashReport(token, { desde: from, hasta: to }), getCashComparison(token, { desde: from, hasta: to })])
      setReport(nextReport); setComparison(nextComparison)
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo cargar el reporte.') }
    finally { setBusy(false) }
  }
  function setPreset(days: number) { const end = today(); setFrom(shiftDate(end, -days)); setTo(end) }
  function setMonthPreset(previous: boolean) {
    const current = today().slice(0, 7)
    const monthStart = new Date(`${current}-01T12:00:00-06:00`)
    if (previous) monthStart.setUTCMonth(monthStart.getUTCMonth() - 1)
    const start = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa' }).format(monthStart).slice(0, 7)
    const end = previous ? shiftDate(`${current}-01`, -1) : today()
    setFrom(`${start}-01`); setTo(previous ? end : today())
  }
  useEffect(() => {
    if (!token || !allowed) return
    let active = true
    void Promise.all([getCashReport(token, { desde: from, hasta: to }), getCashComparison(token, { desde: from, hasta: to })]).then(([nextReport, nextComparison]) => {
      if (active) { setReport(nextReport); setComparison(nextComparison) }
    }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'No se pudo cargar el reporte.') })
    return () => { active = false }
  }, [token, allowed, from, to])
  const maxFlow = useMemo(() => Math.max(1, ...(report?.flujoDiario.flatMap((x) => [Number(x.ingresos), Number(x.egresos)]) ?? [])), [report])
  const paymentMethods = report ? [['Efectivo', report.cobros.efectivo], ['Tarjeta débito', report.cobros.tarjetaDebito], ['Tarjeta crédito', report.cobros.tarjetaCredito], ['Transferencia', report.cobros.transferencia]] as const : []
  const maxPayment = Math.max(1, ...paymentMethods.map(([, value]) => Number(value)))
  const comparisonRows: { label: string; values: CashComparison['ingresos'] }[] = comparison ? [
    { label: 'Ingresos de caja', values: comparison.ingresos },
    { label: 'Egresos de caja', values: comparison.egresos },
    { label: 'Flujo neto', values: comparison.flujoNeto },
  ] : []

  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session) return <Navigate to="/login" replace state={{ from: { pathname: '/admin/caja/reportes' } }} />
  if (employeeLoading) return <main className="p-10 text-center">Verificando permisos…</main>
  if (!allowed) return <main role="alert" className="p-10 text-center">Esta cuenta no tiene permiso para consultar los reportes de caja.</main>

  const cards: [string, string, string][] = report ? [
    ['Total vendido', report.ventas.totalVendido, `${report.ventas.cantidad} ventas confirmadas`],
    ['Total cobrado', report.cobros.totalCobrado, 'Pagos recibidos en todos los métodos'],
    ['Saldo pendiente', report.cuentasPorCobrar.saldoPendiente, 'Saldo actual de ventas confirmadas a crédito'],
    ['Saldo vencido', report.cuentasPorCobrar.saldoVencido, 'Saldo actual vencido, según fecha de vencimiento'],
    ['Efectivo recibido', report.cobros.efectivo, 'Cobros asociados al período'],
    ['Ingresos de caja', report.caja.ingresos, 'Movimientos físicos de caja'],
    ['Egresos de caja', report.caja.egresos, 'Incluye retiros, depósitos y egresos simples'],
    ['Flujo neto de caja', report.caja.flujoNeto, 'Ingresos menos egresos; no es ganancia neta'],
    ['Saldo esperado activo', report.caja.saldoEsperadoActivo, 'Sesión activa dentro del alcance'],
    ['Fondo inicial activo', report.caja.fondoInicialActivo, 'No representa ingreso comercial'],
    ['Retiros', report.caja.retiros, 'Transferencia de efectivo; no se clasifica como gasto'],
    ['Depósitos', report.caja.depositos, 'Movimiento de efectivo; no se clasifica como gasto'],
    ['Egresos operativos simples', report.caja.egresosOperativosSimples, 'Registro parcial, no incluye todos los gastos'],
  ] : []

  return <main className="min-h-screen bg-slate-50 px-5 py-8 text-slate-950 sm:px-8">
    <PageMetadata title="Reportes de caja" description="Indicadores internos de ventas, cobros y flujo físico de efectivo." indexable={false} />
    <div className="mx-auto max-w-7xl">
      <AdminNavigation title="Reportes de caja" employee={employee} onSignOut={() => void signOut()} />
      <div className="mb-5 flex flex-wrap gap-4"><Link to="/admin/caja" className="font-semibold text-blue-800 underline">← Volver a caja</Link><Link to="/admin/caja/historial" className="font-semibold text-blue-800 underline">Historial de caja</Link></div>
      <section className="rounded-xl border bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-2xl font-bold">Control financiero</h2><p className="mt-1 text-slate-600">Períodos comerciales en America/Tegucigalpa · Montos en HNL.</p></div>{employee?.role === 'ADMINISTRADOR' && report && <div className="flex gap-2"><button onClick={() => void downloadCashReport(token!, 'xlsx', { desde: from, hasta: to }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'No se pudo exportar.'))} className="rounded border px-3 py-2 font-semibold">Exportar XLSX</button><button onClick={() => void downloadCashReport(token!, 'pdf', { desde: from, hasta: to }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'No se pudo exportar.'))} className="rounded border px-3 py-2 font-semibold">Exportar PDF</button></div>}</div>
        <form className="mt-5 flex flex-wrap items-end gap-3" onSubmit={(event) => { event.preventDefault(); void load() }}><label className="font-semibold">Desde<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="mt-1 block min-h-11 rounded border px-3" /></label><label className="font-semibold">Hasta<input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="mt-1 block min-h-11 rounded border px-3" /></label><button disabled={busy} className="min-h-11 rounded bg-blue-700 px-4 font-semibold text-white disabled:opacity-50">{busy ? 'Consultando…' : 'Aplicar período'}</button><div className="flex flex-wrap gap-2"><button type="button" onClick={() => setPreset(0)} className="min-h-11 rounded border px-3 font-semibold">Hoy</button><button type="button" onClick={() => { const yesterday = shiftDate(today(), -1); setFrom(yesterday); setTo(yesterday) }} className="min-h-11 rounded border px-3 font-semibold">Ayer</button>{[['7 días', 6], ['30 días', 29]].map(([label, days]) => <button key={label} type="button" onClick={() => setPreset(Number(days))} className="min-h-11 rounded border px-3 font-semibold">{label}</button>)}<button type="button" onClick={() => setMonthPreset(false)} className="min-h-11 rounded border px-3 font-semibold">Mes actual</button><button type="button" onClick={() => setMonthPreset(true)} className="min-h-11 rounded border px-3 font-semibold">Mes anterior</button></div></form>
        {error && <p role="alert" className="mt-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">{error}</p>}
        {!report && busy && <p role="status" className="mt-5">Calculando indicadores…</p>}
        {report && <>
          <p className="mt-5 rounded border border-amber-300 bg-amber-50 p-3 text-amber-950">{report.advertencia}</p>
          <p className="mt-3 text-sm text-slate-600">Alcance: {report.periodo.alcance.replaceAll('_', ' ')} · {report.periodo.desde} a {report.periodo.hasta}. Los indicadores de ventas y cobros son del período; las cuentas por cobrar son el saldo actual, y los valores de sesión activa corresponden a la caja abierta.</p>
          {comparison && <section className="mt-5 overflow-x-auto rounded-lg border p-4"><h3 className="text-lg font-bold">Comparación con el período anterior</h3><p className="mt-1 text-sm text-slate-600">{comparison.periodoActual.desde} a {comparison.periodoActual.hasta} frente a {comparison.periodoAnterior.desde} a {comparison.periodoAnterior.hasta}.</p><table className="mt-3 w-full min-w-[620px] text-left text-sm"><thead><tr className="border-b text-slate-600"><th className="p-2">Indicador</th><th className="p-2">Actual</th><th className="p-2">Anterior</th><th className="p-2">Diferencia</th><th className="p-2">Variación</th></tr></thead><tbody>{comparisonRows.map(({ label, values }) => <tr key={label} className="border-b"><th className="p-2">{label}</th><td className="p-2">{money(values.actual)}</td><td className="p-2">{money(values.anterior)}</td><td className="p-2">{money(values.diferencia)}</td><td className="p-2">{values.variacionPorcentual === null ? '—' : `${values.variacionPorcentual}%`}</td></tr>)}</tbody></table><p className="mt-2 text-sm">Total cobrado: {money(comparison.totalCobrado.actual)} · Anterior: {money(comparison.totalCobrado.anterior)}</p></section>}
          <section className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Indicadores financieros">{cards.map(([label, value, description]) => <article key={label} className="rounded-lg border bg-slate-50 p-4"><h3 className="font-semibold">{label}</h3><p className="mt-2 text-2xl font-black">{money(value)}</p><p className="mt-1 text-sm text-slate-600">{description}</p></article>)}</section>
          <section className="mt-6 rounded-lg border p-4"><h3 className="text-lg font-bold">Cobros por método</h3><dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[['Efectivo', report.cobros.efectivo], ['Tarjeta débito', report.cobros.tarjetaDebito], ['Tarjeta crédito', report.cobros.tarjetaCredito], ['Transferencia', report.cobros.transferencia]].map(([label, value]) => <div key={label}><dt className="text-sm text-slate-600">{label}</dt><dd className="font-bold">{money(value)}</dd></div>)}</dl></section>
          <section className="mt-6 rounded-lg border p-4"><h3 className="text-lg font-bold">Sesiones y diferencias definitivas</h3><dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[['Abiertas', String(report.sesiones.abiertas)], ['Cerradas', String(report.sesiones.cerradas)], ['Cuadradas', String(report.sesiones.cuadradas)], ['Con faltante', String(report.sesiones.faltantes)], ['Con sobrante', String(report.sesiones.sobrantes)], ['Faltantes definitivos', money(report.sesiones.totalFaltantes)], ['Sobrantes definitivos', money(report.sesiones.totalSobrantes)], ['Diferencia neta de cierres', money(report.sesiones.diferenciaNeta)]].map(([label, value]) => <div key={label}><dt className="text-sm text-slate-600">{label}</dt><dd className="font-bold">{value}</dd></div>)}</dl>{report.sesiones.truncado && <p className="mt-3 text-sm text-amber-800">El conteo de sesiones está limitado a las 5,000 más recientes del período.</p>}</section>
          {employee?.role === 'ADMINISTRADOR' && <section className="mt-6 rounded-lg border p-4"><h3 className="text-lg font-bold">Actividad por responsable</h3><p className="mt-1 text-sm text-slate-600">Las diferencias se mantienen asociadas a la sesión; no se atribuyen automáticamente a empleados.</p>{report.responsables.length ? <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[750px] text-left text-sm"><thead><tr className="border-b text-slate-600"><th className="p-2">Usuario</th><th className="p-2">Sesiones abiertas</th><th className="p-2">Sesiones cerradas</th><th className="p-2">Ingresos registrados</th><th className="p-2">Egresos registrados</th><th className="p-2">Arqueos</th><th className="p-2">Movimientos</th></tr></thead><tbody>{report.responsables.map((person) => <tr key={person.usuarioId} className="border-b"><td className="p-2">{person.usuario ?? person.usuarioId}</td><td className="p-2">{person.sesionesAbiertas}</td><td className="p-2">{person.sesionesCerradas}</td><td className="p-2">{money(person.ingresosEfectivoRegistrados)}</td><td className="p-2">{money(person.egresosAutorizados)}</td><td className="p-2">{person.arqueosRealizados}</td><td className="p-2">{person.movimientosRegistrados}</td></tr>)}</tbody></table></div> : <p className="mt-3 text-slate-600">Sin actividad en el período.</p>}</section>}
          {employee?.role === 'ADMINISTRADOR' && report.margenEstimadoRepuestos && <section className="mt-6 rounded-lg border p-4"><h3 className="text-lg font-bold">Margen estimado de repuestos</h3><p className="mt-2 text-xl font-bold">{money(report.margenEstimadoRepuestos.monto)}</p><p className="mt-1 text-sm text-slate-600">{report.margenEstimadoRepuestos.lineasConCostoHistorico} líneas con costo histórico conocido. {report.margenEstimadoRepuestos.limite}</p></section>}
          <section className="mt-6 rounded-lg border p-4"><h3 className="text-lg font-bold">Ingresos y egresos por día</h3><p className="mt-1 text-sm text-slate-600">Visualización del flujo físico de caja, no de utilidad.</p>{report.flujoDiario.length === 0 ? <p className="mt-3 text-slate-600">No hay movimientos de caja en este período.</p> : <div className="mt-4 space-y-3">{report.flujoDiario.map((row) => <div key={row.fecha} className="grid gap-2 sm:grid-cols-[110px_1fr_150px]"><strong>{row.fecha}</strong><div className="space-y-1"><div aria-label={`Ingresos ${money(row.ingresos)}`} className="h-4 rounded bg-green-600" style={{ width: `${Math.max(2, Number(row.ingresos) / maxFlow * 100)}%` }} /><div aria-label={`Egresos ${money(row.egresos)}`} className="h-4 rounded bg-rose-600" style={{ width: `${Math.max(2, Number(row.egresos) / maxFlow * 100)}%` }} /></div><span className="text-sm">+{money(row.ingresos)} / −{money(row.egresos)}</span></div>)}</div>}<div className="mt-3 flex gap-4 text-sm"><span className="text-green-800">■ Ingresos</span><span className="text-rose-800">■ Egresos</span></div></section>
          <section className="mt-6 grid gap-4 lg:grid-cols-2"><article className="rounded-lg border p-4"><h3 className="text-lg font-bold">Cobros por método</h3><div className="mt-4 space-y-3">{paymentMethods.map(([label, value]) => <div key={label} role="img" aria-label={`${label}: ${money(value)}`}><div className="mb-1 flex justify-between gap-3 text-sm"><span>{label}</span><strong>{money(value)}</strong></div><div className="h-3 rounded bg-slate-100"><div className="h-3 rounded bg-blue-700" style={{ width: `${Math.max(1, Number(value) / maxPayment * 100)}%` }} /></div></div>)}</div></article><article className="rounded-lg border p-4"><h3 className="text-lg font-bold">Ventas y cobros del período</h3><p className="mt-1 text-sm text-slate-600">Las ventas pueden permanecer pendientes; los cobros son dinero recibido.</p><div className="mt-4 space-y-3">{[['Ventas confirmadas', report.ventas.totalVendido, 'bg-indigo-700'], ['Cobros recibidos', report.cobros.totalCobrado, 'bg-teal-700']].map(([label, value, color]) => <div key={label} role="img" aria-label={`${label}: ${money(value)}`}><div className="mb-1 flex justify-between gap-3 text-sm"><span>{label}</span><strong>{money(value)}</strong></div><div className="h-3 rounded bg-slate-100"><div className={`h-3 rounded ${color}`} style={{ width: `${Math.max(1, Number(value) / Math.max(1, Number(report.ventas.totalVendido), Number(report.cobros.totalCobrado)) * 100)}%` }} /></div></div>)}</div></article><article className="rounded-lg border p-4"><h3 className="text-lg font-bold">Sesiones cerradas</h3><p className="mt-1 text-sm text-slate-600">Estados según la diferencia definitiva al cierre.</p><div className="mt-4 space-y-3">{[['Cuadradas', report.sesiones.cuadradas, 'bg-green-700'], ['Faltantes', report.sesiones.faltantes, 'bg-rose-700'], ['Sobrantes', report.sesiones.sobrantes, 'bg-amber-600']].map(([label, value, color]) => <div key={label} role="img" aria-label={`${label}: ${value}`}><div className="mb-1 flex justify-between gap-3 text-sm"><span>{label}</span><strong>{value}</strong></div><div className="h-3 rounded bg-slate-100"><div className={`h-3 rounded ${color}`} style={{ width: `${Math.max(1, Number(value) / Math.max(1, report.sesiones.cerradas) * 100)}%` }} /></div></div>)}</div><p className="mt-4 text-sm">Faltantes definitivos {money(report.sesiones.totalFaltantes)} · Sobrantes {money(report.sesiones.totalSobrantes)}</p></article><article className="rounded-lg border p-4"><h3 className="text-lg font-bold">Movimientos que no son gasto</h3><p className="mt-1 text-sm text-slate-600">Retiros y depósitos se muestran por separado para que no se confundan con costos.</p><dl className="mt-4 grid grid-cols-2 gap-4"><div><dt>Retiros</dt><dd className="mt-1 text-xl font-bold">{money(report.caja.retiros)}</dd></div><div><dt>Depósitos</dt><dd className="mt-1 text-xl font-bold">{money(report.caja.depositos)}</dd></div></dl></article></section>
        </>}
      </section>
    </div>
  </main>
}
