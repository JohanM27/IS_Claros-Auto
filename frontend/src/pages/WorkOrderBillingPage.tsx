import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import {
  confirmWorkOrderInvoice,
  getPendingInvoiceWorkOrders,
  getWorkOrderInvoicePreview,
  type PendingInvoiceOrdersPage,
  type WorkOrderInvoicePreview,
} from '../services/api'

const pageSize = 10

function money(value: string) {
  return new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL' }).format(Number(value))
}

function date(value: string | null) {
  return value
    ? new Intl.DateTimeFormat('es-HN', { dateStyle: 'medium', timeZone: 'America/Tegucigalpa' }).format(new Date(value))
    : 'No registrada'
}

function newKey() {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
}

export function WorkOrderBillingPage() {
  const { ordenId } = useParams()
  const inCashDesk = useLocation().pathname.startsWith('/admin/caja/')
  const cashRoot = inCashDesk ? '/admin/caja' : '/admin/ventas'
  const navigate = useNavigate()
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const accessToken = session?.access_token
  const canRead = employee?.role === 'ADMINISTRADOR' || employee?.role === 'RECEPCIONISTA'
  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session)
    return <Navigate to="/login" replace state={{ from: { pathname: inCashDesk ? '/admin/caja/ordenes-finalizadas' : '/admin/ventas/ordenes' } }} />
  if (employeeLoading) return <main className="p-10 text-center">Verificando permisos…</main>
  if (!canRead) return <main role="alert" className="p-10 text-center">Esta cuenta no tiene permiso para facturar órdenes.</main>

  return (
    <main className="min-h-screen bg-slate-50 px-5 py-8 text-slate-950 sm:px-8">
      <PageMetadata title={ordenId ? 'Cobrar orden finalizada' : 'Órdenes finalizadas por cobrar'} description="Revisa las órdenes terminadas y continúa a caja para registrar el pago." indexable={false} />
      <div className="mx-auto max-w-6xl">
        <AdminNavigation title="Órdenes finalizadas por cobrar" employee={employee} onSignOut={() => void signOut()} />
        {ordenId && accessToken ? (
          <InvoicePreview accessToken={accessToken} orderId={ordenId} cashRoot={cashRoot} onConfirmed={(saleId) => navigate(`/admin/caja/ventas/${saleId}/cobrar`, { replace: true })} />
        ) : accessToken ? (
          <PendingOrders accessToken={accessToken} cashRoot={cashRoot} />
        ) : null}
      </div>
    </main>
  )
}

function PendingOrders({ accessToken, cashRoot }: { accessToken: string; cashRoot: string }) {
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [plate, setPlate] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [page, setPage] = useState(1)
  const [loadState, setLoadState] = useState<{
    key: string
    result?: PendingInvoiceOrdersPage
    error?: string
  } | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [query])

  const filters = useMemo(() => ({
    page,
    pageSize,
    q: debouncedQuery || undefined,
    placa: plate.trim() || undefined,
    fechaDesde: dateFrom || undefined,
    fechaHasta: dateTo || undefined,
  }), [dateFrom, dateTo, debouncedQuery, page, plate])
  const requestKey = JSON.stringify(filters)

  useEffect(() => {
    let active = true
    void getPendingInvoiceWorkOrders(accessToken, filters)
      .then((value) => active && setLoadState({ key: requestKey, result: value }))
      .catch((cause: unknown) => active && setLoadState({ key: requestKey, error: cause instanceof Error ? cause.message : 'No se pudieron cargar las órdenes.' }))
    return () => { active = false }
  }, [accessToken, filters, requestKey])

  const loading = loadState?.key !== requestKey
  const result = loadState?.key === requestKey ? loadState.result : null
  const error = loadState?.key === requestKey ? loadState.error : ''

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Órdenes finalizadas por cobrar</h2>
          <p className="mt-1 text-slate-600">Revisa el trabajo y registra su venta y pago desde caja.</p>
        </div>
        <Link to={cashRoot} className="font-semibold text-blue-700 underline">Volver a {cashRoot === '/admin/caja' ? 'caja' : 'ventas'}</Link>
      </div>
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm font-semibold">Orden o cliente
          <input className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-normal" value={query} placeholder="Número, nombre de cliente" onChange={(event) => { setQuery(event.target.value); setPage(1) }} />
        </label>
        <label className="text-sm font-semibold">Placa
          <input className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-normal" value={plate} onChange={(event) => { setPlate(event.target.value); setPage(1) }} />
        </label>
        <label className="text-sm font-semibold">Finalizada desde
          <input type="date" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-normal" value={dateFrom} onChange={(event) => { setDateFrom(event.target.value); setPage(1) }} />
        </label>
        <label className="text-sm font-semibold">Finalizada hasta
          <input type="date" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-normal" value={dateTo} onChange={(event) => { setDateTo(event.target.value); setPage(1) }} />
        </label>
      </div>
      {error && <p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">{error}</p>}
      {loading ? <p role="status">Cargando órdenes pendientes…</p> : result?.data.length ? (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-sm">
              <thead><tr className="border-b text-slate-600">{['Orden', 'Cliente', 'Vehículo / placa', 'Ingreso', 'Finalización', 'Mecánico', 'Repuestos', 'Mano de obra', 'Total', 'Estado', 'Acción'].map((heading) => <th className="p-2" key={heading}>{heading}</th>)}</tr></thead>
              <tbody>{result.data.map((order) => <tr className="border-b last:border-0" key={order.id}>
                <td className="p-2 font-semibold">{order.numeroOrden}</td>
                <td className="p-2">{order.cliente.name}</td>
                <td className="p-2">{order.vehiculo.make} {order.vehiculo.model}<span className="block text-slate-500">{order.vehiculo.plate ?? 'Sin placa'}</span></td>
                <td className="p-2">{date(order.fechaIngreso)}</td><td className="p-2">{date(order.fechaFinalizacion)}</td>
                <td className="p-2">{order.mecanicoResponsable ?? 'Sin asignar'}</td>
                <td className="p-2">{money(order.totalRepuestos)}</td><td className="p-2">{money(order.totalManoObra)}</td>
                <td className="p-2 font-semibold">{money(order.total)}</td><td className="p-2">Pendiente</td>
                <td className="p-2"><Link className="whitespace-nowrap font-semibold text-blue-700 underline" to={`${cashRoot}/${cashRoot === '/admin/caja' ? 'facturar-orden' : 'facturar-orden'}/${order.id}`}>Revisar y cobrar</Link></td>
              </tr>)}</tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center justify-between gap-3 text-sm">
            <span>{result.pagination.total} órdenes · página {result.pagination.page} de {result.pagination.totalPages}</span>
            <div className="flex gap-2"><button className="rounded border px-3 py-2 disabled:opacity-50" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Anterior</button><button className="rounded border px-3 py-2 disabled:opacity-50" disabled={page >= result.pagination.totalPages} onClick={() => setPage((value) => value + 1)}>Siguiente</button></div>
          </div>
        </>
      ) : <p className="rounded-md bg-slate-50 p-5 text-slate-600">No hay órdenes finalizadas pendientes de facturación con estos filtros.</p>}
    </section>
  )
}

function InvoicePreview({ accessToken, orderId, cashRoot, onConfirmed }: { accessToken: string; orderId: string; cashRoot: string; onConfirmed: (saleId: string) => void }) {
  const [loadState, setLoadState] = useState<{
    orderId: string
    preview?: WorkOrderInvoicePreview
    error?: string
    loading: boolean
  } | null>(null)
  const [saving, setSaving] = useState(false)
  const [key] = useState(newKey)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    let active = true
    void getWorkOrderInvoicePreview(accessToken, orderId)
      .then((preview) => active && setLoadState({ orderId, preview, loading: false }))
      .catch((cause: unknown) => active && setLoadState({ orderId, error: cause instanceof Error ? cause.message : 'No se pudo recuperar la vista previa.', loading: false }))
    return () => { active = false }
  }, [accessToken, orderId, refresh])

  const loading = !loadState || loadState.orderId !== orderId || loadState.loading
  const preview = loadState?.orderId === orderId ? loadState.preview ?? null : null
  const error = loadState?.orderId === orderId ? loadState.error ?? '' : ''
  function reload() {
    setLoadState({ orderId, loading: true })
    setRefresh((value) => value + 1)
  }

  async function confirm() {
    if (!preview || saving) return
    const approved = window.confirm(`Confirmar venta interna por ${money(preview.total)}. Esta operación no registra pagos ni descuenta existencias. ¿Continuar?`)
    if (!approved) return
    setSaving(true)
    setLoadState((current) => current ? { ...current, error: undefined } : current)
    try {
      const sale = await confirmWorkOrderInvoice(accessToken, orderId, { idempotencyKey: key, huellaVistaPrevia: preview.huellaVistaPrevia })
      onConfirmed(sale.id)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'No se pudo confirmar la venta.'
      setLoadState((current) => current && current.orderId === orderId
        ? { ...current, error: message, ...(message.toLowerCase().includes('cambió') ? { preview: undefined } : {}) }
        : current)
    } finally { setSaving(false) }
  }

  if (loading) return <p role="status">Recuperando datos históricos de la orden…</p>
  if (!preview) return <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"><p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">{error || 'No se pudo cargar la vista previa.'}</p><div className="flex gap-4"><button className="font-semibold text-blue-700 underline" onClick={() => void reload()}>Actualizar vista previa</button><Link className="font-semibold text-blue-700 underline" to={`${cashRoot}/${cashRoot === '/admin/caja' ? 'ordenes-finalizadas' : 'ordenes'}`}>Volver a órdenes pendientes</Link></div></section>

  return (
    <section className="space-y-5">
      <Link to={`${cashRoot}/${cashRoot === '/admin/caja' ? 'ordenes-finalizadas' : 'ordenes'}`} className="font-semibold text-blue-700 underline">← Órdenes pendientes</Link>
      {error && <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-red-900">{error}</p>}
      <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-2xl font-black">Vista previa · {preview.orden.numeroOrden}</h2><p className="mt-1 text-slate-600">Orden finalizada · venta interna · todavía sin confirmar</p></div><span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-900">Pendiente de facturación</span></div>
        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <section><h3 className="font-bold">Cliente</h3><p>{preview.orden.cliente.name}</p><p className="text-slate-600">{preview.orden.cliente.phone}</p><p className="text-slate-600">{preview.orden.cliente.email ?? 'Correo no registrado'}</p></section>
          <section><h3 className="font-bold">Vehículo</h3><p>{preview.orden.vehiculo.make} {preview.orden.vehiculo.model} · {preview.orden.vehiculo.year}</p><p className="text-slate-600">Placa: {preview.orden.vehiculo.plate ?? 'No registrada'} · Kilometraje: {preview.orden.kilometraje?.toLocaleString('es-HN') ?? 'No registrado'}</p></section>
          <section><h3 className="font-bold">Fechas y responsable</h3><p>Ingreso: {date(preview.orden.fechaIngreso)}</p><p>Finalización: {date(preview.orden.fechaFinalizacion)}</p><p>Mecánico: {preview.orden.mecanicoResponsable ?? 'Sin asignar'}</p></section>
          <section><h3 className="font-bold">Observaciones</h3><p className="whitespace-pre-wrap text-slate-600">{preview.observaciones ?? 'Sin observaciones'}</p></section>
        </div>
      </article>
      <article className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="mb-4 text-lg font-bold">Servicios, mano de obra y repuestos utilizados</h3>
        <table className="w-full min-w-[700px] text-left text-sm"><thead><tr className="border-b text-slate-600"><th className="p-2">Tipo</th><th className="p-2">Descripción / SKU</th><th className="p-2">Cantidad</th><th className="p-2">Precio histórico</th><th className="p-2">Subtotal</th></tr></thead><tbody>{preview.detalles.map((line, index) => <tr className="border-b last:border-0" key={`${line.ordenTrabajoRepuestoId ?? line.trabajoRealizadoId}-${index}`}><td className="p-2">{line.tipoDetalle === 'REPUESTO' ? 'Repuesto' : 'Mano de obra'}</td><td className="p-2">{line.descripcionHistorica}{line.skuHistorico && <span className="block text-slate-500">{line.skuHistorico}</span>}</td><td className="p-2">{line.cantidad} {line.unidadMedidaHistorica}</td><td className="p-2">{money(line.precioUnitario)}</td><td className="p-2">{money(line.subtotal)}</td></tr>)}</tbody></table>
        <dl className="ml-auto mt-5 max-w-sm space-y-2 text-right"><div className="flex justify-between"><dt>Servicios</dt><dd>{money(preview.totalServicios)}</dd></div><div className="flex justify-between"><dt>Mano de obra</dt><dd>{money(preview.totalManoObra)}</dd></div><div className="flex justify-between"><dt>Repuestos (netos)</dt><dd>{money(preview.totalRepuestos)}</dd></div><div className="flex justify-between border-t pt-2 text-lg font-black"><dt>Total general</dt><dd>{money(preview.total)}</dd></div></dl>
      </article>
      <p className="rounded-md border border-amber-300 bg-amber-50 p-4 text-amber-950">Primero se registra la venta interna; después pasarás al cobro. Este documento no es una factura fiscal y no vuelve a descontar repuestos.</p>
      <div className="flex flex-wrap gap-3"><button onClick={() => void reload()} disabled={saving} className="rounded-md border border-slate-300 bg-white px-4 py-2 font-semibold">Actualizar vista previa</button><button onClick={() => void confirm()} disabled={saving} className="rounded-md bg-slate-900 px-4 py-2 font-semibold text-white disabled:opacity-60">{saving ? 'Continuando…' : 'Continuar a cobro'}</button></div>
    </section>
  )
}
