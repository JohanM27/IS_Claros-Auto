import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthContext'
import { InventoryAvailabilityBadge } from './InventoryAvailabilityBadge'
import {
  addWorkOrderPart,
  getInventoryCategories,
  getInventoryParts,
  getWorkOrderParts,
  retireWorkOrderPart,
  updateWorkOrderPart,
  type InventoryCategory,
  type InventoryPart,
  type WorkOrderPartLine,
  type WorkOrderPartsSummary,
} from '../services/api'

const emptySummary: WorkOrderPartsSummary = {
  repuestos: [],
  totalRepuestos: '0.00',
  totalManoObra: '0.00',
  totalGeneral: '0.00',
  moneda: 'HNL',
}
const formatMoney = (value: string) => {
  const [whole = '0', fraction = ''] = value.split('.')
  return `${new Intl.NumberFormat('es-HN').format(BigInt(whole || '0'))}.${fraction.padEnd(2, '0').slice(0, 2)}`
}
function estimateSubtotal(quantity: string, unitPrice: string) {
  const [quantityWhole = '0', quantityFraction = ''] = quantity.split('.')
  const [priceWhole = '0', priceFraction = ''] = unitPrice.split('.')
  const thousandths =
    BigInt(quantityWhole || '0') * 1000n +
    BigInt(quantityFraction.padEnd(3, '0').slice(0, 3) || '0')
  const cents =
    BigInt(priceWhole || '0') * 100n + BigInt(priceFraction.padEnd(2, '0').slice(0, 2) || '0')
  const roundedCents = (thousandths * cents + 500n) / 1000n
  return `${new Intl.NumberFormat('es-HN').format(roundedCents / 100n)}.${String(roundedCents % 100n).padStart(2, '0')}`
}

export function WorkOrderPartsSection({
  accessToken,
  orderId,
  readOnly,
}: {
  accessToken: string
  orderId: string
  readOnly: boolean
}) {
  const { employee } = useAuth()
  const canReadCosts = employee?.role === 'ADMINISTRADOR'
  const [summary, setSummary] = useState(emptySummary)
  const [parts, setParts] = useState<InventoryPart[]>([])
  const [categories, setCategories] = useState<InventoryCategory[]>([])
  const [query, setQuery] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [selected, setSelected] = useState<InventoryPart | null>(null)
  const [quantity, setQuantity] = useState('1')
  const [note, setNote] = useState('')
  const [editing, setEditing] = useState<WorkOrderPartLine | null>(null)
  const [editQuantity, setEditQuantity] = useState('')
  const [editNote, setEditNote] = useState('')
  const [loading, setLoading] = useState(true)
  const [searchLoading, setSearchLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function reloadSummary() {
    setSummary(await getWorkOrderParts(accessToken, orderId))
  }

  useEffect(() => {
    let active = true
    void Promise.all([
      getWorkOrderParts(accessToken, orderId),
      getInventoryCategories(accessToken, { estado: 'ACTIVAS', page: 1, pageSize: 50 }),
    ])
      .then(([result, categoryPage]) => {
        if (active) {
          setSummary(result)
          setCategories(categoryPage.data.filter((item) => item.activo))
        }
      })
      .catch((cause: unknown) => {
        if (active)
          setError(
            cause instanceof Error ? cause.message : 'No se pudo cargar la sección de repuestos.',
          )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [accessToken, orderId])

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      setSearchLoading(true)
      void getInventoryParts(accessToken, {
        q: query.trim() || undefined,
        categoriaId: categoryId || undefined,
        estado: 'ACTIVOS',
        disponibilidad: 'TODOS',
        page,
        pageSize: 8,
      })
        .then((result) => {
          if (active) {
            setParts(result.data.filter((item) => item.activo && item.categoria.activo))
            setTotalPages(result.pagination.totalPages)
          }
        })
        .catch((cause: unknown) => {
          if (active)
            setError(cause instanceof Error ? cause.message : 'No se pudo buscar en el inventario.')
        })
        .finally(() => {
          if (active) setSearchLoading(false)
        })
    }, 250)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [accessToken, query, categoryId, page])

  async function saveNew(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected) return
    setSaving(true)
    setError('')
    setMessage('')
    try {
      await addWorkOrderPart(accessToken, orderId, {
        repuestoId: selected.id,
        cantidad: quantity,
        observaciones: note.trim() || null,
        idempotencyKey: crypto.randomUUID(),
      })
      setSelected(null)
      setQuantity('1')
      setNote('')
      await reloadSummary()
      setMessage(
        'El repuesto quedó registrado en la orden. Las existencias no se han reservado ni descontado.',
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo agregar el repuesto.')
    } finally {
      setSaving(false)
    }
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing) return
    setSaving(true)
    setError('')
    setMessage('')
    try {
      await updateWorkOrderPart(accessToken, orderId, editing.id, {
        cantidad: editQuantity,
        observaciones: editNote.trim() || null,
        fechaActualizacionEsperada: editing.fechaActualizacion,
      })
      setEditing(null)
      await reloadSummary()
      setMessage(
        'La cantidad del repuesto se actualizó y se volvió a validar contra las existencias actuales.',
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo actualizar la cantidad.')
    } finally {
      setSaving(false)
    }
  }

  async function retire(line: WorkOrderPartLine) {
    if (
      !window.confirm(
        `¿Retirar ${line.nombreHistorico} de esta orden? Se conservará el registro de auditoría.`,
      )
    )
      return
    setSaving(true)
    setError('')
    setMessage('')
    try {
      await retireWorkOrderPart(accessToken, orderId, line.id, line.fechaActualizacion)
      await reloadSummary()
      setMessage('El repuesto se retiró de la orden. No se generó ningún movimiento de inventario.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo retirar el repuesto.')
    } finally {
      setSaving(false)
    }
  }

  function beginEdit(line: WorkOrderPartLine) {
    setEditing(line)
    setEditQuantity(line.cantidad)
    setEditNote(line.observaciones ?? '')
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">Repuestos y materiales</h3>
          <p className="mt-1 text-sm text-slate-600">
            Importes estimados en HNL. Agregar repuestos no reserva ni descuenta existencias.
          </p>
        </div>
        {summary.repuestos.length > 0 && (
          <p className="rounded-full bg-amber-50 px-3 py-1 text-sm font-semibold text-amber-900">
            Pendiente de procesar en inventario
          </p>
        )}
      </div>
      {loading ? (
        <p role="status" className="mt-4">
          Cargando repuestos…
        </p>
      ) : summary.repuestos.length === 0 ? (
        <p className="my-4 text-slate-600">Todavía no hay repuestos registrados.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[850px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="p-2">Producto</th>
                <th className="p-2">Cantidad</th>
                <th className="p-2">Precio</th>
                <th className="p-2">Subtotal</th>
                <th className="p-2">Disponibilidad</th>
                {canReadCosts && <th className="p-2">Costo ref.</th>}
                <th className="p-2">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {summary.repuestos.map((line) => (
                <tr key={line.id} className="border-b border-slate-100 align-top">
                  <td className="p-2">
                    <strong>{line.nombreHistorico}</strong>
                    <p className="text-xs text-slate-600">
                      SKU {line.skuHistorico}
                      {line.numeroParteHistorico
                        ? ` · Parte ${line.numeroParteHistorico}`
                        : ''} · {line.unidadMedidaHistorica}
                    </p>
                    {line.disponibilidad.precioCatalogoCambio && (
                      <p className="mt-1 text-xs font-semibold text-amber-800">
                        El precio de catálogo cambió a HNL{' '}
                        {formatMoney(line.disponibilidad.precioVentaVigente)}; se conserva el precio
                        histórico de esta orden.
                      </p>
                    )}
                    {line.observaciones && (
                      <p className="text-xs text-slate-600">{line.observaciones}</p>
                    )}
                  </td>
                  <td className="p-2">{line.cantidad}</td>
                  <td className="p-2">HNL {formatMoney(line.precioUnitario)}</td>
                  <td className="p-2">HNL {formatMoney(line.subtotal)}</td>
                  <td className="p-2">
                    <InventoryAvailabilityBadge status={line.disponibilidad.estado} />
                    <p className="mt-1 text-xs text-slate-600">
                      Stock actual: {line.disponibilidad.stockActual}
                    </p>
                    {line.disponibilidad.cantidadExcedida && (
                      <p className="text-xs font-semibold text-red-700">
                        El stock actual quedó por debajo de la cantidad registrada.
                      </p>
                    )}
                  </td>
                  {canReadCosts && (
                    <td className="p-2">
                      {line.costoUnitarioReferencia
                        ? `HNL ${formatMoney(line.costoUnitarioReferencia)}`
                        : 'Sin dato'}
                    </td>
                  )}
                  <td className="p-2">
                    {!readOnly && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => beginEdit(line)}
                          className="text-blue-700 underline"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void retire(line)}
                          className="text-red-700 underline"
                        >
                          Retirar
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <dl className="mt-4 grid gap-2 border-t border-slate-200 pt-4 text-right sm:ml-auto sm:max-w-sm">
        <div className="flex justify-between">
          <dt>Total mano de obra</dt>
          <dd>HNL {formatMoney(summary.totalManoObra)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Total repuestos</dt>
          <dd>HNL {formatMoney(summary.totalRepuestos)}</dd>
        </div>
        <div className="flex justify-between border-t border-slate-300 pt-2 text-lg font-bold">
          <dt>Total general estimado</dt>
          <dd>HNL {formatMoney(summary.totalGeneral)}</dd>
        </div>
      </dl>
      {!readOnly && (
        <div className="mt-5 border-t border-slate-200 pt-5">
          <h4 className="font-bold">Agregar repuesto</h4>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold sm:col-span-2">
              Buscar por nombre, SKU, código de barras o número de parte
              <input
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setPage(1)
                }}
                placeholder="Escanea o escribe para buscar"
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-normal"
              />
            </label>
            <label className="text-sm font-semibold">
              Categoría
              <select
                value={categoryId}
                onChange={(event) => {
                  setCategoryId(event.target.value)
                  setPage(1)
                }}
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-normal"
              >
                <option value="">Todas las categorías</option>
                {categories.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.nombre}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-end justify-between text-sm">
              <span>
                Página {page} de {totalPages}
              </span>
              <span className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                  className="text-blue-700 underline disabled:text-slate-400"
                >
                  Anterior
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage(page + 1)}
                  className="text-blue-700 underline disabled:text-slate-400"
                >
                  Siguiente
                </button>
              </span>
            </div>
          </div>
          <div className="mt-3 max-h-64 overflow-auto rounded-md border border-slate-200">
            {searchLoading ? (
              <p role="status" className="p-3 text-sm text-slate-600">
                Buscando en el inventario…
              </p>
            ) : parts.length === 0 ? (
              <p className="p-3 text-sm text-slate-600">No se encontraron productos activos.</p>
            ) : (
              parts.map((part) => (
                <button
                  type="button"
                  key={part.id}
                  onClick={() => setSelected(part)}
                  className={`block w-full border-b border-slate-100 p-3 text-left hover:bg-slate-50 ${selected?.id === part.id ? 'bg-blue-50' : ''}`}
                >
                  <span className="font-semibold">{part.nombre}</span>
                  <span className="ml-2 text-xs text-slate-600">
                    {part.sku} · {part.marca ?? 'Sin marca'}
                    {part.numeroParte ? ` · Parte ${part.numeroParte}` : ''} ·{' '}
                    {part.categoria.nombre}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                    <span>
                      HNL {formatMoney(part.precioVenta)} · Stock {part.stockActual}{' '}
                      {part.unidadMedida.toLowerCase()}
                    </span>
                    <InventoryAvailabilityBadge status={part.estadoDisponibilidad} />
                  </span>
                </button>
              ))
            )}
          </div>
          {selected && (
            <form
              onSubmit={(event) => void saveNew(event)}
              className="mt-4 grid gap-3 rounded-md bg-slate-50 p-4 sm:grid-cols-3"
            >
              <div className="sm:col-span-3">
                <strong>{selected.nombre}</strong>
                <p className="text-sm text-slate-600">
                  {selected.sku} · HNL {formatMoney(selected.precioVenta)} por{' '}
                  {selected.unidadMedida.toLowerCase()} · Stock actual {selected.stockActual}
                </p>
              </div>
              <label className="text-sm font-semibold">
                Cantidad
                <input
                  type="number"
                  required
                  min="0.001"
                  step={
                    ['LITRO', 'GALON', 'MILILITRO', 'METRO', 'KILOGRAMO', 'GRAMO'].includes(
                      selected.unidadMedida,
                    )
                      ? '0.001'
                      : '1'
                  }
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-normal"
                />
              </label>
              <label className="text-sm font-semibold sm:col-span-2">
                Observaciones (opcional)
                <input
                  maxLength={1000}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-normal"
                />
              </label>
              <div className="sm:col-span-3">
                <p className="text-sm font-semibold">
                  Subtotal estimado: HNL {estimateSubtotal(quantity || '0', selected.precioVenta)}
                </p>
                <button
                  disabled={saving}
                  className="mt-2 rounded-md bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-60"
                >
                  {saving ? 'Guardando…' : 'Agregar repuesto'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
      {editing && (
        <div className="mt-4 rounded-md border border-blue-200 bg-blue-50 p-4">
          <form onSubmit={(event) => void saveEdit(event)} className="grid gap-3 sm:grid-cols-3">
            <h4 className="font-bold sm:col-span-3">Editar {editing.nombreHistorico}</h4>
            <label className="text-sm font-semibold">
              Cantidad
              <input
                type="number"
                required
                min="0.001"
                step={
                  ['LITRO', 'GALON', 'MILILITRO', 'METRO', 'KILOGRAMO', 'GRAMO'].includes(
                    editing.unidadMedidaHistorica,
                  )
                    ? '0.001'
                    : '1'
                }
                value={editQuantity}
                onChange={(event) => setEditQuantity(event.target.value)}
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-normal"
              />
            </label>
            <label className="text-sm font-semibold sm:col-span-2">
              Observaciones
              <input
                maxLength={1000}
                value={editNote}
                onChange={(event) => setEditNote(event.target.value)}
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 font-normal"
              />
            </label>
            <div className="flex gap-3 sm:col-span-3">
              <button
                disabled={saving}
                className="rounded-md bg-blue-700 px-4 py-2 font-semibold text-white"
              >
                Guardar cantidad
              </button>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-slate-700 underline"
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}
      {(error || message) && (
        <p
          role={error ? 'alert' : 'status'}
          className={`mt-4 rounded-md p-3 ${error ? 'border border-red-300 bg-red-50 text-red-900' : 'bg-green-50 text-green-900'}`}
        >
          {error || message}
        </p>
      )}
    </section>
  )
}
