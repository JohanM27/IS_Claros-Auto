import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import { getPaymentSummary, registerSalePayment, type PaymentMethod, type PaymentSummary } from '../services/api'

type PaymentDraft = { id: string; metodoPago: PaymentMethod; monto: string; referencia: string; entidadBancaria: string; observaciones: string }
const methods: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'EFECTIVO', label: 'Efectivo' },
  { value: 'TARJETA_DEBITO', label: 'Tarjeta de débito' },
  { value: 'TARJETA_CREDITO', label: 'Tarjeta de crédito' },
  { value: 'TRANSFERENCIA_BANCARIA', label: 'Transferencia bancaria' },
]
const money = (value: string | number) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', minimumFractionDigits: 2 }).format(Number(value))
const newId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
const cents = (value: string) => {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return 0
  const [whole, fraction = ''] = value.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

export function SalePaymentPage() {
  const { ventaId } = useParams()
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const token = session?.access_token
  const canPay = employee?.role === 'ADMINISTRADOR' || employee?.role === 'RECEPCIONISTA'
  const [summary, setSummary] = useState<PaymentSummary | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [received, setReceived] = useState('')
  const [notes, setNotes] = useState('')
  const [payments, setPayments] = useState<PaymentDraft[]>([])
  const [success, setSuccess] = useState<{ numeroCobro: string; cambio: string } | null>(null)
  const keyForPayload = useRef<{ fingerprint: string; key: string } | null>(null)

  useEffect(() => {
    if (!token || !ventaId) return
    let active = true
    void getPaymentSummary(token, ventaId).then((data) => {
      if (!active) return
      setSummary(data)
      if (data.estadoPago === 'PENDIENTE' && data.estado === 'CONFIRMADA') {
        setPayments([{ id: newId(), metodoPago: 'EFECTIVO', monto: data.saldoPendiente, referencia: '', entidadBancaria: '', observaciones: '' }])
        setReceived(data.saldoPendiente)
      }
    }).catch((cause: unknown) => active && setError(cause instanceof Error ? cause.message : 'No se pudo cargar el saldo de la venta.'))
    return () => { active = false }
  }, [token, ventaId])

  const assigned = useMemo(() => payments.reduce((sum, payment) => sum + cents(payment.monto), 0), [payments])
  const balance = cents(summary?.saldoPendiente ?? '0')
  const loadingSale = !summary && !error
  const cashAssigned = cents(payments.find((payment) => payment.metodoPago === 'EFECTIVO')?.monto ?? '0')
  const cashReceived = cents(received || '0')
  const change = Math.max(0, cashReceived - cashAssigned)

  function updatePayment(id: string, key: keyof Omit<PaymentDraft, 'id'>, value: string) {
    setPayments((current) => current.map((payment) => payment.id === id ? { ...payment, [key]: value } : payment))
    setSuccess(null)
  }

  function addMethod() {
    const existing = new Set(payments.map((payment) => payment.metodoPago))
    const method = methods.find((option) => !existing.has(option.value))?.value ?? 'EFECTIVO'
    setPayments((current) => [...current, { id: newId(), metodoPago: method, monto: '0.00', referencia: '', entidadBancaria: '', observaciones: '' }])
  }

  async function submit() {
    if (!token || !ventaId || !summary || saving || success) return
    setError('')
    if (summary.estado !== 'CONFIRMADA') return setError('Solo se puede cobrar una venta confirmada.')
    if (assigned !== balance) return setError(`Los métodos deben cubrir exactamente ${money(summary.saldoPendiente)}.`)
    if (cashReceived < cashAssigned) return setError('El efectivo recibido no puede ser menor al importe de efectivo asignado.')
    for (const payment of payments) {
      if (cents(payment.monto) <= 0) return setError('Todos los importes deben ser mayores que cero.')
      if (payment.metodoPago !== 'EFECTIVO' && !payment.referencia.trim()) return setError('Agrega la referencia de cada tarjeta o transferencia.')
      if (payment.metodoPago === 'TRANSFERENCIA_BANCARIA' && !payment.entidadBancaria.trim()) return setError('Indica el banco de la transferencia.')
    }
    const request = {
      pagos: payments.map(({ metodoPago, monto, referencia, entidadBancaria, observaciones }) => ({
        metodoPago, monto, ...(referencia.trim() ? { referencia: referencia.trim() } : {}),
        ...(entidadBancaria.trim() ? { entidadBancaria: entidadBancaria.trim() } : {}),
        ...(observaciones.trim() ? { observaciones: observaciones.trim() } : {}),
      })),
      efectivoRecibido: cashAssigned ? (received || '0') : '0',
      ...(notes.trim() ? { observaciones: notes.trim() } : {}),
    }
    const fingerprint = JSON.stringify(request)
    if (keyForPayload.current?.fingerprint !== fingerprint) keyForPayload.current = { fingerprint, key: newId() }
    const methodNames = payments.map((payment) => `${methods.find((option) => option.value === payment.metodoPago)?.label}: ${money(payment.monto)}`).join('\n')
    if (!window.confirm(`Confirmar cobro de ${summary.numeroVenta} · ${summary.cliente?.name ?? 'Sin cliente'}\nSaldo: ${money(summary.saldoPendiente)}\n${methodNames}\nEfectivo recibido: ${money(cashAssigned ? received || '0' : '0')}\nCambio: ${money(change / 100)}\n\nConfirma que los pagos de tarjeta o transferencia fueron aprobados/verificados externamente.`)) return
    setSaving(true)
    try {
      const operation = await registerSalePayment(token, ventaId, { ...request, claveIdempotencia: keyForPayload.current.key })
      setSuccess({ numeroCobro: operation.numeroCobro, cambio: operation.cambioEntregado })
      setSummary((current) => current ? { ...current, estadoPago: 'PAGADO', totalPagado: current.total, saldoPendiente: '0.00' } : current)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo registrar el cobro.')
    } finally { setSaving(false) }
  }

  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session) return <Navigate to="/login" replace state={{ from: { pathname: `/admin/ventas/${ventaId ?? ''}/cobrar` } }} />
  if (employeeLoading) return <main className="p-10 text-center">Verificando permisos…</main>
  if (!canPay) return <main role="alert" className="p-10 text-center">Esta cuenta no tiene permiso para registrar cobros.</main>

  return <main className="min-h-screen bg-slate-50 px-5 py-8 text-slate-950 sm:px-8">
    <PageMetadata title="Registrar cobro" description="Registra el pago interno de una venta de Claros Auto." indexable={false} />
    <div className="mx-auto max-w-5xl">
      <AdminNavigation title="Registrar cobro" employee={employee} onSignOut={() => void signOut()} />
      <div className="mb-5 flex flex-wrap justify-between gap-3"><Link className="font-semibold text-blue-700 underline" to={ventaId ? `/admin/ventas/${ventaId}` : '/admin/ventas'}>← Volver a la venta</Link><Link className="font-semibold text-blue-700 underline" to="/admin/ventas/pagos">Historial general de cobros</Link></div>
      {error && <p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">{error}</p>}
      {loadingSale ? <p role="status">Cargando saldo desde el servidor…</p> : !summary ? null : <>
        <section className="mb-5 grid gap-4 rounded-xl border bg-white p-5 shadow-sm sm:grid-cols-2">
          <div><h2 className="text-xl font-bold">{summary.numeroVenta}</h2><p>{summary.cliente?.name ?? 'Sin cliente asociado'}</p><p className="text-slate-600">{summary.tipoVenta === 'ORDEN_TRABAJO' ? `Orden ${summary.ordenTrabajo?.numeroOrden ?? ''}` : 'Venta directa'}</p>{summary.ordenTrabajo?.vehiculo && <p className="text-sm text-slate-600">{summary.ordenTrabajo.vehiculo.make} {summary.ordenTrabajo.vehiculo.model} · {summary.ordenTrabajo.vehiculo.plate ?? 'Sin placa'}</p>}</div>
          <dl className="grid grid-cols-2 gap-2 text-right"><dt>Total de venta</dt><dd className="font-semibold">{money(summary.total)}</dd><dt>Total pagado</dt><dd>{money(summary.totalPagado)}</dd><dt className="font-bold">Saldo pendiente</dt><dd className="font-bold text-blue-800">{money(summary.saldoPendiente)}</dd><dt>Estado de pago</dt><dd>{summary.estadoPago}</dd></dl>
        </section>
        {success ? <section role="status" className="rounded-xl border border-green-300 bg-green-50 p-6"><h2 className="text-xl font-bold text-green-900">Cobro registrado · {success.numeroCobro}</h2><p className="mt-2">Total cobrado: {money(summary.total)} · Cambio: {money(success.cambio)}</p><div className="mt-4 flex flex-wrap gap-3"><Link className="rounded bg-blue-700 px-4 py-2 font-semibold text-white" to={`/admin/ventas/${ventaId}`}>Ver venta e historial</Link><Link className="rounded border px-4 py-2 font-semibold" to="/admin/ventas/pagos">Abrir historial de cobros</Link></div></section>
          : summary.estado !== 'CONFIRMADA' ? <p role="alert" className="rounded border border-red-300 bg-red-50 p-4 text-red-900">No se registran pagos en ventas borrador o anuladas.</p>
          : summary.estadoPago === 'PAGADO' ? <p className="rounded border border-green-300 bg-green-50 p-4 text-green-900">Esta venta ya está pagada. <Link className="font-semibold underline" to={`/admin/ventas/${ventaId}`}>Ver pagos</Link></p>
          : <section className="space-y-5 rounded-xl border bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">Métodos de pago</h2><p className="text-sm text-slate-600">La suma debe cubrir el saldo completo. Los pagos se confirman juntos.</p></div><button type="button" onClick={addMethod} disabled={payments.length >= 4} className="rounded border border-blue-700 px-3 py-2 font-semibold text-blue-700 disabled:opacity-50">＋ Agregar método</button></div>
            {payments.map((payment, index) => <article key={payment.id} className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><label className="font-semibold">Método<select className="mt-1 block w-full rounded border px-3 py-2 font-normal" value={payment.metodoPago} onChange={(event) => updatePayment(payment.id, 'metodoPago', event.target.value)}>{methods.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}</select></label><label className="font-semibold">Importe asignado<input type="number" min="0.01" step="0.01" inputMode="decimal" className="mt-1 block w-full rounded border px-3 py-2 font-normal" value={payment.monto} onChange={(event) => updatePayment(payment.id, 'monto', event.target.value)} /></label>{index > 0 && <button type="button" className="self-end py-2 text-red-700 underline" onClick={() => setPayments((current) => current.filter((line) => line.id !== payment.id))}>Retirar</button>}</div>
              {payment.metodoPago !== 'EFECTIVO' && <div className="mt-3 grid gap-3 sm:grid-cols-2"><label>Referencia / autorización<input className="mt-1 block w-full rounded border px-3 py-2" value={payment.referencia} onChange={(event) => updatePayment(payment.id, 'referencia', event.target.value)} required /></label><label>{payment.metodoPago === 'TRANSFERENCIA_BANCARIA' ? 'Banco' : 'Banco o procesador'}<input className="mt-1 block w-full rounded border px-3 py-2" value={payment.entidadBancaria} onChange={(event) => updatePayment(payment.id, 'entidadBancaria', event.target.value)} required={payment.metodoPago === 'TRANSFERENCIA_BANCARIA'} /></label></div>}
              <label className="mt-3 block">Observaciones (opcional)<input className="mt-1 block w-full rounded border px-3 py-2" value={payment.observaciones} onChange={(event) => updatePayment(payment.id, 'observaciones', event.target.value)} /></label>
            </article>)}
            {payments.some((payment) => payment.metodoPago === 'EFECTIVO') && <section className="rounded-lg border border-blue-200 bg-blue-50 p-4"><h3 className="font-bold">Efectivo y cambio</h3><p className="mb-3 text-sm text-slate-600">El ingreso se registra por el importe asignado; el excedente se devuelve como cambio.</p><label className="block max-w-sm">Efectivo recibido<input type="number" min="0" step="0.01" inputMode="decimal" className="mt-1 block w-full rounded border px-3 py-2" value={received} onChange={(event) => setReceived(event.target.value)} /></label><div className="mt-3 flex flex-wrap gap-2">{[['Exacto', cashAssigned], ['L 100', 10000], ['L 200', 20000], ['L 500', 50000], ['L 1,000', 100000]].map(([label, value]) => <button key={label} type="button" onClick={() => setReceived((Number(value) / 100).toFixed(2))} className="rounded border border-blue-300 bg-white px-3 py-1">{label}</button>)}</div><p className="mt-3 font-bold">Cambio por entregar: {money(change / 100)}</p></section>}
            <label className="block">Observaciones de la operación<textarea rows={2} maxLength={1000} className="mt-1 w-full rounded border px-3 py-2" value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
            <div className="flex flex-wrap items-end justify-between gap-4 border-t pt-4"><div className="space-y-1"><p>Total asignado: <strong>{money(assigned / 100)}</strong></p><p>Faltante: <strong>{money(Math.max(0, balance - assigned) / 100)}</strong></p><p className="text-sm text-slate-500">Métodos distintos: {payments.length}</p></div><button type="button" onClick={() => void submit()} disabled={saving || assigned !== balance || balance <= 0} className="rounded bg-blue-700 px-5 py-3 font-bold text-white disabled:opacity-50">{saving ? 'Registrando cobro…' : 'Revisar y confirmar cobro'}</button></div>
            <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Tarjetas y transferencias se registran manualmente. Verifica la aprobación en el POS o la recepción en el banco antes de confirmar; no se conecta con pasarelas ni APIs bancarias.</p>
          </section>}
      </>}
    </div>
  </main>
}
