import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import { closeCashSession, downloadCashClosePdf, getCashClosePreview, getCashDenominations, getCashStatus, type CashArqueoPreview, type CashClosure, type CashDenomination, type CashStatus } from '../services/api'

const money = (cents: bigint) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', minimumFractionDigits: 2 }).format(Number(cents) / 100)
const parseCents = (value: string) => {
  if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(value)) return null
  const [units, fraction = ''] = value.split('.')
  return BigInt(units!) * 100n + BigInt(fraction.padEnd(2, '0'))
}
const toCents = (value: string) => parseCents(value) ?? 0n

export function CashClosePage() {
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const token = session?.access_token
  const allowed = employee?.role === 'ADMINISTRADOR' || employee?.role === 'RECEPCIONISTA'
  const administrator = employee?.role === 'ADMINISTRADOR'
  const [status, setStatus] = useState<CashStatus | null>(null)
  const [preview, setPreview] = useState<CashArqueoPreview | null>(null)
  const [denominations, setDenominations] = useState<CashDenomination[]>([])
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [mode, setMode] = useState<'DIRECTO' | 'DENOMINACIONES'>('DIRECTO')
  const [amount, setAmount] = useState('')
  const [observations, setObservations] = useState('')
  const [confirmedDifference, setConfirmedDifference] = useState(false)
  const [review, setReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [closed, setClosed] = useState<CashClosure | null>(null)
  const [pdfBusy, setPdfBusy] = useState(false)
  const idempotency = useRef({ fingerprint: '', key: '' })

  async function refresh() {
    if (!token) return
    const current = await getCashStatus(token)
    setStatus(current)
    if (current.sesionActiva) setPreview(await getCashClosePreview(token))
    else setPreview(null)
  }

  useEffect(() => {
    if (!token || !allowed) return
    let active = true
    void Promise.all([getCashStatus(token), getCashDenominations(token)])
      .then(async ([current, values]) => {
        if (!active) return
        setStatus(current)
        setDenominations(values)
        setCounts(Object.fromEntries(values.map((item) => [item.denominacion, '0'])))
        if (current.sesionActiva) setPreview(await getCashClosePreview(token))
      })
      .catch((cause: unknown) => active && setError(cause instanceof Error ? cause.message : 'No se pudo cargar el resumen de cierre.'))
    return () => { active = false }
  }, [allowed, token])

  const activeSession = status?.sesionActiva
  const countedCents = useMemo(() => mode === 'DIRECTO'
    ? toCents(amount)
    : denominations.reduce((total, item) => {
      const quantity = BigInt(counts[item.denominacion] || '0')
      const [units, fraction = '00'] = item.denominacion.split('.')
      return total + (BigInt(units!) * 100n + BigInt(fraction.padEnd(2, '0'))) * quantity
    }, 0n), [amount, counts, denominations, mode])
  const expectedCents = preview ? toCents(preview.saldoEsperado) : 0n
  const differenceCents = countedCents - expectedCents
  const needsAuthorization = differenceCents !== 0n

  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session) return <Navigate to="/login" replace state={{ from: { pathname: '/admin/caja/cierre' } }} />
  if (employeeLoading) return <main className="p-10 text-center">Verificando permisos…</main>
  if (!allowed) return <main role="alert" className="p-10 text-center">Esta cuenta no tiene permiso para cerrar caja.</main>

  function makeInput(): Parameters<typeof closeCashSession>[1] | null {
    if (!activeSession || !preview) return null
    const common = { sesionCajaId: activeSession.id, versionMovimientos: preview.versionMovimientos, observaciones: observations.trim() || null, confirmarDiferencia: confirmedDifference }
    return mode === 'DIRECTO'
      ? { ...common, modo: 'DIRECTO', efectivoContado: amount, claveIdempotencia: '' }
      : { ...common, modo: 'DENOMINACIONES', conteo: denominations.map((item) => ({ tipoDenominacion: item.tipo, denominacion: item.denominacion, cantidad: Number(counts[item.denominacion] || 0) })), claveIdempotencia: '' }
  }

  function startReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('')
    if (!preview) return setError('Actualiza el saldo antes de continuar.')
    if (mode === 'DIRECTO' && parseCents(amount) === null) return setError('Ingresa un importe válido con hasta dos decimales.')
    if (needsAuthorization && !observations.trim()) return setError('Escribe observaciones para explicar la diferencia.')
    if (needsAuthorization && !administrator) return setError('La recepcionista puede completar conteos cuadrados. Solicita al administrador que revise este cierre con diferencia.')
    if (needsAuthorization && !confirmedDifference) return setError('Confirma que el administrador reconoce la diferencia.')
    setReview(true)
  }

  async function confirmClose() {
    if (!token || !preview || !activeSession || !review || busy) return
    const base = makeInput()
    if (!base) return
    const fingerprint = JSON.stringify({ ...base, claveIdempotencia: undefined })
    if (!idempotency.current.key || idempotency.current.fingerprint !== fingerprint) idempotency.current = { fingerprint, key: window.crypto.randomUUID() }
    setBusy(true); setError('')
    try {
      const response = await closeCashSession(token, { ...base, claveIdempotencia: idempotency.current.key })
      setClosed(response.data); setReview(false); setStatus(await getCashStatus(token)); idempotency.current = { fingerprint: '', key: '' }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cerrar la caja.')
      if (/cambió|actualiza|sesión ya está cerrada/i.test(cause instanceof Error ? cause.message : '')) {
        try { await refresh() } catch { /* El error visible ya informa que se requiere actualizar. */ }
      }
    } finally { setBusy(false) }
  }

  async function download(format: 'carta' | '80mm') {
    if (!token || !closed) return
    setPdfBusy(true); setError('')
    try { await downloadCashClosePdf(token, closed.id, format) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo generar el comprobante PDF.') }
    finally { setPdfBusy(false) }
  }

  return <main className="min-h-screen bg-slate-50 px-5 py-8 text-slate-950 sm:px-8">
    <PageMetadata title="Cierre de caja" description="Conteo final y cierre definitivo de caja." indexable={false} />
    <div className="mx-auto max-w-5xl">
      <AdminNavigation title="Cierre de caja" employee={employee} onSignOut={() => void signOut()} />
      <div className="mb-5"><Link to="/admin/caja" className="font-semibold text-blue-800 underline">← Volver a caja</Link></div>
      {error && <p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">{error}</p>}
      {closed ? <section className="rounded-xl border bg-white p-6 shadow-sm">
        <p className="font-bold text-green-800">Sesión {closed.numeroSesion} cerrada de forma definitiva</p>
        <h1 className="mt-1 text-2xl font-bold">Comprobante interno de cierre</h1>
        <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[['Fondo inicial', closed.fondoInicial], ['Ingresos', closed.ingresos], ['Egresos', closed.egresos], ['Saldo esperado', closed.saldoEsperado], ['Efectivo contado', closed.efectivoContado], ['Diferencia', closed.diferencia]].map(([label, value]) => <div key={label} className="rounded bg-slate-50 p-3"><dt className="text-sm text-slate-600">{label}</dt><dd className="font-bold">{new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL' }).format(Number(value))}</dd></div>)}</dl>
        {closed.observaciones && <p className="mt-4"><strong>Observaciones:</strong> {closed.observaciones}</p>}
        <div className="mt-5 flex flex-wrap gap-3"><button type="button" disabled={pdfBusy} onClick={() => void download('carta')} className="rounded bg-blue-700 px-4 py-3 font-bold text-white disabled:opacity-50">{pdfBusy ? 'Preparando…' : 'Descargar PDF carta'}</button><button type="button" disabled={pdfBusy} onClick={() => void download('80mm')} className="rounded border border-blue-700 px-4 py-3 font-bold text-blue-800 disabled:opacity-50">PDF térmico 80 mm</button><Link to="/admin/caja" className="rounded border px-4 py-3 font-semibold">Ir a caja</Link></div>
      </section> : !activeSession ? <section className="rounded-xl border bg-white p-5">No hay una sesión abierta disponible para cerrar. <Link className="font-semibold text-blue-800 underline" to="/admin/caja">Volver al dashboard</Link></section> : <>
        <section className="mb-5 rounded-xl border bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-bold text-blue-700">Sesión {activeSession.numeroSesion}</p><h1 className="text-2xl font-bold">Conteo final y cierre</h1><p className="text-slate-600">Responsable: {activeSession.usuarioApertura.displayName ?? 'Empleado'}</p></div><button type="button" onClick={() => void refresh().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'No se pudo actualizar el saldo.'))} className="rounded border px-3 py-2 font-semibold">Actualizar saldo</button></div>
          {preview ? <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[['Fondo inicial', preview.fondoInicial], ['Ingresos', preview.totalIngresos], ['Egresos', preview.totalEgresos], ['Saldo esperado', preview.saldoEsperado]].map(([label, value]) => <div className="rounded bg-slate-50 p-3" key={label}><dt className="text-sm text-slate-600">{label}</dt><dd className="font-bold">{new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL' }).format(Number(value))}</dd></div>)}</dl> : <p role="status" className="mt-4">Calculando saldo actualizado…</p>}
          <form className="mt-5 space-y-5" onSubmit={startReview}>
            <fieldset className="space-y-3" disabled={busy || review}><legend className="font-semibold">Tipo de conteo final</legend><label className="mr-5 inline-flex items-center gap-2"><input type="radio" checked={mode === 'DIRECTO'} onChange={() => setMode('DIRECTO')} /> Importe directo</label><label className="inline-flex items-center gap-2"><input type="radio" checked={mode === 'DENOMINACIONES'} onChange={() => setMode('DENOMINACIONES')} /> Por denominaciones</label></fieldset>
            {mode === 'DIRECTO' ? <label className="block max-w-sm font-semibold">Efectivo contado<input type="number" min="0" step="0.01" inputMode="decimal" required value={amount} disabled={busy || review} onChange={(event) => setAmount(event.target.value)} className="mt-2 min-h-12 w-full rounded border px-3 font-normal" /></label> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{denominations.map((item) => <label key={item.denominacion} className="rounded border p-3"><span className="font-semibold">{item.etiqueta}</span><input type="number" min="0" step="1" inputMode="numeric" required aria-label={`Cantidad de ${item.etiqueta}`} value={counts[item.denominacion] ?? '0'} disabled={busy || review} onChange={(event) => setCounts((current) => ({ ...current, [item.denominacion]: event.target.value }))} className="mt-2 min-h-11 w-full rounded border px-3" /></label>)}</div>}
            {mode === 'DENOMINACIONES' && <p className="font-bold">Total contado: {money(countedCents)}</p>}
            <label className="block font-semibold">Observaciones {needsAuthorization && <span className="text-red-700">(obligatorias con diferencia)</span>}<textarea maxLength={2000} disabled={busy || review} value={observations} onChange={(event) => setObservations(event.target.value)} className="mt-2 block min-h-24 w-full rounded border px-3 py-2 font-normal" /></label>
            {needsAuthorization && <div className="rounded border border-amber-300 bg-amber-50 p-4 text-amber-950"><p>La diferencia es {money(differenceCents)}. El sistema no ajustará el saldo esperado ni creará movimientos ficticios.</p>{administrator ? <label className="mt-3 inline-flex items-start gap-2"><input type="checkbox" checked={confirmedDifference} disabled={busy || review} onChange={(event) => setConfirmedDifference(event.target.checked)} /><span>Confirmo como administrador que revisé y autorizo registrar el cierre con esta diferencia.</span></label> : <p className="mt-2 font-semibold">Una diferencia requiere revisión del administrador. No puedes autorizarla con tu cuenta.</p>}</div>}
            {review ? <div className="rounded-lg border border-blue-200 bg-blue-50 p-4"><h2 className="text-lg font-bold">Confirma el cierre definitivo</h2><p className="mt-2">Esperado: <strong>{money(expectedCents)}</strong> · Contado: <strong>{money(countedCents)}</strong></p><p>Diferencia: <strong>{money(differenceCents)}</strong></p><p className="mt-2 text-sm">Después de cerrar, la sesión y sus saldos quedarán inmutables. Los nuevos movimientos se rechazarán.</p><div className="mt-4 flex flex-wrap gap-3"><button type="button" disabled={busy} onClick={() => void confirmClose()} className="rounded bg-red-700 px-4 py-3 font-bold text-white disabled:opacity-50">{busy ? 'Cerrando…' : 'Confirmar cierre definitivo'}</button><button type="button" disabled={busy} onClick={() => setReview(false)} className="rounded border bg-white px-4 py-3 font-semibold">Volver al conteo</button></div></div> : <button type="submit" disabled={busy || !preview || (mode === 'DENOMINACIONES' && denominations.length === 0)} className="rounded bg-red-700 px-5 py-3 font-bold text-white disabled:opacity-50">Revisar cierre</button>}
          </form>
        </section>
      </>}
    </div>
  </main>
}
