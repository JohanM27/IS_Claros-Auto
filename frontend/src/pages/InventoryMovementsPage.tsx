import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import { InventoryAvailabilityBadge } from '../components/InventoryAvailabilityBadge'
import { InventoryKardexPanel } from '../components/InventoryKardexPanel'
import {
  createInventoryEntry,
  createInventoryExit,
  getInventoryMovement,
  getInventoryMovements,
  getInventoryParts,
  exportInventoryMovements,
  getInventoryCategories,
  type InventoryEntryInput,
  type InventoryMovement,
  type InventoryMovementInput,
  type InventoryMovementPage,
  type InventoryPart,
  type InventoryCategory,
} from '../services/api'

const PAGE_SIZE = 10
type Flow = 'ENTRADA' | 'SALIDA'
const entryReasons = [
  ['INVENTARIO_INICIAL', 'Inventario inicial'],
  ['COMPRA', 'Compra'],
  ['DEVOLUCION_CLIENTE', 'Devolución de cliente'],
  ['AJUSTE_POSITIVO', 'Ajuste positivo'],
  ['OTRO', 'Otro'],
] as const
const exitReasons = [
  ['PRODUCTO_DANADO', 'Producto dañado'],
  ['PERDIDA', 'Pérdida'],
  ['DEVOLUCION_COMPRA', 'Devolución de compra'],
  ['AJUSTE_NEGATIVO', 'Ajuste negativo'],
  ['OTRO', 'Otro'],
] as const
const allReasons = [...entryReasons, ...exitReasons, ['CONSUMO_ORDEN_TRABAJO', 'Consumo de orden de trabajo'], ['DEVOLUCION_ORDEN_TRABAJO', 'Devolución de orden de trabajo'], ['VENTA_DIRECTA', 'Venta directa']].filter(
  ([value], index, options) => options.findIndex(([candidate]) => candidate === value) === index,
)
const discreteUnits = ['UNIDAD', 'JUEGO', 'PAR', 'CAJA', 'BOTELLA']

type MovementForm = {
  searchText: string
  product: InventoryPart | null
  motivo: string
  cantidad: string
  costoUnitario: string
  referencia: string
  observaciones: string
  movimientoOrigenId: string
}
const emptyForm: MovementForm = {
  searchText: '',
  product: null,
  motivo: '',
  cantidad: '',
  costoUnitario: '',
  referencia: '',
  observaciones: '',
  movimientoOrigenId: '',
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'No se pudo completar la operación.'
}
function formatDate(value: string) {
  return new Intl.DateTimeFormat('es-HN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Tegucigalpa' }).format(
    new Date(value),
  )
}
function formatMoney(value: string) {
  return new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL' }).format(
    Number(value),
  )
}
function quantityMilli(value: string) {
  const [whole = '0', fraction = ''] = value.split('.')
  return BigInt(whole || '0') * 1000n + BigInt(fraction.padEnd(3, '0').slice(0, 3) || '0')
}
function moneyCents(value: string) {
  const [whole = '0', fraction = ''] = value.split('.')
  return BigInt(whole || '0') * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2) || '0')
}
function formatMilli(value: bigint) {
  const whole = value / 1000n
  const fraction = (value % 1000n).toString().padStart(3, '0').replace(/0+$/, '')
  return fraction ? `${whole}.${fraction}` : whole.toString()
}
function formatCents(value: bigint) {
  const whole = value / 100n
  const fraction = (value % 100n).toString().padStart(2, '0')
  return `HNL ${new Intl.NumberFormat('es-HN').format(Number(whole))}.${fraction}`
}
function showReason(reason: string) {
  return allReasons.find(([value]) => value === reason)?.[1] ?? reason
}
function showType(type: Flow) {
  return type === 'ENTRADA' ? 'Entrada' : 'Salida'
}

export function InventoryMovementsPage() {
  const location = useLocation()
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const token = session?.access_token
  const isAdmin = employee?.role === 'ADMINISTRADOR'
  const canRead = isAdmin || employee?.role === 'RECEPCIONISTA'
  const [activeTab, setActiveTab] = useState<'historial' | 'kardex'>('historial')
  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<Flow | ''>('')
  const [reasonFilter, setReasonFilter] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [brandFilter, setBrandFilter] = useState('')
  const [responsibleFilter, setResponsibleFilter] = useState('')
  const [workOrderFilter, setWorkOrderFilter] = useState('')
  const [referenceFilter, setReferenceFilter] = useState('')
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [categories, setCategories] = useState<InventoryCategory[]>([])
  const [pageNumber, setPageNumber] = useState(1)
  const [refresh, setRefresh] = useState(0)
  const [lookup, setLookup] = useState<{
    key: string
    result: InventoryMovementPage | null
    error: string
  } | null>(null)
  const [flow, setFlow] = useState<Flow | null>(() =>
    new URLSearchParams(location.search).get('accion') === 'entrada' ? 'ENTRADA' : null,
  )
  const [form, setForm] = useState<MovementForm>(emptyForm)
  const [productOptions, setProductOptions] = useState<InventoryPart[]>([])
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [notice, setNotice] = useState('')
  const [selectedMovement, setSelectedMovement] = useState<InventoryMovement | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const idempotencyKey = useRef<string | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [query])

  const filters = useMemo(
    () => ({
      q: debouncedQuery || undefined,
      tipoMovimiento: typeFilter || undefined,
      motivo: reasonFilter
        ? (reasonFilter as InventoryMovementPage['data'][number]['motivo'])
        : undefined,
      fechaDesde: dateFrom || undefined,
      fechaHasta: dateTo || undefined,
      categoriaId: categoryFilter || undefined,
      marca: brandFilter.trim() || undefined,
      responsable: responsibleFilter.trim() || undefined,
      numeroOrden: workOrderFilter.trim() || undefined,
      referencia: referenceFilter.trim() || undefined,
      page: pageNumber,
      pageSize,
    }),
    [debouncedQuery, typeFilter, reasonFilter, dateFrom, dateTo, categoryFilter, brandFilter, responsibleFilter, workOrderFilter, referenceFilter, pageNumber, pageSize],
  )
  const requestKey =
    token && !employeeLoading && canRead ? `${token}|${JSON.stringify(filters)}|${refresh}` : ''

  useEffect(() => {
    if (!token || !requestKey) return
    let active = true
    void getInventoryMovements(token, filters)
      .then((result) => {
        if (active) setLookup({ key: requestKey, result, error: '' })
      })
      .catch((error: unknown) => {
        if (active) setLookup({ key: requestKey, result: null, error: getErrorMessage(error) })
      })
    return () => {
      active = false
    }
  }, [token, requestKey, filters])

  useEffect(() => {
    if (!flow || !token || !form.searchText.trim() || form.product) return
    let active = true
    const timer = window.setTimeout(() => {
      void getInventoryParts(token, {
        q: form.searchText.trim(),
        estado: 'ACTIVOS',
        page: 1,
        pageSize: 10,
      })
        .then((result) => {
          if (active) setProductOptions(result.data)
        })
        .catch(() => {
          if (active) setProductOptions([])
        })
    }, 200)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [flow, token, form.searchText, form.product])

  const current = lookup?.key === requestKey ? lookup : null
  const result = current?.result ?? null
  const reasons = flow === 'ENTRADA' ? entryReasons : exitReasons
  const isAdjustment = form.motivo.startsWith('AJUSTE_') || form.motivo === 'OTRO'
  const canSubmit = Boolean(
    form.product &&
    form.motivo &&
    form.cantidad &&
    Number(form.cantidad) > 0 &&
    form.product.activo &&
    !saving,
  )
  let afterStock: bigint | null = null
  let estimatedTotalCents: bigint | null = null
  try {
    if (form.product && form.cantidad && Number(form.cantidad) > 0) {
      const before = quantityMilli(form.product.stockActual)
      const quantity = quantityMilli(form.cantidad)
      afterStock = flow === 'SALIDA' ? before - quantity : before + quantity
      const unitCost =
        flow === 'ENTRADA'
          ? form.costoUnitario
          : form.product.precioCompra && Number(form.product.precioCompra) > 0
            ? form.product.precioCompra
            : ''
      if (unitCost) estimatedTotalCents = (quantity * moneyCents(unitCost) + 500n) / 1000n
    }
  } catch {
    afterStock = null
  }

  function updateForm<K extends keyof MovementForm>(key: K, value: MovementForm[K]) {
    idempotencyKey.current = null
    if (key === 'product' || key === 'searchText') setProductOptions([])
    setForm((currentForm) => ({ ...currentForm, [key]: value }))
  }
  function beginFlow(nextFlow: Flow) {
    setForm(emptyForm)
    setFormError('')
    setNotice('')
    setProductOptions([])
    setSelectedMovement(null)
    idempotencyKey.current = null
    setFlow(nextFlow)
  }
  function closeForm() {
    setFlow(null)
    setFormError('')
    idempotencyKey.current = null
  }
  async function submitMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !flow || !form.product) return
    if (afterStock === null || afterStock < 0n) {
      setFormError('La cantidad debe ser positiva y no puede superar el stock disponible.')
      return
    }
    if (isAdjustment && !form.observaciones.trim()) {
      setFormError('Escribe las observaciones requeridas para ajustes y otros motivos.')
      return
    }
    if (
      discreteUnits.includes(form.product.unidadMedida) &&
      quantityMilli(form.cantidad) % 1000n !== 0n
    ) {
      setFormError('La unidad de este producto solo admite cantidades enteras.')
      return
    }
    const description = `${showType(flow)} de ${form.cantidad} ${form.product.unidadMedida} de ${form.product.nombre}. Stock: ${form.product.stockActual} → ${formatMilli(afterStock)}.`
    if (!window.confirm(`¿Confirmas este movimiento?\n\n${description}`)) return
    setSaving(true)
    setFormError('')
    setNotice('')
    idempotencyKey.current ??= crypto.randomUUID()
    const common: InventoryMovementInput = {
      repuestoId: form.product.id,
      motivo: form.motivo as InventoryMovementInput['motivo'],
      cantidad: form.cantidad,
      referencia: form.referencia.trim() || null,
      observaciones: form.observaciones.trim() || null,
      movimientoOrigenId: form.movimientoOrigenId || null,
      claveIdempotencia: idempotencyKey.current,
    }
    try {
      if (flow === 'ENTRADA') {
        const input: InventoryEntryInput = {
          ...common,
          costoUnitario: form.costoUnitario.trim() || null,
        }
        await createInventoryEntry(token, input)
      } else {
        await createInventoryExit(token, common)
      }
      idempotencyKey.current = null
      setFlow(null)
      setForm(emptyForm)
      setNotice('El movimiento se registró y las existencias se actualizaron.')
      setRefresh((value) => value + 1)
    } catch (error) {
      setFormError(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }
  async function showDetail(id: string) {
    if (!token) return
    setSelectedMovement(null)
    setDetailError('')
    setDetailLoading(true)
    try {
      setSelectedMovement(await getInventoryMovement(token, id))
    } catch (error) {
      setDetailError(getErrorMessage(error))
    } finally {
      setDetailLoading(false)
    }
  }
  function clearFilters() {
    setQuery('')
    setDebouncedQuery('')
    setTypeFilter('')
    setReasonFilter('')
    setDateFrom('')
    setDateTo('')
    setCategoryFilter('')
    setBrandFilter('')
    setResponsibleFilter('')
    setWorkOrderFilter('')
    setReferenceFilter('')
    setPageSize(PAGE_SIZE)
    setPageNumber(1)
  }

  useEffect(() => {
    if (!token || !canRead) return
    void getInventoryCategories(token, { estado: 'ACTIVAS', pageSize: 100 })
      .then((result) => setCategories(result.data))
      .catch(() => setCategories([]))
  }, [token, canRead])

  async function exportHistory() {
    if (!token || !isAdmin) return
    setNotice('')
    try { await exportInventoryMovements(token, { ...filters, page: undefined, pageSize: undefined }); setNotice('El archivo Excel se descargó correctamente.') }
    catch (error) { setNotice(getErrorMessage(error)) }
  }

  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session)
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: { pathname: '/admin/inventario/movimientos' } }}
      />
    )
  return (
    <main className="min-h-screen bg-slate-50 px-5 py-10 text-slate-950 sm:px-8">
      <PageMetadata
        title="Movimientos de inventario"
        description="Entradas y salidas de existencias de Claros Auto."
        indexable={false}
      />
      <div className="mx-auto max-w-6xl">
        <AdminNavigation title="Movimientos" employee={employee} onSignOut={() => void signOut()} />
        {employeeLoading ? (
          <p role="status">Verificando permisos…</p>
        ) : !canRead ? (
          <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-4 text-red-900">
            Esta cuenta no tiene permiso para registrar o consultar movimientos.
          </p>
        ) : (
          <>
            <div className="mb-5 flex gap-2 border-b" role="tablist" aria-label="Vistas de movimientos">
              <button role="tab" aria-selected={activeTab === 'historial'} onClick={() => setActiveTab('historial')} className={`border-b-2 px-4 py-3 font-semibold ${activeTab === 'historial' ? 'border-blue-700 text-blue-800' : 'border-transparent text-slate-600'}`}>Historial general</button>
              <button role="tab" aria-selected={activeTab === 'kardex'} onClick={() => setActiveTab('kardex')} className={`border-b-2 px-4 py-3 font-semibold ${activeTab === 'kardex' ? 'border-blue-700 text-blue-800' : 'border-transparent text-slate-600'}`}>Kardex por producto</button>
            </div>
            {activeTab === 'kardex' && token && <InventoryKardexPanel accessToken={token} isAdmin={isAdmin} onShowMovement={(id) => void showDetail(id)} />}
            {activeTab === 'historial' && <>
            <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-lg text-slate-600">
                  Registro y trazabilidad de entradas, salidas y correcciones de existencias.
                </p>
                <Link
                  className="mt-2 inline-block font-semibold text-blue-700 underline"
                  to="/admin/inventario"
                >
                  Volver al inventario
                </Link>
              </div>
              <div className="flex flex-wrap gap-2">
                {isAdmin && <button onClick={() => void exportHistory()} className="rounded-md border border-blue-700 px-4 py-3 font-semibold text-blue-800">Exportar a Excel</button>}
                {isAdmin && <>
                <button
                  onClick={() => beginFlow('ENTRADA')}
                  className="rounded-md bg-green-700 px-4 py-3 font-semibold text-white"
                >
                  Registrar entrada
                </button>
                <button
                  onClick={() => beginFlow('SALIDA')}
                  className="rounded-md bg-red-700 px-4 py-3 font-semibold text-white"
                >
                  Registrar salida
                </button>
                </>}
              </div>
            </div>
            {(notice || current?.error) && (
              <p
                role={current?.error ? 'alert' : 'status'}
                className={`mb-4 rounded-md border p-4 ${current?.error ? 'border-red-300 bg-red-50 text-red-900' : 'border-green-300 bg-green-50 text-green-900'}`}
              >
                {current?.error || notice}
              </p>
            )}
            {flow && isAdmin && (
              <form
                onSubmit={(event) => void submitMovement(event)}
                className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <h2 className="mb-4 text-xl font-bold">
                  {flow === 'ENTRADA' ? 'Registrar entrada' : 'Registrar salida'}
                </h2>
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="relative grid gap-1">
                    <label htmlFor="movement-product">Buscar repuesto activo *</label>
                    <input
                      id="movement-product"
                      autoComplete="off"
                      value={form.product?.nombre ?? form.searchText}
                      onChange={(event) => {
                        updateForm('product', null)
                        updateForm('searchText', event.target.value)
                      }}
                      placeholder="Nombre, SKU, código de barras o número de parte"
                      className="rounded-md border p-2"
                    />
                    {!form.product && productOptions.length > 0 && (
                      <ul className="absolute top-full z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-md border bg-white shadow-lg">
                        {productOptions.map((item) => (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => {
                                updateForm('product', item)
                                updateForm('searchText', item.sku)
                                setProductOptions([])
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-slate-100"
                            >
                              <span>
                                {item.sku} · {item.nombre} · Stock {item.stockActual}{' '}
                                {item.unidadMedida}
                              </span>
                              <span className="mt-1 block">
                                <InventoryAvailabilityBadge status={item.estadoDisponibilidad} />
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <label className="grid gap-1">
                    Motivo *
                    <select
                      required
                      value={form.motivo}
                      onChange={(event) => updateForm('motivo', event.target.value)}
                      className="rounded-md border p-2"
                    >
                      <option value="">Selecciona un motivo</option>
                      {reasons.map(([value, label]) => (
                        <option value={value} key={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1">
                    Cantidad *
                    {form.product && (
                      <span className="text-xs text-slate-500">
                        Unidad: {form.product.unidadMedida}
                      </span>
                    )}
                    <input
                      required
                      type="number"
                      min={
                        form.product && discreteUnits.includes(form.product.unidadMedida)
                          ? '1'
                          : '0.001'
                      }
                      step={
                        form.product && discreteUnits.includes(form.product.unidadMedida)
                          ? '1'
                          : '0.001'
                      }
                      value={form.cantidad}
                      onChange={(event) => updateForm('cantidad', event.target.value)}
                      className="rounded-md border p-2"
                    />
                  </label>
                  {flow === 'ENTRADA' && (
                    <label className="grid gap-1">
                      Costo unitario (HNL, opcional)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.costoUnitario}
                        onChange={(event) => updateForm('costoUnitario', event.target.value)}
                        className="rounded-md border p-2"
                      />
                      <span className="text-xs text-slate-500">
                        Déjalo vacío si no conoces el costo; cero es un costo conocido igual a L
                        0.00.
                      </span>
                    </label>
                  )}
                  <label className="grid gap-1">
                    Referencia opcional
                    <input
                      maxLength={120}
                      value={form.referencia}
                      onChange={(event) => updateForm('referencia', event.target.value)}
                      placeholder="Factura, documento u otra referencia"
                      className="rounded-md border p-2"
                    />
                  </label>
                  <label className="grid gap-1">
                    Observaciones{isAdjustment ? ' *' : ''}
                    <textarea
                      required={isAdjustment}
                      maxLength={1000}
                      value={form.observaciones}
                      onChange={(event) => updateForm('observaciones', event.target.value)}
                      className="rounded-md border p-2"
                    />
                  </label>
                  {form.product &&
                    form.motivo.startsWith('AJUSTE_') &&
                    result?.data.some((move) => move.repuestoId === form.product?.id) && (
                      <label className="grid gap-1">
                        Movimiento corregido (opcional)
                        <select
                          value={form.movimientoOrigenId}
                          onChange={(event) => updateForm('movimientoOrigenId', event.target.value)}
                          className="rounded-md border p-2"
                        >
                          <option value="">Sin vínculo</option>
                          {result.data
                            .filter((move) => move.repuestoId === form.product?.id)
                            .map((move) => (
                              <option key={move.id} value={move.id}>
                                {formatDate(move.fechaCreacion)} · {showType(move.tipoMovimiento)} ·{' '}
                                {move.cantidad} {move.repuesto.unidadMedida}
                              </option>
                            ))}
                        </select>
                      </label>
                    )}
                </div>
                {form.product && (
                  <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                    <p>
                      Existencias actuales:{' '}
                      <strong>
                        {form.product.stockActual} {form.product.unidadMedida}
                      </strong>
                    </p>
                    {afterStock !== null && (
                      <p>
                        Existencias después:{' '}
                        <strong
                          className={
                            afterStock < 0n
                              ? 'text-red-700'
                              : flow === 'ENTRADA'
                                ? 'text-green-800'
                                : 'text-red-800'
                          }
                        >
                          {formatMilli(afterStock)} {form.product.unidadMedida}
                        </strong>
                      </p>
                    )}
                    {flow === 'ENTRADA' && estimatedTotalCents !== null && (
                      <p>Costo total registrado: {formatCents(estimatedTotalCents)}</p>
                    )}
                    {flow === 'SALIDA' && estimatedTotalCents !== null && (
                      <p>
                        Costo total de referencia estimado: {formatCents(estimatedTotalCents)}{' '}
                        <span className="text-sm text-slate-600">(el catálogo no se modifica)</span>
                      </p>
                    )}
                    {flow === 'SALIDA' && estimatedTotalCents === null && (
                      <p className="text-sm text-slate-600">
                        Costo no disponible; no se inventará una valoración.
                      </p>
                    )}
                  </div>
                )}
                {formError && (
                  <p
                    role="alert"
                    className="mt-3 rounded-md border border-red-300 bg-red-50 p-3 text-red-900"
                  >
                    {formError}
                  </p>
                )}
                <div className="mt-4 flex gap-3">
                  <button
                    disabled={!canSubmit || (afterStock !== null && afterStock < 0n)}
                    className={`rounded-md px-4 py-2 font-semibold text-white disabled:opacity-50 ${flow === 'ENTRADA' ? 'bg-green-700' : 'bg-red-700'}`}
                  >
                    {saving ? 'Guardando…' : 'Confirmar movimiento'}
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={closeForm}
                    className="rounded-md border px-4 py-2"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}
            <section
              aria-label="Filtros de movimientos"
              className="mb-5 grid gap-4 rounded-xl border border-slate-200 bg-white p-5 md:grid-cols-2 lg:grid-cols-3"
            >
              <label className="grid gap-1">
                Buscar producto o SKU
                <input
                  type="search"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value)
                    setPageNumber(1)
                  }}
                  placeholder="Producto, SKU, código o parte"
                  className="rounded-md border p-2"
                />
              </label>
              <label className="grid gap-1">
                Tipo
                <select
                  value={typeFilter}
                  onChange={(event) => {
                    setTypeFilter(event.target.value as Flow | '')
                    setPageNumber(1)
                  }}
                  className="rounded-md border p-2"
                >
                  <option value="">Todos</option>
                  <option value="ENTRADA">Entrada</option>
                  <option value="SALIDA">Salida</option>
                </select>
              </label>
              <label className="grid gap-1">
                Motivo
                <select
                  value={reasonFilter}
                  onChange={(event) => {
                    setReasonFilter(event.target.value)
                    setPageNumber(1)
                  }}
                  className="rounded-md border p-2"
                >
                  <option value="">Todos</option>
                  {allReasons.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1">
                Desde
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(event) => {
                    setDateFrom(event.target.value)
                    setPageNumber(1)
                  }}
                  className="rounded-md border p-2"
                />
              </label>
              <label className="grid gap-1">
                Hasta
                <input
                  type="date"
                  value={dateTo}
                  onChange={(event) => {
                    setDateTo(event.target.value)
                    setPageNumber(1)
                  }}
                  className="rounded-md border p-2"
                />
              </label>
              <label className="grid gap-1">
                Categoría
                <select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setPageNumber(1) }} className="rounded-md border p-2">
                  <option value="">Todas</option>
                  {categories.map((category) => <option key={category.id} value={category.id}>{category.nombre}</option>)}
                </select>
              </label>
              <label className="grid gap-1">Marca<input value={brandFilter} onChange={(event) => { setBrandFilter(event.target.value); setPageNumber(1) }} className="rounded-md border p-2" placeholder="Filtrar marca" /></label>
              <label className="grid gap-1">Usuario responsable<input value={responsibleFilter} onChange={(event) => { setResponsibleFilter(event.target.value); setPageNumber(1) }} className="rounded-md border p-2" placeholder="Buscar por nombre" /></label>
              <label className="grid gap-1">Número de orden<input value={workOrderFilter} onChange={(event) => { setWorkOrderFilter(event.target.value); setPageNumber(1) }} className="rounded-md border p-2" placeholder="Ej. OT-00001" /></label>
              <label className="grid gap-1">Referencia<input value={referenceFilter} onChange={(event) => { setReferenceFilter(event.target.value); setPageNumber(1) }} className="rounded-md border p-2" placeholder="Buscar referencia" /></label>
              <div className="flex flex-wrap items-end gap-2">
                <button onClick={() => { const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa' }).format(new Date()); setDateFrom(today); setDateTo(today); setPageNumber(1) }} className="rounded border px-3 py-2">Hoy</button>
                <button onClick={() => { const end = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa' }).format(new Date()) + 'T12:00:00Z'); const start = new Date(end); start.setUTCDate(start.getUTCDate() - 6); setDateFrom(start.toISOString().slice(0, 10)); setDateTo(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa' }).format(new Date())); setPageNumber(1) }} className="rounded border px-3 py-2">7 días</button>
                <button onClick={() => { const end = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa' }).format(new Date()) + 'T12:00:00Z'); const start = new Date(end); start.setUTCDate(start.getUTCDate() - 29); setDateFrom(start.toISOString().slice(0, 10)); setDateTo(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa' }).format(new Date())); setPageNumber(1) }} className="rounded border px-3 py-2">30 días</button>
                <button onClick={() => { const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa' }).format(new Date()); setDateFrom(`${today.slice(0, 7)}-01`); setDateTo(today); setPageNumber(1) }} className="rounded border px-3 py-2">Mes actual</button>
                <label className="grid gap-1">Por página<select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPageNumber(1) }} className="rounded-md border p-2"><option>10</option><option>25</option><option>50</option><option>100</option></select></label>
              </div>
              <button
                onClick={clearFilters}
                className="self-end text-left font-semibold text-blue-700 underline"
              >
                Limpiar filtros
              </button>
            </section>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-slate-100">
                  <tr>
                    {[
                      'Fecha y hora',
                      'SKU / producto',
                      'Tipo',
                      'Motivo',
                      'Cantidad',
                      'Unidad',
                      'Stock anterior',
                      'Stock posterior',
                      'Usuario',
                      'Referencia',
                      'Orden relacionada',
                      'Consulta',
                      ...(isAdmin ? ['Costo unitario histórico', 'Costo total histórico'] : []),
                    ].map((heading) => (
                      <th key={heading} className="px-3 py-3">
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result?.data.map((movement) => (
                    <tr key={movement.id} className="border-t">
                      <td className="whitespace-nowrap px-3 py-3">
                        {formatDate(movement.fechaCreacion)}
                      </td>
                      <td className="px-3 py-3">
                        <span className="font-mono">{movement.repuesto.sku}</span>
                        <br />
                        {movement.repuesto.nombre}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`rounded-full px-2 py-1 font-semibold ${movement.tipoMovimiento === 'ENTRADA' ? 'bg-green-100 text-green-900' : 'bg-red-100 text-red-900'}`}
                        >
                          {showType(movement.tipoMovimiento)}
                        </span>
                      </td>
                      <td className="px-3 py-3">{showReason(movement.motivo)}</td>
                      <td className="px-3 py-3">
                        {movement.cantidad} {movement.repuesto.unidadMedida}
                      </td>
                      <td className="px-3 py-3">{movement.repuesto.unidadMedida}</td>
                      <td className="px-3 py-3">{movement.stockAnterior}</td>
                      <td className="px-3 py-3">{movement.stockPosterior}</td>
                      <td className="px-3 py-3">{movement.usuario.displayName || 'Empleado'}</td>
                      <td className="px-3 py-3">{movement.referencia || '—'}</td>
                      <td className="px-3 py-3">{movement.venta ? <Link className="text-blue-700 underline" to={`/admin/ventas/${movement.venta.id}`}>{movement.venta.numeroVenta}</Link> : movement.repuestoOrden ? <Link className="text-blue-700 underline" to={`/admin/ordenes/${movement.repuestoOrden.ordenTrabajo.id}`}>{movement.repuestoOrden.ordenTrabajo.numeroOrden}</Link> : '—'}</td>
                      <td className="px-3 py-3">
                        <button
                          onClick={() => void showDetail(movement.id)}
                          className="text-blue-700 underline"
                        >
                          Ver detalle
                        </button>
                      </td>
                      {isAdmin && <>
                        <td className="px-3 py-3">{movement.costoUnitario === null ? 'No registrado' : `${formatMoney(movement.costoUnitario)}${movement.costoEstimado ? ' (estimado)' : ''}`}</td>
                        <td className="px-3 py-3">{movement.costoTotal === null ? 'No registrado' : `${formatMoney(movement.costoTotal)}${movement.costoEstimado ? ' (estimado)' : ''}`}</td>
                      </>}
                    </tr>
                  ))}
                </tbody>
              </table>
              {!current && (
                <p role="status" className="p-5 text-slate-600">
                  Cargando movimientos…
                </p>
              )}
              {current && result?.data.length === 0 && (
                <p className="p-5 text-slate-600">No hay movimientos para mostrar.</p>
              )}
            </div>
            {result && (
              <nav
                aria-label="Paginación de movimientos"
                className="mt-4 flex items-center justify-between"
              >
                <span>
                  {result.pagination.total} movimientos · Página {result.pagination.page} de{' '}
                  {result.pagination.totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    disabled={pageNumber <= 1}
                    onClick={() => setPageNumber((value) => value - 1)}
                    className="rounded border px-3 py-2 disabled:opacity-50"
                  >
                    Anterior
                  </button>
                  <button
                    disabled={pageNumber >= result.pagination.totalPages}
                    onClick={() => setPageNumber((value) => value + 1)}
                    className="rounded border px-3 py-2 disabled:opacity-50"
                  >
                    Siguiente
                  </button>
                </div>
              </nav>
            )}
            {(selectedMovement || detailLoading || detailError) && (
              <section
                aria-label="Detalle del movimiento"
                className="mt-6 rounded-xl border bg-white p-5 shadow-sm"
              >
                <div className="flex justify-between">
                  <h2 className="text-xl font-bold">Detalle del movimiento</h2>
                  <button
                    onClick={() => {
                      setSelectedMovement(null)
                      setDetailError('')
                    }}
                  >
                    Cerrar
                  </button>
                </div>
                {detailLoading && <p role="status">Cargando detalle…</p>}
                {detailError && <p role="alert">{detailError}</p>}
                {selectedMovement && (
                  <dl className="mt-4 grid gap-3 sm:grid-cols-2">
                    <dt>Identificador</dt>
                    <dd className="break-all font-mono">{selectedMovement.id}</dd>
                    <dt>Producto / SKU</dt>
                    <dd>
                      {selectedMovement.repuesto.nombre} · {selectedMovement.repuesto.sku}
                    </dd>
                    <dt>Tipo y motivo</dt>
                    <dd>
                      {showType(selectedMovement.tipoMovimiento)} ·{' '}
                      {showReason(selectedMovement.motivo)}
                    </dd>
                    <dt>Cantidad</dt>
                    <dd>
                      {selectedMovement.cantidad} {selectedMovement.repuesto.unidadMedida}
                    </dd>
                    <dt>Existencias</dt>
                    <dd>
                      {selectedMovement.stockAnterior} → {selectedMovement.stockPosterior}
                    </dd>
                    {isAdmin && <>
                      <dt>Costo unitario histórico</dt>
                      <dd>{selectedMovement.costoUnitario === null ? 'No registrado' : `${formatMoney(selectedMovement.costoUnitario)}${selectedMovement.costoEstimado ? ' (estimado)' : ''}`}</dd>
                      <dt>Costo total histórico</dt>
                      <dd>{selectedMovement.costoTotal === null ? 'No registrado' : `${formatMoney(selectedMovement.costoTotal)}${selectedMovement.costoEstimado ? ' (estimado)' : ''}`}</dd>
                    </>}
                    <dt>Referencia</dt>
                    <dd>{selectedMovement.referencia || '—'}</dd>
                    <dt>Observaciones</dt>
                    <dd>{selectedMovement.observaciones || '—'}</dd>
                    <dt>Responsable / fecha</dt>
                    <dd>
                      {selectedMovement.usuario.displayName || selectedMovement.usuario.userId} ·{' '}
                      {formatDate(selectedMovement.fechaCreacion)}
                    </dd>
                    <dt>Movimiento corregido</dt>
                    <dd>
                      {selectedMovement.movimientoOrigen
                        ? selectedMovement.movimientoOrigen.id
                        : '—'}
                    </dd>
                    <dt>Orden de trabajo</dt>
                    <dd>{selectedMovement.venta ? <Link className="text-blue-700 underline" to={`/admin/ventas/${selectedMovement.venta.id}`}>{selectedMovement.venta.numeroVenta}</Link> : selectedMovement.repuestoOrden ? <Link className="text-blue-700 underline" to={`/admin/ordenes/${selectedMovement.repuestoOrden.ordenTrabajo.id}`}>{selectedMovement.repuestoOrden.ordenTrabajo.numeroOrden}</Link> : '—'}</dd>
                  </dl>
                )}
              </section>
            )}
            </>}
          </>
        )}
      </div>
    </main>
  )
}
