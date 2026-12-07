import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import { getCashStatus, registerCashExpense, type CashExpenseInput, type CashStatus } from '../services/api'

const money = (value: string | number) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', minimumFractionDigits: 2 }).format(Number(value))

export function CashExpensePage() {
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const token = session?.access_token
  const [status, setStatus] = useState<CashStatus | null>(null)
  const [concept, setConcept] = useState<CashExpenseInput['concepto']>('RETIRO_EFECTIVO')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [reference, setReference] = useState('')
  const [observations, setObservations] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const idempotency = useRef({ fingerprint: '', key: '' })
  const administrator = employee?.role === 'ADMINISTRADOR'

  useEffect(() => {
    if (!token || !administrator) return
    let active = true
    void getCashStatus(token).then((value) => active && setStatus(value)).catch((cause: unknown) => active && setError(cause instanceof Error ? cause.message : 'No se pudo consultar el saldo de caja.'))
    return () => { active = false }
  }, [administrator, token])

  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session) return <Navigate to="/login" replace state={{ from: { pathname: '/admin/caja/egresos' } }} />
  if (employeeLoading) return <main className="p-10 text-center">Verificando permisos…</main>
  if (!administrator) return <main role="alert" className="p-10 text-center">Solo administración puede registrar salidas de efectivo.</main>

  const activeSession = status?.sesionActiva
  const available = Number(activeSession?.saldoEsperado ?? '0')
  const projected = Math.max(0, available - (Number(amount) || 0))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !activeSession || busy) return
    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0 || Number(amount) > available) return setError('El importe debe ser mayor que cero y no superar el saldo disponible.')
    setBusy(true); setError(''); setSuccess('')
    const input = { concepto: concept, monto: amount, motivo: reason.trim(), ...(reference.trim() ? { referencia: reference.trim() } : {}), ...(observations.trim() ? { observaciones: observations.trim() } : {}) }
    const fingerprint = JSON.stringify(input)
    if (idempotency.current.fingerprint !== fingerprint || !idempotency.current.key) idempotency.current = { fingerprint, key: window.crypto.randomUUID() }
    try {
      const result = await registerCashExpense(token, { ...input, claveIdempotencia: idempotency.current.key })
      setSuccess(`Salida registrada por ${money(result.data.monto)}.`)
      idempotency.current = { fingerprint: '', key: '' }
      setAmount(''); setReason(''); setReference(''); setObservations('')
      setStatus(await getCashStatus(token))
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo registrar el egreso.') }
    finally { setBusy(false) }
  }

  return <main className="min-h-screen bg-slate-50 px-5 py-8 text-slate-950 sm:px-8">
    <PageMetadata title="Registrar salida de caja" description="Registra un retiro, depósito o egreso operativo autorizado." indexable={false} />
    <div className="mx-auto max-w-4xl">
      <AdminNavigation title="Salidas de caja" employee={employee} onSignOut={() => void signOut()} />
      <div className="mb-5"><Link to="/admin/caja" className="font-semibold text-blue-800 underline">← Volver a caja</Link></div>
      <section className="rounded-xl border bg-white p-5 shadow-sm sm:p-7">
        <h1 className="text-2xl font-bold">Registrar salida de efectivo</h1>
        {error && <p role="alert" className="mt-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">{error}</p>}
        {success && <p role="status" className="mt-4 rounded border border-green-300 bg-green-50 p-3 text-green-900">{success}</p>}
        {!activeSession ? <div className="mt-5 rounded border border-amber-300 bg-amber-50 p-4 text-amber-950">No hay una sesión de caja abierta. <Link className="font-semibold underline" to="/admin/caja/apertura">Abrir caja</Link></div> : <>
          <dl className="mt-5 grid gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-3"><div><dt className="text-sm text-slate-600">Sesión</dt><dd className="font-bold">{activeSession.numeroSesion}</dd></div><div><dt className="text-sm text-slate-600">Saldo disponible</dt><dd className="font-bold">{money(activeSession.saldoEsperado)}</dd></div><div><dt className="text-sm text-slate-600">Saldo posterior estimado</dt><dd className="font-bold">{money(projected)}</dd></div></dl>
          <form className="mt-6 space-y-5" onSubmit={(event) => void submit(event)}>
            <label className="block font-semibold">Tipo<select value={concept} onChange={(event) => setConcept(event.target.value as CashExpenseInput['concepto'])} className="mt-2 block min-h-12 w-full rounded border px-3 font-normal"><option value="RETIRO_EFECTIVO">Retiro de efectivo</option><option value="DEPOSITO_BANCARIO">Depósito bancario</option><option value="EGRESO_OPERATIVO">Egreso operativo simple</option></select></label>
            <label className="block font-semibold">Importe (HNL)<input type="number" min="0.01" max={available.toFixed(2)} step="0.01" inputMode="decimal" required value={amount} onChange={(event) => setAmount(event.target.value)} className="mt-2 min-h-12 w-full rounded border px-3 font-normal" /></label>
            <label className="block font-semibold">Motivo obligatorio<input minLength={5} maxLength={500} required value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 min-h-12 w-full rounded border px-3 font-normal" /></label>
            <label className="block font-semibold">Referencia (opcional)<input maxLength={150} value={reference} onChange={(event) => setReference(event.target.value)} className="mt-2 min-h-12 w-full rounded border px-3 font-normal" /></label>
            <label className="block font-semibold">Observaciones (opcional)<textarea maxLength={1000} value={observations} onChange={(event) => setObservations(event.target.value)} className="mt-2 block min-h-24 w-full rounded border px-3 py-2 font-normal" /></label>
            <button disabled={busy || !amount || Number(amount) <= 0 || Number(amount) > available} className="min-h-12 rounded bg-blue-700 px-5 py-3 font-bold text-white hover:bg-blue-800 disabled:opacity-50">{busy ? 'Registrando…' : 'Registrar salida'}</button>
          </form>
        </>}
      </section>
    </div>
  </main>
}
