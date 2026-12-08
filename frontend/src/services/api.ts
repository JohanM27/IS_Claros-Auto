import type { AppointmentFormValues } from '../types/appointment'
import type { Service } from '../types/service'

export const apiBaseUrl = import.meta.env.VITE_API_URL ?? '/api'

type ApiEnvelope<T> = { data: T }

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fieldErrors: Record<string, string[]> = {},
    readonly details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

async function request<T>(path: string, init?: RequestInit, includeEnvelope = false): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
    })
  } catch {
    throw new ApiError('No fue posible conectar con el taller. Intenta de nuevo más tarde.', 0)
  }

  const payload = (await response.json().catch(() => null)) as
    | ApiEnvelope<T>
    | { error?: { message?: string; details?: { fieldErrors?: Record<string, string[]> } & Record<string, unknown> } }
    | null

  if (!response.ok) {
    if(response.status===403&&path!=='/auth/me'&&typeof window!=='undefined')window.dispatchEvent(new Event('claros-permissions-refresh'))
    const error = payload && 'error' in payload ? payload.error : undefined
    throw new ApiError(
      error?.message ?? 'No se pudo completar la solicitud.',
      response.status,
      error?.details?.fieldErrors ?? {},
      error?.details,
    )
  }

  if (!payload || !('data' in payload)) {
    throw new ApiError('El servidor devolvió una respuesta inesperada.', response.status)
  }
  return (includeEnvelope ? payload : payload.data) as T
}

export async function getServices(): Promise<Service[]> {
  return request<Service[]>('/servicios')
}

export type CreateAppointmentResponse = {
  id: string
  status: 'PENDIENTE'
  requestedAt: string
  createdAt: string
  service: { id: string; name: string }
  lookupToken: string
}

export async function createAppointment(
  values: AppointmentFormValues,
  reservationKey?: string,
): Promise<CreateAppointmentResponse> {
  const requestedAt = new Date(`${values.preferredDate}T${values.preferredTime}:00-06:00`).toISOString()

  return request<CreateAppointmentResponse>('/citas', {
    method: 'POST',
    body: JSON.stringify({
      reservationKey,
      name: values.fullName,
      phone: values.phone,
      email: values.email,
      vehicleMake: values.vehicleMake,
      vehicleModel: values.vehicleModel,
      vehicleYear: values.vehicleYear,
      serviceId: values.service,
      requestedAt,
      notes: values.notes,
    }),
  })
}

export type EmployeeRole = 'ADMINISTRADOR' | 'RECEPCIONISTA' | 'MECANICO'
export type EmployeeIdentity = {
  permissions?: string[]
  id: string
  email: string | null
  role: EmployeeRole
  displayName: string | null
}

export type AdminInventorySummary = {
  totalRepuestos: number
  productosActivos: number
  productosInactivos: number
  productosDisponibles: number
  productosStockBajo: number
  productosAgotados: number
  distribucionCategorias: Array<{ categoriaId: string; categoria: string; productos: number }>
  valorEstimadoCompra?: string
  valorPotencialVenta?: string
  diferenciaBrutaPotencial?: string
  costosDesconocidos?: number
  valorInventario?: string
}

export type InventoryCategory = {
  id: string
  nombre: string
  descripcion: string | null
  activo: boolean
  fechaCreacion: string
  fechaActualizacion: string
  _count: { repuestos: number }
}

export type InventoryCategoryFilters = {
  q?: string
  estado?: 'TODAS' | 'ACTIVAS' | 'INACTIVAS'
  page?: number
  pageSize?: number
}

export type InventoryCategoryPage = {
  data: InventoryCategory[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}

export type InventoryCategoryInput = { nombre: string; descripcion: string | null }

export type InventoryPart = {
  id: string
  sku: string
  codigoBarras: string | null
  nombre: string
  descripcion: string | null
  categoriaId: string
  categoria: { id: string; nombre: string; activo: boolean }
  marca: string | null
  numeroParte: string | null
  unidadMedida: string
  precioCompra?: string
  precioVenta: string
  stockActual: string
  stockMinimo: string
  activo: boolean
  estadoDisponibilidad: 'DISPONIBLE' | 'STOCK_BAJO' | 'AGOTADO' | 'INACTIVO'
  cantidadParaSuperarMinimo: string
  fechaCreacion: string
  fechaActualizacion: string
}

export type InventoryPartFilters = {
  q?: string
  categoriaId?: string
  marca?: string
  estado?: 'TODOS' | 'ACTIVOS' | 'INACTIVOS'
  disponibilidad?: 'TODOS' | 'DISPONIBLE' | 'STOCK_BAJO' | 'AGOTADO' | 'INACTIVO'
  page?: number
  pageSize?: number
}
export type InventoryPartPage = {
  data: InventoryPart[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}
export type InventoryAvailability = {
  id: string
  sku: string
  nombre: string
  stockActual: string
  cantidadSolicitada: string
  disponible: boolean
  cantidadFaltante: string
  unidadMedida: string
  estadoDisponibilidad: InventoryPart['estadoDisponibilidad']
  nota: string
}

export function getInventoryAlerts(accessToken: string, limit = 12): Promise<InventoryPart[]> {
  return authenticatedRequest<InventoryPart[]>(
    `/admin/inventario/alertas?limite=${limit}`,
    accessToken,
  )
}

export function checkInventoryAvailability(accessToken: string, id: string, quantity: string) {
  const query = new URLSearchParams({ cantidad: quantity })
  return authenticatedRequest<InventoryAvailability>(
    `/admin/inventario/repuestos/${encodeURIComponent(id)}/disponibilidad?${query.toString()}`,
    accessToken,
  )
}
export type InventoryPartInput = {
  codigoBarras: string | null
  nombre: string
  descripcion: string | null
  categoriaId: string
  marca: string | null
  numeroParte: string | null
  unidadMedida: string
  precioCompra: string
  precioVenta: string
  stockMinimo: string
}

export type InventoryMovementType = 'ENTRADA' | 'SALIDA'
export type InventoryMovementReason =
  | 'INVENTARIO_INICIAL'
  | 'COMPRA'
  | 'DEVOLUCION_CLIENTE'
  | 'AJUSTE_POSITIVO'
  | 'PRODUCTO_DANADO'
  | 'PERDIDA'
  | 'DEVOLUCION_COMPRA'
  | 'AJUSTE_NEGATIVO'
  | 'CONSUMO_ORDEN_TRABAJO'
  | 'DEVOLUCION_ORDEN_TRABAJO'
  | 'VENTA_DIRECTA'
  | 'OTRO'
export type InventoryMovement = {
  id: string
  repuestoId: string
  tipoMovimiento: InventoryMovementType
  motivo: InventoryMovementReason
  cantidad: string
  stockAnterior: string
  stockPosterior: string
  costoUnitario: string | null
  costoTotal: string | null
  costoEstimado: boolean
  referencia: string | null
  observaciones: string | null
  usuarioId: string
  movimientoOrigenId: string | null
  fechaCreacion: string
  repuesto: { sku: string; nombre: string; unidadMedida: string }
  usuario: { userId: string; displayName: string | null }
  movimientoOrigen: {
    id: string
    tipoMovimiento: InventoryMovementType
    motivo: InventoryMovementReason
    fechaCreacion: string
  } | null
  repuestoOrden?: { id: string; ordenTrabajo: { id: string; numeroOrden: string } } | null
  venta?: { id: string; numeroVenta: string } | null
}
export type InventoryMovementFilters = {
  q?: string
  tipoMovimiento?: InventoryMovementType
  motivo?: InventoryMovementReason
  fechaDesde?: string
  fechaHasta?: string
  categoriaId?: string
  marca?: string
  usuarioId?: string
  responsable?: string
  numeroOrden?: string
  referencia?: string
  page?: number
  pageSize?: number
}
export type InventoryMovementPage = {
  data: InventoryMovement[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}
export type InventoryKardex = {
  producto: InventoryPart & { codigoBarras?: string | null; numeroParte?: string | null }
  resumen: {
    saldoInicial: string | null
    entradas: string
    salidas: string
    saldoFinal: string | null
    stockActual: string
    cantidadMovimientos: number
    ultimaEntrada: string | null
    ultimaSalida: string | null
    historialVerificable: boolean
    sinMovimientosEnPeriodo: boolean
    stockUltimoMovimiento: string | null
  }
  movimientos: InventoryMovement[]
  paginacion: { page: number; pageSize: number; total: number; totalPages: number }
}
export type InventoryEvolution = {
  puntos: Array<{ fecha: string; entradas: string; salidas: string; stock: string; movimientos: number }>
  stockMinimo: string
  unidadMedida: string
  historialCompletoDesdeInventarioInicial: boolean
}
export type InventoryIntegrity = {
  producto: { id: string; sku: string; nombre: string; stockActual: string; unidadMedida: string }
  estado: 'SIN_INCONSISTENCIAS' | 'INCONSISTENCIAS' | 'INFORMACION_INSUFICIENTE'
  totalMovimientos: number
  verificacionCompleta: boolean
  issues: Array<{ code: string; message: string; movimientoId?: string }>
}
export type InventoryMovementInput = {
  repuestoId: string
  motivo: InventoryMovementReason
  cantidad: string
  referencia: string | null
  observaciones: string | null
  movimientoOrigenId: string | null
  claveIdempotencia: string
}
export type InventoryEntryInput = InventoryMovementInput & { costoUnitario: string | null }

export function getAdminInventorySummary(accessToken: string): Promise<AdminInventorySummary> {
  return request<AdminInventorySummary>('/admin/inventario/resumen', {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
}

export function getInventoryCategories(
  accessToken: string,
  filters: InventoryCategoryFilters = {},
) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  const search = query.size > 0 ? `?${query.toString()}` : ''
  return authenticatedRequest<InventoryCategoryPage>(
    `/admin/inventario/categorias${search}`,
    accessToken,
    undefined,
    true,
  )
}

export function getInventoryCategory(accessToken: string, id: string) {
  return authenticatedRequest<InventoryCategory>(
    `/admin/inventario/categorias/${encodeURIComponent(id)}`,
    accessToken,
  )
}

export function createInventoryCategory(accessToken: string, input: InventoryCategoryInput) {
  return authenticatedRequest<InventoryCategory>('/admin/inventario/categorias', accessToken, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function updateInventoryCategory(
  accessToken: string,
  id: string,
  input: Partial<InventoryCategoryInput>,
) {
  return authenticatedRequest<InventoryCategory>(
    `/admin/inventario/categorias/${encodeURIComponent(id)}`,
    accessToken,
    { method: 'PATCH', body: JSON.stringify(input) },
  )
}

export function setInventoryCategoryActive(accessToken: string, id: string, activo: boolean) {
  return authenticatedRequest<InventoryCategory>(
    `/admin/inventario/categorias/${encodeURIComponent(id)}/estado`,
    accessToken,
    { method: 'PATCH', body: JSON.stringify({ activo }) },
  )
}

export function getInventoryParts(accessToken: string, filters: InventoryPartFilters = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  const search = query.size ? `?${query.toString()}` : ''
  return authenticatedRequest<InventoryPartPage>(
    `/admin/inventario/repuestos${search}`,
    accessToken,
    undefined,
    true,
  )
}

export function getInventoryPart(accessToken: string, id: string) {
  return authenticatedRequest<InventoryPart>(
    `/admin/inventario/repuestos/${encodeURIComponent(id)}`,
    accessToken,
  )
}

export function createInventoryPart(
  accessToken: string,
  input: InventoryPartInput,
  claveIdempotencia: string,
) {
  return authenticatedRequest<InventoryPart>('/admin/inventario/repuestos', accessToken, {
    method: 'POST',
    body: JSON.stringify({ ...input, claveIdempotencia }),
  })
}

export function updateInventoryPart(
  accessToken: string,
  id: string,
  input: Partial<InventoryPartInput>,
) {
  return authenticatedRequest<InventoryPart>(
    `/admin/inventario/repuestos/${encodeURIComponent(id)}`,
    accessToken,
    { method: 'PATCH', body: JSON.stringify(input) },
  )
}

export function setInventoryPartActive(accessToken: string, id: string, activo: boolean) {
  return authenticatedRequest<InventoryPart>(
    `/admin/inventario/repuestos/${encodeURIComponent(id)}/estado`,
    accessToken,
    { method: 'PATCH', body: JSON.stringify({ activo }) },
  )
}

export function getInventoryMovements(accessToken: string, filters: InventoryMovementFilters = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  const search = query.size ? `?${query.toString()}` : ''
  return authenticatedRequest<InventoryMovementPage>(
    `/admin/inventario/movimientos${search}`,
    accessToken,
    undefined,
    true,
  )
}

export function getInventoryMovement(accessToken: string, id: string) {
  return authenticatedRequest<InventoryMovement>(
    `/admin/inventario/movimientos/${encodeURIComponent(id)}`,
    accessToken,
  )
}

export function searchInventoryKardexParts(accessToken: string, q: string) {
  const query = new URLSearchParams({ q })
  return authenticatedRequest<InventoryPart[]>(`/admin/inventario/kardex/buscar?${query}`, accessToken)
}

export function getInventoryKardex(
  accessToken: string,
  repuestoId: string,
  filters: { fechaDesde?: string; fechaHasta?: string; page?: number; pageSize?: number; orden?: 'asc' | 'desc' } = {},
) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '') query.set(key, String(value))
  return authenticatedRequest<InventoryKardex>(`/admin/inventario/kardex/${encodeURIComponent(repuestoId)}?${query}`, accessToken)
}

export function getInventoryEvolution(accessToken: string, repuestoId: string, filters: { fechaDesde?: string; fechaHasta?: string } = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value)
  return authenticatedRequest<InventoryEvolution>(`/admin/inventario/kardex/${encodeURIComponent(repuestoId)}/evolucion?${query}`, accessToken)
}

export function getInventoryIntegrity(accessToken: string, repuestoId: string) {
  return authenticatedRequest<InventoryIntegrity>(`/admin/inventario/integridad/${encodeURIComponent(repuestoId)}`, accessToken)
}

async function downloadInventoryExcel(accessToken: string, path: string, filename: string) {
  const response = await fetch(`${apiBaseUrl}${path}`, { headers: { Authorization: `Bearer ${accessToken}` } })
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null
    throw new ApiError(payload?.error?.message ?? 'No se pudo exportar el reporte.', response.status)
  }
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

export function exportInventoryMovements(accessToken: string, filters: InventoryMovementFilters) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '') query.set(key, String(value))
  return downloadInventoryExcel(accessToken, `/admin/inventario/movimientos/exportar?${query}`, 'claros-auto-historial-inventario.xlsx')
}

export function exportInventoryKardex(accessToken: string, repuestoId: string, filters: { fechaDesde?: string; fechaHasta?: string; orden?: 'asc' | 'desc' } = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value)
  return downloadInventoryExcel(accessToken, `/admin/inventario/kardex/${encodeURIComponent(repuestoId)}/exportar?${query}`, `kardex-${repuestoId}.xlsx`)
}

export function createInventoryEntry(accessToken: string, input: InventoryEntryInput) {
  return authenticatedRequest<InventoryMovement>(
    '/admin/inventario/movimientos/entrada',
    accessToken,
    { method: 'POST', body: JSON.stringify(input) },
  )
}

export function createInventoryExit(accessToken: string, input: InventoryMovementInput) {
  return authenticatedRequest<InventoryMovement>(
    '/admin/inventario/movimientos/salida',
    accessToken,
    { method: 'POST', body: JSON.stringify(input) },
  )
}
export type AdminAppointment = {
  id: string
  status: 'PENDIENTE' | 'CONFIRMADA' | 'CANCELADA' | 'COMPLETADA'
  requestedAt: string
  createdAt: string
  notes: string | null
  customer: { name: string; phone: string; email: string | null }
  vehicle: { make: string; model: string; year: number }
  service: { name: string }
}

export type WorkOrderStatus =
  'ABIERTA' | 'EN_DIAGNOSTICO' | 'EN_PROCESO' | 'FINALIZADA' | 'CANCELADA'

export type AdminWorkOrder = {
  id: string
  numeroOrden: string
  clienteId: string
  vehiculoId: string
  citaId: string | null
  descripcionProblema: string
  observaciones: string | null
  mecanicoResponsable: string | null
  kilometraje: number | null
  estado: WorkOrderStatus
  fechaIngreso: string
  fechaCreacion: string
  fechaActualizacion: string
  cliente: { name: string; phone: string }
  vehiculo: { make: string; model: string; year: number; plate: string | null }
}

export type AdminWorkOrderListItem = {
  id: string
  numeroOrden: string
  descripcionProblema: string
  mecanicoResponsable: string | null
  estado: WorkOrderStatus
  fechaIngreso: string
  cliente: { name: string }
  vehiculo: { make: string; model: string; year: number; plate: string | null }
}
export type AdminWorkOrderFilters = {
  q?: string
  estado?: WorkOrderStatus
  fechaDesde?: string
  fechaHasta?: string
  mecanico?: string
  page?: number
  pageSize?: number
}
export type AdminWorkOrderPage = {
  data: AdminWorkOrderListItem[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}
export type AdminWorkOrderDetails = Omit<AdminWorkOrder, 'cliente' | 'vehiculo'> & {
  cliente: { name: string; phone: string; email: string | null }
  vehiculo: { make: string; model: string; year: number; plate: string | null }
  cita: {
    id: string
    requestedAt: string
    status: 'PENDIENTE' | 'CONFIRMADA' | 'CANCELADA' | 'COMPLETADA'
    service: { name: string }
  } | null
}
export type WorkOrderStatusHistoryEntry = {
  id: string
  estadoAnterior: WorkOrderStatus
  estadoNuevo: WorkOrderStatus
  observaciones: string | null
  fechaCambio: string
  usuario: { userId: string; displayName: string | null }
}
export type WorkOrderActor = { userId: string; displayName: string | null }
export type WorkOrderDiagnosis = {
  id: string
  ordenTrabajoId: string
  diagnostico: string
  causaIdentificada: string | null
  recomendaciones: string | null
  observaciones: string | null
  usuarioRegistroId: string
  usuarioActualizacionId: string
  fechaDiagnostico: string
  fechaCreacion: string
  fechaActualizacion: string
  usuarioRegistro: WorkOrderActor
  usuarioActualizacion: WorkOrderActor
}
export type WorkTask = {
  id: string
  ordenTrabajoId: string
  nombre: string
  descripcion: string | null
  cantidad: string
  precioUnitario: string
  subtotal: string
  mecanicoResponsable: string | null
  usuarioRegistroId: string
  usuarioActualizacionId: string
  activo: boolean
  fechaCreacion: string
  fechaActualizacion: string
  fechaRetiro: string | null
  usuarioRegistro?: WorkOrderActor
  usuarioActualizacion?: WorkOrderActor
}
export type WorkTaskInput = {
  nombre: string
  descripcion: string | null
  cantidad: string
  precioUnitario: string
  mecanicoResponsable: string | null
}
export type WorkOrderPartLine = {
  id: string
  ordenTrabajoId: string
  repuestoId: string
  skuHistorico: string
  nombreHistorico: string
  numeroParteHistorico: string | null
  unidadMedidaHistorica: string
  cantidad: string
  estadoInventario: 'PENDIENTE' | 'DESCONTADO' | 'DEVUELTO_PARCIALMENTE' | 'DEVUELTO' | 'RETIRADO'
  cantidadDescontada: string
  cantidadDevuelta: string
  cantidadNetaUtilizada: string
  cantidadPendiente: string
  precioUnitario: string
  subtotal: string
  subtotalPendiente: string
  costoUnitarioReferencia?: string | null
  observaciones: string | null
  usuarioRegistroId: string
  usuarioActualizacionId: string
  activo: boolean
  fechaCreacion: string
  fechaActualizacion: string
  fechaRetiro: string | null
  disponibilidad: {
    stockActual: string
    cantidadRegistradaEnOrden?: string
    disponibleDespuesDeOrden?: string
    cantidadExcedida?: boolean
    estado: InventoryPart['estadoDisponibilidad']
    precioVentaVigente: string
    precioCatalogoCambio: boolean
  }
}
export type WorkOrderPartsSummary = {
  repuestos: WorkOrderPartLine[]
  totalRepuestos: string
  totalConfirmadoRepuestos: string
  totalManoObra: string
  totalGeneral: string
  totalFinal: string
  moneda: 'HNL'
}
export type WorkOrderInventoryMovement = {
  id: string
  repuestoOrdenId: string | null
  producto: string
  sku: string
  unidadMedida: string
  tipoMovimiento: 'ENTRADA' | 'SALIDA'
  motivo: string
  cantidad: string
  stockAnterior: string
  stockPosterior: string
  usuario: WorkOrderActor
  referencia: string | null
  movimientoOrigenId: string | null
  numeroOrden: string | null
  estado: 'APLICADO'
  fechaCreacion: string
  costoUnitario?: string | null
  costoTotal?: string | null
  costoEstimado?: boolean
}
export type WorkOrderPartInput = {
  repuestoId: string
  cantidad: string
  observaciones: string | null
}
export type WorkOrderRecordAudit = {
  id: string
  tipo: 'DIAGNOSTICO' | 'TRABAJO' | 'REPUESTO'
  accion: 'CREADO' | 'ACTUALIZADO' | 'RETIRADO'
  registroId: string
  snapshot: Record<string, unknown>
  fechaCambio: string
  usuario: WorkOrderActor
}
export type ChangeWorkOrderStatusInput = {
  estadoActual: WorkOrderStatus
  estado: WorkOrderStatus
  observaciones: string | null
}

export type WorkOrderCustomer = {
  id: string
  name: string
  phone: string
  email: string | null
  vehicles: { id: string; make: string; model: string; year: number; plate: string | null }[]
}
export type WorkOrderAppointment = {
  id: string
  requestedAt: string
  status: 'PENDIENTE' | 'CONFIRMADA' | 'CANCELADA' | 'COMPLETADA'
  service: { name: string }
}
export type CreateWorkOrderInput = {
  clienteId: string
  vehiculoId: string
  citaId: string | null
  descripcionProblema: string
  observaciones: string | null
  mecanicoResponsable: string | null
  kilometraje: number | null
  fechaIngreso: string
  idempotencyKey: string
}

export type SaleType = 'VENTA_DIRECTA' | 'ORDEN_TRABAJO'
export type SaleStatus = 'BORRADOR' | 'CONFIRMADA' | 'ANULADA'
export type PaymentStatus = 'PENDIENTE' | 'PAGO_PARCIAL' | 'PAGADO'
export type Sale = {
  id: string
  numeroVenta: string
  tipoVenta: SaleType
  estado: SaleStatus
  estadoPago: PaymentStatus
  totalPagado: string
  saldoPendiente: string
  porcentajePagado: string
  moneda: 'HNL'
  subtotal: string
  descuentoTotal: string
  impuestoTotal: string
  total: string
  observaciones: string | null
  fechaCreacion: string
  fechaActualizacion: string
  fechaConfirmacion: string | null
  fechaAnulacion: string | null
  motivoAnulacion: string | null
  cliente: { id: string; name: string; phone: string; email?: string | null } | null
  ordenTrabajo: { id: string; numeroOrden: string; estado: string; vehiculo?: { id: string; plate: string | null } } | null
  usuarioRegistro: { userId: string; displayName: string | null }
  snapshotFacturacion?: SaleWorkOrderSnapshot | null
}
export type SaleWorkOrderSnapshot = {
  ordenTrabajoId: string
  numeroOrden: string
  fechaIngreso: string
  fechaFinalizacion: string | null
  mecanicoResponsable: string | null
  kilometraje: number | null
  observaciones: string | null
  cliente: { id: string; name: string; phone: string; email: string | null }
  vehiculo: { id: string; make: string; model: string; year: number; plate: string | null }
}
export type SaleDetail = Sale & {
  ordenTrabajo: (NonNullable<Sale['ordenTrabajo']> & {
    fechaIngreso: string
    descripcionProblema: string
    cliente: { name: string }
    vehiculo: { make: string; model: string; year: number; plate: string | null }
  }) | null
  cliente: (NonNullable<Sale['cliente']> & { email: string | null }) | null
  detalles: Array<{
    id: string
    tipoDetalle: 'REPUESTO' | 'SERVICIO' | 'MANO_OBRA'
    repuestoId?: string | null
    ordenTrabajoRepuestoId?: string | null
    trabajoRealizadoId?: string | null
    skuHistorico: string | null
    descripcionHistorica: string
    unidadMedidaHistorica: string | null
    cantidad: string
    precioUnitario: string
    costoUnitarioReferencia?: string | null
    descuento: string
    impuesto: string
    subtotal: string
    fechaCreacion: string
  }>
  historialPagos: PaymentOperation[]
}
export type SaleFilters = {
  q?: string
  tipoVenta?: SaleType
  estado?: SaleStatus
  estadoPago?: PaymentStatus
  metodoPago?: PaymentMethod
  condicionPago?: 'CONTADO' | 'CREDITO'
  clienteId?: string
  vehiculoId?: string
  placa?: string
  responsableId?: string
  fechaDesde?: string
  fechaHasta?: string
  fechaPagoDesde?: string
  fechaPagoHasta?: string
  montoMin?: string
  montoMax?: string
  ordenarPor?: 'fechaCreacion' | 'total' | 'numeroVenta'
  orden?: 'asc' | 'desc'
  page?: number
  pageSize?: 10 | 25 | 50 | 100
}
export type SalesPageData = {
  data: Sale[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}
export type FilteredSalesSummary = {
  ventasEncontradas: number
  ventasConfirmadas: number
  ventasBorrador: number
  ventasAnuladas: number
  totalVentasConfirmadas: string
  saldoPendiente: string
  cobrosEnPeriodo: number
  totalCobradoEnPeriodo: string
  moneda: 'HNL'
}
export type SalesSummary = {
  ventasConfirmadas: number
  totalVendido: string
  ventasHoy: number
  totalVendidoHoy: string
  ventasMes: number
  totalVendidoMes: string
  totalCobrado: string | null
  saldoPendiente: string | null
  ventasPagadas: number | null
  ventasPendientesPago: number | null
  totalCobradoHoy: string | null
  totalCobradoMes: string | null
  pagosPorMetodoHoy: Record<PaymentMethod, string> | null
  pagosPorMetodoMes: Record<PaymentMethod, string> | null
  gananciaBrutaEstimada: null
  pagosDisponibles: true
  resumenFinancieroDisponible: boolean
  moneda: 'HNL'
}

export type PaymentMethod = 'EFECTIVO' | 'TARJETA_DEBITO' | 'TARJETA_CREDITO' | 'TRANSFERENCIA_BANCARIA'
export type PaymentLine = {
  id: string
  numeroPago?: number
  metodoPago: PaymentMethod
  monto: string
  moneda?: 'HNL'
  referencia: string | null
  entidadBancaria: string | null
  observaciones: string | null
  fechaRegistro: string
  usuarioRegistro: { userId: string; displayName: string | null }
}
export type PaymentOperation = {
  id: string
  numeroCobro: string
  ventaId: string
  totalCobrado: string
  saldoAnterior?: string
  saldoPosterior?: string
  efectivoRecibido: string
  cambioEntregado: string
  observaciones: string | null
  fechaRegistro: string
  usuarioRegistro: { userId: string; displayName: string | null }
  pagos: PaymentLine[]
}
export type PaymentSummary = {
  id: string
  numeroVenta: string
  estado: SaleStatus
  estadoPago: PaymentStatus
  tipoVenta: SaleType
  moneda: 'HNL'
  total: string
  totalPagado: string
  saldoPendiente: string
  porcentajePagado: string
  cliente: { id: string; name: string; phone: string; email: string | null } | null
  ordenTrabajo: { id: string; numeroOrden: string; vehiculo: { make: string; model: string; year: number; plate: string | null } } | null
}

export function getPaymentSummary(accessToken: string, saleId: string) {
  return authenticatedRequest<PaymentSummary>(`/ventas/${encodeURIComponent(saleId)}/resumen-pago`, accessToken)
}

export function getSalePayments(accessToken: string, saleId: string) {
  return authenticatedRequest<PaymentOperation[]>(`/ventas/${encodeURIComponent(saleId)}/pagos`, accessToken)
}

export function registerSalePayment(accessToken: string, saleId: string, input: {
  claveIdempotencia: string
  pagos: Array<{ metodoPago: PaymentMethod; monto: string; referencia?: string; entidadBancaria?: string; observaciones?: string }>
  efectivoRecibido: string
  observaciones?: string
}) {
  return authenticatedRequest<PaymentOperation>(`/ventas/${encodeURIComponent(saleId)}/pagos`, accessToken, {
    method: 'POST', body: JSON.stringify(input),
  })
}

export function associateSaleCustomer(accessToken: string, saleId: string, input: { clienteId: string; motivo: string }) {
  return authenticatedRequest<{ ventaId: string; clienteId: string }>(`/ventas/${encodeURIComponent(saleId)}/cliente`, accessToken, {
    method: 'PATCH', body: JSON.stringify(input),
  })
}

export type PaymentHistoryPage = {
  data: Array<PaymentOperation & {
    venta: { id: string; numeroVenta: string; tipoVenta: SaleType; cliente: { name: string } | null }
    metodosPago: PaymentMethod[]
  }>
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}

export function getPayments(accessToken: string, filters: {
  q?: string; metodoPago?: PaymentMethod; fechaDesde?: string; fechaHasta?: string; page?: number; pageSize?: number
} = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '') query.set(key, String(value))
  return authenticatedRequest<PaymentHistoryPage>(`/ventas/pagos${query.size ? `?${query.toString()}` : ''}`, accessToken, undefined, true)
}

export function getPaymentsSummary(accessToken: string) {
  return authenticatedRequest<{
    totalCobrado: string; cobrosHoy: string; cobrosMes: string;
    pagosPorMetodoHoy: Record<PaymentMethod, string>; pagosPorMetodoMes: Record<PaymentMethod, string>;
    ventasPagadas: number; ventasPendientesPago: number; saldoPendiente: string; moneda: 'HNL'
  }>('/ventas/pagos/resumen', accessToken, undefined, true)
}

export type Receivable = {
  id: string; numeroVenta: string; tipoVenta: SaleType; clienteId: string | null
  cliente: { id: string; name: string; phone: string; email: string | null } | null
  condicionPago: 'CONTADO' | 'CREDITO'; estadoPago: PaymentStatus
  total: string; totalPagado: string; saldoPendiente: string; moneda: 'HNL'
  fechaConfirmacion: string | null; fechaCreacion: string; fechaVencimiento: string | null
  diasVencidos: number; estadoVencimiento: 'SIN_VENCIMIENTO' | 'POR_VENCER' | 'VENCE_HOY' | 'VENCIDA' | 'AL_DIA'
}

export type ReceivablesPage = {
  data: Receivable[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}

export function getReceivables(accessToken: string, filters: {
  q?: string; condicionPago?: 'CONTADO' | 'CREDITO'; vencimiento?: Receivable['estadoVencimiento']; orden?: 'SALDO_DESC' | 'SALDO_ASC' | 'VENCIMIENTO_ASC' | 'CLIENTE_ASC'; page?: number; pageSize?: number
} = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== '') query.set(key, String(value))
  return authenticatedRequest<ReceivablesPage>(`/cuentas-por-cobrar${query.size ? `?${query.toString()}` : ''}`, accessToken)
}

export function getReceivablesSummary(accessToken: string, range: { periodo?: 'HOY' | 'ULTIMOS_7' | 'ULTIMOS_30' | 'MES_ACTUAL' | 'PERSONALIZADO'; desde?: string; hasta?: string } = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(range)) if (value !== undefined && value !== '') query.set(key, value)
  return authenticatedRequest<{
    fechaConsulta: string; moneda: 'HNL'; ventasConSaldo: number; saldoPendiente: string
    saldoAsignadoAClientes: string; saldoCredito: string; saldoVencido: string; porVencer: string
    venceHoy: string; sinCliente: number; ventasCreditoSinVencimiento: number; cuentasPorEstado: Record<string, number>
    cobrosPeriodo: string; periodoCobros: { periodo: string; desde: string; hasta: string }
    principalesClientes: Array<{ clienteId: string; cliente: string; ventasPendientes: number; saldoPendiente: string }>
  }>(`/cuentas-por-cobrar/resumen${query.size ? `?${query.toString()}` : ''}`, accessToken)
}

export function getReceivablesAging(accessToken: string) {
  return authenticatedRequest<Record<string, { cantidad: number; saldo: string }>>('/cuentas-por-cobrar/antiguedad', accessToken)
}

export function getReceivablesAlerts(accessToken: string) {
  return authenticatedRequest<Array<Receivable & { tipo: string }>>('/cuentas-por-cobrar/alertas', accessToken)
}

export function getCustomerReceivables(accessToken: string, customerId: string) {
  return authenticatedRequest<{
    cliente: { id: string; name: string; phone: string; email: string | null }
    resumen: { ventasConfirmadas: number; totalVendido: string; totalPagado: string; saldoPendiente: string; saldoVencido: string; ventasPendientes: number; ventasPagadas: number; ultimoPago: string | null }
    ventasPendientes: Array<Receivable & { pagos: Array<{ id: string; monto: string; metodoPago: PaymentMethod; referencia: string | null; fechaRegistro: string; usuarioRegistro: { userId: string; displayName: string | null }; operacionCobroId: string }> }>
    historialAbonos: Array<{ id: string; numeroCobro: string; ventaId: string; numeroVenta: string; fechaRegistro: string; observaciones: string | null; usuarioRegistro: { displayName: string | null }; pagos: Array<{ monto: string; metodoPago: PaymentMethod; referencia: string | null }>; totalCobrado: string }>
    historialCredito: Array<{ id: string; accion: string; ventaId: string; numeroVenta: string; fechaVencimientoAnterior: string | null; fechaVencimientoNueva: string; motivo: string; fechaCambio: string; usuario: { displayName: string | null } }>
    moneda: 'HNL'
  }>(`/cuentas-por-cobrar/clientes/${encodeURIComponent(customerId)}`, accessToken)
}

export function authorizeSaleCredit(accessToken: string, saleId: string, input: { fechaVencimiento: string; motivo: string }) {
  return authenticatedRequest<{ ventaId: string; condicionPago: 'CREDITO'; fechaVencimiento: string; plazoCreditoDias: number }>(`/cuentas-por-cobrar/ventas/${encodeURIComponent(saleId)}/autorizar-credito`, accessToken, { method: 'POST', body: JSON.stringify(input) })
}

export function updateSaleDueDate(accessToken: string, saleId: string, input: { fechaVencimiento: string; motivo: string }) {
  return authenticatedRequest<{ ventaId: string; condicionPago: 'CREDITO'; fechaVencimiento: string; plazoCreditoDias: number }>(`/cuentas-por-cobrar/ventas/${encodeURIComponent(saleId)}/vencimiento`, accessToken, { method: 'PATCH', body: JSON.stringify(input) })
}

export function getSales(accessToken: string, filters: SaleFilters = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  const search = query.size ? `?${query.toString()}` : ''
  return authenticatedRequest<SalesPageData>(`/ventas${search}`, accessToken, undefined, true)
}

export function getFilteredSalesSummary(accessToken: string, filters: SaleFilters = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  return authenticatedRequest<FilteredSalesSummary>(`/ventas/historial/resumen${query.size ? `?${query}` : ''}`, accessToken)
}

export async function exportSalesHistory(accessToken: string, filters: SaleFilters = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (key !== 'page' && key !== 'pageSize' && value !== undefined && value !== '') query.set(key, String(value))
  }
  const response = await fetch(`${apiBaseUrl}/ventas/exportar?${query}`, { headers: { Authorization: `Bearer ${accessToken}` } })
  if (!response.ok) throw new ApiError('No se pudo exportar el historial de ventas.', response.status)
  const url = URL.createObjectURL(await response.blob())
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'claros-auto-historial-ventas.xlsx'
  anchor.click()
  URL.revokeObjectURL(url)
}

export type PendingInvoiceWorkOrder = {
  id: string
  numeroOrden: string
  cliente: { id: string; name: string; phone: string; email: string | null }
  vehiculo: { id: string; make: string; model: string; year: number; plate: string | null }
  fechaIngreso: string
  fechaFinalizacion: string | null
  mecanicoResponsable: string | null
  totalRepuestos: string
  totalManoObra: string
  total: string
  estadoFacturacion: 'PENDIENTE'
}
export type PendingInvoiceOrdersPage = {
  data: PendingInvoiceWorkOrder[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}
export type WorkOrderInvoicePreview = {
  orden: SaleWorkOrderSnapshot
  estado: 'FINALIZADA'
  venta: { id: string; numeroVenta: string; estado: SaleStatus } | null
  detalles: Array<{
    tipoDetalle: 'REPUESTO' | 'MANO_OBRA'
    ordenTrabajoRepuestoId: string | null
    trabajoRealizadoId: string | null
    skuHistorico: string | null
    descripcionHistorica: string
    unidadMedidaHistorica: string | null
    cantidad: string
    precioUnitario: string
    costoUnitarioReferencia?: string | null
    subtotal: string
  }>
  totalServicios: string
  totalManoObra: string
  totalRepuestos: string
  subtotal: string
  total: string
  observaciones: string | null
  huellaVistaPrevia: string
  moneda: 'HNL'
}

export function getPendingInvoiceWorkOrders(
  accessToken: string,
  filters: {
    q?: string
    numeroOrden?: string
    clienteId?: string
    placa?: string
    fechaDesde?: string
    fechaHasta?: string
    page?: number
    pageSize?: number
  } = {},
) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined && value !== '') query.set(key, String(value))
  const search = query.size ? `?${query.toString()}` : ''
  return authenticatedRequest<PendingInvoiceOrdersPage>(
    `/ventas/ordenes-pendientes${search}`,
    accessToken,
    undefined,
    true,
  )
}

export function getWorkOrderInvoicePreview(accessToken: string, orderId: string) {
  return authenticatedRequest<WorkOrderInvoicePreview>(
    `/ventas/ordenes/${encodeURIComponent(orderId)}/vista-previa`,
    accessToken,
  )
}

export function confirmWorkOrderInvoice(
  accessToken: string,
  orderId: string,
  input: { idempotencyKey: string; huellaVistaPrevia: string },
) {
  return authenticatedRequest<SaleDetail>(
    `/ventas/ordenes/${encodeURIComponent(orderId)}/confirmar`,
    accessToken,
    { method: 'POST', body: JSON.stringify(input) },
  )
}

export function getWorkOrderSale(accessToken: string, orderId: string) {
  return authenticatedRequest<SaleDetail>(
    `/ventas/ordenes/${encodeURIComponent(orderId)}/venta`,
    accessToken,
  )
}

export function getSalesSummary(accessToken: string) {
  return authenticatedRequest<SalesSummary>('/ventas/resumen', accessToken)
}

export function getSale(accessToken: string, id: string) {
  return authenticatedRequest<SaleDetail>(`/ventas/${encodeURIComponent(id)}`, accessToken)
}

export type CommercialDocument = { id: string; tipo: 'COMPROBANTE_VENTA' | 'COMPROBANTE_COBRO' | 'ESTADO_CUENTA'; fechaCreacion: string }
export type CommercialSettings = { nombre: string; rtn: string | null; direccion: string | null; telefono: string | null; correo: string | null; mensajePie: string | null; actualizadoEn?: string }
export function createSaleReceipt(accessToken: string, saleId: string) {
  return authenticatedRequest<CommercialDocument>(`/ventas/${encodeURIComponent(saleId)}/comprobante`, accessToken, { method: 'POST' })
}
export function createPaymentReceipt(accessToken: string, paymentOperationId: string) {
  return authenticatedRequest<CommercialDocument>(`/ventas/cobros/${encodeURIComponent(paymentOperationId)}/comprobante`, accessToken, { method: 'POST' })
}
export function createCustomerStatement(accessToken: string, customerId: string) {
  return authenticatedRequest<CommercialDocument>(`/ventas/clientes/${encodeURIComponent(customerId)}/estado-cuenta`, accessToken, { method: 'POST' })
}
export function getCommercialSettings(accessToken: string) {
  return authenticatedRequest<CommercialSettings | null>('/ventas/configuracion-comercial', accessToken)
}
export function saveCommercialSettings(accessToken: string, input: CommercialSettings) {
  return authenticatedRequest<CommercialSettings>('/ventas/configuracion-comercial', accessToken, { method: 'PUT', body: JSON.stringify(input) })
}
export async function getCommercialDocumentPdf(accessToken: string, documentId: string, format: 'CARTA' | 'TERMICO_80MM') {
  const response = await fetch(`${apiBaseUrl}/ventas/documentos/${encodeURIComponent(documentId)}/pdf?formato=${format}`, { headers: { Authorization: `Bearer ${accessToken}` } })
  if (!response.ok) throw new ApiError('No se pudo preparar el documento PDF.', response.status)
  return response.blob()
}

export type SaleCatalogProduct = {
  id: string
  sku: string
  codigoBarras: string | null
  numeroParte: string | null
  nombre: string
  marca: string | null
  unidadMedida: string
  precioVenta: string
  stockActual: string
  categoria: { id: string; nombre: string }
}
export type SaleCategory = { id: string; nombre: string }
export type SaleDraftInput = {
  clienteId: string | null
  observaciones: string | null
  detalles: Array<{ repuestoId: string; cantidad: string }>
}
export type SaleMovement = {
  id: string
  repuestoId: string
  tipoMovimiento: string
  motivo: string
  cantidad: string
  stockAnterior: string
  stockPosterior: string
  referencia: string | null
  fechaCreacion: string
  repuesto: { sku: string; nombre: string }
  usuario: { userId: string; displayName: string | null }
}

export function searchSaleCatalog(
  accessToken: string,
  filters: {
    q?: string
    categoriaId?: string
    marca?: string
    ids?: string[]
    page?: number
    pageSize?: number
  } = {},
) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined && value !== '' && value !== null)
      query.set(key, Array.isArray(value) ? value.join(',') : String(value))
  return authenticatedRequest<{
    data: SaleCatalogProduct[]
    pagination: SalesPageData['pagination']
  }>(`/ventas/directas/catalogo?${query}`, accessToken)
}

export function getSaleCategories(accessToken: string) {
  return authenticatedRequest<SaleCategory[]>('/ventas/directas/categorias', accessToken)
}

export function searchSaleCustomers(accessToken: string, query: string) {
  return authenticatedRequest<WorkOrderCustomer[]>(
    `/ventas/directas/clientes?q=${encodeURIComponent(query)}`,
    accessToken,
  )
}

export function createDirectSaleDraft(accessToken: string, input: SaleDraftInput, idempotencyKey: string) {
  return authenticatedRequest<SaleDetail>('/ventas/directas', accessToken, {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(input),
  })
}

export function updateDirectSaleDraft(
  accessToken: string,
  id: string,
  input: SaleDraftInput & { fechaActualizacionEsperada: string },
) {
  return authenticatedRequest<SaleDetail>(`/ventas/${encodeURIComponent(id)}`, accessToken, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

export function confirmDirectSale(
  accessToken: string,
  id: string,
  input: { claveIdempotencia: string; fechaActualizacionEsperada: string },
) {
  return authenticatedRequest<SaleDetail>(`/ventas/${encodeURIComponent(id)}/confirmar`, accessToken, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function discardDirectSaleDraft(accessToken: string, id: string, fechaActualizacionEsperada: string) {
  return authenticatedRequest<{ id: string; descartada: true }>(
    `/ventas/${encodeURIComponent(id)}/descartar`, accessToken,
    { method: 'POST', body: JSON.stringify({ fechaActualizacionEsperada }) },
  )
}

export function getDirectSaleMovements(accessToken: string, id: string) {
  return authenticatedRequest<SaleMovement[]>(
    `/ventas/${encodeURIComponent(id)}/movimientos-inventario`, accessToken,
  )
}

const inFlightReads = new Map<string, Promise<unknown>>()

async function authenticatedRequest<T>(
  path: string,
  accessToken: string,
  init?: RequestInit,
  includeEnvelope = false,
) {
  const authenticatedInit: RequestInit = {
    ...init,
    headers: { ...init?.headers, Authorization: `Bearer ${accessToken}` },
  }
  const load = () => request<T>(path, authenticatedInit, includeEnvelope)

  if ((init?.method ?? 'GET').toUpperCase() !== 'GET') return load()

  const key = `${accessToken}:${path}:${includeEnvelope}`
  const activeRequest = inFlightReads.get(key) as Promise<T> | undefined
  if (activeRequest) return activeRequest

  const pendingRequest = load()
  inFlightReads.set(key, pendingRequest)
  void pendingRequest.then(
    () => {
      if (inFlightReads.get(key) === pendingRequest) inFlightReads.delete(key)
    },
    () => {
      if (inFlightReads.get(key) === pendingRequest) inFlightReads.delete(key)
    },
  )
  return pendingRequest
}

export type DemandHistoryRow = {
  mes: string
  sku: string
  producto: string
  categoria: string
  cantidad_consumida: number
}
export type DemandPrediction = {
  sku: string
  producto: string
  categoria: string
  ultimo_mes: string
  consumo_ultimo_mes: number
  mes_prediccion: string
  demanda_estimada: number
  variacion_porcentual: number | null
  modelo: string
}
export type DemandSummary = {
  unidadesHistoricas: number
  demandaProximoMes: number
  productosAnalizados: number
  productoMayorDemanda: { sku: string; producto: string; demandaEstimada: number }
  modeloSeleccionado: string
  mesPrediccion: string
}
export type DemandCategory = { categoria: string; productos: number; demanda_estimada: number }
export type DemandModelMetric = {
  modelo: string
  mae: number
  rmse: number
  mape_porcentaje: number | null
  casos_mape_excluidos: number
  casos_evaluados: number
  casos_mape_incluidos: number
}
const demandForecastPath = '/admin/inteligencia-inventario'
export const getDemandForecastSummary = (token: string) =>
  authenticatedRequest<DemandSummary>(demandForecastPath, token)
export const getDemandForecastHistory = (token: string) =>
  authenticatedRequest<DemandHistoryRow[]>(`${demandForecastPath}/historial`, token)
export const getDemandForecastPredictions = (token: string) =>
  authenticatedRequest<DemandPrediction[]>(`${demandForecastPath}/predicciones`, token)
export const getDemandForecastCategories = (token: string) =>
  authenticatedRequest<DemandCategory[]>(`${demandForecastPath}/categorias`, token)
export const getDemandForecastMetrics = (token: string) =>
  authenticatedRequest<DemandModelMetric[]>(`${demandForecastPath}/metricas`, token)

export function getEmployeeIdentity(accessToken: string) {
  return authenticatedRequest<EmployeeIdentity>('/auth/me', accessToken)
}

export type CashSession = {
  id: string
  numeroSesion: string
  estado: 'ABIERTA' | 'CERRADA'
  caja: { id: string; codigo: string; nombre: string; activo: boolean }
  usuarioApertura: { userId: string; displayName: string | null }
  usuarioCierre: { userId: string; displayName: string | null } | null
  fechaApertura: string
  fechaCierre: string | null
  fondoInicial: string
  ingresos: string
  egresos: string
  saldoEsperado: string
  saldoEsperadoCierre: string
  efectivoContadoCierre: string
  diferenciaCierre: string
}
export type CashStatus = {
  caja: { id: string; codigo: string; nombre: string; activa: boolean }
  estado: 'ABIERTA' | 'CERRADA'
  sesionActiva: CashSession | null
}

export type CashDenomination = { tipo: 'BILLETE' | 'MONEDA'; denominacion: string; etiqueta: string }
export type CashOpeningInput =
  | { modo: 'DIRECTO'; fondoInicial: string; claveIdempotencia: string; observacionesApertura?: string | null }
  | { modo: 'DENOMINACIONES'; conteo: { tipoDenominacion: 'BILLETE' | 'MONEDA'; denominacion: string; cantidad: number }[]; claveIdempotencia: string; observacionesApertura?: string | null }
export type CashExpenseInput = { claveIdempotencia: string; concepto: 'RETIRO_EFECTIVO' | 'DEPOSITO_BANCARIO' | 'EGRESO_OPERATIVO'; monto: string; motivo: string; referencia?: string; observaciones?: string }
export type CashArqueo = {
  id: string; sesionCajaId: string; sesion: { id: string; numeroSesion: string }; numeroArqueo: string
  usuarioRegistro: { userId: string; displayName: string | null }; fondoInicial: string; totalIngresos: string; totalEgresos: string
  saldoEsperado: string; efectivoContado: string; diferencia: string; resultado: 'CUADRADO' | 'FALTANTE' | 'SOBRANTE'
  observaciones: string | null; versionMovimientos: string; cantidadMovimientos: number
  conteo: { tipoDenominacion: 'BILLETE' | 'MONEDA'; denominacion: string; cantidad: number; subtotal: string }[]; fechaRegistro: string
}
export type CashArqueoPreview = { sesionCajaId: string; numeroSesion: string; fondoInicial: string; totalIngresos: string; totalEgresos: string; saldoEsperado: string; cantidadMovimientos: number; versionMovimientos: string }
export type CashArqueoInput =
  | { modo: 'DIRECTO'; efectivoContado: string; sesionCajaId: string; claveIdempotencia: string; versionMovimientos: string; observaciones?: string | null }
  | { modo: 'DENOMINACIONES'; conteo: { tipoDenominacion: 'BILLETE' | 'MONEDA'; denominacion: string; cantidad: number }[]; sesionCajaId: string; claveIdempotencia: string; versionMovimientos: string; observaciones?: string | null }

export type CashCloseInput =
  | { modo: 'DIRECTO'; efectivoContado: string; sesionCajaId: string; claveIdempotencia: string; versionMovimientos: string; observaciones?: string | null; confirmarDiferencia: boolean }
  | { modo: 'DENOMINACIONES'; conteo: { tipoDenominacion: 'BILLETE' | 'MONEDA'; denominacion: string; cantidad: number }[]; sesionCajaId: string; claveIdempotencia: string; versionMovimientos: string; observaciones?: string | null; confirmarDiferencia: boolean }

export type CashClosure = {
  id: string; numeroSesion: string; estado: 'CERRADA';
  usuarioApertura: { userId: string; displayName: string | null };
  usuarioCierre: { userId: string; displayName: string | null } | null;
  usuarioAutorizacionCierre: { userId: string; displayName: string | null } | null;
  fechaApertura: string; fechaCierre: string | null; fondoInicial: string; ingresos: string; egresos: string;
  saldoEsperado: string; efectivoContado: string; diferencia: string; observaciones: string | null;
  conteo: { tipoDenominacion: 'BILLETE' | 'MONEDA'; denominacion: string; cantidad: number; subtotal: string }[]
}

export function getCashClosePreview(accessToken: string) {
  return authenticatedRequest<CashArqueoPreview>('/caja/cierre/resumen', accessToken)
}

export function closeCashSession(accessToken: string, input: CashCloseInput) {
  return authenticatedRequest<{ data: CashClosure; duplicate: boolean }>('/caja/cierre', accessToken, { method: 'POST', body: JSON.stringify(input) }, true)
}

export async function downloadCashClosePdf(accessToken: string, sesionCajaId: string, format: 'carta' | '80mm') {
  let response: Response
  try {
    response = await fetch(`${apiBaseUrl}/caja/sesiones/${encodeURIComponent(sesionCajaId)}/comprobante/pdf?formato=${format}`, { headers: { Authorization: `Bearer ${accessToken}` } })
  } catch {
    throw new ApiError('No fue posible conectar con el taller. Intenta de nuevo más tarde.', 0)
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: { message?: string } } | null
    throw new ApiError(payload?.error?.message ?? 'No se pudo descargar el comprobante.', response.status)
  }
  const blob = await response.blob()
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = `cierre-${sesionCajaId}-${format}.pdf`
  anchor.click()
  URL.revokeObjectURL(objectUrl)
}

export function getCashArqueoPreview(accessToken: string, sesionCajaId: string) {
  return authenticatedRequest<CashArqueoPreview>(`/caja/arqueos/previa?sesionCajaId=${encodeURIComponent(sesionCajaId)}`, accessToken)
}

export function registerCashArqueo(accessToken: string, input: CashArqueoInput) {
  return authenticatedRequest<{ data: CashArqueo; duplicate: boolean }>('/caja/arqueos', accessToken, { method: 'POST', body: JSON.stringify(input) })
}

export function getCashArqueos(accessToken: string, page = 1, pageSize = 10) {
  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  return authenticatedRequest<{ data: CashArqueo[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } }>(`/caja/arqueos?${query}`, accessToken, undefined, true)
}

export function registerCashExpense(accessToken: string, input: CashExpenseInput) {
  return authenticatedRequest<{ data: { id: string; monto: string; concepto: CashExpenseInput['concepto']; sesionCajaId: string }; duplicate: boolean }>('/caja/egresos', accessToken, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function getCashDenominations(accessToken: string) {
  return authenticatedRequest<CashDenomination[]>('/caja/denominaciones', accessToken)
}

export function openCashSession(accessToken: string, input: CashOpeningInput) {
  return authenticatedRequest<{ data: CashSession; duplicate: boolean }>('/caja/apertura', accessToken, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function getCashStatus(accessToken: string) {
  return authenticatedRequest<CashStatus>('/caja/estado', accessToken)
}

export function getCashSession(accessToken: string) {
  return authenticatedRequest<CashSession | null>('/caja/sesion-activa', accessToken)
}

export function getCashSessions(accessToken: string, page = 1, pageSize = 25) {
  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  return authenticatedRequest<{ data: CashSession[]; pagination: { page: number; pageSize: number; total: number; totalPages: number } }>(`/caja/sesiones?${query}`, accessToken, undefined, true)
}

export type CashHistoryFilters = {
  desde?: string; hasta?: string; numeroSesion?: string; usuarioId?: string; estado?: 'ABIERTA' | 'CERRADA'
  tipoMovimiento?: 'INGRESO' | 'EGRESO'; concepto?: CashExpenseInput['concepto'] | 'COBRO_VENTA' | 'COBRO_ABONO'
  resultado?: 'FALTANTE' | 'SOBRANTE'; referencia?: string; orden?: 'reciente' | 'antiguo'
}
export type CashPage<T> = { data: T[]; pagination: { page: number; pageSize: number; total: number; totalPages: number }; truncado?: boolean }
export type CashMovement = {
  id: string; sesionCajaId: string; sesion: { id: string; numeroSesion: string; estado: 'ABIERTA' | 'CERRADA' }
  tipoMovimiento: 'INGRESO' | 'EGRESO'; concepto: string; monto: string; moneda: string; fechaRegistro: string
  referencia: string | null; observaciones: string | null; saldoAnterior: string | null; saldoPosterior: string | null
  venta: { id: string; numeroVenta: string } | null; operacionCobro: { id: string; numeroCobro: string } | null
  usuarioRegistro: { userId: string; displayName: string | null }
}
export type CashSessionDetail = CashSession & {
  observacionesApertura: string | null; observacionesCierre: string | null; usuarioAutorizacionCierre: { userId: string; displayName: string | null } | null
  conteosEfectivo: { tipoConteo: string; tipoDenominacion: 'BILLETE' | 'MONEDA'; denominacion: string; cantidad: number; subtotal: string; fechaRegistro: string }[]
  movimientos: CashMovement[]; arqueos: CashArqueo[]
}
export type CashDifference = { tipo: 'CIERRE' | 'ARQUEO'; fecha: string; sesion: string; sesionCajaId: string; responsable: string | null; usuarioRegistro: string | null; autorizadoPor: string | null; saldoEsperado: string; efectivoContado: string; diferencia: string; resultado: 'FALTANTE' | 'SOBRANTE'; observaciones: string | null }
export type CashIntegrity = { fechaInicioControlEfectivo: string; limiteSesionesRevisadas: number; inconsistencias: { tipo: string; id?: string; referencia?: string; fecha?: string; monto?: string; cantidad?: number; detalle?: string; guardado?: string | null; reconstruido?: string }[] }

function cashHistoryQuery(page: number, pageSize: number, filters: CashHistoryFilters) {
  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value)
  return query.toString()
}
export function getCashSessionHistory(accessToken: string, page: number, pageSize: number, filters: CashHistoryFilters = {}) {
  return authenticatedRequest<CashPage<CashSession>>(`/caja/sesiones?${cashHistoryQuery(page, pageSize, filters)}`, accessToken, undefined, true)
}
export function getCashSessionDetail(accessToken: string, sessionId: string) {
  return authenticatedRequest<CashSessionDetail>(`/caja/sesiones/${encodeURIComponent(sessionId)}`, accessToken)
}
export function getCashMovementHistory(accessToken: string, page: number, pageSize: number, filters: CashHistoryFilters = {}) {
  return authenticatedRequest<CashPage<CashMovement>>(`/caja/movimientos?${cashHistoryQuery(page, pageSize, filters)}`, accessToken, undefined, true)
}
export function getCashArqueoHistory(accessToken: string, page: number, pageSize: number, filters: CashHistoryFilters = {}) {
  return authenticatedRequest<CashPage<CashArqueo>>(`/caja/arqueos?${cashHistoryQuery(page, pageSize, filters)}`, accessToken, undefined, true)
}
export function getCashDifferenceHistory(accessToken: string, page: number, pageSize: number, filters: CashHistoryFilters = {}) {
  return authenticatedRequest<CashPage<CashDifference>>(`/caja/diferencias?${cashHistoryQuery(page, pageSize, filters)}`, accessToken, undefined, true)
}
export function getCashIntegrity(accessToken: string) {
  return authenticatedRequest<CashIntegrity>('/caja/integridad', accessToken)
}

async function downloadCashFile(path: string, accessToken: string, filename: string) {
  let response: Response
  try { response = await fetch(`${apiBaseUrl}${path}`, { headers: { Authorization: `Bearer ${accessToken}` } }) }
  catch { throw new ApiError('No fue posible conectar con el taller. Intenta de nuevo más tarde.', 0) }
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: { message?: string } } | null
    throw new ApiError(payload?.error?.message ?? 'No se pudo generar la exportación.', response.status)
  }
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = filename; anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadCashHistoryExport(accessToken: string, type: 'sesiones' | 'movimientos' | 'arqueos' | 'diferencias', format: 'xlsx' | 'pdf', filters: CashHistoryFilters = {}) {
  const query = new URLSearchParams({ tipo: type, formato: format })
  for (const [key, value] of Object.entries(filters)) if (value) query.set(key, value)
  return downloadCashFile(`/caja/exportar?${query}`, accessToken, `caja-${type}.${format}`)
}

export type CashReport = {
  periodo: { desde: string; hasta: string; zonaHoraria: string; alcance: string; sesionCajaId: string | null }
  ventas: { totalVendido: string; cantidad: number }
  cobros: { totalCobrado: string; efectivo: string; tarjetaDebito: string; tarjetaCredito: string; transferencia: string }
  cuentasPorCobrar: { saldoPendiente: string; saldoVencido: string; cantidadVentasCreditoRevisadas: number; truncado: boolean }
  caja: { ingresos: string; egresos: string; flujoNeto: string; saldoEsperadoActivo: string; fondoInicialActivo: string; responsableSesionActiva: string | null; retiros: string; depositos: string; egresosOperativosSimples: string; conceptos: Record<string, { cantidad: number; monto: string }> }
  sesiones: { abiertas: number; cerradas: number; cuadradas: number; faltantes: number; sobrantes: number; totalFaltantes: string; totalSobrantes: string; diferenciaNeta: string; truncado: boolean }
  margenEstimadoRepuestos: { monto: string; lineasConCostoHistorico: number; limite: string } | null
  gananciaNeta: null; advertencia: string
  flujoDiario: { fecha: string; ingresos: string; egresos: string; flujoNeto: string }[]
  responsables: { usuarioId: string; usuario: string | null; sesionesAbiertas: number; sesionesCerradas: number; ingresosEfectivoRegistrados: string; egresosAutorizados: string; movimientosRegistrados: number; arqueosRealizados: number; diferenciaAtribuida: null }[]
}
export type CashComparison = {
  periodoActual: { desde: string; hasta: string }
  periodoAnterior: { desde: string; hasta: string }
  ingresos: { actual: string; anterior: string; diferencia: string; variacionPorcentual: number | null }
  egresos: { actual: string; anterior: string; diferencia: string; variacionPorcentual: number | null }
  flujoNeto: { actual: string; anterior: string; diferencia: string; variacionPorcentual: number | null }
  totalCobrado: { actual: string; anterior: string }
}
export function getCashReport(accessToken: string, filters: { desde?: string; hasta?: string; sesionCajaId?: string } = {}) {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value) as [string, string][])
  return authenticatedRequest<CashReport>(`/reportes/caja/resumen${query.size ? `?${query}` : ''}`, accessToken)
}
export function getCashComparison(accessToken: string, filters: { desde: string; hasta: string }) {
  const query = new URLSearchParams(filters)
  return authenticatedRequest<CashComparison>(`/reportes/caja/comparacion?${query}`, accessToken)
}
export function downloadCashReport(accessToken: string, format: 'xlsx' | 'pdf', filters: { desde?: string; hasta?: string; sesionCajaId?: string } = {}) {
  const query = new URLSearchParams({ formato: format, ...filters })
  return downloadCashFile(`/reportes/caja/exportar?${query}`, accessToken, `reporte-caja.${format}`)
}

export function getAdminAppointments(accessToken: string) {
  return authenticatedRequest<AdminAppointment[]>('/admin/citas', accessToken)
}

export function getAdminWorkOrders(accessToken: string, filters: AdminWorkOrderFilters = {}) {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  const search = query.size > 0 ? `?${query.toString()}` : ''
  return authenticatedRequest<AdminWorkOrderPage>(
    `/admin/ordenes${search}`,
    accessToken,
    undefined,
    true,
  )
}

export function getAdminWorkOrder(accessToken: string, id: string) {
  return authenticatedRequest<AdminWorkOrderDetails>(
    `/admin/ordenes/${encodeURIComponent(id)}`,
    accessToken,
  )
}

export function getWorkOrderStatusHistory(accessToken: string, id: string) {
  return authenticatedRequest<WorkOrderStatusHistoryEntry[]>(
    `/admin/ordenes/${encodeURIComponent(id)}/historial`,
    accessToken,
  )
}

export function getWorkOrderDiagnosis(accessToken: string, id: string) {
  return authenticatedRequest<WorkOrderDiagnosis | null>(
    `/admin/ordenes/${encodeURIComponent(id)}/diagnostico`,
    accessToken,
  )
}

export function saveWorkOrderDiagnosis(
  accessToken: string,
  id: string,
  input: Omit<
    WorkOrderDiagnosis,
    | 'id'
    | 'ordenTrabajoId'
    | 'usuarioRegistroId'
    | 'usuarioActualizacionId'
    | 'fechaDiagnostico'
    | 'fechaCreacion'
    | 'fechaActualizacion'
    | 'usuarioRegistro'
    | 'usuarioActualizacion'
  >,
) {
  return authenticatedRequest<WorkOrderDiagnosis>(
    `/admin/ordenes/${encodeURIComponent(id)}/diagnostico`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify(input),
    },
  )
}

export function getWorkOrderTasks(accessToken: string, id: string) {
  return authenticatedRequest<{ trabajos: WorkTask[]; totalManoObra: string; moneda: 'HNL' }>(
    `/admin/ordenes/${encodeURIComponent(id)}/trabajos`,
    accessToken,
  )
}

export function createWorkOrderTask(
  accessToken: string,
  id: string,
  input: WorkTaskInput & { idempotencyKey: string },
) {
  return authenticatedRequest<{ trabajo: WorkTask; duplicate: boolean }>(
    `/admin/ordenes/${encodeURIComponent(id)}/trabajos`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  )
}

export function updateWorkOrderTask(
  accessToken: string,
  id: string,
  taskId: string,
  input: WorkTaskInput & { fechaActualizacionEsperada: string },
) {
  return authenticatedRequest<WorkTask>(
    `/admin/ordenes/${encodeURIComponent(id)}/trabajos/${encodeURIComponent(taskId)}`,
    accessToken,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  )
}

export function removeWorkOrderTask(
  accessToken: string,
  id: string,
  taskId: string,
  fechaActualizacionEsperada: string,
) {
  return authenticatedRequest<WorkTask>(
    `/admin/ordenes/${encodeURIComponent(id)}/trabajos/${encodeURIComponent(taskId)}`,
    accessToken,
    {
      method: 'DELETE',
      body: JSON.stringify({ fechaActualizacionEsperada }),
    },
  )
}

export function getWorkOrderParts(accessToken: string, id: string) {
  return authenticatedRequest<WorkOrderPartsSummary>(
    `/admin/ordenes/${encodeURIComponent(id)}/repuestos`,
    accessToken,
  )
}

export function addWorkOrderPart(
  accessToken: string,
  id: string,
  input: WorkOrderPartInput & { idempotencyKey: string },
) {
  return authenticatedRequest<{ repuesto: WorkOrderPartLine; duplicate: boolean }>(
    `/admin/ordenes/${encodeURIComponent(id)}/repuestos`,
    accessToken,
    { method: 'POST', body: JSON.stringify(input) },
  )
}

export function updateWorkOrderPart(
  accessToken: string,
  id: string,
  lineId: string,
  input: Omit<WorkOrderPartInput, 'repuestoId'> & { fechaActualizacionEsperada: string },
) {
  return authenticatedRequest<WorkOrderPartLine>(
    `/admin/ordenes/${encodeURIComponent(id)}/repuestos/${encodeURIComponent(lineId)}`,
    accessToken,
    { method: 'PATCH', body: JSON.stringify(input) },
  )
}

export function retireWorkOrderPart(
  accessToken: string,
  id: string,
  lineId: string,
  fechaActualizacionEsperada: string,
) {
  return authenticatedRequest<WorkOrderPartLine>(
    `/admin/ordenes/${encodeURIComponent(id)}/repuestos/${encodeURIComponent(lineId)}/retirar`,
    accessToken,
    { method: 'PATCH', body: JSON.stringify({ fechaActualizacionEsperada }) },
  )
}

export function confirmWorkOrderPart(accessToken: string, id: string, lineId: string, idempotencyKey: string) {
  return authenticatedRequest<{ duplicate: boolean; movimientos: WorkOrderInventoryMovement[] }>(
    `/admin/ordenes/${encodeURIComponent(id)}/repuestos/${encodeURIComponent(lineId)}/confirmar`,
    accessToken,
    { method: 'POST', body: JSON.stringify({ idempotencyKey }) },
  )
}

export function confirmPendingWorkOrderParts(accessToken: string, id: string, idempotencyKey: string) {
  return authenticatedRequest<{ duplicate: boolean; movimientos: WorkOrderInventoryMovement[] }>(
    `/admin/ordenes/${encodeURIComponent(id)}/repuestos/confirmar-pendientes`,
    accessToken,
    { method: 'POST', body: JSON.stringify({ idempotencyKey }) },
  )
}

export function returnWorkOrderPart(
  accessToken: string,
  id: string,
  lineId: string,
  input: { cantidad: string; motivo: string; observaciones: string | null; idempotencyKey: string },
) {
  return authenticatedRequest<{ duplicate: boolean; movimientos: WorkOrderInventoryMovement[] }>(
    `/admin/ordenes/${encodeURIComponent(id)}/repuestos/${encodeURIComponent(lineId)}/devolver`,
    accessToken,
    { method: 'POST', body: JSON.stringify(input) },
  )
}

export function getWorkOrderInventoryMovements(accessToken: string, id: string) {
  return authenticatedRequest<WorkOrderInventoryMovement[]>(
    `/admin/ordenes/${encodeURIComponent(id)}/movimientos-inventario`,
    accessToken,
  )
}

export function getWorkOrderRecordAudit(accessToken: string, id: string) {
  return authenticatedRequest<WorkOrderRecordAudit[]>(
    `/admin/ordenes/${encodeURIComponent(id)}/auditoria`,
    accessToken,
  )
}

export function updateWorkOrderStatus(
  accessToken: string,
  id: string,
  input: ChangeWorkOrderStatusInput,
) {
  return authenticatedRequest<AdminWorkOrderDetails>(
    `/admin/ordenes/${encodeURIComponent(id)}/estado`,
    accessToken,
    { method: 'PATCH', body: JSON.stringify(input) },
  )
}

export function searchWorkOrderCustomers(accessToken: string, query: string) {
  return authenticatedRequest<WorkOrderCustomer[]>(
    `/admin/ordenes/clientes?q=${encodeURIComponent(query)}`,
    accessToken,
  )
}

export function getWorkOrderAppointments(
  accessToken: string,
  clienteId: string,
  vehiculoId: string,
) {
  const query = new URLSearchParams({ clienteId, vehiculoId })
  return authenticatedRequest<WorkOrderAppointment[]>(`/admin/ordenes/citas?${query}`, accessToken)
}

export function createWorkOrder(accessToken: string, input: CreateWorkOrderInput) {
  return authenticatedRequest<AdminWorkOrder>('/admin/ordenes', accessToken, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function setAppointmentStatus(
  accessToken: string,
  id: string,
  status: 'CONFIRMADA' | 'CANCELADA',
) {
  return authenticatedRequest<
    Pick<AdminAppointment, 'id' | 'status' | 'requestedAt' | 'createdAt'>
  >(`/admin/citas/${id}/estado`, accessToken, { method: 'PATCH', body: JSON.stringify({ status }) })
}

export type Availability = { fecha:string; duracion:number; zonaHoraria:string; citasEnLineaActivas:boolean; mensaje:string|null; horarios:{inicio:string;disponible:boolean;motivo:string|null}[] }
export function getAvailability(fecha:string,serviceId:string,token?:string) {
 const query=new URLSearchParams({fecha,serviceId})
 return token ? authenticatedRequest<Availability>('/configuracion/disponibilidad?'+query,token) : request<Availability>('/citas/disponibilidad?'+query)
}
export function adminSettingsRequest<T>(path:string,token:string,method='GET',body?:unknown) {return authenticatedRequest<T>(path,token,{method,...(body===undefined?{}:{body:JSON.stringify(body)})})}
