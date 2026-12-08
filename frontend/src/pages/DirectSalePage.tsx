import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { AdminNavigation } from '../components/AdminNavigation'
import { PageMetadata } from '../components/PageMetadata'
import { SalesDocumentsPanel } from '../components/SalesDocumentsPanel'
import {
  ApiError,
  confirmDirectSale,
  createDirectSaleDraft,
  discardDirectSaleDraft,
  getDirectSaleMovements,
  getSale,
  getSaleCategories,
  searchSaleCatalog,
  searchSaleCustomers,
  updateDirectSaleDraft,
  type SaleCatalogProduct,
  type SaleCategory,
  type SaleDetail,
  type SaleDraftInput,
  type SaleMovement,
  type WorkOrderCustomer,
} from '../services/api'

function money(value: string) {
  return new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL' }).format(
    Number(value),
  )
}

function quantity(value: string) {
  return Number(value).toString()
}

function createUuid() {
  const cryptoApi = globalThis.crypto
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID()

  const bytes = new Uint8Array(16)
  if (typeof cryptoApi?.getRandomValues === 'function') {
    cryptoApi.getRandomValues(bytes)
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256)
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function DirectSalePage() {
  const { id } = useParams()
  const inCashDesk = useLocation().pathname.startsWith('/admin/caja/')
  const salesRoot = inCashDesk ? '/admin/caja' : '/admin/ventas'
  const saleRoute = (saleId: string) => inCashDesk ? `${salesRoot}/ventas/${saleId}` : `${salesRoot}/${saleId}`
  const navigate = useNavigate()
  const { session, employee, employeeLoading, loading, signOut } = useAuth()
  const token = session?.access_token
  const canSell = employee?.role === 'ADMINISTRADOR' || employee?.role === 'RECEPCIONISTA'
  const isAdmin = employee?.role === 'ADMINISTRADOR'
  const [sale, setSale] = useState<SaleDetail | null>(null)
  const [categories, setCategories] = useState<SaleCategory[]>([])
  const [products, setProducts] = useState<SaleCatalogProduct[]>([])
  const [cart, setCart] = useState<
    Record<string, { product: SaleCatalogProduct; cantidad: string }>
  >({})
  const [query, setQuery] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [brand, setBrand] = useState('')
  const [catalogPage, setCatalogPage] = useState(1)
  const [catalogPageCount, setCatalogPageCount] = useState(1)
  const [customerQuery, setCustomerQuery] = useState('')
  const [customers, setCustomers] = useState<WorkOrderCustomer[]>([])
  const [customer, setCustomer] = useState<WorkOrderCustomer | null>(null)
  const [observations, setObservations] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [movements, setMovements] = useState<SaleMovement[]>([])
  const [scanText, setScanText] = useState('')
  const scanInput = useRef<HTMLInputElement>(null)
  const scanKey = useRef<string | null>(null)
  const createKey = useRef<string | null>(null)
  const readOnly = Boolean(sale && sale.estado !== 'BORRADOR')

  useEffect(() => {
    if (!token) return
    void getSaleCategories(token)
      .then(setCategories)
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : 'No se pudieron cargar las categorías.'),
      )
  }, [token])

  useEffect(() => {
    if (!id || !token) return
    let active = true
    void getSale(token, id)
      .then((value) => {
        if (!active) return
        setSale(value)
        setObservations(value.observaciones ?? '')
        setCustomer(value.cliente ? { ...value.cliente, vehicles: [] } : null)
        if (value.estado === 'BORRADOR') {
          const productIds = value.detalles.flatMap((detail) =>
            detail.repuestoId ? [detail.repuestoId] : [],
          )
          void searchSaleCatalog(token, { ids: productIds }).then((result) => {
            if (!active) return
            const byId = new Map(result.data.map((product) => [product.id, product]))
            setCart(
              Object.fromEntries(
                value.detalles.flatMap((detail) => {
                  if (!detail.repuestoId) return []
                  const product =
                    byId.get(detail.repuestoId) ??
                    ({
                      id: detail.repuestoId,
                      sku: detail.skuHistorico ?? 'SKU no disponible',
                      codigoBarras: null,
                      numeroParte: null,
                      nombre: `${detail.descripcionHistorica} (inactivo o eliminado)`,
                      marca: null,
                      unidadMedida: detail.unidadMedidaHistorica ?? 'UNIDAD',
                      precioVenta: detail.precioUnitario,
                      stockActual: '0.000',
                      categoria: { id: '', nombre: 'No disponible' },
                    } satisfies SaleCatalogProduct)
                  return [[product.id, { product, cantidad: detail.cantidad }]]
                }),
              ),
            )
          })
        } else {
          void getDirectSaleMovements(token, id)
            .then((items) => active && setMovements(items))
            .catch(() => undefined)
        }
      })
      .catch(
        (e: unknown) =>
          active && setError(e instanceof Error ? e.message : 'No se pudo cargar la venta.'),
      )
    return () => {
      active = false
    }
  }, [id, token])

  useEffect(() => {
    if (!token || readOnly) return
    let active = true
    const timer = window.setTimeout(() => {
      void searchSaleCatalog(token, {
        q: query.trim() || undefined,
        categoriaId: categoryId || undefined,
        marca: brand.trim() || undefined,
        page: catalogPage,
        pageSize: 25,
      })
        .then((result) => {
          if (active) {
            setProducts(result.data)
            setCatalogPageCount(result.pagination.totalPages)
          }
        })
        .catch(
          (e: unknown) =>
            active &&
            setError(e instanceof Error ? e.message : 'No se pudo buscar en el catálogo.'),
        )
    }, 180)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [token, query, categoryId, brand, catalogPage, readOnly])

  useEffect(() => {
    if (!token || customerQuery.trim().length < 2 || readOnly) return
    let active = true
    const timer = window.setTimeout(
      () =>
        void searchSaleCustomers(token, customerQuery.trim())
          .then((items) => active && setCustomers(items))
          .catch(() => active && setCustomers([])),
      250,
    )
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [token, customerQuery, readOnly])

  const total = useMemo(
    () =>
      Object.values(cart).reduce(
        (sum, line) => sum + Number(line.cantidad) * Number(line.product.precioVenta),
        0,
      ),
    [cart],
  )
  const saleInput: SaleDraftInput = {
    clienteId: customer?.id ?? null,
    observaciones: observations.trim() || null,
    detalles: Object.values(cart).map(({ product, cantidad }) => ({
      repuestoId: product.id,
      cantidad,
    })),
  }

  function cartPricesChanged(value: SaleDetail) {
    return value.detalles.some((detail) => {
      const current = detail.repuestoId ? cart[detail.repuestoId]?.product : null
      return (
        current !== null &&
        current !== undefined &&
        Number(current.precioVenta) !== Number(detail.precioUnitario)
      )
    })
  }

  function addProduct(product: SaleCatalogProduct) {
    if (Number(product.stockActual) <= 0) return setError(`${product.nombre} está agotado.`)
    setError('')
    setCart((current) => {
      const existing = current[product.id]
      const nextQty = existing ? Number(existing.cantidad) + 1 : 1
      if (nextQty > Number(product.stockActual)) {
        setError(`Stock disponible de ${product.nombre}: ${product.stockActual}.`)
        return current
      }
      return { ...current, [product.id]: { product, cantidad: String(nextQty) } }
    })
  }

  async function scan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const code = scanText.trim()
    if (!token || !code) return
    const now = Date.now()
    const previous = scanKey.current?.split('|') ?? []
    if (previous[0] === code && now - Number(previous[1]) < 350) return
    scanKey.current = `${code}|${now}`
    setScanText('')
    try {
      const results = await searchSaleCatalog(token, { q: code, page: 1, pageSize: 50 })
      const exact = results.data.find((product) => product.codigoBarras === code)
      if (!exact) {
        setError(`No se encontró el código de barras “${code}”.`)
        scanInput.current?.focus()
        return
      }
      addProduct(exact)
      scanInput.current?.focus()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo buscar el código.')
      scanInput.current?.focus()
    }
  }

  async function saveDraft() {
    if (!token || saving || !saleInput.detalles.length) {
      if (!saleInput.detalles.length) setError('Agrega al menos un producto.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const saved =
        id && sale
          ? await updateDirectSaleDraft(token, id, {
              ...saleInput,
              fechaActualizacionEsperada: sale.fechaActualizacion,
            })
          : await createDirectSaleDraft(token, saleInput, (createKey.current ??= createUuid()))
      setSale(saved)
      setNotice('Borrador guardado en el servidor.')
      if (!id) navigate(saleRoute(saved.id), { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el borrador.')
    } finally {
      setSaving(false)
    }
  }

  async function confirmSale() {
    if (!token || saving || !saleInput.detalles.length) return
    if (
      !window.confirm(
        `¿Confirmas la venta por ${money(total.toFixed(2))}? Se descontarán las existencias. No se registrará ningún pago.`,
      )
    )
      return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      let draft = sale
      if (!draft) {
        draft = await createDirectSaleDraft(token, saleInput, (createKey.current ??= createUuid()))
        setSale(draft)
        navigate(saleRoute(draft.id), { replace: true })
        if (cartPricesChanged(draft) || Number(draft.total) !== Number(total.toFixed(2))) {
          setError('El precio vigente cambió. Revisa el importe actualizado y vuelve a confirmar.')
          return
        }
      } else if (draft.estado !== 'BORRADOR') {
        setError('Esta venta ya no es un borrador.')
        return
      } else {
        const refreshed = await updateDirectSaleDraft(token, draft.id, {
          ...saleInput,
          fechaActualizacionEsperada: draft.fechaActualizacion,
        })
        setSale(refreshed)
        if (cartPricesChanged(refreshed) || Number(refreshed.total) !== Number(total.toFixed(2))) {
          setError('El precio vigente cambió. Revisa el importe actualizado y vuelve a confirmar.')
          return
        }
        draft = refreshed
      }
      const confirmed = await confirmDirectSale(token, draft.id, {
        claveIdempotencia: createUuid(),
        fechaActualizacionEsperada: draft.fechaActualizacion,
      })
      setSale(confirmed)
      setNotice('Venta confirmada y existencias descontadas. Ahora puedes registrar su cobro.')
      setMovements(await getDirectSaleMovements(token, confirmed.id))
    } catch (e) {
      const detail =
        e instanceof ApiError && e.details && typeof e.details === 'object' && 'venta' in e.details
          ? (e.details as { venta: SaleDetail }).venta
          : null
      if (detail) setSale(detail)
      setError(e instanceof Error ? e.message : 'No se pudo confirmar la venta.')
    } finally {
      setSaving(false)
    }
  }

  async function discardDraft() {
    if (
      !token ||
      !sale ||
      saving ||
      !window.confirm('¿Descartar este borrador? No se han modificado existencias.')
    )
      return
    setSaving(true)
    setError('')
    try {
      await discardDirectSaleDraft(token, sale.id, sale.fechaActualizacion)
      navigate(inCashDesk ? '/admin/caja' : '/admin/ventas', { replace: true })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo descartar el borrador.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <main className="p-10 text-center">Verificando sesión…</main>
  if (!session)
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: { pathname: id ? saleRoute(id) : `${salesRoot}/${inCashDesk ? 'venta-directa' : 'nueva'}` } }}
      />
    )
  if (employeeLoading) return <main className="p-10 text-center">Verificando permisos…</main>
  if (!canSell)
    return <main className="p-10 text-center">Esta cuenta no tiene permiso para vender.</main>

  return (
    <main className="min-h-screen bg-slate-50 px-5 py-8 text-slate-950 sm:px-8">
      <PageMetadata
        title={id ? `Venta ${sale?.numeroVenta ?? ''}` : 'Nueva venta directa'}
        description="Punto de venta de repuestos de Claros Auto."
        indexable={false}
      />
      <div className="mx-auto max-w-7xl">
        <AdminNavigation
          title={id ? `Venta ${sale?.numeroVenta ?? ''}` : 'Nueva venta directa'}
          employee={employee}
          onSignOut={() => void signOut()}
        />
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-slate-600">
            {sale ? `Estado: ${sale.estado}` : 'Punto de venta · HNL'}
          </p>
          <Link to={inCashDesk ? '/admin/caja' : '/admin/ventas'} className="font-semibold text-blue-700 underline">
            {inCashDesk ? 'Volver a caja' : 'Volver al historial'}
          </Link>
        </div>
        {error && (
          <p role="alert" className="mb-4 rounded border border-red-300 bg-red-50 p-3 text-red-900">
            {error}
          </p>
        )}
        {notice && (
          <p
            role="status"
            className="mb-4 rounded border border-green-300 bg-green-50 p-3 text-green-900"
          >
            {notice}
          </p>
        )}
        {readOnly ? (
          <section className="space-y-5 rounded-xl border bg-white p-5 shadow-sm">
            <header>
              <h2 className="text-xl font-bold">
                {sale?.numeroVenta} · {sale?.estado}
              </h2>
              <p className="text-sm font-semibold text-slate-600">
                {sale?.tipoVenta === 'ORDEN_TRABAJO' ? 'Origen: Orden de trabajo' : 'Origen: Venta directa'}
              </p>
              <p>
                {sale?.cliente?.name ?? 'Consumidor final — sin cliente registrado'} ·{' '}
                {sale?.fechaConfirmacion
                  ? new Date(sale.fechaConfirmacion).toLocaleString('es-HN')
                  : ''}
              </p>
              <p>Responsable: {sale?.usuarioRegistro.displayName ?? 'Empleado'}</p>
            </header>
            {sale?.estado === 'CONFIRMADA' && <section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 p-4"><div><p className="font-bold">Estado de pago: {sale.estadoPago}</p><p>Total pagado: {money(sale.totalPagado)} · Saldo pendiente: {money(sale.saldoPendiente)}</p></div><Link className="rounded bg-blue-700 px-4 py-2 font-semibold text-white" to={sale.estadoPago === 'PAGADO' ? '/admin/caja/cobros' : `/admin/caja/ventas/${sale.id}/cobrar`}>{sale.estadoPago === 'PAGADO' ? 'Ver pagos' : 'Registrar cobro en caja'}</Link></section>}
            {sale?.tipoVenta === 'ORDEN_TRABAJO' && sale.snapshotFacturacion && (
              <section className="grid gap-4 rounded-lg bg-slate-50 p-4 sm:grid-cols-2">
                <div>
                  <h3 className="font-bold">Orden original</h3>
                  <Link className="text-blue-700 underline" to={`/admin/ordenes/${sale.snapshotFacturacion.ordenTrabajoId}`}>
                    {sale.snapshotFacturacion.numeroOrden}
                  </Link>
                  <p>Finalizada: {sale.snapshotFacturacion.fechaFinalizacion ? new Date(sale.snapshotFacturacion.fechaFinalizacion).toLocaleString('es-HN') : 'No registrada'}</p>
                  <p>Mecánico: {sale.snapshotFacturacion.mecanicoResponsable ?? 'Sin asignar'}</p>
                </div>
                <div>
                  <h3 className="font-bold">Vehículo</h3>
                  <p>{sale.snapshotFacturacion.vehiculo.make} {sale.snapshotFacturacion.vehiculo.model} · {sale.snapshotFacturacion.vehiculo.year}</p>
                  <p>Placa: {sale.snapshotFacturacion.vehiculo.plate ?? 'No registrada'}</p>
                  <p>Kilometraje: {sale.snapshotFacturacion.kilometraje?.toLocaleString('es-HN') ?? 'No registrado'}</p>
                </div>
              </section>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="p-2">{sale?.tipoVenta === 'ORDEN_TRABAJO' ? 'Detalle facturado' : 'Producto / SKU'}</th>
                    <th>Cantidad</th>
                    <th>Precio</th>
                    {isAdmin && <th>Costo ref.</th>}
                    <th>Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {sale?.detalles.map((line) => (
                    <tr key={line.id} className="border-b">
                      <td className="p-2">
                        {line.descripcionHistorica}
                        {line.skuHistorico && <div className="text-slate-500">{line.skuHistorico}</div>}
                        {sale?.tipoVenta === 'ORDEN_TRABAJO' && <div className="text-slate-500">{line.tipoDetalle === 'REPUESTO' ? 'Repuesto' : line.tipoDetalle === 'SERVICIO' ? 'Servicio' : 'Mano de obra'}</div>}
                      </td>
                      <td>
                        {line.cantidad} {line.unidadMedidaHistorica}
                      </td>
                      <td>{money(line.precioUnitario)}</td>
                      {isAdmin && (
                        <td>
                          {line.costoUnitarioReferencia
                            ? money(line.costoUnitarioReferencia)
                            : 'No disponible'}
                        </td>
                      )}
                      <td>{money(line.subtotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {sale?.observaciones && (
              <p>
                <strong>Observaciones:</strong> {sale.observaciones}
              </p>
            )}
            <p className="text-right text-xl font-bold">Total: {money(sale?.total ?? '0')}</p>
            <section className="rounded-lg border p-4"><h3 className="font-bold">Historial de pagos</h3>{!sale?.historialPagos?.length ? <p className="mt-2 text-sm text-slate-600">Todavía no hay pagos registrados.</p> : <div className="mt-3 space-y-3">{sale.historialPagos.map((operation) => <article key={operation.id} className="rounded border bg-slate-50 p-3"><p className="font-semibold">{operation.numeroCobro} · {new Intl.DateTimeFormat('es-HN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Tegucigalpa' }).format(new Date(operation.fechaRegistro))} · {operation.usuarioRegistro.displayName ?? 'Empleado'}</p>{operation.pagos.map((payment) => <p key={payment.id} className="mt-1 text-sm">{payment.metodoPago.replaceAll('_', ' ')} · {money(payment.monto)}{payment.referencia ? ` · Ref. ${payment.referencia}` : ''}{payment.entidadBancaria ? ` · ${payment.entidadBancaria}` : ''} · {payment.usuarioRegistro.displayName ?? 'Empleado'}</p>)}{operation.saldoAnterior !== undefined && <p className="mt-1 text-sm font-medium">Saldo anterior: {money(operation.saldoAnterior)} · saldo posterior: {money(operation.saldoPosterior ?? '0')}</p>}{Number(operation.efectivoRecibido) > 0 && <p className="text-sm">Efectivo recibido: {money(operation.efectivoRecibido)} · Cambio: {money(operation.cambioEntregado)}</p>}{operation.observaciones && <p className="text-sm">{operation.observaciones}</p>}</article>)}</div>}</section>
            {sale?.tipoVenta === 'VENTA_DIRECTA' && <>
              <h3 className="font-bold">Movimientos de inventario</h3>
              {movements.map((move) => (
                <p key={move.id}>
                  {move.repuesto.nombre} ({move.repuesto.sku}) · salida {move.cantidad} · stock{' '}
                  {move.stockAnterior} → {move.stockPosterior}
                </p>
              ))}
            </>}
            {sale && token && (employee?.role === 'ADMINISTRADOR' || employee?.role === 'RECEPCIONISTA') && <SalesDocumentsPanel accessToken={token} sale={sale} isAdmin={employee.role === 'ADMINISTRADOR'} />}
          </section>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
            <section className="rounded-xl border bg-white p-5 shadow-sm">
              <h2 className="mb-4 text-xl font-bold">Catálogo de productos</h2>
              <form onSubmit={(event) => void scan(event)} className="mb-4 flex gap-2">
                <input
                  ref={scanInput}
                  autoFocus
                  aria-label="Escanear código de barras"
                  className="min-w-0 flex-1 rounded border px-3 py-2"
                  placeholder="Escanea código de barras y presiona Enter"
                  value={scanText}
                  onChange={(event) => setScanText(event.target.value)}
                />
                <button className="rounded bg-slate-900 px-4 py-2 text-white">Buscar código</button>
              </form>
              <div className="mb-4 grid gap-3 sm:grid-cols-3">
                <label>
                  Buscar
                  <input
                    className="mt-1 w-full rounded border px-3 py-2"
                    value={query}
                    onChange={(event) => {
                      setQuery(event.target.value)
                      setCatalogPage(1)
                    }}
                    placeholder="Nombre, SKU, parte o código"
                  />
                </label>
                <label>
                  Categoría
                  <select
                    className="mt-1 w-full rounded border px-3 py-2"
                    value={categoryId}
                    onChange={(event) => {
                      setCategoryId(event.target.value)
                      setCatalogPage(1)
                    }}
                  >
                    <option value="">Todas</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.nombre}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Marca
                  <input
                    className="mt-1 w-full rounded border px-3 py-2"
                    value={brand}
                    onChange={(event) => {
                      setBrand(event.target.value)
                      setCatalogPage(1)
                    }}
                    placeholder="Filtrar por marca"
                  />
                </label>
              </div>
              <div className="max-h-[60vh] space-y-2 overflow-auto">
                {products.map((product) => (
                  <article
                    key={product.id}
                    className="flex items-center justify-between gap-3 rounded border bg-slate-50 p-3"
                  >
                    <div>
                      <h3 className="font-semibold">{product.nombre}</h3>
                      <p className="text-sm text-slate-600">
                        {product.sku} · {product.marca ?? 'Sin marca'} · {product.categoria.nombre}
                      </p>
                      <p className="text-sm">
                        {money(product.precioVenta)} / {product.unidadMedida} · Stock:{' '}
                        {quantity(product.stockActual)}
                      </p>
                    </div>
                    <button
                      disabled={!Number(product.stockActual) || readOnly}
                      onClick={() => addProduct(product)}
                      className="rounded bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40"
                    >
                      Agregar
                    </button>
                  </article>
                ))}
                {products.length === 0 && (
                  <p className="text-slate-600">No se encontraron productos activos.</p>
                )}
              </div>
              <div className="mt-3 flex items-center justify-between text-sm">
                <span>
                  Página {catalogPage} de {catalogPageCount}
                </span>
                <div className="flex gap-2">
                  <button
                    disabled={catalogPage <= 1}
                    onClick={() => setCatalogPage((page) => page - 1)}
                    className="rounded border px-2 py-1 disabled:opacity-50"
                  >
                    Anterior
                  </button>
                  <button
                    disabled={catalogPage >= catalogPageCount}
                    onClick={() => setCatalogPage((page) => page + 1)}
                    className="rounded border px-2 py-1 disabled:opacity-50"
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            </section>
            <section className="rounded-xl border bg-white p-5 shadow-sm">
              <h2 className="mb-4 text-xl font-bold">Carrito de venta</h2>
              <div className="mb-4 rounded bg-slate-50 p-3">
                <p className="mb-2 font-semibold">Cliente (opcional)</p>
                {customer ? (
                  <div className="flex items-center justify-between">
                    {customer.name} · {customer.phone}
                    <button className="text-red-700 underline" onClick={() => setCustomer(null)}>
                      Quitar
                    </button>
                  </div>
                ) : (
                  <>
                    <p className="mb-2 text-sm text-slate-600">
                      Consumidor final — sin cliente registrado
                    </p>
                    <input
                      className="w-full rounded border px-3 py-2"
                      value={customerQuery}
                      onChange={(event) => setCustomerQuery(event.target.value)}
                      placeholder="Buscar por nombre o teléfono"
                    />
                    {customers.map((item) => (
                      <button
                        key={item.id}
                        onClick={() => {
                          setCustomer(item)
                          setCustomerQuery('')
                          setCustomers([])
                        }}
                        className="block w-full p-2 text-left hover:bg-slate-100"
                      >
                        {item.name} · {item.phone}
                      </button>
                    ))}
                  </>
                )}
              </div>
              <div className="space-y-3">
                {Object.values(cart).map(({ product, cantidad: qty }) => (
                  <article key={product.id} className="rounded border p-3">
                    <div className="flex justify-between gap-3">
                      <div>
                        <p className="font-semibold">{product.nombre}</p>
                        <p className="text-sm text-slate-600">
                          {product.sku} · Stock {quantity(product.stockActual)} ·{' '}
                          {money(product.precioVenta)} / {product.unidadMedida}
                        </p>
                      </div>
                      <button
                        className="text-red-700 underline"
                        onClick={() =>
                          setCart((current) => {
                            const next = { ...current }
                            delete next[product.id]
                            return next
                          })
                        }
                      >
                        Retirar
                      </button>
                    </div>
                    <div className="mt-2 flex items-center justify-between">
                      <label>
                        Cantidad
                        <input
                          type="number"
                          min="0.001"
                          step={
                            ['LITRO', 'GALON', 'MILILITRO', 'METRO', 'KILOGRAMO', 'GRAMO'].includes(
                              product.unidadMedida,
                            )
                              ? '0.001'
                              : '1'
                          }
                          max={product.stockActual}
                          className="ml-2 w-28 rounded border px-2 py-1"
                          value={qty}
                          onChange={(event) =>
                            setCart((current) => ({
                              ...current,
                              [product.id]: { product, cantidad: event.target.value },
                            }))
                          }
                        />
                      </label>
                      <strong>
                        {money((Number(qty || 0) * Number(product.precioVenta)).toFixed(2))}
                      </strong>
                    </div>
                  </article>
                ))}
                {!Object.keys(cart).length && (
                  <p className="rounded bg-slate-50 p-4 text-slate-600">
                    Escanea o agrega repuestos al carrito.
                  </p>
                )}
              </div>
              <label className="mt-4 block">
                Observaciones
                <textarea
                  className="mt-1 w-full rounded border px-3 py-2"
                  rows={2}
                  value={observations}
                  onChange={(event) => setObservations(event.target.value)}
                />
              </label>
              <p className="mt-5 text-right text-2xl font-bold">Total: {money(total.toFixed(2))}</p>
              <p className="mb-4 text-right text-xs text-slate-500">
                Importe interno estimado · no es factura fiscal. No se registran pagos.
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                {sale && (
                  <button
                    disabled={saving}
                    onClick={() => void discardDraft()}
                    className="rounded border px-3 py-2 text-red-700"
                  >
                    Descartar borrador
                  </button>
                )}
                <button
                  disabled={saving || !Object.keys(cart).length}
                  onClick={() => void saveDraft()}
                  className="rounded border border-blue-700 px-3 py-2 font-semibold text-blue-700"
                >
                  Guardar borrador
                </button>
                <button
                  disabled={saving || !Object.keys(cart).length}
                  onClick={() => void confirmSale()}
                  className="rounded bg-blue-700 px-4 py-2 font-semibold text-white"
                >
                  {saving ? 'Procesando…' : 'Revisar y confirmar'}
                </button>
              </div>
            </section>
          </div>
        )}
      </div>
    </main>
  )
}
