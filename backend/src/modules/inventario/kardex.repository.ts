import { Prisma } from '../../generated/prisma/client.js'
import { prisma } from '../../config/database.js'
import { HttpError } from '../../utils/httpError.js'
import { clasificarDisponibilidad } from './existencias.js'

export type KardexFilters = {
  fechaDesde?: string
  fechaHasta?: string
  page: number
  pageSize: number
  orden: 'asc' | 'desc'
}

const productSelect = {
  id: true,
  sku: true,
  nombre: true,
  codigoBarras: true,
  numeroParte: true,
  marca: true,
  unidadMedida: true,
  stockActual: true,
  stockMinimo: true,
  activo: true,
  categoria: { select: { id: true, nombre: true } },
} satisfies Prisma.RepuestoSelect

const kardexSelect = {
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
  repuestoOrdenId: true,
  operacionId: true,
  fechaCreacion: true,
  usuario: { select: { userId: true, displayName: true } },
  movimientoOrigen: { select: { id: true, motivo: true, tipoMovimiento: true, fechaCreacion: true } },
  repuestoOrden: { select: { id: true, ordenTrabajo: { select: { id: true, numeroOrden: true } } } },
  venta: { select: { id: true, numeroVenta: true } },
} satisfies Prisma.MovimientoInventarioSelect

function boundary(value: string, end = false) {
  const date = new Date(`${value}T00:00:00-06:00`)
  if (end) date.setUTCDate(date.getUTCDate() + 1)
  return date
}

function rangeWhere(repuestoId: string, filters: Pick<KardexFilters, 'fechaDesde' | 'fechaHasta'>) {
  return {
    repuestoId,
    ...(filters.fechaDesde || filters.fechaHasta
      ? {
          fechaCreacion: {
            ...(filters.fechaDesde ? { gte: boundary(filters.fechaDesde) } : {}),
            ...(filters.fechaHasta ? { lt: boundary(filters.fechaHasta, true) } : {}),
          },
        }
      : {}),
  } satisfies Prisma.MovimientoInventarioWhereInput
}

function toText(value: unknown) {
  return value instanceof Prisma.Decimal ? value.toString() : value
}

export async function buscarProductoKardex(query: string, incluirInactivos: boolean) {
  const data = await prisma.repuesto.findMany({
    where: {
      ...(incluirInactivos ? {} : { activo: true }),
      OR: [
        { sku: { equals: query, mode: 'insensitive' } },
        { nombre: { contains: query, mode: 'insensitive' } },
        { codigoBarras: { contains: query } },
        { numeroParte: { contains: query, mode: 'insensitive' } },
      ],
    },
    take: 20,
    orderBy: [{ activo: 'desc' }, { nombre: 'asc' }, { id: 'asc' }],
    select: productSelect,
  })
  return data.map((part) => ({
    ...part,
    stockActual: part.stockActual.toString(),
    stockMinimo: part.stockMinimo.toString(),
    estadoDisponibilidad: clasificarDisponibilidad(part.activo, part.stockActual.toString(), part.stockMinimo.toString()),
  }))
}

export async function consultarKardex(repuestoId: string, filters: KardexFilters) {
  const product = await prisma.repuesto.findUnique({ where: { id: repuestoId }, select: productSelect })
  if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'No se encontró el repuesto.')
  const baseWhere = rangeWhere(repuestoId, filters)
  const beforeWhere: Prisma.MovimientoInventarioWhereInput = filters.fechaDesde
    ? { repuestoId, fechaCreacion: { lt: boundary(filters.fechaDesde) } }
    : { repuestoId }
  const afterWhere: Prisma.MovimientoInventarioWhereInput = filters.fechaDesde
    ? { repuestoId, fechaCreacion: { gte: boundary(filters.fechaDesde) } }
    : { repuestoId }
  const [first, previous, firstInRange, grouped, total, lastEntry, lastExit] = await Promise.all([
    prisma.movimientoInventario.findFirst({ where: { repuestoId }, orderBy: [{ fechaCreacion: 'asc' }, { id: 'asc' }], select: { id: true, motivo: true, stockAnterior: true } }),
    filters.fechaDesde
      ? prisma.movimientoInventario.findFirst({ where: beforeWhere, orderBy: [{ fechaCreacion: 'desc' }, { id: 'desc' }], select: { stockPosterior: true } })
      : Promise.resolve(null),
    prisma.movimientoInventario.findFirst({ where: afterWhere, orderBy: [{ fechaCreacion: 'asc' }, { id: 'asc' }], select: { stockAnterior: true } }),
    prisma.movimientoInventario.groupBy({
      by: ['tipoMovimiento'],
      where: baseWhere,
      _sum: { cantidad: true },
      _count: { _all: true },
    }),
    prisma.movimientoInventario.count({ where: baseWhere }),
    prisma.movimientoInventario.findFirst({ where: { ...baseWhere, tipoMovimiento: 'ENTRADA' }, orderBy: [{ fechaCreacion: 'desc' }, { id: 'desc' }], select: { fechaCreacion: true } }),
    prisma.movimientoInventario.findFirst({ where: { ...baseWhere, tipoMovimiento: 'SALIDA' }, orderBy: [{ fechaCreacion: 'desc' }, { id: 'desc' }], select: { fechaCreacion: true } }),
  ])
  const openingValue = previous?.stockPosterior ?? firstInRange?.stockAnterior ?? first?.stockAnterior ?? null
  const entries = grouped.find((item) => item.tipoMovimiento === 'ENTRADA')
  const exits = grouped.find((item) => item.tipoMovimiento === 'SALIDA')
  const opening = openingValue ?? new Prisma.Decimal(0)
  const totalEntries = entries?._sum.cantidad ?? new Prisma.Decimal(0)
  const totalExits = exits?._sum.cantidad ?? new Prisma.Decimal(0)
  const skip = (filters.page - 1) * filters.pageSize
  const [rows, lastOverall] = await Promise.all([
    prisma.movimientoInventario.findMany({
      where: baseWhere,
      skip,
      take: filters.pageSize,
      orderBy: [{ fechaCreacion: filters.orden }, { id: filters.orden }],
      select: kardexSelect,
    }),
    prisma.movimientoInventario.findFirst({ where: { repuestoId }, orderBy: [{ fechaCreacion: 'desc' }, { id: 'desc' }], select: { stockPosterior: true } }),
  ])
  const baselineReliable = Boolean(first && first.motivo === 'INVENTARIO_INICIAL' && first.stockAnterior.isZero())
  return {
    producto: {
      ...product,
      stockActual: product.stockActual.toString(),
      stockMinimo: product.stockMinimo.toString(),
    },
    resumen: {
      saldoInicial: openingValue?.toString() ?? null,
      entradas: totalEntries.toString(),
      salidas: totalExits.toString(),
      saldoFinal: openingValue === null && total === 0 ? null : opening.add(totalEntries).sub(totalExits).toString(),
      stockActual: product.stockActual.toString(),
      cantidadMovimientos: total,
      ultimaEntrada: lastEntry?.fechaCreacion.toISOString() ?? null,
      ultimaSalida: lastExit?.fechaCreacion.toISOString() ?? null,
      historialVerificable: baselineReliable,
      sinMovimientosEnPeriodo: total === 0,
      stockUltimoMovimiento: lastOverall?.stockPosterior.toString() ?? null,
    },
    movimientos: rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, toText(value)]))),
    paginacion: { page: filters.page, pageSize: filters.pageSize, total, totalPages: Math.max(1, Math.ceil(total / filters.pageSize)) },
  }
}

export async function consultarEvolucion(repuestoId: string, filters: Pick<KardexFilters, 'fechaDesde' | 'fechaHasta'>) {
  const product = await prisma.repuesto.findUnique({ where: { id: repuestoId }, select: { stockActual: true, stockMinimo: true, unidadMedida: true } })
  if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'No se encontró el repuesto.')
  const where = rangeWhere(repuestoId, filters)
  const clauses: Prisma.Sql[] = [Prisma.sql`"repuestoId" = ${repuestoId}::uuid`]
  if (filters.fechaDesde) clauses.push(Prisma.sql`"fechaCreacion" >= ${boundary(filters.fechaDesde)}`)
  if (filters.fechaHasta) clauses.push(Prisma.sql`"fechaCreacion" < ${boundary(filters.fechaHasta, true)}`)
  const [rows, first, prior, firstInRange] = await Promise.all([
    prisma.$queryRaw<Array<{ fecha: string; entradas: Prisma.Decimal; salidas: Prisma.Decimal; stock: Prisma.Decimal; movimientos: number }>>(Prisma.sql`
      SELECT "fechaLocal"::text AS "fecha",
        COALESCE(SUM("cantidad") FILTER (WHERE "tipoMovimiento" = 'ENTRADA'), 0)::numeric AS "entradas",
        COALESCE(SUM("cantidad") FILTER (WHERE "tipoMovimiento" = 'SALIDA'), 0)::numeric AS "salidas",
        (ARRAY_AGG("stockPosterior" ORDER BY "fechaCreacion" DESC, "id" DESC))[1] AS "stock",
        COUNT(*)::integer AS "movimientos"
      FROM (
        SELECT "id", "fechaCreacion", "tipoMovimiento", "cantidad", "stockPosterior",
          ("fechaCreacion" AT TIME ZONE 'America/Tegucigalpa')::date AS "fechaLocal"
        FROM "MovimientoInventario" WHERE ${Prisma.join(clauses, ' AND ')}
      ) AS movimientos_dia
      GROUP BY "fechaLocal" ORDER BY "fechaLocal" ASC
    `),
    prisma.movimientoInventario.findFirst({ where: { repuestoId }, orderBy: [{ fechaCreacion: 'asc' }, { id: 'asc' }], select: { stockAnterior: true, fechaCreacion: true, motivo: true } }),
    filters.fechaDesde ? prisma.movimientoInventario.findFirst({ where: { repuestoId, fechaCreacion: { lt: boundary(filters.fechaDesde) } }, orderBy: [{ fechaCreacion: 'desc' }, { id: 'desc' }], select: { stockPosterior: true } }) : Promise.resolve(null),
    prisma.movimientoInventario.findFirst({ where, orderBy: [{ fechaCreacion: 'asc' }, { id: 'asc' }], select: { stockAnterior: true, fechaCreacion: true } }),
  ])
  const opening = prior?.stockPosterior ?? firstInRange?.stockAnterior ?? first?.stockAnterior ?? new Prisma.Decimal(0)
  const points = rows.map((row) => ({ fecha: row.fecha, entradas: row.entradas.toString(), salidas: row.salidas.toString(), stock: row.stock.toString(), movimientos: row.movimientos }))
  if (rows.length) {
    const startLabel = filters.fechaDesde ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa', year: 'numeric', month: '2-digit', day: '2-digit' }).format(firstInRange?.fechaCreacion ?? first?.fechaCreacion ?? new Date())
    points.unshift({ fecha: startLabel, entradas: '0', salidas: '0', stock: opening.toString(), movimientos: 0 })
  } else if ((filters.fechaDesde || filters.fechaHasta) && first) {
    points.push({ fecha: filters.fechaDesde ?? filters.fechaHasta!, entradas: '0', salidas: '0', stock: opening.toString(), movimientos: 0 })
  }
  return {
    puntos: points,
    stockMinimo: product.stockMinimo.toString(),
    unidadMedida: product.unidadMedida,
    historialCompletoDesdeInventarioInicial: Boolean(first?.motivo === 'INVENTARIO_INICIAL' && first.stockAnterior.isZero()),
  }
}

export async function verificarIntegridad(repuestoId: string) {
  const product = await prisma.repuesto.findUnique({ where: { id: repuestoId }, select: productSelect })
  if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'No se encontró el repuesto.')
  const issues: Array<{ code: string; message: string; movimientoId?: string }> = []
  let cursor: { id: string } | undefined
  let count = 0
  let first: { motivo: string; stockAnterior: Prisma.Decimal } | null = null
  let previous: { id: string; stockPosterior: Prisma.Decimal; fechaCreacion: Date } | null = null
  let previousTimestampAmbiguous = false
  let last: { stockPosterior: Prisma.Decimal } | null = null
  let tiedTimestamps = false
  const operationCounts = new Map<string, number>()
  const returnTotals = new Map<string, Prisma.Decimal>()
  while (true) {
    const batch = await prisma.movimientoInventario.findMany({
      ...(cursor ? { cursor, skip: 1 } : {}),
      where: { repuestoId },
      take: 500,
      orderBy: [{ fechaCreacion: 'asc' }, { id: 'asc' }],
      select: { id: true, tipoMovimiento: true, motivo: true, cantidad: true, stockAnterior: true, stockPosterior: true, fechaCreacion: true, movimientoOrigenId: true, repuestoOrdenId: true, operacionId: true, repuestoOrden: { select: { repuestoId: true, ordenTrabajoId: true } }, operacion: { select: { ordenTrabajoId: true, tipo: true } } },
    })
    if (!batch.length) break
    for (const item of batch) {
      count += 1
      if (!first) first = { motivo: item.motivo, stockAnterior: item.stockAnterior }
      if (item.stockAnterior.lessThan(0) || item.stockPosterior.lessThan(0)) issues.push({ code: 'NEGATIVE_STOCK', message: 'Se encontró un saldo negativo.', movimientoId: item.id })
      if (previous) {
        const sameTimestamp = item.fechaCreacion.getTime() === previous.fechaCreacion.getTime()
        if (sameTimestamp) {
          tiedTimestamps = true
          previousTimestampAmbiguous = true
        } else {
          if (!previousTimestampAmbiguous && !item.stockAnterior.equals(previous.stockPosterior)) issues.push({ code: 'BROKEN_CHAIN', message: 'El saldo anterior no coincide con el saldo posterior del movimiento previo.', movimientoId: item.id })
          previousTimestampAmbiguous = false
        }
      }
      const expected = item.tipoMovimiento === 'ENTRADA' ? item.stockAnterior.add(item.cantidad) : item.stockAnterior.sub(item.cantidad)
      if (!expected.equals(item.stockPosterior)) issues.push({ code: 'INVALID_DELTA', message: 'La cantidad no corresponde con el cambio de saldo registrado.', movimientoId: item.id })
      if (item.tipoMovimiento === 'SALIDA' && item.stockAnterior.lessThan(item.cantidad)) issues.push({ code: 'NEGATIVE_RESULT', message: 'La salida habría dejado existencias negativas.', movimientoId: item.id })
      if (item.motivo === 'CONSUMO_ORDEN_TRABAJO' || item.motivo === 'DEVOLUCION_ORDEN_TRABAJO') {
        if (!item.repuestoOrden || !item.operacion || item.repuestoOrden.repuestoId !== repuestoId || item.repuestoOrden.ordenTrabajoId !== item.operacion.ordenTrabajoId) issues.push({ code: 'MISSING_WORK_ORDER', message: 'El movimiento de orden no coincide con su orden, operación y repuesto relacionados.', movimientoId: item.id })
        if (item.repuestoOrdenId && item.operacionId) {
          const key = `${item.repuestoOrdenId}:${item.operacionId}:${item.motivo}`
          operationCounts.set(key, (operationCounts.get(key) ?? 0) + 1)
        }
      }
      if (item.motivo === 'DEVOLUCION_ORDEN_TRABAJO') {
        if (!item.movimientoOrigenId) {
          issues.push({ code: 'MISSING_RETURN_ORIGIN', message: 'La devolución no tiene movimiento de consumo original relacionado.', movimientoId: item.id })
        } else {
          returnTotals.set(item.movimientoOrigenId, (returnTotals.get(item.movimientoOrigenId) ?? new Prisma.Decimal(0)).add(item.cantidad))
        }
      }
      previous = { id: item.id, stockPosterior: item.stockPosterior, fechaCreacion: item.fechaCreacion }
      last = { stockPosterior: item.stockPosterior }
    }
    cursor = { id: batch[batch.length - 1]!.id }
    if (batch.length < 500) break
  }
  if (returnTotals.size) {
    const origins = await prisma.movimientoInventario.findMany({ where: { id: { in: [...returnTotals.keys()] } }, select: { id: true, repuestoId: true, motivo: true, tipoMovimiento: true, cantidad: true } })
    const originById = new Map(origins.map((origin) => [origin.id, origin]))
    for (const [key, total] of returnTotals) {
      const origin = originById.get(key)
      if (!origin || origin.repuestoId !== repuestoId || origin.motivo !== 'CONSUMO_ORDEN_TRABAJO' || origin.tipoMovimiento !== 'SALIDA' || total.greaterThan(origin.cantidad)) issues.push({ code: 'EXCESSIVE_RETURN', message: 'Las devoluciones exceden o no corresponden al consumo original.', movimientoId: key })
    }
  }
  for (const [key, repetitions] of operationCounts) if (repetitions > 1) issues.push({ code: 'DUPLICATE_ORDER_MOVEMENT', message: 'Una operación de orden generó más de un movimiento para el mismo repuesto y motivo.', movimientoId: key.split(':')[0] })
  const baselineReliable = Boolean(first && first.motivo === 'INVENTARIO_INICIAL' && first.stockAnterior.isZero())
  if (count && last && !last.stockPosterior.equals(product.stockActual)) issues.push({ code: 'CURRENT_STOCK_MISMATCH', message: 'El último saldo histórico no coincide con las existencias actuales.' })
  if (tiedTimestamps) issues.push({ code: 'TIED_TIMESTAMPS', message: 'Hay movimientos con la misma fecha y hora; su orden exacto no puede demostrarse con el esquema actual.' })
  const insufficient = count === 0 || !baselineReliable || tiedTimestamps
  return {
    producto: { id: product.id, sku: product.sku, nombre: product.nombre, stockActual: product.stockActual.toString(), unidadMedida: product.unidadMedida },
    estado: issues.some((item) => item.code !== 'TIED_TIMESTAMPS') ? 'INCONSISTENCIAS' : insufficient ? 'INFORMACION_INSUFICIENTE' : 'SIN_INCONSISTENCIAS',
    totalMovimientos: count,
    verificacionCompleta: baselineReliable && !tiedTimestamps,
    issues,
  }
}

export async function exportarKardex(repuestoId: string, filters: KardexFilters, limite = 5000) {
  const result = await consultarKardex(repuestoId, { ...filters, page: 1, pageSize: 100 })
  if (result.paginacion.total > limite) return { ...result, movimientos: [], excedido: true }
  const rows = await prisma.movimientoInventario.findMany({ where: rangeWhere(repuestoId, filters), take: limite, orderBy: [{ fechaCreacion: filters.orden }, { id: filters.orden }], select: kardexSelect })
  return {
    ...result,
    movimientos: rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, toText(value)]))),
    excedido: false,
  }
}
