import { Permission } from '../auth/PermissionGuard'
import { useEffect, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import { SalesDocumentsPanel } from '../components/SalesDocumentsPanel'
import {
  getSale,
  getSales,
  getSalesSummary,
  getFilteredSalesSummary,
  exportSalesHistory,
  type Sale,
  type SaleDetail,
  type SaleFilters,
  type SalesPageData,
  type SalesSummary,
  type FilteredSalesSummary,
} from '../services/api'

const pageSize = 10
const loginRedirectState = { from: { pathname: '/admin/ventas' } }
const paymentMethodLabels = {
  EFECTIVO: 'Efectivo',
  TARJETA_DEBITO: 'Tarjeta de débito',
  TARJETA_CREDITO: 'Tarjeta de crédito',
  TRANSFERENCIA_BANCARIA: 'Transferencias',
} as const

function formatMoney(value: string) {
  return new Intl.NumberFormat('es-HN', {
    style: 'currency',
    currency: 'HNL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value))
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('es-HN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'America/Tegucigalpa',
  }).format(new Date(value))
}

function saleTypeLabel(sale: Sale) {
  return sale.tipoVenta === 'ORDEN_TRABAJO' ? 'Orden de trabajo' : 'Venta directa'
}

export function SalesPage() {
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const accessToken = session?.access_token
  const [searchParams] = useSearchParams()
  const customerId = searchParams.get('clienteId') ?? undefined
  const vehicleId = searchParams.get('vehiculoId') ?? undefined
  const canRead = employee?.role === 'ADMINISTRADOR' || employee?.role === 'RECEPCIONISTA'
  const isAdmin = employee?.role === 'ADMINISTRADOR'
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [type, setType] = useState<SaleFilters['tipoVenta']>()
  const [status, setStatus] = useState<SaleFilters['estado']>()
  const [paymentStatus, setPaymentStatus] = useState<SaleFilters['estadoPago']>()
  const [paymentMethod, setPaymentMethod] = useState<SaleFilters['metodoPago']>()
  const [condition, setCondition] = useState<SaleFilters['condicionPago']>()
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [paymentFromDate, setPaymentFromDate] = useState('')
  const [paymentToDate, setPaymentToDate] = useState('')
  const [minAmount, setMinAmount] = useState('')
  const [maxAmount, setMaxAmount] = useState('')
  const [plate, setPlate] = useState('')
  const [responsibleId, setResponsibleId] = useState('')
  const [sort, setSort] = useState<SaleFilters['ordenarPor']>('fechaCreacion')
  const [sortOrder, setSortOrder] = useState<SaleFilters['orden']>('desc')
  const [pageNumber, setPageNumber] = useState(1)
  const [listState, setListState] = useState<{
    key: string
    value: SalesPageData | null
    error: string
  } | null>(null)
  const [summaryState, setSummaryState] = useState<{
    token: string
    value: SalesSummary | null
    error: string
  } | null>(null)
  const [filteredSummaryState, setFilteredSummaryState] = useState<{ key: string; value: FilteredSalesSummary | null; error: string } | null>(null)
  const [selected, setSelected] = useState<SaleDetail | null>(null)
  const [detailError, setDetailError] = useState('')
  const [exportError, setExportError] = useState('')
  const [detailLoading, setDetailLoading] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [query])

  const filterKey = `${accessToken ?? ''}|${JSON.stringify({ q: debouncedQuery, tipoVenta: type, estado: status, estadoPago: paymentStatus, metodoPago: paymentMethod, condicionPago: condition, fechaDesde: fromDate, fechaHasta: toDate, fechaPagoDesde: paymentFromDate, fechaPagoHasta: paymentToDate, montoMin: minAmount, montoMax: maxAmount, placa: plate, responsableId: responsibleId, ordenarPor: sort, orden: sortOrder, clienteId: customerId, vehiculoId: vehicleId, pageNumber })}`
  useEffect(() => {
    if (!accessToken || employeeLoading || !canRead) return
    let active = true
    const filters: SaleFilters = { page: pageNumber, pageSize }
    if (debouncedQuery) filters.q = debouncedQuery
    if (type) filters.tipoVenta = type
    if (status) filters.estado = status
    if (paymentStatus) filters.estadoPago = paymentStatus
    if (paymentMethod) filters.metodoPago = paymentMethod
    if (condition) filters.condicionPago = condition
    if (fromDate) filters.fechaDesde = fromDate
    if (toDate) filters.fechaHasta = toDate
    if (paymentFromDate) filters.fechaPagoDesde = paymentFromDate
    if (paymentToDate) filters.fechaPagoHasta = paymentToDate
    if (minAmount) filters.montoMin = minAmount
    if (maxAmount) filters.montoMax = maxAmount
    if (plate) filters.placa = plate
    if (responsibleId) filters.responsableId = responsibleId
    if (customerId) filters.clienteId = customerId
    if (vehicleId) filters.vehiculoId = vehicleId
    filters.ordenarPor = sort
    filters.orden = sortOrder
    void getSales(accessToken, filters)
      .then((value) => {
        if (active) setListState({ key: filterKey, value, error: '' })
      })
      .catch((error: unknown) => {
        if (active)
          setListState({
            key: filterKey,
            value: null,
            error: error instanceof Error ? error.message : 'No se pudo cargar el historial.',
          })
      })
    return () => {
      active = false
    }
  }, [accessToken, canRead, debouncedQuery, employeeLoading, filterKey, pageNumber, status, type, paymentStatus, paymentMethod, condition, fromDate, toDate, paymentFromDate, paymentToDate, minAmount, maxAmount, plate, responsibleId, customerId, vehicleId, sort, sortOrder])

  useEffect(() => {
    if (!accessToken || employeeLoading || !canRead) return
    let active = true
    const filters: SaleFilters = { q: debouncedQuery || undefined, tipoVenta: type, estado: status, estadoPago: paymentStatus, metodoPago: paymentMethod, condicionPago: condition, fechaDesde: fromDate || undefined, fechaHasta: toDate || undefined, fechaPagoDesde: paymentFromDate || undefined, fechaPagoHasta: paymentToDate || undefined, montoMin: minAmount || undefined, montoMax: maxAmount || undefined, placa: plate || undefined, responsableId: responsibleId || undefined, clienteId: customerId, vehiculoId: vehicleId, ordenarPor: sort, orden: sortOrder }
    void getFilteredSalesSummary(accessToken, filters).then((value) => { if (active) setFilteredSummaryState({ key: filterKey, value, error: '' }) }).catch((error: unknown) => { if (active) setFilteredSummaryState({ key: filterKey, value: null, error: error instanceof Error ? error.message : 'No se pudo cargar el resumen filtrado.' }) })
    return () => { active = false }
  }, [accessToken, canRead, condition, customerId, debouncedQuery, employeeLoading, filterKey, fromDate, maxAmount, minAmount, paymentFromDate, paymentMethod, paymentStatus, paymentToDate, plate, responsibleId, sort, sortOrder, status, toDate, type, vehicleId])

  useEffect(() => {
    if (!accessToken || employeeLoading || !canRead) return
    let active = true
    void getSalesSummary(accessToken)
      .then((value) => {
        if (active) setSummaryState({ token: accessToken, value, error: '' })
      })
      .catch((error: unknown) => {
        if (active)
          setSummaryState({
            token: accessToken,
            value: null,
            error: error instanceof Error ? error.message : 'No se pudo cargar el resumen.',
          })
      })
    return () => {
      active = false
    }
  }, [accessToken, canRead, employeeLoading])

  async function showDetails(sale: Sale) {
    if (!accessToken) return
    setDetailLoading(true)
    setDetailError('')
    try {
      setSelected(await getSale(accessToken, sale.id))
    } catch (error) {
      setDetailError(error instanceof Error ? error.message : 'No se pudo cargar el detalle.')
    } finally {
      setDetailLoading(false)
    }
  }

  async function exportHistory() {
    if (!accessToken || !isAdmin) return
    setExportError('')
    try {
      await exportSalesHistory(accessToken, {
        q: debouncedQuery || undefined, tipoVenta: type, estado: status, estadoPago: paymentStatus,
        metodoPago: paymentMethod, condicionPago: condition, fechaDesde: fromDate || undefined,
        fechaHasta: toDate || undefined, fechaPagoDesde: paymentFromDate || undefined,
        fechaPagoHasta: paymentToDate || undefined, montoMin: minAmount || undefined,
        montoMax: maxAmount || undefined, placa: plate || undefined, clienteId: customerId,
        vehiculoId: vehicleId, responsableId: responsibleId || undefined, ordenarPor: sort, orden: sortOrder,
      })
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'No se pudo exportar el historial.')
    }
  }

  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session)
    return <Navigate to="/login" replace state={loginRedirectState} />

  const list = listState?.key === filterKey ? listState : null
  const summary = summaryState && summaryState.token === accessToken ? summaryState.value : null
  const filteredSummary = filteredSummaryState?.key === filterKey ? filteredSummaryState : null

  return (
    <main className="min-h-screen bg-slate-50 px-5 py-10 text-slate-950 sm:px-8">
      <PageMetadata
        title="Ventas y facturación"
        description="Consulta el registro inicial de ventas de Claros Auto."
        indexable={false}
      />
      <div className="mx-auto max-w-6xl">
        <AdminNavigation
          title="Ventas y facturación"
          employee={employee}
          onSignOut={() => void signOut()}
        />
        {employeeLoading ? (
          <p role="status">Verificando permisos…</p>
        ) : !canRead ? (
          <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-4 text-red-900">
            Esta cuenta no tiene un rol autorizado para consultar ventas.
          </p>
        ) : (
          <>
            <p className="mb-6 text-lg text-slate-600">
              Ventas internas, facturación desde órdenes y cobros registrados.
            </p>
            <section aria-labelledby="sales-summary-heading" className="mb-8">
              <h2 id="sales-summary-heading" className="mb-4 text-xl font-bold">
                Resumen de ventas confirmadas
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  ['Ventas confirmadas', summary ? String(summary.ventasConfirmadas) : null],
                  ['Total vendido', summary ? formatMoney(summary.totalVendido) : null],
                  ['Ventas de hoy', summary ? String(summary.ventasHoy) : null],
                  ['Total vendido hoy', summary ? formatMoney(summary.totalVendidoHoy) : null],
                  ['Ventas del mes', summary ? String(summary.ventasMes) : null],
                  ['Total vendido del mes', summary ? formatMoney(summary.totalVendidoMes) : null],
                  ...(isAdmin ? [
                    ['Total cobrado', summary?.totalCobrado ? formatMoney(summary.totalCobrado) : null],
                    ['Saldo pendiente', summary?.saldoPendiente ? formatMoney(summary.saldoPendiente) : null],
                    ['Ventas pagadas', summary?.ventasPagadas === null || summary?.ventasPagadas === undefined ? null : String(summary.ventasPagadas)],
                    ['Ventas pendientes de pago', summary?.ventasPendientesPago === null || summary?.ventasPendientesPago === undefined ? null : String(summary.ventasPendientesPago)],
                    ['Cobrado hoy', summary?.totalCobradoHoy ? formatMoney(summary.totalCobradoHoy) : null],
                    ['Cobrado este mes', summary?.totalCobradoMes ? formatMoney(summary.totalCobradoMes) : null],
                  ] as Array<[string, string | null]> : []),
                ].map(([label, value]) => (
                  <article
                    key={label}
                    className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
                  >
                    <h3 className="font-semibold">{label}</h3>
                    <p className="mt-2 text-slate-600">
                      {summaryState?.error ?? value ?? 'Cargando…'}
                    </p>
                  </article>
                ))}
              </div>
              {isAdmin && (
                <p className="mt-3 text-sm text-slate-500">
                  El total cobrado refleja pagos registrados, no ganancias ni efectivo físico en caja.
                </p>
              )}
              {isAdmin && summary?.pagosPorMetodoHoy && summary.pagosPorMetodoMes && (
                <div className="mt-5 overflow-x-auto rounded-lg border bg-white">
                  <h3 className="px-4 pt-4 font-bold">Cobros por método</h3>
                  <table className="w-full min-w-[480px] text-left text-sm">
                    <thead><tr className="border-b text-slate-600"><th className="p-3">Método</th><th className="p-3">Hoy</th><th className="p-3">Este mes</th></tr></thead>
                    <tbody>{Object.entries(paymentMethodLabels).map(([method, label]) => (
                      <tr className="border-b last:border-0" key={method}>
                        <th scope="row" className="p-3 font-medium">{label}</th>
                        <td className="p-3">{formatMoney(summary.pagosPorMetodoHoy![method as keyof typeof paymentMethodLabels])}</td>
                        <td className="p-3">{formatMoney(summary.pagosPorMetodoMes![method as keyof typeof paymentMethodLabels])}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </section>

            <section
              aria-labelledby="sales-history-heading"
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <h2 id="sales-history-heading" className="mb-4 text-xl font-bold">
                Historial de ventas
              </h2>
              <div className="mb-4 flex flex-wrap justify-end gap-3">
                {isAdmin && <button type="button" onClick={() => void exportHistory()} className="rounded-md border border-green-700 px-4 py-2 font-semibold text-green-800">Exportar a Excel</button>}
                <Permission code="pagos.ver"><Link
                  to="/admin/caja/cobros"
                  className="rounded-md border border-blue-700 px-4 py-2 font-semibold text-blue-700"
                >
                  Historial de cobros
                </Link></Permission>
                <Permission code="ventas.confirmar"><Link
                  to="/admin/caja/ordenes-finalizadas"
                  className="rounded-md border border-blue-700 px-4 py-2 font-semibold text-blue-700"
                >
                  Órdenes finalizadas por cobrar
                </Link></Permission>
                <Permission code="ventas.crear"><Link
                  to="/admin/caja/venta-directa"
                  className="rounded-md bg-blue-700 px-4 py-2 font-semibold text-white"
                >
                  Nueva venta directa
                </Link></Permission>
              </div>
              {(customerId || vehicleId) && <p className="mb-4 rounded-md bg-blue-50 p-3 text-sm">{customerId ? 'Historial de ventas del cliente seleccionado.' : 'Historial de ventas del vehículo seleccionado.'} <Link className="font-semibold underline" to="/admin/caja/historial/ventas">Ver todas las ventas</Link></p>}
              {exportError && <p role="alert" className="mb-3 rounded border border-red-300 bg-red-50 p-3 text-red-900">{exportError}</p>}
              <section aria-label="Resumen de los filtros" className="mb-5 rounded-lg bg-slate-50 p-4">
                <h3 className="font-bold">Resumen de resultados</h3>
                {!filteredSummary ? <p role="status" className="mt-2 text-sm text-slate-600">Calculando resumen…</p> : filteredSummary.error ? <p role="alert" className="mt-2 text-sm text-red-800">{filteredSummary.error}</p> : <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <p>{filteredSummary.value?.ventasEncontradas ?? 0} ventas encontradas</p>
                  <p>{filteredSummary.value?.ventasConfirmadas ?? 0} confirmadas · {formatMoney(filteredSummary.value?.totalVentasConfirmadas ?? '0')}</p>
                  <p>Saldo pendiente: {formatMoney(filteredSummary.value?.saldoPendiente ?? '0')}</p>
                  <p>Cobros del período: {formatMoney(filteredSummary.value?.totalCobradoEnPeriodo ?? '0')} ({filteredSummary.value?.cobrosEnPeriodo ?? 0})</p>
                </div>}
                <p className="mt-2 text-xs text-slate-500">Ventas y saldos incluyen solo ventas confirmadas. El período de cobros usa las fechas de pago.</p>
              </section>
              <div className="mb-5 grid gap-3 sm:grid-cols-3">
                <label className="sm:col-span-1">
                  Buscar
                  <input
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
                    value={query}
                    onChange={(event) => {
                      setQuery(event.target.value)
                      setPageNumber(1)
                    }}
                    placeholder="Número, cliente o orden"
                  />
                </label>
                <label>
                  Tipo
                  <select
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
                    value={type ?? ''}
                    onChange={(event) => {
                      setType((event.target.value || undefined) as SaleFilters['tipoVenta'])
                      setPageNumber(1)
                    }}
                  >
                    <option value="">Todos</option>
                    <option value="VENTA_DIRECTA">Venta directa</option>
                    <option value="ORDEN_TRABAJO">Orden de trabajo</option>
                  </select>
                </label>
                <label>
                  Estado
                  <select
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"
                    value={status ?? ''}
                    onChange={(event) => {
                      setStatus((event.target.value || undefined) as SaleFilters['estado'])
                      setPageNumber(1)
                    }}
                  >
                    <option value="">Todos</option>
                    <option value="BORRADOR">Borrador</option>
                    <option value="CONFIRMADA">Confirmada</option>
                    <option value="ANULADA">Anulada</option>
                  </select>
                </label>
              </div>
              <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label>Venta desde<input type="date" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setPageNumber(1) }} className="mt-1 w-full rounded-md border px-3 py-2" /></label>
                <label>Venta hasta<input type="date" value={toDate} onChange={(event) => { setToDate(event.target.value); setPageNumber(1) }} className="mt-1 w-full rounded-md border px-3 py-2" /></label>
                <label>Cobro desde<input type="date" value={paymentFromDate} onChange={(event) => { setPaymentFromDate(event.target.value); setPageNumber(1) }} className="mt-1 w-full rounded-md border px-3 py-2" /></label>
                <label>Cobro hasta<input type="date" value={paymentToDate} onChange={(event) => { setPaymentToDate(event.target.value); setPageNumber(1) }} className="mt-1 w-full rounded-md border px-3 py-2" /></label>
                <label>Estado de pago<select value={paymentStatus ?? ''} onChange={(event) => { setPaymentStatus((event.target.value || undefined) as SaleFilters['estadoPago']); setPageNumber(1) }} className="mt-1 w-full rounded-md border px-3 py-2"><option value="">Todos</option><option value="PENDIENTE">Pendiente</option><option value="PAGO_PARCIAL">Pago parcial</option><option value="PAGADO">Pagado</option></select></label>
                <label>Método de pago<select value={paymentMethod ?? ''} onChange={(event) => { setPaymentMethod((event.target.value || undefined) as SaleFilters['metodoPago']); setPageNumber(1) }} className="mt-1 w-full rounded-md border px-3 py-2"><option value="">Todos</option><option value="EFECTIVO">Efectivo</option><option value="TARJETA_DEBITO">Tarjeta débito</option><option value="TARJETA_CREDITO">Tarjeta crédito</option><option value="TRANSFERENCIA_BANCARIA">Transferencia</option></select></label>
                <label>Condición<select value={condition ?? ''} onChange={(event) => { setCondition((event.target.value || undefined) as SaleFilters['condicionPago']); setPageNumber(1) }} className="mt-1 w-full rounded-md border px-3 py-2"><option value="">Todas</option><option value="CONTADO">Contado</option><option value="CREDITO">Crédito</option></select></label>
                <label>Placa<input value={plate} onChange={(event) => { setPlate(event.target.value); setPageNumber(1) }} className="mt-1 w-full rounded-md border px-3 py-2" placeholder="Placa del vehículo" /></label>
                <label>ID responsable<input value={responsibleId} onChange={(event) => { setResponsibleId(event.target.value.trim()); setPageNumber(1) }} className="mt-1 w-full rounded-md border px-3 py-2" placeholder="UUID del empleado" /></label>
                <label>Total mínimo<input type="number" min="0" step="0.01" value={minAmount} onChange={(event) => { setMinAmount(event.target.value); setPageNumber(1) }} className="mt-1 w-full rounded-md border px-3 py-2" /></label>
                <label>Total máximo<input type="number" min="0" step="0.01" value={maxAmount} onChange={(event) => { setMaxAmount(event.target.value); setPageNumber(1) }} className="mt-1 w-full rounded-md border px-3 py-2" /></label>
                <label>Ordenar por<select value={sort} onChange={(event) => setSort(event.target.value as SaleFilters['ordenarPor'])} className="mt-1 w-full rounded-md border px-3 py-2"><option value="fechaCreacion">Fecha</option><option value="total">Total</option><option value="numeroVenta">Número</option></select></label>
                <label>Dirección<select value={sortOrder} onChange={(event) => setSortOrder(event.target.value as SaleFilters['orden'])} className="mt-1 w-full rounded-md border px-3 py-2"><option value="desc">Descendente</option><option value="asc">Ascendente</option></select></label>
              </div>
              {list?.error && (
                <p
                  role="alert"
                  className="mb-4 rounded-md border border-red-300 bg-red-50 p-4 text-red-900"
                >
                  {list.error}
                </p>
              )}
              {!list ? (
                <p role="status">Cargando historial…</p>
              ) : list.value?.data.length === 0 ? (
                <p className="rounded-md bg-slate-50 p-5 text-slate-600">
                  Todavía no hay ventas registradas.
                </p>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[850px] text-left text-sm">
                      <thead>
                        <tr className="border-b text-slate-600">
                          <th className="p-3">Venta</th>
                          <th className="p-3">Tipo / origen</th>
                          <th className="p-3">Cliente</th>
                          <th className="p-3">Fecha</th>
                          <th className="p-3">Responsable</th>
                          <th className="p-3">Estado</th>
                          <th className="p-3">Total</th>
                          <th className="p-3">Pago</th>
                          <th className="p-3">Detalle</th>
                        </tr>
                      </thead>
                      <tbody>
                        {list.value?.data.map((sale) => (
                          <tr key={sale.id} className="border-b last:border-0">
                            <td className="p-3 font-semibold">{sale.numeroVenta}</td>
                            <td className="p-3">
                              {saleTypeLabel(sale)}
                              {sale.ordenTrabajo && (
                                <div className="text-slate-500">
                                  {sale.ordenTrabajo.numeroOrden}
                                  {sale.ordenTrabajo.vehiculo?.id && <div><Link className="text-blue-700 underline" to={`/admin/caja/historial/ventas?vehiculoId=${encodeURIComponent(sale.ordenTrabajo.vehiculo.id)}`}>{sale.ordenTrabajo.vehiculo.plate ?? 'Historial del vehículo'}</Link></div>}
                                </div>
                              )}
                            </td>
                            <td className="p-3">{sale.cliente?.id ? <Link className="text-blue-700 underline" to={`/admin/caja/historial/ventas?clienteId=${encodeURIComponent(sale.cliente.id)}`}>{sale.cliente.name}</Link> : sale.cliente?.name ?? 'Sin cliente asociado'}</td>
                            <td className="p-3">{formatDate(sale.fechaCreacion)}</td>
                            <td className="p-3">
                              {sale.usuarioRegistro.displayName ?? 'Empleado'}
                            </td>
                            <td className="p-3">{sale.estado}</td>
                            <td className="p-3">{formatMoney(sale.total)}</td>
                            <td className="p-3">{sale.estadoPago}{sale.estadoPago !== 'PAGADO' && sale.estado === 'CONFIRMADA' && <Permission code="pagos.registrar"><Link className="ml-2 whitespace-nowrap font-semibold text-blue-700 underline" to={`/admin/caja/ventas/${sale.id}/cobrar`}>Registrar cobro en caja</Link></Permission>}</td>
                            <td className="p-3">
                              {sale.tipoVenta === 'VENTA_DIRECTA' ? (
                                <Link
                                  className="font-semibold text-blue-700 underline"
                                  to={`/admin/caja/ventas/${sale.id}`}
                                >
                                  Ver
                                </Link>
                              ) : (
                                <button
                                  className="font-semibold text-blue-700 underline"
                                  onClick={() => void showDetails(sale)}
                                >
                                  Ver
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-4 flex items-center justify-between gap-3">
                    <p className="text-sm text-slate-600">
                      {list.value?.pagination.total ?? 0} registros · página{' '}
                      {list.value?.pagination.page ?? 1} de {list.value?.pagination.totalPages ?? 1}
                    </p>
                    <div className="flex gap-2">
                      <button
                        className="rounded border px-3 py-2 disabled:opacity-50"
                        disabled={pageNumber <= 1}
                        onClick={() => setPageNumber((page) => Math.max(1, page - 1))}
                      >
                        Anterior
                      </button>
                      <button
                        className="rounded border px-3 py-2 disabled:opacity-50"
                        disabled={pageNumber >= (list.value?.pagination.totalPages ?? 1)}
                        onClick={() => setPageNumber((page) => page + 1)}
                      >
                        Siguiente
                      </button>
                    </div>
                  </div>
                </>
              )}
            </section>
          </>
        )}
      </div>
      {(detailLoading || selected || detailError) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelected(null)
              setDetailError('')
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="sale-detail-title"
            className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white p-6 shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 id="sale-detail-title" className="text-xl font-bold">
                Detalle de venta
              </h2>
              <button
                aria-label="Cerrar detalle"
                onClick={() => {
                  setSelected(null)
                  setDetailError('')
                }}
              >
                Cerrar
              </button>
            </div>
            {detailLoading ? (
              <p role="status">Cargando detalle…</p>
            ) : detailError ? (
              <p role="alert">{detailError}</p>
            ) : (
              selected && (
                <>
                  <p className="mb-1 font-semibold">
                    {selected.numeroVenta} · {saleTypeLabel(selected)}
                  </p>
                  <p className="mb-4 text-slate-600">
                    {selected.cliente?.name ?? 'Sin cliente asociado'} ·{' '}
                    {selected.fechaCreacion && formatDate(selected.fechaCreacion)}
                  </p>
                  {selected.ordenTrabajo && (
                    <div className="mb-4">
                      <p>
                        Orden: {selected.ordenTrabajo.numeroOrden} ·{' '}
                        {selected.ordenTrabajo.vehiculo.make} {selected.ordenTrabajo.vehiculo.model}{' '}
                        {selected.ordenTrabajo.vehiculo.year}
                      </p>
                      <Link className="font-semibold text-blue-700 underline" to={`/admin/ordenes/${selected.ordenTrabajo.id}`}>
                        Consultar orden original
                      </Link>
                      {' · '}
                      <Link className="font-semibold text-blue-700 underline" to={`/admin/caja/ventas/${selected.id}`}>
                        Abrir detalle completo
                      </Link>
                    </div>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[540px] text-left text-sm">
                      <thead>
                        <tr className="border-b">
                          <th className="p-2">Descripción</th>
                          <th className="p-2">Cantidad</th>
                          <th className="p-2">Precio unitario</th>
                          {isAdmin && <th className="p-2">Costo ref.</th>}
                          <th className="p-2">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selected.detalles.map((detail) => (
                          <tr key={detail.id} className="border-b">
                            <td className="p-2">
                              {detail.descripcionHistorica}
                              {detail.skuHistorico && (
                                <div className="text-slate-500">{detail.skuHistorico}</div>
                              )}
                            </td>
                            <td className="p-2">
                              {detail.cantidad} {detail.unidadMedidaHistorica ?? ''}
                            </td>
                            <td className="p-2">{formatMoney(detail.precioUnitario)}</td>
                            {isAdmin && (
                              <td className="p-2">
                                {detail.costoUnitarioReferencia
                                  ? formatMoney(detail.costoUnitarioReferencia)
                                  : 'No disponible'}
                              </td>
                            )}
                            <td className="p-2">{formatMoney(detail.subtotal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-4 text-right text-lg font-bold">
                    Total: {formatMoney(selected.total)}
                  </p>
                  <section className="mt-5 rounded-lg border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="font-bold">Estado de pago: {selected.estadoPago}</h3>
                        <p>Total pagado: {formatMoney(selected.totalPagado)} · Saldo pendiente: {formatMoney(selected.saldoPendiente)}</p>
                      </div>
                      {selected.estado === 'CONFIRMADA' && <Permission code="pagos.registrar"><Link className="rounded bg-blue-700 px-4 py-2 font-semibold text-white" to={selected.estadoPago === 'PAGADO' ? '/admin/caja/cobros' : `/admin/caja/ventas/${selected.id}/cobrar`}>{selected.estadoPago === 'PAGADO' ? 'Ver pagos' : 'Registrar cobro en caja'}</Link></Permission>}
                    </div>
                    <h4 className="mt-4 font-semibold">Historial de pagos</h4>
                    {selected.historialPagos.length === 0 ? <p className="mt-2 text-sm text-slate-600">Todavía no hay pagos registrados.</p> : <div className="mt-2 space-y-3">{selected.historialPagos.map((operation) => <article key={operation.id} className="rounded border bg-slate-50 p-3"><p className="font-semibold">{operation.numeroCobro} · {formatDate(operation.fechaRegistro)} · {operation.usuarioRegistro.displayName ?? 'Empleado'}</p>{operation.pagos.map((payment) => <p key={payment.id} className="mt-1 text-sm">{payment.metodoPago.replaceAll('_', ' ')} · {formatMoney(payment.monto)}{payment.referencia ? ` · Ref. ${payment.referencia}` : ''}{payment.entidadBancaria ? ` · ${payment.entidadBancaria}` : ''} · {payment.usuarioRegistro.displayName ?? 'Empleado'}</p>)}{operation.saldoAnterior !== undefined && <p className="mt-1 text-sm font-medium">Saldo anterior {formatMoney(operation.saldoAnterior)} · saldo posterior {formatMoney(operation.saldoPosterior ?? '0')}</p>}{Number(operation.efectivoRecibido) > 0 && <p className="text-sm">Efectivo recibido {formatMoney(operation.efectivoRecibido)} · cambio {formatMoney(operation.cambioEntregado)}</p>}{operation.observaciones && <p className="text-sm">{operation.observaciones}</p>}</article>)}</div>}
                  </section>
                  {accessToken && <SalesDocumentsPanel accessToken={accessToken} sale={selected} isAdmin={isAdmin} />}
                </>
              )
            )}
          </section>
        </div>
      )}
    </main>
  )
}
