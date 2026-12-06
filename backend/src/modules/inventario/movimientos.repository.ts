import { createHash } from 'node:crypto'
import { Prisma, type MotivoMovimientoInventario } from '../../generated/prisma/client.js'
import { prisma } from '../../config/database.js'
import { HttpError } from '../../utils/httpError.js'
import type {
  EntradaInventarioInput,
  FiltrosMovimientos,
  SalidaInventarioInput,
} from './movimientos.validation.js'
import { permiteFracciones } from './existencias.js'

type OrderMovementInput = {
  repuestoId: string
  cantidad: string
  motivo: 'CONSUMO_ORDEN_TRABAJO' | 'DEVOLUCION_ORDEN_TRABAJO' | 'VENTA_DIRECTA'
  referencia: string
  observaciones: string | null
  costoUnitario?: string | null
  movimientoOrigenId?: string | null
  claveIdempotencia: string
}
type MovementInput = EntradaInventarioInput | SalidaInventarioInput | OrderMovementInput
type MovementType = 'ENTRADA' | 'SALIDA'
const MAX_STOCK = new Prisma.Decimal('999999999.999')
const MAX_MOVEMENT_COST = new Prisma.Decimal('999999999999.99')
const movementSelect = {
  id: true,
  repuestoId: true,
  tipoMovimiento: true,
  motivo: true,
  cantidad: true,
  stockAnterior: true,
  stockPosterior: true,
  costoUnitario: true,
  costoTotal: true,
  costoEstimado: true,
  referencia: true,
  observaciones: true,
  usuarioId: true,
  movimientoOrigenId: true,
  fechaCreacion: true,
  repuesto: {
    select: {
      id: true,
      sku: true,
      nombre: true,
      unidadMedida: true,
      codigoBarras: true,
      numeroParte: true,
      marca: true,
      categoriaId: true,
      categoria: { select: { nombre: true } },
    },
  },
  usuario: { select: { userId: true, displayName: true } },
  movimientoOrigen: {
    select: { id: true, tipoMovimiento: true, motivo: true, fechaCreacion: true },
  },
  repuestoOrden: { select: { id: true, ordenTrabajo: { select: { id: true, numeroOrden: true } } } },
  venta: { select: { id: true, numeroVenta: true } },
} satisfies Prisma.MovimientoInventarioSelect

function serialize<T extends object>(movement: T) {
  const record = { ...movement } as Record<string, unknown>
  for (const field of [
    'cantidad',
    'stockAnterior',
    'stockPosterior',
    'costoUnitario',
    'costoTotal',
  ]) {
    const value = record[field]
    if (value instanceof Prisma.Decimal) record[field] = value.toString()
  }
  return record
}

export { permiteFracciones } from './existencias.js'

export function crearHuellaMovimiento(tipoMovimiento: MovementType, input: MovementInput) {
  const entrada = 'costoUnitario' in input ? input : null
  const canonical = {
    tipoMovimiento,
    repuestoId: input.repuestoId,
    motivo: input.motivo,
    cantidad: new Prisma.Decimal(input.cantidad).toFixed(3),
    costoUnitario:
      tipoMovimiento === 'ENTRADA' && entrada?.costoUnitario != null
        ? new Prisma.Decimal(entrada.costoUnitario).toFixed(2)
        : null,
    referencia: input.referencia?.trim() || null,
    observaciones: input.observaciones?.trim() || null,
    movimientoOrigenId: input.movimientoOrigenId ?? null,
  }
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}

function conflict(code: string, message: string): never {
  throw new HttpError(409, code, message)
}

function notFound(): never {
  throw new HttpError(404, 'MOVEMENT_NOT_FOUND', 'No se encontró el movimiento solicitado.')
}

function validateFingerprint(
  existing: { id: string; huellaSolicitud: string },
  fingerprint: string,
) {
  if (existing.huellaSolicitud !== fingerprint) {
    conflict('IDEMPOTENCY_KEY_REUSED', 'La clave de idempotencia ya se usó con datos diferentes.')
  }
  return existing.id
}

async function readIdempotentResult(key: string, fingerprint: string) {
  const existing = await prisma.movimientoInventario.findUnique({
    where: { claveIdempotencia: key },
    select: { id: true, huellaSolicitud: true },
  })
  if (!existing) return null
  const id = validateFingerprint(existing, fingerprint)
  return consultarMovimiento(id)
}

export async function registrarMovimiento(
  tipoMovimiento: MovementType,
  input: MovementInput,
  usuarioId: string,
  transaction?: Prisma.TransactionClient,
  context?: {
    repuestoOrdenId?: string
    operacionId?: string
    ventaId?: string
    detalleVentaId?: string
  },
) {
  const fingerprint = crearHuellaMovimiento(tipoMovimiento, input)
  if (!transaction) {
    const prior = await readIdempotentResult(input.claveIdempotencia, fingerprint)
    if (prior) return prior
  }

  try {
    const operation = async (transaction: Prisma.TransactionClient) => {
      const locked = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Repuesto" WHERE "id" = ${input.repuestoId} FOR UPDATE
      `
      if (locked.length === 0) {
        throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'No se encontró el repuesto.')
      }

      const duplicate = await transaction.movimientoInventario.findUnique({
        where: { claveIdempotencia: input.claveIdempotencia },
        select: { id: true, huellaSolicitud: true },
      })
      if (duplicate) {
        const id = validateFingerprint(duplicate, fingerprint)
        const existing = await transaction.movimientoInventario.findUnique({
          where: { id },
          select: movementSelect,
        })
        return existing ? serialize(existing) : notFound()
      }

      const part = await transaction.repuesto.findUnique({
        where: { id: input.repuestoId },
        select: { activo: true, stockActual: true, unidadMedida: true, precioCompra: true },
      })
      if (!part) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'No se encontró el repuesto.')
      if (!part.activo)
        conflict('PRODUCT_INACTIVE', 'No se pueden mover existencias de un repuesto inactivo.')

      const quantity = new Prisma.Decimal(input.cantidad)
      if (!permiteFracciones(part.unidadMedida) && !quantity.isInteger()) {
        throw new HttpError(
          400,
          'INVALID_UNIT_QUANTITY',
          'Esta unidad de medida solo admite cantidades enteras.',
        )
      }
      if (tipoMovimiento === 'ENTRADA' && input.motivo === 'INVENTARIO_INICIAL') {
        const priorCount = await transaction.movimientoInventario.count({
          where: { repuestoId: input.repuestoId },
        })
        if (priorCount > 0)
          conflict(
            'INITIAL_INVENTORY_ALREADY_RECORDED',
            'El producto ya tiene movimientos; usa un ajuste para corregir existencias.',
          )
      }

      if (input.movimientoOrigenId) {
        const origin = await transaction.movimientoInventario.findUnique({
          where: { id: input.movimientoOrigenId },
          select: { id: true, repuestoId: true, repuestoOrdenId: true, motivo: true },
        })
        if (!origin)
          throw new HttpError(
            404,
            'ORIGIN_MOVEMENT_NOT_FOUND',
            'No se encontró el movimiento que se desea corregir.',
          )
        if (origin.repuestoId !== input.repuestoId) {
          conflict(
            'ORIGIN_PRODUCT_MISMATCH',
            'El movimiento de corrección debe pertenecer al mismo repuesto.',
          )
        }
        if (
          input.motivo === 'DEVOLUCION_ORDEN_TRABAJO' &&
          (origin.motivo !== 'CONSUMO_ORDEN_TRABAJO' ||
            origin.repuestoOrdenId !== context?.repuestoOrdenId)
        ) {
          conflict(
            'INVALID_WORK_ORDER_RETURN_ORIGIN',
            'La devolución debe referenciar el consumo original de este repuesto en la orden.',
          )
        }
      }

      const previousStock = part.stockActual
      const resultingStock =
        tipoMovimiento === 'ENTRADA' ? previousStock.add(quantity) : previousStock.sub(quantity)
      if (tipoMovimiento === 'SALIDA' && resultingStock.isNegative()) {
        conflict('INSUFFICIENT_STOCK', 'La cantidad de salida supera las existencias disponibles.')
      }
      if (resultingStock.greaterThan(MAX_STOCK)) {
        conflict('STOCK_LIMIT_EXCEEDED', 'El stock resultante excede el límite permitido.')
      }

      let unitCost: Prisma.Decimal | null = null
      let estimatedCost = false
      const entryInput = 'costoUnitario' in input ? input : null
      if (tipoMovimiento === 'ENTRADA' && entryInput?.costoUnitario != null) {
        unitCost = new Prisma.Decimal(entryInput.costoUnitario)
      } else if (tipoMovimiento === 'SALIDA' && part.precioCompra.greaterThan(0)) {
        unitCost = part.precioCompra
        estimatedCost = true
      }
      const totalCost = unitCost
        ? quantity.mul(unitCost).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
        : null
      if (totalCost?.greaterThan(MAX_MOVEMENT_COST)) {
        conflict('MOVEMENT_COST_LIMIT_EXCEEDED', 'El costo total excede el límite permitido.')
      }

      const updated = await transaction.repuesto.updateMany({
        where: { id: input.repuestoId, activo: true, stockActual: previousStock },
        data: { stockActual: resultingStock },
      })
      if (updated.count !== 1)
        conflict('STOCK_CHANGED', 'Las existencias cambiaron. Actualiza e inténtalo de nuevo.')

      const movement = await transaction.movimientoInventario.create({
        data: {
          repuestoId: input.repuestoId,
          tipoMovimiento,
          motivo: input.motivo as MotivoMovimientoInventario,
          cantidad: quantity,
          stockAnterior: previousStock,
          stockPosterior: resultingStock,
          costoUnitario: unitCost,
          costoTotal: totalCost,
          costoEstimado: estimatedCost,
          referencia: input.referencia ?? null,
          observaciones: input.observaciones ?? null,
          usuarioId,
          movimientoOrigenId: input.movimientoOrigenId ?? null,
          repuestoOrdenId: context?.repuestoOrdenId ?? null,
          operacionId: context?.operacionId ?? null,
          ventaId: context?.ventaId ?? null,
          detalleVentaId: context?.detalleVentaId ?? null,
          claveIdempotencia: input.claveIdempotencia,
          huellaSolicitud: fingerprint,
        },
        select: movementSelect,
      })
      return serialize(movement)
    }
    return transaction ? await operation(transaction) : await prisma.$transaction(operation)
  } catch (error) {
    if (transaction) throw error
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const retried = await readIdempotentResult(input.claveIdempotencia, fingerprint)
      if (retried) return retried
      if (input.motivo === 'INVENTARIO_INICIAL') {
        conflict(
          'INITIAL_INVENTORY_ALREADY_RECORDED',
          'El producto ya tiene inventario inicial registrado.',
        )
      }
      conflict('MOVEMENT_CONFLICT', 'El movimiento entra en conflicto con otro registro.')
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
      conflict('STOCK_CHANGED', 'Las existencias cambiaron. Actualiza e inténtalo de nuevo.')
    }
    throw error
  }
}

export type MovementFiltersInput = FiltrosMovimientos

function dateBoundary(value: string, endExclusive = false) {
  const start = new Date(`${value}T00:00:00-06:00`)
  if (endExclusive) start.setUTCDate(start.getUTCDate() + 1)
  return start
}

export async function listarMovimientos(filters: FiltrosMovimientos) {
  const where = crearFiltrosMovimiento(filters)
  const skip = (filters.page - 1) * filters.pageSize
  const [total, data] = await Promise.all([
    prisma.movimientoInventario.count({ where }),
    prisma.movimientoInventario.findMany({
      where,
      skip,
      take: filters.pageSize,
      orderBy: [{ fechaCreacion: 'desc' }, { id: 'desc' }],
      select: movementSelect,
    }),
  ])
  return {
    data: data.map(serialize),
    pagination: {
      page: filters.page,
      pageSize: filters.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.pageSize)),
    },
  }
}

function crearFiltrosMovimiento(filters: FiltrosMovimientos): Prisma.MovimientoInventarioWhereInput {
  const where: Prisma.MovimientoInventarioWhereInput = {}
  if (filters.tipoMovimiento) where.tipoMovimiento = filters.tipoMovimiento
  if (filters.motivo) where.motivo = filters.motivo
  if (filters.usuarioId) where.usuarioId = filters.usuarioId
  if (filters.responsable) where.usuario = { is: { displayName: { contains: filters.responsable, mode: 'insensitive' } } }
  if (filters.referencia) where.referencia = { contains: filters.referencia, mode: 'insensitive' }
  if (filters.fechaDesde || filters.fechaHasta) {
    where.fechaCreacion = {
      ...(filters.fechaDesde ? { gte: dateBoundary(filters.fechaDesde) } : {}),
      ...(filters.fechaHasta ? { lt: dateBoundary(filters.fechaHasta, true) } : {}),
    }
  }
  if (filters.categoriaId || filters.marca) {
    where.repuesto = {
      is: {
        ...(filters.categoriaId ? { categoriaId: filters.categoriaId } : {}),
        ...(filters.marca ? { marca: { contains: filters.marca, mode: 'insensitive' } } : {}),
      },
    }
  }
  if (filters.q) {
    where.OR = [
      { referencia: { contains: filters.q, mode: 'insensitive' } },
      { repuestoOrden: { is: { ordenTrabajo: { is: { numeroOrden: { contains: filters.q, mode: 'insensitive' } } } } } },
      { repuesto: { is: { OR: [
          { sku: { equals: filters.q, mode: 'insensitive' } },
          { nombre: { contains: filters.q, mode: 'insensitive' } },
          { codigoBarras: { contains: filters.q } },
          { numeroParte: { contains: filters.q, mode: 'insensitive' } },
          { marca: { contains: filters.q, mode: 'insensitive' } },
      ] } } },
    ]
  }
  if (filters.numeroOrden) {
    where.repuestoOrden = {
      is: {
        ordenTrabajo: {
          is: { numeroOrden: { contains: filters.numeroOrden, mode: 'insensitive' } },
        },
      },
    }
  }
  return where
}

export async function exportarMovimientos(filters: FiltrosMovimientos, limite = 5000) {
  const where = crearFiltrosMovimiento(filters)
  const total = await prisma.movimientoInventario.count({ where })
  if (total > limite) return { data: [], total, excedido: true }
  const data = await prisma.movimientoInventario.findMany({
    where,
    take: limite,
    orderBy: [{ fechaCreacion: 'desc' }, { id: 'desc' }],
    select: movementSelect,
  })
  return { data: data.map(serialize), total, excedido: false }
}

export async function consultarMovimiento(id: string) {
  const movement = await prisma.movimientoInventario.findUnique({
    where: { id },
    select: movementSelect,
  })
  return movement ? serialize(movement) : null
}

export async function consultarMovimientoPorClave(claveIdempotencia: string) {
  const result = await prisma.movimientoInventario.findUnique({
    where: { claveIdempotencia },
    select: { id: true, huellaSolicitud: true },
  })
  return result
}
