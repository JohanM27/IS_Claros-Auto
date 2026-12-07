import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import { getCashArqueoPreview, getCashArqueos, getCashDenominations, getCashStatus, registerCashArqueo, type CashArqueo, type CashArqueoPreview, type CashDenomination, type CashStatus } from '../services/api'

const money = (cents: bigint) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', minimumFractionDigits: 2 }).format(Number(cents) / 100)
const parseCents = (value: string) => {
  if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(value)) return null
  const [units, fraction = ''] = value.split('.')
  return BigInt(units!) * 100n + BigInt(fraction.padEnd(2, '0'))
}
const toCents = (value: string) => { const parsed = parseCents(value); return parsed ?? 0n }
const dateTime = (value: string) => new Intl.DateTimeFormat('es-HN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Tegucigalpa' }).format(new Date(value))

export function CashArqueoPage() {
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const token = session?.access_token
  const allowed = employee?.role === 'ADMINISTRADOR' || employee?.role === 'RECEPCIONISTA'
  const [status, setStatus] = useState<CashStatus | null>(null)
  const [preview, setPreview] = useState<CashArqueoPreview | null>(null)
  const [denominations, setDenominations] = useState<CashDenomination[]>([])
  const [history, setHistory] = useState<CashArqueo[]>([])
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [mode, setMode] = useState<'DIRECTO' | 'DENOMINACIONES'>('DIRECTO')
  const [amount, setAmount] = useState('')
  const [observations, setObservations] = useState('')
  const [review, setReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [lastResult, setLastResult] = useState<CashArqueo | null>(null)
  const idempotency = useRef({ fingerprint: '', key: '' })

  async function refreshPreview(sesionCajaId: string) {
    if (!token) return
    const value = await getCashArqueoPreview(token, sesionCajaId)
    setPreview(value)
  }

  useEffect(() => {
    if (!token || !allowed) return
    let active = true
    void Promise.all([getCashStatus(token), getCashDenominations(token), getCashArqueos(token)])
      .then(async ([cashStatus, cashDenominations, countsHistory]) => {
        if (!active) return
        setStatus(cashStatus)
        setDenominations(cashDenominations)
        setCounts(Object.fromEntries(cashDenominations.map((item) => [item.denominacion, '0'])))
        setHistory(countsHistory.data)
        if (cashStatus.sesionActiva) {
          const value = await getCashArqueoPreview(token, cashStatus.sesionActiva.id)
          if (active) setPreview(value)
        }
      })
      .catch((cause: unknown) => active && setError(cause instanceof Error ? cause.message : 'No se pudo cargar la caja.'))
    return () => { active = false }
  }, [allowed, token])

  const countedCents = useMemo(() => mode === 'DIRECTO'
    ? toCents(amount)
    : denominations.reduce((total, item) => {
      const quantity = BigInt(counts[item.denominacion] || '0')
      const [units, fraction = '00'] = item.denominacion.split('.')
      return total + (BigInt(units!) * 100n + BigInt(fraction.padEnd(2, '0'))) * quantity
    }, 0n), [amount, counts, denominations, mode])
  const expectedCents = preview ? toCents(preview.saldoEsperado) : 0n
  const differenceCents = countedCents - expectedCents
  const result = differenceCents === 0n ? 'CUADRADO' : differenceCents < 0n ? 'FALTANTE' : 'SOBRANTE'
  const activeSession = status?.sesionActiva

  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session) return <Navigate to="/login" replace state={{ from: { pathname: '/admin/caja/arqueo' } }} />
  if (employeeLoading) return <main className="p-10 text-center">Verificando permisos…</main>
  if (!allowed) return <main role="alert" className="p-10 text-center">Esta cuenta no tiene permiso para realizar arqueos.</main>

  function makeInput() {
    if (!activeSession || !preview) return null
    const common = { sesionCajaId: activeSession.id, versionMovimientos: preview.versionMovimientos, observaciones: observations.trim() || null, claveIdempotencia: '' }
    return mode === 'DIRECTO'
      ? { ...common, modo: 'DIRECTO' as const, efectivoContado: amount }
      : { ...common, modo: 'DENOMINACIONES' as const, conteo: denominations.map((item) => ({ tipoDenominacion: item.tipo, denominacion: item.denominacion, cantidad: Number(counts[item.denominacion] || 0) })) }
  }

  function startReview() {
    setError('')
    if (!preview) return setError('Actualiza el saldo antes de iniciar el arqueo.')
    if (mode === 'DIRECTO' && parseCents(amount) === null) return setError('Ingresa un importe válido con hasta dos decimales.')
    if (differenceCents !== 0n && !observations.trim()) return setError('Agrega una observación cuando el conteo tenga una diferencia.')
    setReview(true)
  }

  async function refreshAll() {
    if (!token) return
    setError('')
    setReview(false)
    const nextStatus = await getCashStatus(token)
    setStatus(nextStatus)
    if (nextStatus.sesionActiva) await refreshPreview(nextStatus.sesionActiva.id)
    setHistory((await getCashArqueos(token)).data)
  }

  async function confirm(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    if (!token || !preview || !activeSession || !review || busy) return
    const base = makeInput()
    if (!base) return
    const fingerprint = JSON.stringify({ ...base, claveIdempotencia: undefined })
    if (idempotency.current.fingerprint !== fingerprint || !idempotency.current.key) idempotency.current = { fingerprint, key: window.crypto.randomUUID() }
    setBusy(true); setError('')
    try {
      const response = await registerCashArqueo(token, { ...base, claveIdempotencia: idempotency.current.key })
      setLastResult(response.data)
      setReview(false)
      setAmount(''); setObservations('')
      setCounts(Object.fromEntries(denominations.map((item) => [item.denominacion, '0'])))
      idempotency.current = { fingerprint: '', key: '' }
      await refreshAll()
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'No se pudo registrar el arqueo.'
      setError(message)
      if (/cambió|actualiza|sesión ya no está abierta/i.test(message)) {
        try { await refreshAll() } catch { /* El mensaje inicial describe el error que requiere acción. */ }
      }
    } finally { setBusy(false) }
  }

  return <main className="min-h-screen bg-slate-50 px-5 py-8 text-slate-950 sm:px-8">
    <PageMetadata title="Arqueo de caja" description="Registra y consulta conteos históricos de efectivo." indexable={false} />
    <div className="mx-auto max-w-6xl">
      <AdminNavigation title="Arqueo de caja" employee={employee} onSignOut={() => void signOut()} />
      <div className="mb-5"><Link to="/admin/caja" className="font-semibold text-blue-800 underline">← Volver a caja</Link></div>
      {error && <p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">{error}</p>}
      {lastResult && <section role="status" className="mb-5 rounded-xl border border-green-300 bg-green-50 p-4"><h2 className="font-bold">Arqueo {lastResult.numeroArqueo} registrado: {lastResult.resultado}</h2><p>Diferencia: {money(toCents(lastResult.diferencia))}. El saldo de caja no fue modificado.</p></section>}
      {!activeSession ? <section className="rounded-xl border bg-white p-5">No hay una sesión abierta. <Link to="/admin/caja/apertura" className="font-semibold text-blue-800 underline">Abrir caja</Link></section> : <>
        <section className="mb-5 rounded-xl border bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-bold text-blue-700">Sesión {activeSession.numeroSesion}</p><h1 className="text-2xl font-bold">Nuevo arqueo</h1></div><button type="button" onClick={() => void refreshAll()} className="rounded border px-3 py-2 font-semibold">Actualizar saldo y arqueos</button></div>
          {preview ? <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[['Fondo inicial', preview.fondoInicial], ['Ingresos', preview.totalIngresos], ['Egresos', preview.totalEgresos], ['Saldo esperado', preview.saldoEsperado]].map(([label, value]) => <div className="rounded bg-slate-50 p-3" key={label}><dt className="text-sm text-slate-600">{label}</dt><dd className="font-bold">{money(toCents(value))}</dd></div>)}</dl> : <p role="status" className="mt-4">Calculando saldo esperado…</p>}
          <p className="mt-4 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">El saldo esperado está visible en esta pantalla. Este flujo no se presenta como arqueo ciego.</p>
          <form className="mt-5 space-y-5" onSubmit={(event) => { event.preventDefault(); startReview() }}>
            <fieldset className="space-y-3" disabled={busy || review}><legend className="font-semibold">Tipo de conteo</legend><label className="mr-5 inline-flex items-center gap-2"><input type="radio" checked={mode === 'DIRECTO'} onChange={() => setMode('DIRECTO')} /> Importe directo</label><label className="inline-flex items-center gap-2"><input type="radio" checked={mode === 'DENOMINACIONES'} onChange={() => setMode('DENOMINACIONES')} /> Por denominaciones</label></fieldset>
            {mode === 'DIRECTO' ? <label className="block max-w-sm font-semibold">Efectivo contado<input type="number" min="0" step="0.01" inputMode="decimal" required value={amount} disabled={busy || review} onChange={(event) => setAmount(event.target.value)} className="mt-2 min-h-12 w-full rounded border px-3 font-normal" /></label> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{denominations.map((item) => <label key={item.denominacion} className="rounded border p-3"><span className="font-semibold">{item.etiqueta}</span><input type="number" min="0" step="1" inputMode="numeric" required aria-label={`Cantidad de ${item.etiqueta}`} value={counts[item.denominacion] ?? '0'} disabled={busy || review} onChange={(event) => setCounts((current) => ({ ...current, [item.denominacion]: event.target.value }))} className="mt-2 min-h-11 w-full rounded border px-3" /></label>)}</div>}
            {mode === 'DENOMINACIONES' && <p className="font-bold">Total contado: {money(countedCents)}</p>}
            <label className="block font-semibold">Observaciones {differenceCents !== 0n && <span className="text-red-700">(obligatorias con diferencia)</span>}<textarea maxLength={2000} disabled={busy || review} value={observations} onChange={(event) => setObservations(event.target.value)} className="mt-2 block min-h-24 w-full rounded border px-3 py-2 font-normal" /></label>
            {review ? <div className="rounded-lg border border-blue-200 bg-blue-50 p-4"><h2 className="text-lg font-bold">Revisa antes de confirmar</h2><p className="mt-2">Efectivo contado: <strong>{money(countedCents)}</strong></p><p>Diferencia: <strong>{money(differenceCents)}</strong> · Resultado: <strong>{result}</strong></p><p className="mt-2 text-sm">Si el saldo cambia mientras cuentas, el servidor rechazará este snapshot y te pedirá actualizar.</p><div className="mt-4 flex flex-wrap gap-3"><button type="button" disabled={busy} onClick={() => void confirm()} className="rounded bg-blue-700 px-4 py-2 font-bold text-white disabled:opacity-50">{busy ? 'Registrando…' : 'Confirmar arqueo'}</button><button type="button" disabled={busy} onClick={() => setReview(false)} className="rounded border bg-white px-4 py-2 font-semibold">Seguir contando</button></div></div> : <button type="submit" disabled={busy || !preview || (mode === 'DENOMINACIONES' && denominations.length === 0)} className="rounded bg-blue-700 px-5 py-3 font-bold text-white disabled:opacity-50">Vista previa</button>}
          </form>
        </section>
      </>}
      <section className="rounded-xl border bg-white p-5 shadow-sm"><h2 className="mb-4 text-xl font-bold">Arqueos recientes</h2>{history.length === 0 ? <p className="rounded bg-slate-50 p-4 text-slate-600">Todavía no hay arqueos registrados.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[750px] text-left text-sm"><thead><tr className="border-b text-slate-600"><th className="p-3">Arqueo</th><th className="p-3">Sesión</th><th className="p-3">Fecha</th><th className="p-3">Responsable</th><th className="p-3">Esperado</th><th className="p-3">Contado</th><th className="p-3">Diferencia</th><th className="p-3">Resultado</th></tr></thead><tbody>{history.map((item) => <tr className="border-b" key={item.id}><td className="p-3 font-semibold">{item.numeroArqueo}</td><td className="p-3">{item.sesion.numeroSesion}</td><td className="p-3">{dateTime(item.fechaRegistro)}</td><td className="p-3">{item.usuarioRegistro.displayName ?? 'Empleado'}</td><td className="p-3">{money(toCents(item.saldoEsperado))}</td><td className="p-3">{money(toCents(item.efectivoContado))}</td><td className="p-3">{money(toCents(item.diferencia))}</td><td className="p-3">{item.resultado}</td></tr>)}</tbody></table></div>}</section>
    </div>
  </main>
}
