import { createHash } from 'node:crypto'
import { prisma } from '../../config/database.js'
import { Prisma, type WorkOrderStatus } from '../../generated/prisma/client.js'
import { HttpError } from '../../utils/httpError.js'
import { permiteFracciones } from '../inventario/existencias.js'

type Runner = <T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>) => Promise<T>
const closed: WorkOrderStatus[] = ['FINALIZADA', 'CANCELADA']
const transaction: Runner = async (operation) => {
  try {
    return await prisma.$transaction(operation, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    })
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error.code === 'P2034' || error.code === 'P2028')
    ) {
      throw new HttpError(
        409,
        'WORK_ORDER_PART_CHANGED_CONCURRENTLY',
        'La orden o las existencias cambiaron durante la operación. Actualiza la información e inténtalo de nuevo.',
      )
    }
    throw error
  }
}

type PartFields = { repuestoId: string; cantidad: string; observaciones: string | null }
type AddPartInput = PartFields & { idempotencyKey: string; requestHash: string }

export function calcularSubtotalRepuesto(
  quantity: Prisma.Decimal | string,
  price: Prisma.Decimal | string,
) {
  return new Prisma.Decimal(quantity)
    .mul(new Prisma.Decimal(price))
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
    .toFixed(2)
}

const decimalSubtotal = (quantity: Prisma.Decimal, price: Prisma.Decimal) =>
  calcularSubtotalRepuesto(quantity, price)

function decimal(value: Prisma.Decimal | null | undefined) {
  return value?.toFixed(2) ?? null
}

function snapshot(value: object): Prisma.InputJsonObject {
  return JSON.parse(
    JSON.stringify(value, (key, item) =>
      key === 'costoUnitarioReferencia'
        ? undefined
        : item instanceof Prisma.Decimal
          ? item.toString()
          : item,
    ),
  ) as Prisma.InputJsonObject
}

async function lockOrder(tx: Prisma.TransactionClient, orderId: string) {
  await tx.$queryRaw`SELECT "id" FROM "WorkOrder" WHERE "id" = ${orderId}::uuid FOR UPDATE`
  const order = await tx.workOrder.findUnique({
    where: { id: orderId },
    select: { id: true, estado: true },
  })
  if (!order)
    throw new HttpError(404, 'WORK_ORDER_NOT_FOUND', 'No se encontró la orden de trabajo.')
  if (closed.includes(order.estado))
    throw new HttpError(
      409,
      'WORK_ORDER_CLOSED',
      'La orden finalizada o cancelada es de solo lectura.',
    )
  return order
}

export function validarCantidadRepuesto(unit: string, quantity: Prisma.Decimal | string) {
  const value = new Prisma.Decimal(quantity)
  if (!value.greaterThan(0))
    throw new HttpError(400, 'INVALID_PART_QUANTITY', 'La cantidad debe ser mayor que cero.')
  if (!permiteFracciones(unit) && !value.isInteger())
    throw new HttpError(
      400,
      'FRACTIONAL_QUANTITY_NOT_ALLOWED',
      'La unidad de este producto requiere cantidades enteras.',
    )
}

export function validarExistenciaTotal(
  stock: Prisma.Decimal | string,
  alreadyRequested: Prisma.Decimal | string,
  requested: Prisma.Decimal | string,
) {
  const stockValue = new Prisma.Decimal(stock)
  const already = new Prisma.Decimal(alreadyRequested)
  const quantity = new Prisma.Decimal(requested)
  if (already.plus(quantity).greaterThan(stockValue))
    throw new HttpError(
      409,
      'INSUFFICIENT_STOCK',
      'La cantidad solicitada junto con la ya registrada supera las existencias actuales.',
      {
        stockActual: stockValue.toString(),
        cantidadEnOrden: already.toString(),
        cantidadSolicitada: quantity.toString(),
      },
    )
  return stockValue.minus(already).minus(quantity)
}

async function lockPart(tx: Prisma.TransactionClient, partId: string) {
  await tx.$queryRaw`SELECT "id" FROM "Repuesto" WHERE "id" = ${partId}::uuid FOR UPDATE`
  const part = await tx.repuesto.findUnique({
    where: { id: partId },
    include: { categoria: { select: { activo: true } } },
  })
  if (!part) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'No se encontró el repuesto.')
  if (!part.activo) throw new HttpError(409, 'PRODUCT_INACTIVE', 'El repuesto está inactivo.')
  if (!part.categoria.activo)
    throw new HttpError(409, 'CATEGORY_INACTIVE', 'La categoría del repuesto está inactiva.')
  return part
}

async function assertAvailable(
  tx: Prisma.TransactionClient,
  orderId: string,
  partId: string,
  requested: Prisma.Decimal,
  stock: Prisma.Decimal,
  excludedLineId?: string,
) {
  const lines = await tx.ordenTrabajoRepuesto.aggregate({
    where: {
      ordenTrabajoId: orderId,
      repuestoId: partId,
      activo: true,
      estadoInventario: 'PENDIENTE',
      ...(excludedLineId ? { id: { not: excludedLineId } } : {}),
    },
    _sum: { cantidad: true },
  })
  const alreadyRequested = lines._sum.cantidad ?? new Prisma.Decimal(0)
  const availableAfter = validarExistenciaTotal(stock, alreadyRequested, requested)
  return { alreadyRequested, totalRequested: alreadyRequested.plus(requested), availableAfter }
}

function presentLine(
  line: Prisma.OrdenTrabajoRepuestoGetPayload<{
    include: {
      repuesto: true
      movimientosInventario: true
      usuarioRegistro: { select: { userId: true; displayName: true } }
      usuarioActualizacion: { select: { userId: true; displayName: true } }
    }
  }>,
  includeCosts: boolean,
) {
  const cantidadDescontada = line.movimientosInventario
    .filter((movement) => movement.motivo === 'CONSUMO_ORDEN_TRABAJO')
    .reduce((sum, movement) => sum.plus(movement.cantidad), new Prisma.Decimal(0))
  const cantidadDevuelta = line.movimientosInventario
    .filter((movement) => movement.motivo === 'DEVOLUCION_ORDEN_TRABAJO')
    .reduce((sum, movement) => sum.plus(movement.cantidad), new Prisma.Decimal(0))
  const cantidadNetaUtilizada = cantidadDescontada.minus(cantidadDevuelta)
  const cantidadPendiente = line.estadoInventario === 'PENDIENTE' ? line.cantidad : new Prisma.Decimal(0)
  const subtotal = decimalSubtotal(cantidadNetaUtilizada, line.precioUnitario)
  const subtotalPendiente = decimalSubtotal(cantidadPendiente, line.precioUnitario)
  return {
    id: line.id,
    ordenTrabajoId: line.ordenTrabajoId,
    repuestoId: line.repuestoId,
    skuHistorico: line.skuHistorico,
    nombreHistorico: line.nombreHistorico,
    numeroParteHistorico: line.numeroParteHistorico,
    unidadMedidaHistorica: line.unidadMedidaHistorica,
    cantidad: line.cantidad.toString(),
    estadoInventario: line.estadoInventario,
    cantidadDescontada: cantidadDescontada.toString(),
    cantidadDevuelta: cantidadDevuelta.toString(),
    cantidadNetaUtilizada: cantidadNetaUtilizada.toString(),
    cantidadPendiente: cantidadPendiente.toString(),
    precioUnitario: decimal(line.precioUnitario),
    subtotal,
    subtotalPendiente,
    ...(includeCosts ? { costoUnitarioReferencia: decimal(line.costoUnitarioReferencia) } : {}),
    observaciones: line.observaciones,
    usuarioRegistroId: line.usuarioRegistroId,
    usuarioActualizacionId: line.usuarioActualizacionId,
    activo: line.activo,
    fechaCreacion: line.fechaCreacion,
    fechaActualizacion: line.fechaActualizacion,
    fechaRetiro: line.fechaRetiro,
    usuarioRegistro: line.usuarioRegistro,
    usuarioActualizacion: line.usuarioActualizacion,
    disponibilidad: {
      stockActual: line.repuesto.stockActual.toString(),
      cantidadRegistradaEnOrden: line.cantidad.toString(),
      disponibleDespuesDeOrden: Prisma.Decimal.max(
        0,
        line.repuesto.stockActual.minus(line.cantidad),
      ).toString(),
      cantidadExcedida: line.cantidad.greaterThan(line.repuesto.stockActual),
      estado: !line.repuesto.activo
        ? 'INACTIVO'
        : line.repuesto.stockActual.isZero()
          ? 'AGOTADO'
          : line.repuesto.stockActual.lessThanOrEqualTo(line.repuesto.stockMinimo)
            ? 'STOCK_BAJO'
            : 'DISPONIBLE',
      precioVentaVigente: decimal(line.repuesto.precioVenta),
      precioCatalogoCambio: !line.repuesto.precioVenta.equals(line.precioUnitario),
    },
  }
}

export async function listarRepuestosOrden(orderId: string, includeCosts = false) {
  const order = await prisma.workOrder.findUnique({ where: { id: orderId }, select: { id: true } })
  if (!order)
    throw new HttpError(404, 'WORK_ORDER_NOT_FOUND', 'No se encontró la orden de trabajo.')
  const [lines, labor] = await Promise.all([
    prisma.ordenTrabajoRepuesto.findMany({
      where: { ordenTrabajoId: orderId },
      orderBy: [{ fechaCreacion: 'asc' }, { id: 'asc' }],
      include: {
        repuesto: true,
        movimientosInventario: true,
        usuarioRegistro: { select: { userId: true, displayName: true } },
        usuarioActualizacion: { select: { userId: true, displayName: true } },
      },
    }),
    prisma.trabajoRealizado.findMany({
      where: { ordenTrabajoId: orderId, activo: true },
      select: { cantidad: true, precioUnitario: true },
    }),
  ])
  const totalRepuestos = lines
    .reduce(
      (sum, line) =>
        sum
          .plus(
            decimalSubtotal(
              line.movimientosInventario
                .filter((movement) => movement.motivo === 'CONSUMO_ORDEN_TRABAJO')
                .reduce((quantity, movement) => quantity.plus(movement.cantidad), new Prisma.Decimal(0))
                .minus(
                  line.movimientosInventario
                    .filter((movement) => movement.motivo === 'DEVOLUCION_ORDEN_TRABAJO')
                    .reduce((quantity, movement) => quantity.plus(movement.cantidad), new Prisma.Decimal(0)),
                ),
              line.precioUnitario,
            ),
          )
          .plus(
            line.estadoInventario === 'PENDIENTE'
              ? decimalSubtotal(line.cantidad, line.precioUnitario)
              : '0.00',
          ),
      new Prisma.Decimal(0),
    )
    .toDecimalPlaces(2)
  const totalConfirmadoRepuestos = lines
    .reduce(
      (sum, line) =>
        sum.plus(
          decimalSubtotal(
            line.movimientosInventario
              .filter((movement) => movement.motivo === 'CONSUMO_ORDEN_TRABAJO')
              .reduce((quantity, movement) => quantity.plus(movement.cantidad), new Prisma.Decimal(0))
              .minus(
                line.movimientosInventario
                  .filter((movement) => movement.motivo === 'DEVOLUCION_ORDEN_TRABAJO')
                  .reduce((quantity, movement) => quantity.plus(movement.cantidad), new Prisma.Decimal(0)),
              ),
            line.precioUnitario,
          ),
        ),
      new Prisma.Decimal(0),
    )
    .toDecimalPlaces(2)
  const totalManoObra = labor
    .reduce(
      (sum, item) => sum.plus(decimalSubtotal(item.cantidad, item.precioUnitario)),
      new Prisma.Decimal(0),
    )
    .toDecimalPlaces(2)
  const totalFinal = totalConfirmadoRepuestos.plus(totalManoObra).toDecimalPlaces(2)
  return {
    repuestos: lines.map((line) => presentLine(line, includeCosts)),
    totalRepuestos: totalRepuestos.toFixed(2),
    totalConfirmadoRepuestos: totalConfirmadoRepuestos.toFixed(2),
    totalManoObra: totalManoObra.toFixed(2),
    totalGeneral: totalRepuestos.plus(totalManoObra).toFixed(2),
    totalFinal: totalFinal.toFixed(2),
    moneda: 'HNL' as const,
  }
}

export async function agregarRepuestoOrden(
  orderId: string,
  userId: string,
  input: AddPartInput,
  runner: Runner = transaction,
) {
  const retry = await prisma.ordenTrabajoRepuestoSolicitud.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    include: { repuestoOrden: true },
  })
  if (retry) {
    if (retry.repuestoOrden.ordenTrabajoId !== orderId || retry.requestHash !== input.requestHash)
      throw new HttpError(
        409,
        'IDEMPOTENCY_KEY_REUSED',
        'La clave de solicitud ya fue utilizada con otros datos.',
      )
    return { repuesto: retry.repuestoOrden, duplicate: true }
  }
  try {
    const result = await runner(async (tx) => {
      const order = await lockOrder(tx, orderId)
      const part = await lockPart(tx, input.repuestoId)
      const existing = await tx.ordenTrabajoRepuesto.findFirst({
        where: {
          ordenTrabajoId: order.id,
          repuestoId: part.id,
          activo: true,
          estadoInventario: 'PENDIENTE',
        },
      })
      const quantity = new Prisma.Decimal(input.cantidad)
      validarCantidadRepuesto(part.unidadMedida, quantity)
      const availability = await assertAvailable(tx, order.id, part.id, quantity, part.stockActual)
      let line
      if (existing) {
        if (!part.precioVenta.equals(existing.precioUnitario))
          throw new HttpError(
            409,
            'CATALOG_PRICE_CHANGED',
            'El precio del catálogo cambió. La línea conservará su precio histórico; confirma con el cliente antes de registrar más cantidad.',
          )
        line = await tx.ordenTrabajoRepuesto.update({
          where: { id: existing.id },
          data: {
            cantidad: existing.cantidad.plus(quantity),
            observaciones: input.observaciones ?? existing.observaciones,
            usuarioActualizacionId: userId,
          },
        })
      } else
        line = await tx.ordenTrabajoRepuesto.create({
          data: {
            ordenTrabajoId: order.id,
            repuestoId: part.id,
            skuHistorico: part.sku,
            nombreHistorico: part.nombre,
            numeroParteHistorico: part.numeroParte,
            unidadMedidaHistorica: part.unidadMedida,
            cantidad: quantity,
            precioUnitario: part.precioVenta,
            costoUnitarioReferencia: part.precioCompra,
            observaciones: input.observaciones,
            usuarioRegistroId: userId,
            usuarioActualizacionId: userId,
          },
        })
      await tx.ordenTrabajoRepuestoSolicitud.create({
        data: {
          repuestoOrdenId: line.id,
          idempotencyKey: input.idempotencyKey,
          requestHash: input.requestHash,
        },
      })
      await tx.workOrderRecordHistory.create({
        data: {
          ordenTrabajoId: order.id,
          tipo: 'REPUESTO',
          accion: existing ? 'ACTUALIZADO' : 'CREADO',
          registroId: line.id,
          usuarioId: userId,
          snapshot: snapshot({ ...(existing ? { anterior: existing } : {}), nuevo: line }),
        },
      })
      return {
        ...line,
        subtotal: decimalSubtotal(line.cantidad, line.precioUnitario),
        disponibilidad: {
          stockActual: part.stockActual.toString(),
          disponibleDespues: availability.availableAfter.toString(),
          precioVentaVigente: part.precioVenta.toString(),
          precioCatalogoCambio: false,
        },
      }
    })
    return { repuesto: result, duplicate: false }
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
      const duplicate = await prisma.ordenTrabajoRepuestoSolicitud.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: { repuestoOrden: true },
      })
      if (
        duplicate &&
        duplicate.repuestoOrden.ordenTrabajoId === orderId &&
        duplicate.requestHash === input.requestHash
      )
        return { repuesto: duplicate.repuestoOrden, duplicate: true }
    }
    throw error
  }
}

export async function editarRepuestoOrden(
  orderId: string,
  lineId: string,
  userId: string,
  expectedUpdatedAt: Date,
  input: Omit<PartFields, 'repuestoId'>,
  runner: Runner = transaction,
) {
  return runner(async (tx) => {
    await lockOrder(tx, orderId)
    const previous = await tx.ordenTrabajoRepuesto.findFirst({
      where: { id: lineId, ordenTrabajoId: orderId, activo: true, estadoInventario: 'PENDIENTE' },
    })
    if (!previous)
      throw new HttpError(
        404,
        'WORK_ORDER_PART_NOT_FOUND',
        'No se encontró el repuesto activo en esta orden.',
      )
    if (previous.fechaActualizacion.getTime() !== expectedUpdatedAt.getTime())
      throw new HttpError(
        409,
        'WORK_ORDER_PART_CHANGED',
        'El repuesto cambió. Actualiza la orden e inténtalo de nuevo.',
      )
    const part = await lockPart(tx, previous.repuestoId)
    validarCantidadRepuesto(previous.unidadMedidaHistorica, input.cantidad)
    const quantity = new Prisma.Decimal(input.cantidad)
    const availability = await assertAvailable(
      tx,
      orderId,
      previous.repuestoId,
      quantity,
      part.stockActual,
      previous.id,
    )
    const result = await tx.ordenTrabajoRepuesto.updateMany({
      where: {
        id: previous.id,
        ordenTrabajoId: orderId,
        activo: true,
        fechaActualizacion: expectedUpdatedAt,
      },
      data: {
        cantidad: quantity,
        observaciones: input.observaciones,
        usuarioActualizacionId: userId,
      },
    })
    if (result.count !== 1)
      throw new HttpError(
        409,
        'WORK_ORDER_PART_CHANGED',
        'El repuesto cambió. Actualiza la orden e inténtalo de nuevo.',
      )
    const updated = await tx.ordenTrabajoRepuesto.findUniqueOrThrow({ where: { id: previous.id } })
    await tx.workOrderRecordHistory.create({
      data: {
        ordenTrabajoId: orderId,
        tipo: 'REPUESTO',
        accion: 'ACTUALIZADO',
        registroId: updated.id,
        usuarioId: userId,
        snapshot: snapshot({ anterior: previous, nuevo: updated }),
      },
    })
    return {
      ...updated,
      subtotal: decimalSubtotal(updated.cantidad, updated.precioUnitario),
      disponibilidad: {
        stockActual: part.stockActual.toString(),
        disponibleDespues: availability.availableAfter.toString(),
        precioVentaVigente: part.precioVenta.toString(),
        precioCatalogoCambio: !part.precioVenta.equals(previous.precioUnitario),
      },
    }
  })
}

export async function retirarRepuestoOrden(
  orderId: string,
  lineId: string,
  userId: string,
  expectedUpdatedAt: Date,
  runner: Runner = transaction,
) {
  return runner(async (tx) => {
    await lockOrder(tx, orderId)
    const previous = await tx.ordenTrabajoRepuesto.findFirst({
      where: { id: lineId, ordenTrabajoId: orderId, activo: true, estadoInventario: 'PENDIENTE' },
    })
    if (!previous)
      throw new HttpError(
        404,
        'WORK_ORDER_PART_NOT_FOUND',
        'No se encontró el repuesto activo en esta orden.',
      )
    if (previous.fechaActualizacion.getTime() !== expectedUpdatedAt.getTime())
      throw new HttpError(
        409,
        'WORK_ORDER_PART_CHANGED',
        'El repuesto cambió. Actualiza la orden e inténtalo de nuevo.',
      )
    const now = new Date()
    const result = await tx.ordenTrabajoRepuesto.updateMany({
      where: {
        id: previous.id,
        ordenTrabajoId: orderId,
        activo: true,
        fechaActualizacion: expectedUpdatedAt,
      },
      data: {
        activo: false,
        estadoInventario: 'RETIRADO',
        fechaRetiro: now,
        usuarioActualizacionId: userId,
      },
    })
    if (result.count !== 1)
      throw new HttpError(
        409,
        'WORK_ORDER_PART_CHANGED',
        'El repuesto cambió. Actualiza la orden e inténtalo de nuevo.',
      )
    const removed = await tx.ordenTrabajoRepuesto.findUniqueOrThrow({ where: { id: previous.id } })
    await tx.workOrderRecordHistory.create({
      data: {
        ordenTrabajoId: orderId,
        tipo: 'REPUESTO',
        accion: 'RETIRADO',
        registroId: removed.id,
        usuarioId: userId,
        snapshot: snapshot({ anterior: previous, retirado: removed }),
      },
    })
    return { ...removed, subtotal: decimalSubtotal(removed.cantidad, removed.precioUnitario) }
  })
}

export function hashWorkOrderPartRequest(input: PartFields) {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex')
}
