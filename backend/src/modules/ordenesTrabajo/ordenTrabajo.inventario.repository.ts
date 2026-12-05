import { createHash } from 'node:crypto'
import { prisma } from '../../config/database.js'
import {
  Prisma,
  type TipoOperacionInventarioOrden,
  type WorkOrderStatus,
} from '../../generated/prisma/client.js'
import { HttpError } from '../../utils/httpError.js'
import { registrarMovimiento } from '../inventario/movimientos.repository.js'
import { permiteFracciones } from '../inventario/existencias.js'

type Runner = <T>(operation: (tx: Prisma.TransactionClient) => Promise<T>) => Promise<T>
type DuplicateOperationResult = {
  duplicate: true
  movimientos: Array<{
    id: string
    repuestoOrdenId: string | null
    tipoMovimiento: string
    cantidad: Prisma.Decimal
  }>
}
type OperationResult<T> = ({ duplicate: false } & T) | DuplicateOperationResult
const transaction: Runner = async (operation) =>
  prisma.$transaction(operation, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
const closed: WorkOrderStatus[] = ['FINALIZADA', 'CANCELADA']

async function lockOrder(tx: Prisma.TransactionClient, orderId: string) {
  await tx.$queryRaw`SELECT "id" FROM "WorkOrder" WHERE "id" = ${orderId}::uuid FOR UPDATE`
  const order = await tx.workOrder.findUnique({
    where: { id: orderId },
    select: { id: true, numeroOrden: true, estado: true },
  })
  if (!order) throw new HttpError(404, 'WORK_ORDER_NOT_FOUND', 'No se encontró la orden de trabajo.')
  return order
}

function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function conflict(code: string, message: string, details?: unknown): never {
  throw new HttpError(409, code, message, details)
}

async function getPriorOperation(
  tx: Prisma.TransactionClient,
  input: { orderId: string; userId: string; type: TipoOperacionInventarioOrden; key: string; hash: string },
) {
  const prior = await tx.operacionInventarioOrden.findUnique({
    where: { idempotencyKey: input.key },
  })
  if (!prior) return null
  if (
    prior.ordenTrabajoId !== input.orderId ||
    prior.tipo !== input.type ||
    prior.requestHash !== input.hash
  )
    conflict('IDEMPOTENCY_KEY_REUSED', 'La clave ya se usó con una operación diferente.')
  return tx.movimientoInventario.findMany({
    where: { operacionId: prior.id },
    select: { id: true, repuestoOrdenId: true, tipoMovimiento: true, cantidad: true },
  })
}

async function getCommittedDuplicate(input: {
  orderId: string
  type: TipoOperacionInventarioOrden
  key: string
  requestHash: string
}) {
  const prior = await prisma.operacionInventarioOrden.findUnique({
    where: { idempotencyKey: input.key },
  })
  if (!prior) return null
  if (
    prior.ordenTrabajoId !== input.orderId ||
    prior.tipo !== input.type ||
    prior.requestHash !== input.requestHash
  )
    conflict('IDEMPOTENCY_KEY_REUSED', 'La clave ya se usó con una operación diferente.')
  const movimientos = await prisma.movimientoInventario.findMany({
    where: { operacionId: prior.id },
    select: { id: true, repuestoOrdenId: true, tipoMovimiento: true, cantidad: true },
  })
  return { duplicate: true, movimientos }
}

async function createOperation(
  tx: Prisma.TransactionClient,
  input: {
    orderId: string
    userId: string
    type: TipoOperacionInventarioOrden
    key: string
    hash: string
  },
) {
  return tx.operacionInventarioOrden.create({
    data: {
      ordenTrabajoId: input.orderId,
      usuarioId: input.userId,
      tipo: input.type,
      idempotencyKey: input.key,
      requestHash: input.hash,
    },
  })
}

async function lockProducts(tx: Prisma.TransactionClient, productIds: string[]) {
  const uniqueIds = [...new Set(productIds)].sort()
  if (uniqueIds.length === 0) return []
  await tx.$queryRaw`SELECT "id" FROM "Repuesto" WHERE "id" IN (${Prisma.join(uniqueIds.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY "id" FOR UPDATE`
  return tx.repuesto.findMany({
    where: { id: { in: uniqueIds } },
    include: { categoria: { select: { activo: true } } },
  })
}

function serializeQuantity(value: Prisma.Decimal) {
  return value.toFixed(3)
}

function validateQuantity(unit: string, value: Prisma.Decimal) {
  if (!value.greaterThan(0))
    throw new HttpError(400, 'INVALID_PART_QUANTITY', 'La cantidad debe ser mayor que cero.')
  if (!permiteFracciones(unit) && !value.isInteger())
    throw new HttpError(400, 'FRACTIONAL_QUANTITY_NOT_ALLOWED', 'La unidad requiere cantidades enteras.')
}

async function withOperation<T>(
  input: {
    orderId: string
    userId: string
    type: TipoOperacionInventarioOrden
    key: string
    requestHash: string
  },
  run: (
    tx: Prisma.TransactionClient,
    order: { id: string; numeroOrden: string; estado: WorkOrderStatus },
    operationId: string,
  ) => Promise<T>,
  runner: Runner = transaction,
): Promise<OperationResult<T>> {
  try {
    return await runner(async (tx) => {
      const order = await lockOrder(tx, input.orderId)
      const prior = await getPriorOperation(tx, {
        orderId: input.orderId,
        userId: input.userId,
        type: input.type,
        key: input.key,
        hash: input.requestHash,
      })
      if (prior) return { duplicate: true, movimientos: prior }
      if (closed.includes(order.estado))
        throw new HttpError(409, 'WORK_ORDER_CLOSED', 'La orden finalizada o cancelada es de solo lectura.')
      const operation = await createOperation(tx, {
        orderId: input.orderId,
        userId: input.userId,
        type: input.type,
        key: input.key,
        hash: input.requestHash,
      })
      const result = await run(tx, order, operation.id)
      return { duplicate: false, ...result }
    })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
      const duplicate = await getCommittedDuplicate({
        orderId: input.orderId,
        type: input.type,
        key: input.key,
        requestHash: input.requestHash,
      })
      if (duplicate) return duplicate
      conflict('INVENTORY_CHANGED_CONCURRENTLY', 'Las existencias cambiaron. Actualiza e inténtalo de nuevo.')
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
      conflict('IDEMPOTENCY_KEY_REUSED', 'La clave ya se usó con una operación diferente.')
    throw error
  }
}

async function consumePendingLines(
  tx: Prisma.TransactionClient,
  order: { id: string; numeroOrden: string },
  operationId: string,
  userId: string,
  lineIds?: string[],
) {
  const lines = await tx.ordenTrabajoRepuesto.findMany({
    where: {
      ordenTrabajoId: order.id,
      activo: true,
      estadoInventario: 'PENDIENTE',
      ...(lineIds ? { id: { in: lineIds } } : {}),
    },
    orderBy: [{ repuestoId: 'asc' }, { id: 'asc' }],
  })
  if (lineIds && lines.length !== lineIds.length)
    throw new HttpError(404, 'WORK_ORDER_PART_NOT_PENDING', 'El repuesto no está pendiente en esta orden.')
  if (lines.length === 0)
    conflict('NO_PENDING_WORK_ORDER_PARTS', 'La orden no tiene repuestos pendientes de confirmar.')

  const products = await lockProducts(tx, lines.map((line) => line.repuestoId))
  const byId = new Map(products.map((product) => [product.id, product]))
  const insufficient: Array<Record<string, string>> = []
  for (const line of lines) {
    const product = byId.get(line.repuestoId)
    if (!product || !product.activo || !product.categoria.activo)
      conflict('PRODUCT_INACTIVE', `El repuesto ${line.nombreHistorico} ya no está activo.`)
    const requested = line.cantidad
    validateQuantity(product.unidadMedida, requested)
    if (requested.greaterThan(product.stockActual)) {
      insufficient.push({
        producto: line.nombreHistorico,
        sku: line.skuHistorico,
        cantidadSolicitada: requested.toString(),
        cantidadDisponible: product.stockActual.toString(),
        cantidadFaltante: requested.minus(product.stockActual).toString(),
      })
    }
  }
  if (insufficient.length > 0)
    conflict(
      'INSUFFICIENT_STOCK',
      'No se confirmó ningún repuesto porque el stock disponible no cubre toda la operación.',
      { productos: insufficient },
    )

  const movements = []
  for (const line of lines) {
    const product = byId.get(line.repuestoId)!
    const movement = await registrarMovimiento(
      'SALIDA',
      {
        repuestoId: product.id,
        cantidad: serializeQuantity(line.cantidad),
        motivo: 'CONSUMO_ORDEN_TRABAJO',
        referencia: order.numeroOrden,
        observaciones: line.observaciones,
        claveIdempotencia: movementKey(operationId, line.id, 'salida'),
      },
      userId,
      tx,
      { repuestoOrdenId: line.id, operacionId: operationId },
    )
    const updated = await tx.ordenTrabajoRepuesto.updateMany({
      where: { id: line.id, estadoInventario: 'PENDIENTE', activo: true },
      data: { estadoInventario: 'DESCONTADO', usuarioActualizacionId: userId },
    })
    if (updated.count !== 1) conflict('WORK_ORDER_PART_CHANGED', 'El repuesto cambió durante la confirmación.')
    await tx.workOrderRecordHistory.create({
      data: {
        ordenTrabajoId: order.id,
        tipo: 'REPUESTO',
        accion: 'ACTUALIZADO',
        registroId: line.id,
        usuarioId: userId,
        snapshot: {
          anterior: { estadoInventario: 'PENDIENTE' },
          nuevo: { estadoInventario: 'DESCONTADO', movimientoInventarioId: String(movement.id) },
        },
      },
    })
    movements.push(movement)
  }
  return { movimientos: movements }
}

function movementKey(operationKey: string, lineId: string, kind: string) {
  const bytes = createHash('sha256').update(`${operationKey}:${lineId}:${kind}`).digest().subarray(0, 16)
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = bytes.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function confirmarRepuestoOrden(
  orderId: string,
  lineId: string,
  userId: string,
  idempotencyKey: string,
  runner?: Runner,
) {
  return withOperation(
    {
      orderId,
      userId,
      type: 'CONFIRMAR',
      key: idempotencyKey,
      requestHash: hash({ type: 'CONFIRMAR', orderId, lineId }),
    },
    async (tx, order, operationId) => {
      const line = await tx.ordenTrabajoRepuesto.findFirst({
        where: { id: lineId, ordenTrabajoId: order.id, activo: true, estadoInventario: 'PENDIENTE' },
      })
      if (!line)
        throw new HttpError(404, 'WORK_ORDER_PART_NOT_PENDING', 'El repuesto no está pendiente en esta orden.')
      const output = await consumePendingLines(tx, order, operationId, userId, [line.id])
      return { movimientos: output.movimientos }
    },
    runner,
  )
}

export function confirmarRepuestosPendientes(
  orderId: string,
  userId: string,
  idempotencyKey: string,
  runner?: Runner,
) {
  return withOperation(
    {
      orderId,
      userId,
      type: 'CONFIRMAR',
      key: idempotencyKey,
      requestHash: hash({ type: 'CONFIRMAR_PENDIENTES', orderId }),
    },
    (tx, order, operationId) => consumePendingLines(tx, order, operationId, userId),
    runner,
  )
}

export async function devolverRepuestoOrden(
  orderId: string,
  lineId: string,
  userId: string,
  input: { cantidad: string; motivo: string; observaciones: string | null; idempotencyKey: string },
  runner?: Runner,
) {
  const requestHash = hash({
    type: 'DEVOLVER',
    orderId,
    lineId,
    cantidad: input.cantidad,
    motivo: input.motivo.trim(),
    observaciones: input.observaciones,
  })
  return withOperation(
    { orderId, userId, type: 'DEVOLVER', key: input.idempotencyKey, requestHash },
    async (tx, order, operationId) => {
      const line = await tx.ordenTrabajoRepuesto.findFirst({
        where: {
          id: lineId,
          ordenTrabajoId: order.id,
          activo: true,
          estadoInventario: { in: ['DESCONTADO', 'DEVUELTO_PARCIALMENTE'] },
        },
        include: { movimientosInventario: true },
      })
      if (!line)
        throw new HttpError(404, 'WORK_ORDER_PART_NOT_RETURNABLE', 'El repuesto no tiene unidades para devolver.')
      const products = await lockProducts(tx, [line.repuestoId])
      const product = products[0]
      if (!product || !product.activo || !product.categoria.activo)
        conflict('PRODUCT_INACTIVE', 'El producto ya no está activo y no admite devoluciones al inventario.')
      const quantity = new Prisma.Decimal(input.cantidad)
      validateQuantity(product.unidadMedida, quantity)
      const original = line.movimientosInventario.find(
        (movement) => movement.motivo === 'CONSUMO_ORDEN_TRABAJO',
      )
      if (!original)
        conflict('WORK_ORDER_PART_MOVEMENT_MISSING', 'No se encontró el movimiento de salida original.')
      const returned = line.movimientosInventario
        .filter((movement) => movement.motivo === 'DEVOLUCION_ORDEN_TRABAJO')
        .reduce((sum, movement) => sum.plus(movement.cantidad), new Prisma.Decimal(0))
      const remaining = original.cantidad.minus(returned)
      if (quantity.greaterThan(remaining))
        conflict('RETURN_QUANTITY_EXCEEDED', 'La cantidad supera lo descontado que aún no se ha devuelto.', {
          cantidadMaxima: remaining.toString(),
        })
      const note = [input.motivo.trim(), input.observaciones?.trim()].filter(Boolean).join(' — ')
      const movement = await registrarMovimiento(
        'ENTRADA',
        {
          repuestoId: product.id,
          cantidad: serializeQuantity(quantity),
          motivo: 'DEVOLUCION_ORDEN_TRABAJO',
          referencia: order.numeroOrden,
          observaciones: note,
          movimientoOrigenId: original.id,
          claveIdempotencia: movementKey(input.idempotencyKey, line.id, 'devolucion'),
          costoUnitario: original.costoUnitario?.toString() ?? null,
        },
        userId,
        tx,
        { repuestoOrdenId: line.id, operacionId: operationId },
      )
      const afterReturned = returned.plus(quantity)
      const state = afterReturned.equals(original.cantidad) ? 'DEVUELTO' : 'DEVUELTO_PARCIALMENTE'
      await tx.ordenTrabajoRepuesto.update({
        where: { id: line.id },
        data: { estadoInventario: state, usuarioActualizacionId: userId },
      })
      await tx.workOrderRecordHistory.create({
        data: {
          ordenTrabajoId: order.id,
          tipo: 'REPUESTO',
          accion: 'ACTUALIZADO',
          registroId: line.id,
          usuarioId: userId,
          snapshot: {
            estadoAnterior: line.estadoInventario,
            estadoNuevo: state,
            cantidadDevueltaEnOperacion: quantity.toString(),
            movimientoInventarioId: String(movement.id),
            motivo: input.motivo.trim(),
          },
        },
      })
      return { movimientos: [movement] }
    },
    runner,
  )
}

export async function listarMovimientosInventarioOrden(orderId: string, includeCosts = false) {
  const order = await prisma.workOrder.findUnique({
    where: { id: orderId },
    select: { id: true },
  })
  if (!order) throw new HttpError(404, 'WORK_ORDER_NOT_FOUND', 'No se encontró la orden de trabajo.')
  const rows = await prisma.movimientoInventario.findMany({
    where: { repuestoOrden: { is: { ordenTrabajoId: orderId } } },
    orderBy: [{ fechaCreacion: 'desc' }, { id: 'desc' }],
    include: {
      repuesto: { select: { sku: true, nombre: true, unidadMedida: true } },
      usuario: { select: { userId: true, displayName: true } },
      movimientoOrigen: { select: { id: true } },
      repuestoOrden: { select: { id: true, ordenTrabajo: { select: { numeroOrden: true } } } },
    },
  })
  return rows.map((row) => ({
    id: row.id,
    repuestoOrdenId: row.repuestoOrdenId,
    producto: row.repuesto.nombre,
    sku: row.repuesto.sku,
    unidadMedida: row.repuesto.unidadMedida,
    tipoMovimiento: row.tipoMovimiento,
    motivo: row.motivo,
    cantidad: row.cantidad.toString(),
    stockAnterior: row.stockAnterior.toString(),
    stockPosterior: row.stockPosterior.toString(),
    usuario: row.usuario,
    referencia: row.referencia,
    movimientoOrigenId: row.movimientoOrigenId,
    numeroOrden: row.repuestoOrden?.ordenTrabajo.numeroOrden ?? null,
    estado: 'APLICADO' as const,
    fechaCreacion: row.fechaCreacion,
    ...(includeCosts
      ? {
          costoUnitario: row.costoUnitario?.toString() ?? null,
          costoTotal: row.costoTotal?.toString() ?? null,
          costoEstimado: row.costoEstimado,
        }
      : {}),
  }))
}
