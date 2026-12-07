import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import { getCashDenominations, getCashStatus, openCashSession, type CashDenomination, type CashStatus } from '../services/api'

const currency = (cents: bigint) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', minimumFractionDigits: 2 }).format(Number(cents) / 100)

export function CashOpeningPage() {
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const token = session?.access_token
  const allowed = employee?.role === 'ADMINISTRADOR' || employee?.role === 'RECEPCIONISTA'
  const navigate = useNavigate()
  const [denominations, setDenominations] = useState<CashDenomination[]>([])
  const [status, setStatus] = useState<CashStatus | null>(null)
  const [counts, setCounts] = useState<Record<string, string>>({})
  const [mode, setMode] = useState<'DIRECTO' | 'DENOMINACIONES'>('DIRECTO')
  const [amount, setAmount] = useState('0.00')
  const [observations, setObservations] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const idempotency = useRef({ fingerprint: '', key: '' })

  useEffect(() => {
    if (!token || !allowed) return
    let active = true
    void Promise.all([getCashDenominations(token), getCashStatus(token)])
      .then(([values, current]) => {
        if (!active) return
        setDenominations(values)
        setCounts(Object.fromEntries(values.map((item) => [item.denominacion, '0'])))
        setStatus(current)
      })
      .catch((cause: unknown) => active && setError(cause instanceof Error ? cause.message : 'No se pudieron cargar las denominaciones.'))
    return () => { active = false }
  }, [allowed, token])

  const totalCents = useMemo(() => denominations.reduce((total, item) => {
    const qty = BigInt(counts[item.denominacion] || '0')
    const [units, fraction = '00'] = item.denominacion.split('.')
    return total + (BigInt(units!) * 100n + BigInt(fraction.padEnd(2, '0'))) * qty
  }, 0n), [counts, denominations])

  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session) return <Navigate to="/login" replace state={{ from: { pathname: '/admin/caja/apertura' } }} />
  if (employeeLoading) return <main className="p-10 text-center">Verificando permisos…</main>
  if (!allowed) return <main role="alert" className="p-10 text-center">Esta cuenta no tiene permiso para abrir caja.</main>
  if (status?.sesionActiva) return <Navigate to="/admin/caja" replace />

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token) return
    setBusy(true)
    setError('')
    const payload = mode === 'DIRECTO'
      ? { modo: 'DIRECTO' as const, fondoInicial: amount, claveIdempotencia: '', observacionesApertura: observations || null }
      : { modo: 'DENOMINACIONES' as const, conteo: denominations.map((item) => ({ tipoDenominacion: item.tipo, denominacion: item.denominacion, cantidad: Number(counts[item.denominacion] || 0) })), claveIdempotencia: '', observacionesApertura: observations || null }
    const fingerprint = JSON.stringify({ ...payload, claveIdempotencia: undefined })
    if (idempotency.current.fingerprint !== fingerprint || !idempotency.current.key) {
      idempotency.current = { fingerprint, key: window.crypto.randomUUID() }
    }
    try {
      await openCashSession(token, { ...payload, claveIdempotencia: idempotency.current.key })
      navigate('/admin/caja', { replace: true })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo abrir la caja.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="min-h-screen bg-slate-50 px-5 py-8 text-slate-950 sm:px-8">
    <PageMetadata title="Abrir caja" description="Registra el fondo inicial de la caja principal." indexable={false} />
    <div className="mx-auto max-w-5xl">
      <AdminNavigation title="Abrir caja" employee={employee} onSignOut={() => void signOut()} />
      <div className="mb-5"><Link to="/admin/caja" className="font-semibold text-blue-800 underline">← Volver a caja</Link></div>
      <section className="rounded-xl border bg-white p-5 shadow-sm sm:p-7">
        <h1 className="text-2xl font-bold">Nueva sesión de caja</h1>
        <p className="mt-2 text-slate-600">El fondo inicial quedará registrado y no podrá editarse después de confirmar la apertura.</p>
        {error && <p className="mt-4 rounded border border-red-300 bg-red-50 p-3 text-red-900" role="alert">{error}</p>}
        {!status && !error && <p className="mt-4 text-slate-600" role="status">Cargando caja…</p>}
        <form className="mt-6 space-y-6" onSubmit={(event) => void submit(event)}>
          <fieldset className="space-y-3" disabled={busy}>
            <legend className="font-semibold">Cómo registrar el fondo inicial</legend>
            <label className="flex items-center gap-2"><input type="radio" name="modo" checked={mode === 'DIRECTO'} onChange={() => setMode('DIRECTO')} /> Importe directo</label>
            <label className="flex items-center gap-2"><input type="radio" name="modo" checked={mode === 'DENOMINACIONES'} onChange={() => setMode('DENOMINACIONES')} /> Conteo de billetes y monedas</label>
          </fieldset>
          {mode === 'DIRECTO' ? <label className="block max-w-sm font-semibold">Fondo inicial (HNL)<input type="number" min="0" step="0.01" inputMode="decimal" required value={amount} onChange={(event) => setAmount(event.target.value)} className="mt-2 min-h-12 w-full rounded border px-3 py-2 font-normal" /></label> : <div>
            <h2 className="font-semibold">Conteo por denominación</h2>
            <p className="mt-1 text-sm text-slate-600">Solo se aceptan denominaciones hondureñas configuradas.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{denominations.map((item) => <label key={item.denominacion} className="rounded border p-3"><span className="font-semibold">{item.etiqueta}</span><input aria-label={`Cantidad de ${item.etiqueta}`} type="number" min="0" step="1" inputMode="numeric" required value={counts[item.denominacion] ?? '0'} onChange={(event) => setCounts((current) => ({ ...current, [item.denominacion]: event.target.value }))} className="mt-2 min-h-11 w-full rounded border px-3" /></label>)}</div>
            <p className="mt-4 text-lg font-bold">Total del conteo: {currency(totalCents)}</p>
          </div>}
          <label className="block font-semibold">Observaciones (opcional)<textarea maxLength={1000} value={observations} onChange={(event) => setObservations(event.target.value)} className="mt-2 block min-h-24 w-full rounded border px-3 py-2 font-normal" /></label>
          <button type="submit" disabled={busy || !status || !!status.sesionActiva || (mode === 'DENOMINACIONES' && denominations.length === 0)} className="min-h-12 rounded-md bg-blue-700 px-5 py-3 font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60">{busy ? 'Abriendo…' : 'Abrir caja'}</button>
        </form>
      </section>
    </div>
  </main>
}
