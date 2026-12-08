import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import { associateSaleCustomer, getCashStatus, getPaymentSummary, registerSalePayment, searchSaleCustomers, type CashStatus, type PaymentMethod, type PaymentSummary, type WorkOrderCustomer } from '../services/api'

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
  const cashRoot = '/admin/caja'
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const token = session?.access_token
  const canPay = employee?.role === 'ADMINISTRADOR' || employee?.role === 'RECEPCIONISTA'
  const [summary, setSummary] = useState<PaymentSummary | null>(null)
  const [cashStatus, setCashStatus] = useState<CashStatus | null>(null)
  const [cashStatusError, setCashStatusError] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [received, setReceived] = useState('')
  const [notes, setNotes] = useState('')
  const [payments, setPayments] = useState<PaymentDraft[]>([])
  const [success, setSuccess] = useState<{ numeroCobro: string; cambio: string; monto: string; saldo: string } | null>(null)
  const [mode, setMode] = useState<'COMPLETO' | 'ABONO'>('COMPLETO')
  const [customerQuery, setCustomerQuery] = useState('')
  const [customerOptions, setCustomerOptions] = useState<WorkOrderCustomer[]>([])
  const [selectedCustomer, setSelectedCustomer] = useState('')
  const [associationReason, setAssociationReason] = useState('Cliente identificado antes de registrar un abono.')
  const keyForPayload = useRef<{ fingerprint: string; key: string } | null>(null)

  useEffect(() => {
    if (!token || !ventaId) return
    let active = true
    void getPaymentSummary(token, ventaId).then((data) => {
      if (!active) return
      setSummary(data)
      if (data.estadoPago === 'PAGO_PARCIAL') setMode('ABONO')
      if (data.estadoPago === 'PENDIENTE' && data.estado === 'CONFIRMADA') {
        setPayments([{ id: newId(), metodoPago: 'EFECTIVO', monto: data.saldoPendiente, referencia: '', entidadBancaria: '', observaciones: '' }])
        setReceived(data.saldoPendiente)
      }
    }).catch((cause: unknown) => active && setError(cause instanceof Error ? cause.message : 'No se pudo cargar el saldo de la venta.'))
    return () => { active = false }
  }, [token, ventaId])

  useEffect(() => {
    if (!token) return
    let active = true
    void getCashStatus(token)
      .then((status) => active && setCashStatus(status))
      .catch((cause: unknown) => active && setCashStatusError(cause instanceof Error ? cause.message : 'No se pudo consultar el estado de caja.'))
    return () => { active = false }
  }, [token])

  const assigned = useMemo(() => payments.reduce((sum, payment) => sum + cents(payment.monto), 0), [payments])
  const balance = cents(summary?.saldoPendiente ?? '0')
  const loadingSale = !summary && !error
  const cashAssigned = cents(payments.find((payment) => payment.metodoPago === 'EFECTIVO')?.monto ?? '0')
  const cashReceived = cents(received || '0')
  const change = Math.max(0, cashReceived - cashAssigned)
  const projectedBalance = balance - assigned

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
    if (assigned <= 0 || assigned > balance) return setError(`El abono debe ser mayor que cero y no superar ${money(summary.saldoPendiente)}.`)
    if (assigned < balance && !summary.cliente) return setError('Asocia un cliente a la venta antes de dejar saldo pendiente.')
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
      const totalPagado = (cents(summary.totalPagado) + cents(operation.totalCobrado)) / 100
      const saldo = Math.max(0, balance - cents(operation.totalCobrado)) / 100
      setSuccess({ numeroCobro: operation.numeroCobro, cambio: operation.cambioEntregado, monto: operation.totalCobrado, saldo: saldo.toFixed(2) })
      setSummary((current) => current ? { ...current, estadoPago: saldo === 0 ? 'PAGADO' : 'PAGO_PARCIAL', totalPagado: totalPagado.toFixed(2), saldoPendiente: saldo.toFixed(2), porcentajePagado: current.total === '0.00' ? '100.00' : ((totalPagado / Number(current.total)) * 100).toFixed(2) } : current)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo registrar el cobro.')
    } finally { setSaving(false) }
  }

  async function findCustomers(query: string) {
    setCustomerQuery(query)
    if (!token || query.trim().length < 2) { setCustomerOptions([]); return }
    try { setCustomerOptions(await searchSaleCustomers(token, query.trim())) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudieron buscar clientes.') }
  }

  async function attachCustomer() {
    if (!token || !ventaId || !selectedCustomer) return
    setSaving(true); setError('')
    try {
      await associateSaleCustomer(token, ventaId, { clienteId: selectedCustomer, motivo: associationReason })
      setSummary(await getPaymentSummary(token, ventaId))
      setCustomerOptions([]); setCustomerQuery(''); setSelectedCustomer('')
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo asociar el cliente.') }
    finally { setSaving(false) }
  }

  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session) return <Navigate to="/login" replace state={{ from: { pathname: `${cashRoot}/ventas/${ventaId ?? ''}/cobrar` } }} />
  if (employeeLoading) return <main className="p-10 text-center">Verificando permisos…</main>
  if (!canPay) return <main role="alert" className="p-10 text-center">Esta cuenta no tiene permiso para registrar cobros.</main>

  return <main className="min-h-screen bg-slate-50 px-5 py-8 text-slate-950 sm:px-8">
    <PageMetadata title="Registrar cobro" description="Registra el pago interno de una venta de Claros Auto." indexable={false} />
    <div className="mx-auto max-w-5xl">
      <AdminNavigation title="Registrar cobro" employee={employee} onSignOut={() => void signOut()} />
      <div className="mb-5 flex flex-wrap justify-between gap-3"><Link className="font-semibold text-blue-700 underline" to={ventaId ? `${cashRoot}/ventas/${ventaId}` : cashRoot}>← Volver a la venta</Link><Link className="font-semibold text-blue-700 underline" to={`${cashRoot}/cobros`}>Historial general de cobros</Link></div>
      {error && <p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">{error}</p>}
      {!cashStatus?.sesionActiva && <p role="status" className="mb-4 rounded border border-amber-300 bg-amber-50 p-3 text-amber-950">{cashStatusError ? 'No se pudo verificar la caja. ' : 'No hay una sesión de caja abierta. '}Los cobros exclusivamente con tarjeta o transferencia pueden continuar. Para recibir efectivo, <Link className="font-semibold underline" to="/admin/caja/apertura">abre la caja</Link>.</p>}
      {loadingSale ? <p role="status">Cargando saldo desde el servidor…</p> : !summary ? null : <>
        <section className="mb-5 grid gap-4 rounded-xl border bg-white p-5 shadow-sm sm:grid-cols-2">
          <div><h2 className="text-xl font-bold">{summary.numeroVenta}</h2><p>{summary.cliente?.name ?? 'Sin cliente asociado'}</p><p className="text-slate-600">{summary.tipoVenta === 'ORDEN_TRABAJO' ? `Orden ${summary.ordenTrabajo?.numeroOrden ?? ''}` : 'Venta directa'}</p>{summary.ordenTrabajo?.vehiculo && <p className="text-sm text-slate-600">{summary.ordenTrabajo.vehiculo.make} {summary.ordenTrabajo.vehiculo.model} · {summary.ordenTrabajo.vehiculo.plate ?? 'Sin placa'}</p>}</div>
          <div><dl className="grid grid-cols-2 gap-2 text-right"><dt>Total de venta</dt><dd className="font-semibold">{money(summary.total)}</dd><dt>Total pagado</dt><dd>{money(summary.totalPagado)}</dd><dt className="font-bold">Saldo pendiente</dt><dd className="font-bold text-blue-800">{money(summary.saldoPendiente)}</dd><dt>Porcentaje pagado</dt><dd>{summary.porcentajePagado}%</dd><dt>Estado de pago</dt><dd>{summary.estadoPago}</dd></dl><div className="mt-3 h-2 overflow-hidden rounded bg-slate-200"><div className="h-full bg-blue-700" style={{ width: `${Math.min(100, Number(summary.porcentajePagado))}%` }} /></div></div>
        </section>
        {success ? <section role="status" className="rounded-xl border border-green-300 bg-green-50 p-6"><h2 className="text-xl font-bold text-green-900">Cobro registrado · {success.numeroCobro}</h2><p className="mt-2">Abono recibido: {money(success.monto)} · Saldo restante: {money(success.saldo)} · Cambio: {money(success.cambio)}</p><div className="mt-4 flex flex-wrap gap-3"><Link className="rounded bg-blue-700 px-4 py-2 font-semibold text-white" to={`/admin/caja/ventas/${ventaId}`}>Ver venta e historial</Link><Link className="rounded border px-4 py-2 font-semibold" to="/admin/caja/cobros">Abrir historial de cobros</Link></div></section>
          : summary.estado !== 'CONFIRMADA' ? <p role="alert" className="rounded border border-red-300 bg-red-50 p-4 text-red-900">No se registran pagos en ventas borrador o anuladas.</p>
          : summary.estadoPago === 'PAGADO' ? <p className="rounded border border-green-300 bg-green-50 p-4 text-green-900">Esta venta ya está pagada. <Link className="font-semibold underline" to={`/admin/caja/ventas/${ventaId}`}>Ver pagos</Link></p>
          : <section className="space-y-5 rounded-xl border bg-white p-5 shadow-sm">
            <div className="space-y-3"><div><h2 className="text-xl font-bold">Modalidad del cobro</h2><p className="text-sm text-slate-600">Cada confirmación genera una nueva operación y conserva las anteriores.</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => { setMode('COMPLETO'); setPayments((current) => current.map((item, index) => index === 0 ? { ...item, monto: summary.saldoPendiente } : item)) }} className={`rounded border px-4 py-2 font-semibold ${mode === 'COMPLETO' ? 'border-blue-700 bg-blue-50 text-blue-800' : ''}`}>Pagar saldo completo</button><button type="button" onClick={() => setMode('ABONO')} className={`rounded border px-4 py-2 font-semibold ${mode === 'ABONO' ? 'border-blue-700 bg-blue-50 text-blue-800' : ''}`}>Registrar abono</button></div></div>
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold">Métodos de pago</h2><p className="text-sm text-slate-600">Distribuye este {mode === 'ABONO' ? 'abono' : 'pago'} entre uno o varios métodos.</p></div><button type="button" onClick={addMethod} disabled={payments.length >= 4} className="rounded border border-blue-700 px-3 py-2 font-semibold text-blue-700 disabled:opacity-50">＋ Agregar método</button></div>
            {payments.map((payment, index) => <article key={payment.id} className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><label className="font-semibold">Método<select className="mt-1 block w-full rounded border px-3 py-2 font-normal" value={payment.metodoPago} onChange={(event) => updatePayment(payment.id, 'metodoPago', event.target.value)}>{methods.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}</select></label><label className="font-semibold">Importe asignado<input type="number" min="0.01" step="0.01" inputMode="decimal" className="mt-1 block w-full rounded border px-3 py-2 font-normal" value={payment.monto} onChange={(event) => updatePayment(payment.id, 'monto', event.target.value)} /></label>{index > 0 && <button type="button" className="self-end py-2 text-red-700 underline" onClick={() => setPayments((current) => current.filter((line) => line.id !== payment.id))}>Retirar</button>}</div>
              {payment.metodoPago !== 'EFECTIVO' && <div className="mt-3 grid gap-3 sm:grid-cols-2"><label>Referencia / autorización<input className="mt-1 block w-full rounded border px-3 py-2" value={payment.referencia} onChange={(event) => updatePayment(payment.id, 'referencia', event.target.value)} required /></label><label>{payment.metodoPago === 'TRANSFERENCIA_BANCARIA' ? 'Banco' : 'Banco o procesador'}<input className="mt-1 block w-full rounded border px-3 py-2" value={payment.entidadBancaria} onChange={(event) => updatePayment(payment.id, 'entidadBancaria', event.target.value)} required={payment.metodoPago === 'TRANSFERENCIA_BANCARIA'} /></label></div>}
              <label className="mt-3 block">Observaciones (opcional)<input className="mt-1 block w-full rounded border px-3 py-2" value={payment.observaciones} onChange={(event) => updatePayment(payment.id, 'observaciones', event.target.value)} /></label>
            </article>)}
            {payments.some((payment) => payment.metodoPago === 'EFECTIVO') && <section className="rounded-lg border border-blue-200 bg-blue-50 p-4"><h3 className="font-bold">Efectivo y cambio</h3><p className="mb-3 text-sm text-slate-600">El ingreso se registra por el importe asignado; el excedente se devuelve como cambio.</p><label className="block max-w-sm">Efectivo recibido<input type="number" min="0" step="0.01" inputMode="decimal" className="mt-1 block w-full rounded border px-3 py-2" value={received} onChange={(event) => setReceived(event.target.value)} /></label><div className="mt-3 flex flex-wrap gap-2">{[['Exacto', cashAssigned], ['L 100', 10000], ['L 200', 20000], ['L 500', 50000], ['L 1,000', 100000]].map(([label, value]) => <button key={label} type="button" onClick={() => setReceived((Number(value) / 100).toFixed(2))} className="rounded border border-blue-300 bg-white px-3 py-1">{label}</button>)}</div><p className="mt-3 font-bold">Cambio por entregar: {money(change / 100)}</p></section>}
            <label className="block">Observaciones de la operación<textarea rows={2} maxLength={1000} className="mt-1 w-full rounded border px-3 py-2" value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
            {projectedBalance > 0 && !summary.cliente && <section className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4"><h3 className="font-bold">Se requiere identificar al cliente para dejar saldo pendiente</h3>{employee?.role === 'ADMINISTRADOR' ? <><label className="block">Buscar cliente por nombre, teléfono o correo<input value={customerQuery} onChange={(event) => void findCustomers(event.target.value)} className="mt-1 block w-full rounded border px-3 py-2" /></label>{customerOptions.map((customer) => <button key={customer.id} type="button" onClick={() => setSelectedCustomer(customer.id)} className={`mr-2 mt-1 rounded border px-3 py-2 text-left ${selectedCustomer === customer.id ? 'border-blue-700 bg-blue-100' : 'bg-white'}`}>{customer.name} · {customer.phone}</button>)}<label className="block">Motivo de asociación auditada<input value={associationReason} onChange={(event) => setAssociationReason(event.target.value)} minLength={8} maxLength={500} className="mt-1 block w-full rounded border px-3 py-2" /></label><button type="button" onClick={() => void attachCustomer()} disabled={saving || !selectedCustomer || associationReason.trim().length < 8} className="rounded bg-amber-800 px-4 py-2 font-semibold text-white disabled:opacity-50">Asociar cliente</button></> : <p>Solicita al administrador que identifique y asocie al cliente. Los abonos que dejan deuda no se pueden registrar como consumidor final.</p>}</section>}
            <div className="flex flex-wrap items-end justify-between gap-4 border-t pt-4"><div className="space-y-1"><p>Importe de esta operación: <strong>{money(assigned / 100)}</strong></p><p>Faltante para saldo completo: <strong>{money(Math.max(0, balance - assigned) / 100)}</strong></p><p>Saldo restante después del abono: <strong>{money(projectedBalance / 100)}</strong></p><p className="text-sm text-slate-500">Métodos distintos: {payments.length}</p></div><button type="button" onClick={() => void submit()} disabled={saving || assigned <= 0 || assigned > balance || (projectedBalance > 0 && !summary.cliente) || (cashAssigned > 0 && !cashStatus?.sesionActiva)} className="rounded bg-blue-700 px-5 py-3 font-bold text-white disabled:opacity-50">{saving ? 'Registrando cobro…' : 'Revisar y confirmar cobro'}</button></div>
            <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Tarjetas y transferencias se registran manualmente. Verifica la aprobación en el POS o la recepción en el banco antes de confirmar; no se conecta con pasarelas ni APIs bancarias.</p>
          </section>}
      </>}
    </div>
  </main>
}
