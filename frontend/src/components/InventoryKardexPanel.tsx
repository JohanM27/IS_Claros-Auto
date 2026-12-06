import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { InventoryAvailabilityBadge } from './InventoryAvailabilityBadge'
import {
  exportInventoryKardex,
  getInventoryEvolution,
  getInventoryIntegrity,
  getInventoryKardex,
  searchInventoryKardexParts,
  type InventoryEvolution,
  type InventoryIntegrity,
  type InventoryKardex,
  type InventoryPart,
} from '../services/api'

type Props = { accessToken: string; isAdmin: boolean; onShowMovement: (id: string) => void }
const reasons: Record<string, string> = {
  INVENTARIO_INICIAL: 'Inventario inicial', COMPRA: 'Compra', DEVOLUCION_CLIENTE: 'Devolución de cliente',
  AJUSTE_POSITIVO: 'Ajuste positivo', PRODUCTO_DANADO: 'Producto dañado', PERDIDA: 'Pérdida',
  DEVOLUCION_COMPRA: 'Devolución de compra', AJUSTE_NEGATIVO: 'Ajuste negativo', OTRO: 'Otro',
  CONSUMO_ORDEN_TRABAJO: 'Consumo de orden de trabajo', DEVOLUCION_ORDEN_TRABAJO: 'Devolución de orden de trabajo', VENTA_DIRECTA: 'Venta directa',
}

function todayInHonduras() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return `${values.year}-${values.month}-${values.day}`
}

function formatDate(value: string | null) {
  return value ? new Intl.DateTimeFormat('es-HN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Tegucigalpa' }).format(new Date(value)) : '—'
}

export function InventoryKardexPanel({ accessToken, isAdmin, onShowMovement }: Props) {
  const [search, setSearch] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [options, setOptions] = useState<InventoryPart[]>([])
  const [product, setProduct] = useState<InventoryPart | null>(null)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [data, setData] = useState<InventoryKardex | null>(null)
  const [loadedKey, setLoadedKey] = useState('')
  const [evolution, setEvolution] = useState<InventoryEvolution | null>(null)
  const [integrity, setIntegrity] = useState<InventoryIntegrity | null>(null)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => setSearchTerm(search.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    if (!searchTerm) return
    let current = true
    void searchInventoryKardexParts(accessToken, searchTerm).then((items) => { if (current) setOptions(items) }).catch((reason: unknown) => { if (current) setError(reason instanceof Error ? reason.message : 'No se pudo buscar el repuesto.') })
    return () => { current = false }
  }, [accessToken, searchTerm])

  useEffect(() => {
    if (!product) return
    let current = true
    const filters = { fechaDesde: from || undefined, fechaHasta: to || undefined, page, pageSize, orden: 'asc' as const }
    const key = JSON.stringify([product.id, from, to, page, pageSize])
    void Promise.all([
      getInventoryKardex(accessToken, product.id, filters),
      getInventoryEvolution(accessToken, product.id, { fechaDesde: from || undefined, fechaHasta: to || undefined }),
    ]).then(([result, chart]) => {
      if (current) { setData(result); setEvolution(chart); setLoadedKey(key); setIntegrity(null); setError('') }
    }).catch((reason: unknown) => { if (current) setError(reason instanceof Error ? reason.message : 'No se pudo cargar el Kardex.') })
    return () => { current = false }
  }, [accessToken, product, from, to, page, pageSize])

  const requestKey = product ? JSON.stringify([product.id, from, to, page, pageSize]) : ''
  const currentData = loadedKey === requestKey ? data : null

  const chartPoints = useMemo(() => {
    if (!evolution || evolution.puntos.length === 0) return ''
    const values = evolution.puntos.map((point) => Number(point.stock))
    const max = Math.max(...values, Number(evolution.stockMinimo), 1)
    return evolution.puntos.map((point, index) => `${(index / Math.max(1, evolution.puntos.length - 1)) * 100},${100 - (Number(point.stock) / max) * 88}`).join(' ')
  }, [evolution])

  async function verifyIntegrity() {
    if (!product) return
    setActionError('')
    try { setIntegrity(await getInventoryIntegrity(accessToken, product.id)) }
    catch (reason) { setActionError(reason instanceof Error ? reason.message : 'No se pudo verificar la integridad.') }
  }
  async function exportKardex() {
    if (!product) return
    setActionError('')
    try { await exportInventoryKardex(accessToken, product.id, { fechaDesde: from || undefined, fechaHasta: to || undefined }) }
    catch (reason) { setActionError(reason instanceof Error ? reason.message : 'No se pudo exportar el Kardex.') }
  }
  function quickRange(days: number) {
    const end = todayInHonduras()
    const [year, month, day] = end.split('-').map(Number)
    const startDate = new Date(Date.UTC(year!, month! - 1, day! - days + 1))
    setFrom(startDate.toISOString().slice(0, 10))
    setTo(end)
    setPage(1)
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Kardex por producto">
      <h2 className="text-2xl font-bold">Kardex por producto</h2>
      <p className="mt-1 text-slate-600">Consulta el saldo histórico, entradas, salidas y devoluciones usando los movimientos registrados.</p>
      <div className="relative mt-4 max-w-2xl">
        <label className="grid gap-1 font-medium" htmlFor="kardex-search">Buscar repuesto por nombre, SKU, código o número de parte</label>
        <input id="kardex-search" type="search" value={product?.nombre ?? search} onChange={(event) => { setProduct(null); setData(null); setLoadedKey(''); setOptions([]); setSearch(event.target.value) }} className="w-full rounded-md border p-2" placeholder="Ej. REP-00001 o filtro de aire" />
        {!product && options.length > 0 && <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-md border bg-white shadow-lg">{options.map((item) => <li key={item.id}><button type="button" className="w-full p-3 text-left hover:bg-blue-50" onClick={() => { setProduct(item); setSearch(item.nombre); setOptions([]); setPage(1) }}><span className="font-semibold">{item.nombre}</span><span className="ml-2 font-mono text-sm">{item.sku}</span><span className="block text-sm text-slate-600">{item.marca ?? 'Marca no registrada'} · Stock {item.stockActual} {item.unidadMedida}{!item.activo ? ' · Inactivo' : ''}</span></button></li>)}</ul>}
      </div>
      {error && <p role="alert" className="mt-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">{error}</p>}
      {product && <>
        <div className="mt-5 grid gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <p><strong>Producto:</strong> {product.nombre}</p><p><strong>SKU:</strong> {product.sku}</p><p><strong>Categoría:</strong> {product.categoria?.nombre ?? '—'}</p><p><strong>Marca:</strong> {product.marca ?? 'No registrada'}</p>
          <p><strong>Número de parte:</strong> {product.numeroParte ?? '—'}</p><p><strong>Unidad:</strong> {product.unidadMedida}</p><p><strong>Stock actual:</strong> {product.stockActual}</p><p><strong>Stock mínimo vigente:</strong> {product.stockMinimo} {product.unidadMedida}</p><p className="flex items-center gap-2"><strong>Disponibilidad:</strong><InventoryAvailabilityBadge status={product.estadoDisponibilidad} /></p>
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="grid gap-1">Desde<input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1) }} className="rounded border p-2" /></label>
          <label className="grid gap-1">Hasta<input type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1) }} className="rounded border p-2" /></label>
          <button className="rounded border px-3 py-2" onClick={() => quickRange(1)}>Hoy</button><button className="rounded border px-3 py-2" onClick={() => quickRange(7)}>7 días</button><button className="rounded border px-3 py-2" onClick={() => quickRange(30)}>30 días</button><button className="rounded border px-3 py-2" onClick={() => { const today = todayInHonduras(); setFrom(`${today.slice(0, 7)}-01`); setTo(today); setPage(1) }}>Mes actual</button><button className="rounded border px-3 py-2" onClick={() => { setFrom(''); setTo(''); setPage(1) }}>Todo el historial</button>
          <label className="grid gap-1">Por página<select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1) }} className="rounded border p-2"><option>10</option><option>25</option><option>50</option><option>100</option></select></label>
          {isAdmin && <><button onClick={() => void exportKardex()} className="rounded bg-blue-700 px-4 py-2 font-semibold text-white">Exportar a Excel</button><button onClick={() => void verifyIntegrity()} className="rounded border border-blue-700 px-4 py-2 font-semibold text-blue-800">Verificar integridad</button></>}
        </div>
        {actionError && <p role="alert" className="mt-3 text-red-800">{actionError}</p>}
        {product && !currentData && !error && <p role="status" className="mt-4">Cargando movimientos del Kardex…</p>}
        {currentData && <>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[['Saldo inicial del período', currentData.resumen.saldoInicial ?? 'No verificable'], ['Entradas del período', `${currentData.resumen.entradas} ${product.unidadMedida}`], ['Salidas del período', `${currentData.resumen.salidas} ${product.unidadMedida}`], ['Saldo final del período', currentData.resumen.saldoFinal === null ? 'No verificable' : `${currentData.resumen.saldoFinal} ${product.unidadMedida}`], ['Stock actual', `${currentData.resumen.stockActual} ${product.unidadMedida}`], ['Movimientos del período', String(currentData.resumen.cantidadMovimientos)], ['Última entrada', formatDate(currentData.resumen.ultimaEntrada)], ['Última salida', formatDate(currentData.resumen.ultimaSalida)]].map(([label, value]) => <div key={label} className="rounded-lg border p-3"><p className="text-sm text-slate-600">{label}</p><p className="mt-1 text-lg font-bold">{value}</p></div>)}
          </div>
          {!currentData.resumen.historialVerificable && <p role="status" className="mt-3 rounded bg-amber-50 p-3 text-amber-900">No existe un inventario inicial registrado que permita verificar todo el saldo histórico; se muestran los saldos conservados en los movimientos y no se completan datos faltantes.</p>}
          {currentData.resumen.sinMovimientosEnPeriodo && <p role="status" className="mt-3 rounded bg-blue-50 p-3 text-blue-900">No hay movimientos en este período. El saldo permanece igual.</p>}
          <section className="mt-6 rounded-lg border p-4" aria-label="Evolución de existencias">
            <h3 className="font-bold">Evolución de existencias</h3>
            <p className="text-sm text-slate-600">El mínimo representa la configuración vigente del producto; no existe historial de cambios del mínimo.</p>
            {evolution?.puntos.length ? <div className="mt-3 overflow-x-auto"><svg viewBox="0 0 100 100" role="img" aria-label={`Evolución del stock de ${product.nombre}`} className="h-52 min-w-[36rem] w-full"><line x1="0" x2="100" y1={100 - (Number(evolution.stockMinimo) / Math.max(1, ...evolution.puntos.map((point) => Number(point.stock)), Number(evolution.stockMinimo))) * 88} y2={100 - (Number(evolution.stockMinimo) / Math.max(1, ...evolution.puntos.map((point) => Number(point.stock)), Number(evolution.stockMinimo))) * 88} stroke="#dc2626" strokeDasharray="2 2"/><polyline points={chartPoints} fill="none" stroke="#1d4ed8" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/></svg><div className="flex justify-between text-xs text-slate-600"><span>{evolution.puntos[0]?.fecha}</span><span>{evolution.puntos.at(-1)?.fecha}</span></div></div> : <p className="mt-3 text-slate-600">No hay movimientos para graficar en el período.</p>}
          </section>
          <div className="mt-5 overflow-x-auto rounded border">
            <table className="min-w-full text-left text-sm"><thead className="bg-slate-100"><tr>{['Fecha y hora', 'Tipo', 'Motivo', 'Referencia / venta / orden', 'Saldo anterior', 'Entrada', 'Salida', 'Saldo posterior', 'Responsable', ...(isAdmin ? ['Costo unitario', 'Costo total'] : []), 'Detalle'].map((heading) => <th className="px-3 py-3" key={heading}>{heading}</th>)}</tr></thead><tbody>{currentData.movimientos.map((movement) => <tr key={movement.id} className="border-t"><td className="whitespace-nowrap px-3 py-3">{formatDate(movement.fechaCreacion)}</td><td className="px-3 py-3"><span className={movement.tipoMovimiento === 'ENTRADA' ? 'text-green-800' : 'text-red-800'}>{movement.tipoMovimiento}</span></td><td className="px-3 py-3">{reasons[movement.motivo] ?? movement.motivo}</td><td className="px-3 py-3">{movement.venta ? <Link className="text-blue-700 underline" to={`/admin/ventas/${movement.venta.id}`}>{movement.venta.numeroVenta}</Link> : movement.referencia ?? '—'}{movement.repuestoOrden && <Link className="block text-blue-700 underline" to={`/admin/ordenes/${movement.repuestoOrden.ordenTrabajo.id}`}>{movement.repuestoOrden.ordenTrabajo.numeroOrden}</Link>}</td><td className="px-3 py-3">{movement.stockAnterior}</td><td className="px-3 py-3">{movement.tipoMovimiento === 'ENTRADA' ? movement.cantidad : '—'}</td><td className="px-3 py-3">{movement.tipoMovimiento === 'SALIDA' ? movement.cantidad : '—'}</td><td className="px-3 py-3">{movement.stockPosterior}</td><td className="px-3 py-3">{movement.usuario.displayName ?? 'Empleado'}</td>{isAdmin && <><td className="px-3 py-3">{movement.costoUnitario ?? 'No registrado'}{movement.costoEstimado ? ' (estimado)' : ''}</td><td className="px-3 py-3">{movement.costoTotal ?? 'No registrado'}{movement.costoEstimado ? ' (estimado)' : ''}</td></>}<td className="px-3 py-3"><button className="text-blue-700 underline" onClick={() => onShowMovement(movement.id)}>Ver detalle</button></td></tr>)}</tbody></table>
            {!currentData.movimientos.length && <p className="p-4 text-slate-600">No hay movimientos en esta página.</p>}
          </div>
          <nav aria-label="Paginación del Kardex" className="mt-4 flex flex-wrap items-center justify-between gap-3"><span>{currentData.paginacion.total} movimientos · Página {page} de {currentData.paginacion.totalPages}</span><div className="flex gap-2"><button disabled={page <= 1} className="rounded border px-3 py-2 disabled:opacity-50" onClick={() => setPage((value) => value - 1)}>Anterior</button><button disabled={page >= currentData.paginacion.totalPages} className="rounded border px-3 py-2 disabled:opacity-50" onClick={() => setPage((value) => value + 1)}>Siguiente</button></div></nav>
        </>}
        {integrity && <section className="mt-5 rounded-lg border p-4" aria-label="Resultado de integridad"><h3 className="font-bold">Verificación: {integrity.estado.replaceAll('_', ' ').toLowerCase()}</h3><p>{integrity.totalMovimientos} movimientos · {integrity.verificacionCompleta ? 'historial verificable desde inventario inicial' : 'historial parcial o con orden temporal ambiguo'}</p>{integrity.issues.map((issue, index) => <p key={`${issue.code}-${index}`} className="mt-2 text-amber-900">{issue.message}{issue.movimientoId ? ` (${issue.movimientoId})` : ''}</p>)}</section>}
      </>}
    </section>
  )
}
