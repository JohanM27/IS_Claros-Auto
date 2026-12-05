import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { requireRoles } from '../auth/auth.middleware.js'
import type { EmployeeIdentity } from '../auth/auth.types.js'
import { HttpError } from '../../utils/httpError.js'
import { canReadInventoryCosts } from './inventario.permissions.js'
import {
  actualizarCategoria,
  cambiarEstadoCategoria,
  consultarCategoria,
  crearCategoria,
  listarCategorias,
  type CategoriaPatchInput,
  type FiltrosCategorias,
} from './categorias.repository.js'
import { consultarResumenInventario, type ResumenInventario } from './inventario.repository.js'
import {
  actualizarRepuesto,
  cambiarEstadoRepuesto,
  consultarRepuesto,
  crearRepuesto,
  listarRepuestos,
  listarAlertasInventario,
  consultarDisponibilidadRepuesto,
  type FiltrosRepuestos,
  type NuevoRepuestoInput,
  type RepuestoPatchInput,
} from './repuestos.repository.js'
import {
  consultarMovimiento,
  exportarMovimientos,
  listarMovimientos,
  registrarMovimiento,
  type MovementFiltersInput,
} from './movimientos.repository.js'
import {
  buscarProductoKardex,
  consultarEvolucion,
  consultarKardex,
  exportarKardex,
  verificarIntegridad,
} from './kardex.repository.js'
import { crearXlsx } from './xlsx.js'
import {
  actualizarRepuestoSchema,
  actualizarCategoriaSchema,
  estadoCategoriaSchema,
  estadoRepuestoSchema,
  filtrosCategoriasSchema,
  filtrosRepuestosSchema,
  consultaDisponibilidadSchema,
  nuevaCategoriaSchema,
  nuevoRepuestoSchema,
} from './inventario.validation.js'
import {
  entradaInventarioSchema,
  filtrosMovimientosSchema,
  salidaInventarioSchema,
  kardexQuerySchema,
  kardexLookupSchema,
  type EntradaInventarioInput,
  type SalidaInventarioInput,
} from './movimientos.validation.js'

type ConsultarResumen = (incluirCostos: boolean) => Promise<ResumenInventario>
type ListarCategorias = (
  filters: FiltrosCategorias,
  soloActivas?: boolean,
) => ReturnType<typeof listarCategorias>
type ConsultarCategoria = typeof consultarCategoria
type CrearCategoria = typeof crearCategoria
type ActualizarCategoria = (
  id: string,
  input: CategoriaPatchInput,
) => ReturnType<typeof actualizarCategoria>
type CambiarEstadoCategoria = typeof cambiarEstadoCategoria
type ListarRepuestos = (
  filters: FiltrosRepuestos,
  incluirCostos: boolean,
  soloActivos?: boolean,
) => Promise<{
  data: unknown[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}>
type ConsultarRepuesto = (
  id: string,
  incluirCostos: boolean,
  soloActivos?: boolean,
) => Promise<unknown | null>
type CrearRepuesto = (input: NuevoRepuestoInput) => Promise<unknown>
type ActualizarRepuesto = (
  id: string,
  input: RepuestoPatchInput,
  incluirCostos: boolean,
) => Promise<unknown>
type CambiarEstadoRepuesto = (id: string, activo: boolean) => Promise<unknown>
type ListarMovimientos = (filters: MovementFiltersInput) => Promise<{
  data: unknown[]
  pagination: { page: number; pageSize: number; total: number; totalPages: number }
}>
type ConsultarMovimiento = (id: string) => Promise<unknown | null>
type CrearMovimiento = (
  tipo: 'ENTRADA' | 'SALIDA',
  input: EntradaInventarioInput | SalidaInventarioInput,
  usuarioId: string,
) => Promise<unknown>
type ListarAlertas = (limite?: number) => Promise<unknown[]>
type ConsultarDisponibilidad = (id: string, cantidad: string) => Promise<unknown | null>
type ConsultarKardex = typeof consultarKardex
type ConsultarEvolucion = typeof consultarEvolucion
type VerificarIntegridad = typeof verificarIntegridad
type BuscarProductoKardex = typeof buscarProductoKardex
type ExportarMovimientos = typeof exportarMovimientos
type ExportarKardex = typeof exportarKardex

function redactarCostos(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value
  const record = { ...value } as Record<string, unknown>
  delete record.costoUnitario
  delete record.costoTotal
  delete record.costoEstimado
  return record
}

function redactarKardexCostos<T extends { movimientos: unknown[] }>(result: T): Omit<T, 'movimientos'> & { movimientos: unknown[] } {
  return { ...result, movimientos: result.movimientos.map(redactarCostos) }
}

export function crearRutasInventario(
  authenticate: RequestHandler,
  dependencies: {
    getSummary?: ConsultarResumen
    listAlerts?: ListarAlertas
    checkAvailability?: ConsultarDisponibilidad
    listCategories?: ListarCategorias
    getCategory?: ConsultarCategoria
    createCategory?: CrearCategoria
    updateCategory?: ActualizarCategoria
    setCategoryActive?: CambiarEstadoCategoria
    listParts?: ListarRepuestos
    getPart?: ConsultarRepuesto
    createPart?: CrearRepuesto
    updatePart?: ActualizarRepuesto
    setPartActive?: CambiarEstadoRepuesto
    listMovements?: ListarMovimientos
    getMovement?: ConsultarMovimiento
    getKardex?: ConsultarKardex
    getEvolution?: ConsultarEvolucion
    checkIntegrity?: VerificarIntegridad
    searchKardexParts?: BuscarProductoKardex
    exportMovements?: ExportarMovimientos
    exportKardex?: ExportarKardex
    createMovement?: CrearMovimiento
  } = {},
) {
  const router = Router()
  const getSummary = dependencies.getSummary ?? consultarResumenInventario
  const listAlerts = dependencies.listAlerts ?? listarAlertasInventario
  const checkAvailability = dependencies.checkAvailability ?? consultarDisponibilidadRepuesto
  const listCategories = dependencies.listCategories ?? listarCategorias
  const getCategory = dependencies.getCategory ?? consultarCategoria
  const createCategory = dependencies.createCategory ?? crearCategoria
  const updateCategory = dependencies.updateCategory ?? actualizarCategoria
  const setCategoryActive = dependencies.setCategoryActive ?? cambiarEstadoCategoria
  const listParts = dependencies.listParts ?? listarRepuestos
  const getPart = dependencies.getPart ?? consultarRepuesto
  const createPart = dependencies.createPart ?? crearRepuesto
  const updatePart = dependencies.updatePart ?? actualizarRepuesto
  const setPartActive = dependencies.setPartActive ?? cambiarEstadoRepuesto
  const listMovements = dependencies.listMovements ?? listarMovimientos
  const getMovement = dependencies.getMovement ?? consultarMovimiento
  const getKardex = dependencies.getKardex ?? consultarKardex
  const getEvolution = dependencies.getEvolution ?? consultarEvolucion
  const checkIntegrity = dependencies.checkIntegrity ?? verificarIntegridad
  const searchKardexParts = dependencies.searchKardexParts ?? buscarProductoKardex
  const exportMovements = dependencies.exportMovements ?? exportarMovimientos
  const downloadKardex = dependencies.exportKardex ?? exportarKardex
  const createMovement = dependencies.createMovement ?? registrarMovimiento
  const readRoles: EmployeeIdentity['role'][] = ['ADMINISTRADOR', 'RECEPCIONISTA']
  const readAccess = [authenticate, requireRoles(...readRoles)]
  const adminAccess = [authenticate, requireRoles('ADMINISTRADOR')]

  router.get('/repuestos', ...readAccess, async (request, response, next) => {
    try {
      const parsed = filtrosRepuestosSchema.safeParse(request.query)
      if (!parsed.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Los filtros de repuestos no son válidos.', {
          fieldErrors: parsed.error.flatten().fieldErrors,
        })
      }
      const employee = request.employeeIdentity
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const result = await listParts(
        parsed.data,
        canReadInventoryCosts(employee.role),
        employee.role === 'RECEPCIONISTA',
      )
      response
        .set('Cache-Control', 'no-store')
        .json({ data: result.data, pagination: result.pagination })
    } catch (error) {
      next(error)
    }
  })

  router.get('/repuestos/:id', ...readAccess, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de repuesto no es válido.')
      const employee = request.employeeIdentity
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const item = await getPart(
        id.data,
        canReadInventoryCosts(employee.role),
        employee.role === 'RECEPCIONISTA',
      )
      if (!item) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'No se encontró el repuesto.')
      response.set('Cache-Control', 'no-store').json({ data: item })
    } catch (error) {
      next(error)
    }
  })

  router.get('/repuestos/:id/disponibilidad', ...readAccess, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      const query = consultaDisponibilidadSchema.safeParse(request.query)
      if (!id.success || !query.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Indica un repuesto y una cantidad válidos.', {
          fieldErrors: query.success ? {} : query.error.flatten().fieldErrors,
        })
      }
      const result = await checkAvailability(id.data, query.data.cantidad)
      if (!result) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'No se encontró el repuesto.')
      response.set('Cache-Control', 'no-store').json({ data: result })
    } catch (error) {
      next(error)
    }
  })

  router.post('/repuestos', ...adminAccess, async (request, response, next) => {
    try {
      const parsed = nuevoRepuestoSchema.safeParse(request.body)
      if (!parsed.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Revisa los datos del repuesto.', {
          fieldErrors: parsed.error.flatten().fieldErrors,
        })
      }
      const item = await createPart(parsed.data)
      response.status(201).set('Cache-Control', 'no-store').json({ data: item })
    } catch (error) {
      next(error)
    }
  })

  router.patch('/repuestos/:id', ...adminAccess, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de repuesto no es válido.')
      const parsed = actualizarRepuestoSchema.safeParse(request.body)
      if (!parsed.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Revisa los datos del repuesto.', {
          fieldErrors: parsed.error.flatten().fieldErrors,
        })
      }
      const item = await updatePart(id.data, parsed.data, true)
      response.set('Cache-Control', 'no-store').json({ data: item })
    } catch (error) {
      next(error)
    }
  })

  router.patch('/repuestos/:id/estado', ...adminAccess, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de repuesto no es válido.')
      const parsed = estadoRepuestoSchema.safeParse(request.body)
      if (!parsed.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Indica el estado que tendrá el repuesto.', {
          fieldErrors: parsed.error.flatten().fieldErrors,
        })
      }
      const item = await setPartActive(id.data, parsed.data.activo)
      response.set('Cache-Control', 'no-store').json({ data: item })
    } catch (error) {
      next(error)
    }
  })

  router.get('/movimientos/exportar', ...adminAccess, async (request, response, next) => {
    try {
      const parsed = filtrosMovimientosSchema.safeParse({ ...request.query, page: 1, pageSize: 100 })
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Los filtros de exportación no son válidos.')
      const result = await exportMovements(parsed.data, 5000)
      if (result.excedido) throw new HttpError(413, 'EXPORT_LIMIT_EXCEEDED', 'Reduce el rango o los filtros; el límite por archivo es de 5,000 movimientos.')
      const employee = request.employeeIdentity!
      const exportRows = result.data as Array<{
        fechaCreacion: string
        repuesto: { sku: string; nombre: string; unidadMedida: string }
        tipoMovimiento: string
        motivo: string
        cantidad: string
        stockAnterior: string
        stockPosterior: string
        usuario: { displayName: string | null; userId: string }
        referencia: string | null
        repuestoOrden: { ordenTrabajo: { numeroOrden: string } } | null
        costoUnitario: string | null
        costoTotal: string | null
        costoEstimado: boolean
      }>
      const rows: unknown[][] = [
        ['Claros Auto', 'Historial de movimientos'],
        ['Generado', new Date().toISOString()],
        ['Usuario', employee.displayName ?? employee.email ?? employee.userId],
        ['Zona horaria', 'America/Tegucigalpa'],
        ['Filtros', JSON.stringify({ ...parsed.data, page: undefined, pageSize: undefined })],
        [],
        ['Fecha', 'SKU', 'Producto', 'Tipo', 'Motivo', 'Cantidad', 'Unidad', 'Stock anterior', 'Stock posterior', 'Responsable', 'Referencia', 'Orden', 'Costo unitario HNL', 'Costo total HNL', 'Costo estimado'],
        ...exportRows.map((movement) => [movement.fechaCreacion, movement.repuesto.sku, movement.repuesto.nombre, movement.tipoMovimiento, movement.motivo, movement.cantidad, movement.repuesto.unidadMedida, movement.stockAnterior, movement.stockPosterior, movement.usuario.displayName ?? movement.usuario.userId, movement.referencia ?? '', movement.repuestoOrden?.ordenTrabajo.numeroOrden ?? '', movement.costoUnitario ?? 'No registrado', movement.costoTotal ?? 'No registrado', movement.costoEstimado ? 'Sí' : 'No']),
      ]
      response.set({ 'Cache-Control': 'no-store', 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': 'attachment; filename="claros-auto-historial-inventario.xlsx"' }).send(crearXlsx('Historial', rows))
    } catch (error) { next(error) }
  })

  router.get('/movimientos', ...readAccess, async (request, response, next) => {
    try {
      const parsed = filtrosMovimientosSchema.safeParse(request.query)
      if (!parsed.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Los filtros de movimientos no son válidos.', {
          fieldErrors: parsed.error.flatten().fieldErrors,
        })
      }
      const result = await listMovements(parsed.data)
      const employee = request.employeeIdentity
      if (!employee) throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const data = result.data.map((movement) => employee.role === 'ADMINISTRADOR' ? movement : redactarCostos(movement))
      response
        .set('Cache-Control', 'no-store')
        .json({ data, pagination: result.pagination })
    } catch (error) {
      next(error)
    }
  })

  router.get('/kardex/buscar', ...readAccess, async (request, response, next) => {
    try {
      const parsed = kardexLookupSchema.safeParse(request.query)
      if (!parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'Escribe un nombre, SKU o código válido.')
      const employee = request.employeeIdentity!
      const products = await searchKardexParts(parsed.data.q, employee.role === 'ADMINISTRADOR')
      response.set('Cache-Control', 'no-store').json({ data: products })
    } catch (error) { next(error) }
  })

  router.get('/kardex/:repuestoId/evolucion', ...readAccess, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.repuestoId)
      const parsed = kardexQuerySchema.safeParse({ ...request.query, page: undefined, pageSize: undefined, orden: undefined })
      if (!id.success || !parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El repuesto o período no es válido.')
      const employee = request.employeeIdentity!
      const product = await getPart(id.data, employee.role === 'ADMINISTRADOR', employee.role === 'RECEPCIONISTA')
      if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'No se encontró el repuesto.')
      response.set('Cache-Control', 'no-store').json({ data: await getEvolution(id.data, parsed.data) })
    } catch (error) { next(error) }
  })

  router.get('/kardex/:repuestoId/exportar', ...adminAccess, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.repuestoId)
      const parsed = kardexQuerySchema.safeParse({ ...request.query, page: 1, pageSize: 100 })
      if (!id.success || !parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El repuesto o período no es válido.')
      const result = await downloadKardex(id.data, parsed.data, 5000)
      if (result.excedido) throw new HttpError(413, 'EXPORT_LIMIT_EXCEEDED', 'Reduce el rango; el límite por archivo es de 5,000 movimientos.')
      const employee = request.employeeIdentity!
      const exportRows = result.movimientos as Array<{
        fechaCreacion: string
        tipoMovimiento: string
        motivo: string
        referencia: string | null
        stockAnterior: string
        cantidad: string
        stockPosterior: string
        usuario: { displayName: string | null; userId: string }
        costoUnitario: string | null
        costoTotal: string | null
      }>
      const rows: unknown[][] = [
        ['Claros Auto', 'Kardex por producto'], ['Generado', new Date().toISOString()],
        ['Usuario', employee.displayName ?? employee.email ?? employee.userId],
        ['Producto', result.producto.nombre], ['SKU', result.producto.sku], ['Categoría', result.producto.categoria.nombre], ['Marca', result.producto.marca ?? 'No registrada'], ['Unidad', result.producto.unidadMedida],
        ['Período', `${parsed.data.fechaDesde ?? 'inicio'} a ${parsed.data.fechaHasta ?? 'hoy'}`], ['Saldo inicial', result.resumen.saldoInicial ?? 'No verificable'], ['Entradas', result.resumen.entradas], ['Salidas', result.resumen.salidas], ['Saldo final', result.resumen.saldoFinal ?? 'No verificable'], ['Stock actual', result.producto.stockActual],
        [], ['Fecha', 'Tipo', 'Motivo', 'Referencia', 'Saldo anterior', 'Entrada', 'Salida', 'Saldo posterior', 'Responsable', 'Costo unitario HNL', 'Costo total HNL'],
        ...exportRows.map((movement) => [movement.fechaCreacion, movement.tipoMovimiento, movement.motivo, movement.referencia ?? '', movement.stockAnterior, movement.tipoMovimiento === 'ENTRADA' ? movement.cantidad : '0', movement.tipoMovimiento === 'SALIDA' ? movement.cantidad : '0', movement.stockPosterior, movement.usuario.displayName ?? movement.usuario.userId, movement.costoUnitario ?? 'No registrado', movement.costoTotal ?? 'No registrado']),
      ]
      response.set({ 'Cache-Control': 'no-store', 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="kardex-${result.producto.sku}.xlsx"` }).send(crearXlsx('Kardex', rows))
    } catch (error) { next(error) }
  })

  router.get('/kardex/:repuestoId', ...readAccess, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.repuestoId)
      const parsed = kardexQuerySchema.safeParse(request.query)
      if (!id.success || !parsed.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El repuesto o período no es válido.')
      const employee = request.employeeIdentity!
      const product = await getPart(id.data, employee.role === 'ADMINISTRADOR', employee.role === 'RECEPCIONISTA')
      if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'No se encontró el repuesto.')
      const data = await getKardex(id.data, parsed.data)
      response.set('Cache-Control', 'no-store').json({ data: employee.role === 'ADMINISTRADOR' ? data : redactarKardexCostos(data) })
    } catch (error) { next(error) }
  })

  router.get('/integridad/:repuestoId', ...adminAccess, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.repuestoId)
      if (!id.success) throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador del repuesto no es válido.')
      response.set('Cache-Control', 'no-store').json({ data: await checkIntegrity(id.data) })
    } catch (error) { next(error) }
  })

  router.get('/movimientos/:id', ...readAccess, async (request, response, next) => {
    try {
      const id = z.uuid().safeParse(request.params.id)
      if (!id.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de movimiento no es válido.')
      const movement = await getMovement(id.data)
      if (!movement)
        throw new HttpError(404, 'MOVEMENT_NOT_FOUND', 'No se encontró el movimiento solicitado.')
      const employee = request.employeeIdentity!
      response.set('Cache-Control', 'no-store').json({ data: employee.role === 'ADMINISTRADOR' ? movement : redactarCostos(movement) })
    } catch (error) {
      next(error)
    }
  })

  router.post('/movimientos/entrada', ...adminAccess, async (request, response, next) => {
    try {
      const parsed = entradaInventarioSchema.safeParse(request.body)
      if (!parsed.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Revisa los datos de la entrada.', {
          fieldErrors: parsed.error.flatten().fieldErrors,
        })
      }
      const employee = request.employeeIdentity
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const movement = await createMovement('ENTRADA', parsed.data, employee.userId)
      response.status(201).set('Cache-Control', 'no-store').json({ data: movement })
    } catch (error) {
      next(error)
    }
  })

  router.post('/movimientos/salida', ...adminAccess, async (request, response, next) => {
    try {
      const parsed = salidaInventarioSchema.safeParse(request.body)
      if (!parsed.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Revisa los datos de la salida.', {
          fieldErrors: parsed.error.flatten().fieldErrors,
        })
      }
      const employee = request.employeeIdentity
      if (!employee)
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      const movement = await createMovement('SALIDA', parsed.data, employee.userId)
      response.status(201).set('Cache-Control', 'no-store').json({ data: movement })
    } catch (error) {
      next(error)
    }
  })

  router.get('/resumen', ...readAccess, async (request, response, next) => {
    try {
      const employee = request.employeeIdentity
      if (!employee) {
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      }

      const summary = await getSummary(canReadInventoryCosts(employee.role))
      response.set('Cache-Control', 'no-store').json({ data: summary })
    } catch (error) {
      next(error)
    }
  })

  router.get('/alertas', ...readAccess, async (request, response, next) => {
    try {
      const parsedLimit = z.coerce
        .number()
        .int()
        .min(1)
        .max(50)
        .default(12)
        .safeParse(request.query.limite)
      if (!parsedLimit.success)
        throw new HttpError(400, 'VALIDATION_ERROR', 'El límite de alertas no es válido.')
      const alerts = await listAlerts(parsedLimit.data)
      response.set('Cache-Control', 'no-store').json({ data: alerts })
    } catch (error) {
      next(error)
    }
  })

  router.get('/categorias', ...readAccess, async (request, response, next) => {
    try {
      const parsed = filtrosCategoriasSchema.safeParse(request.query)
      if (!parsed.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Los filtros de categorías no son válidos.', {
          fieldErrors: parsed.error.flatten().fieldErrors,
        })
      }
      const employee = request.employeeIdentity
      if (!employee) {
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      }
      const result = await listCategories(parsed.data, employee.role === 'RECEPCIONISTA')
      response
        .set('Cache-Control', 'no-store')
        .json({ data: result.data, pagination: result.pagination })
    } catch (error) {
      next(error)
    }
  })

  router.get('/categorias/:id', ...readAccess, async (request, response, next) => {
    try {
      const parsedId = z.uuid().safeParse(request.params.id)
      if (!parsedId.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de categoría no es válido.')
      }
      const employee = request.employeeIdentity
      if (!employee) {
        throw new HttpError(401, 'AUTHENTICATION_REQUIRED', 'Inicia sesión para continuar.')
      }
      const category = await getCategory(parsedId.data)
      if (!category || (employee.role === 'RECEPCIONISTA' && !category.activo)) {
        throw new HttpError(404, 'CATEGORY_NOT_FOUND', 'No se encontró la categoría.')
      }
      response.set('Cache-Control', 'no-store').json({ data: category })
    } catch (error) {
      next(error)
    }
  })

  router.post('/categorias', ...adminAccess, async (request, response, next) => {
    try {
      const parsed = nuevaCategoriaSchema.safeParse(request.body)
      if (!parsed.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Revisa los datos de la categoría.', {
          fieldErrors: parsed.error.flatten().fieldErrors,
        })
      }
      const category = await createCategory(parsed.data)
      response.status(201).set('Cache-Control', 'no-store').json({ data: category })
    } catch (error) {
      next(error)
    }
  })

  router.patch('/categorias/:id', ...adminAccess, async (request, response, next) => {
    try {
      const parsedId = z.uuid().safeParse(request.params.id)
      if (!parsedId.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de categoría no es válido.')
      }
      const parsed = actualizarCategoriaSchema.safeParse(request.body)
      if (!parsed.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Revisa los datos de la categoría.', {
          fieldErrors: parsed.error.flatten().fieldErrors,
        })
      }
      const category = await updateCategory(parsedId.data, parsed.data)
      response.set('Cache-Control', 'no-store').json({ data: category })
    } catch (error) {
      next(error)
    }
  })

  router.patch('/categorias/:id/estado', ...adminAccess, async (request, response, next) => {
    try {
      const parsedId = z.uuid().safeParse(request.params.id)
      if (!parsedId.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'El identificador de categoría no es válido.')
      }
      const parsed = estadoCategoriaSchema.safeParse(request.body)
      if (!parsed.success) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Indica el estado que tendrá la categoría.', {
          fieldErrors: parsed.error.flatten().fieldErrors,
        })
      }
      const category = await setCategoryActive(parsedId.data, parsed.data.activo)
      response.set('Cache-Control', 'no-store').json({ data: category })
    } catch (error) {
      next(error)
    }
  })

  return router
}
