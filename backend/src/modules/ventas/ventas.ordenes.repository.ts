import { createHash } from 'node:crypto'
import { Prisma } from '../../generated/prisma/client.js'
import { prisma } from '../../config/database.js'
import { HttpError } from '../../utils/httpError.js'
import { calcularSubtotalDetalleVenta, sumarImportesVenta } from './ventas.monetario.js'
import { generarNumeroVenta } from './ventas.number.js'
import { consultarVenta } from './ventas.repository.js'
import type { FiltrosOrdenesPendientes } from './ventas.ordenes.validation.js'

const billingOrderInclude = {
  cliente: { select: { id: true, name: true, phone: true, email: true } },
  vehiculo: { select: { id: true, make: true, model: true, year: true, plate: true } },
  historialEstados: {
    where: { estadoNuevo: 'FINALIZADA' as const },
    orderBy: [{ fechaCambio: 'desc' as const }, { id: 'desc' as const }],
    take: 1,
    select: { fechaCambio: true },
  },
  trabajos: {
    where: { activo: true },
    orderBy: [{ fechaCreacion: 'asc' as const }, { id: 'asc' as const }],
    select: {
      id: true,
      nombre: true,
      descripcion: true,
      cantidad: true,
      precioUnitario: true,
    },
  },
  repuestos: {
    where: { activo: true },
    orderBy: [{ fechaCreacion: 'asc' as const }, { id: 'asc' as const }],
    select: {
      id: true,
      repuestoId: true,
      skuHistorico: true,
      nombreHistorico: true,
      unidadMedidaHistorica: true,
      cantidad: true,
      precioUnitario: true,
      costoUnitarioReferencia: true,
      estadoInventario: true,
      movimientosInventario: {
        orderBy: [{ fechaCreacion: 'asc' as const }, { id: 'asc' as const }],
        select: {
          id: true,
          tipoMovimiento: true,
          motivo: true,
          cantidad: true,
          costoUnitario: true,
          movimientoOrigenId: true,
        },
      },
    },
  },
  venta: { select: { id: true, numeroVenta: true, estado: true } },
} satisfies Prisma.WorkOrderInclude

type BillingOrder = Prisma.WorkOrderGetPayload<{ include: typeof billingOrderInclude }>
type BillingLine = {
  tipoDetalle: 'REPUESTO' | 'MANO_OBRA'
  repuestoId: string | null
  ordenTrabajoRepuestoId: string | null
  trabajoRealizadoId: string | null
  skuHistorico: string | null
  descripcionHistorica: string
  unidadMedidaHistorica: string | null
  cantidad: Prisma.Decimal
  precioUnitario: Prisma.Decimal
  costoUnitarioReferencia: Prisma.Decimal | null
  subtotal: Prisma.Decimal
}

function fail(status: number, code: string, message: string, details?: unknown): never {
  throw new HttpError(status, code, message, details)
}

function amount(values: Prisma.Decimal[]) {
  return sumarImportesVenta(values)
}

function snapshot(order: BillingOrder) {
  return {
    ordenTrabajoId: order.id,
    numeroOrden: order.numeroOrden,
    fechaIngreso: order.fechaIngreso.toISOString(),
    fechaFinalizacion: order.historialEstados[0]?.fechaCambio.toISOString() ?? null,
    mecanicoResponsable: order.mecanicoResponsable,
    kilometraje: order.kilometraje,
    observaciones: order.observaciones,
    cliente: order.cliente,
    vehiculo: order.vehiculo,
  }
}

function linesFor(order: BillingOrder): BillingLine[] {
  if (order.estado !== 'FINALIZADA')
    fail(409, 'WORK_ORDER_NOT_FINALIZED', 'Solo se pueden facturar órdenes finalizadas.')
  if (order.repuestos.some((line) => line.estadoInventario === 'PENDIENTE'))
    fail(
      409,
      'WORK_ORDER_PARTS_PENDING',
      'La orden tiene repuestos pendientes de confirmar o retirar.',
    )

  const parts: BillingLine[] = []
  for (const line of order.repuestos) {
    if (line.estadoInventario === 'RETIRADO') continue
    const consumedMovements = line.movimientosInventario.filter(
      (movement) => movement.motivo === 'CONSUMO_ORDEN_TRABAJO',
    )
    const returnMovements = line.movimientosInventario.filter(
      (movement) => movement.motivo === 'DEVOLUCION_ORDEN_TRABAJO',
    )
    const consumed = consumedMovements.reduce(
      (sum, movement) => sum.plus(movement.cantidad),
      new Prisma.Decimal(0),
    )
    const returned = returnMovements.reduce(
      (sum, movement) => sum.plus(movement.cantidad),
      new Prisma.Decimal(0),
    )
    if (
      !consumed.equals(line.cantidad) ||
      returned.greaterThan(consumed) ||
      (line.estadoInventario === 'DESCONTADO' && !returned.isZero()) ||
      (line.estadoInventario === 'DEVUELTO' && !returned.equals(consumed)) ||
      (line.estadoInventario === 'DEVUELTO_PARCIALMENTE' &&
        (returned.isZero() || !returned.lessThan(consumed)))
    )
      fail(
        409,
        'WORK_ORDER_PART_MOVEMENTS_INCONSISTENT',
        `No se puede facturar el repuesto ${line.skuHistorico}: sus movimientos no coinciden con el registro de la orden.`,
      )
    const net = consumed.minus(returned)
    if (net.isZero()) continue
    const historicalCost = consumedMovements[0]?.costoUnitario ?? line.costoUnitarioReferencia
    parts.push({
      tipoDetalle: 'REPUESTO',
      repuestoId: line.repuestoId,
      ordenTrabajoRepuestoId: line.id,
      trabajoRealizadoId: null,
      skuHistorico: line.skuHistorico,
      descripcionHistorica: line.nombreHistorico,
      unidadMedidaHistorica: line.unidadMedidaHistorica,
      cantidad: net,
      precioUnitario: line.precioUnitario,
      costoUnitarioReferencia: historicalCost,
      subtotal: calcularSubtotalDetalleVenta(net, line.precioUnitario),
    })
  }

  const labor: BillingLine[] = order.trabajos.map((work) => ({
    tipoDetalle: 'MANO_OBRA',
    repuestoId: null,
    ordenTrabajoRepuestoId: null,
    trabajoRealizadoId: work.id,
    skuHistorico: null,
    descripcionHistorica: work.descripcion?.trim()
      ? `${work.nombre}: ${work.descripcion.trim()}`
      : work.nombre,
    unidadMedidaHistorica: 'TRABAJO',
    cantidad: work.cantidad,
    precioUnitario: work.precioUnitario,
    costoUnitarioReferencia: null,
    subtotal: calcularSubtotalDetalleVenta(work.cantidad, work.precioUnitario),
  }))
  const lines = [...parts, ...labor]
  if (!lines.length || !amount(lines.map((line) => line.subtotal)).greaterThan(0))
    fail(409, 'WORK_ORDER_NOT_BILLABLE', 'La orden no tiene repuestos utilizados ni mano de obra cobrable.')
  return lines
}

function fingerprint(order: BillingOrder, lines: BillingLine[]) {
  const normalized = {
    snapshot: snapshot(order),
    status: order.estado,
    parts: order.repuestos.map((line) => ({
      id: line.id,
      state: line.estadoInventario,
      quantity: line.cantidad.toFixed(3),
      price: line.precioUnitario.toFixed(2),
      sku: line.skuHistorico,
      name: line.nombreHistorico,
      unit: line.unidadMedidaHistorica,
      costReference: line.costoUnitarioReferencia?.toFixed(2) ?? null,
      movements: line.movimientosInventario.map((movement) => ({
        id: movement.id,
        type: movement.tipoMovimiento,
        reason: movement.motivo,
        quantity: movement.cantidad.toFixed(3),
        cost: movement.costoUnitario?.toFixed(2) ?? null,
        origin: movement.movimientoOrigenId,
      })),
    })),
    work: order.trabajos.map((work) => ({
      id: work.id,
      name: work.nombre,
      description: work.descripcion,
      quantity: work.cantidad.toFixed(2),
      price: work.precioUnitario.toFixed(2),
    })),
    lines: lines.map((line) => ({
      type: line.tipoDetalle,
      workId: line.trabajoRealizadoId,
      partLineId: line.ordenTrabajoRepuestoId,
      quantity: line.cantidad.toFixed(3),
      price: line.precioUnitario.toFixed(2),
      subtotal: line.subtotal.toFixed(2),
    })),
  }
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex')
}

function serializePreview(order: BillingOrder, lines: BillingLine[], includeCosts: boolean) {
  const parts = lines.filter((line) => line.tipoDetalle === 'REPUESTO')
  const labor = lines.filter((line) => line.tipoDetalle === 'MANO_OBRA')
  const totalRepuestos = amount(parts.map((line) => line.subtotal))
  const totalManoObra = amount(labor.map((line) => line.subtotal))
  const total = totalRepuestos.plus(totalManoObra)
  return {
    orden: snapshot(order),
    estado: order.estado,
    venta: order.venta,
    detalles: lines.map((line) => ({
      tipoDetalle: line.tipoDetalle,
      ordenTrabajoRepuestoId: line.ordenTrabajoRepuestoId,
      trabajoRealizadoId: line.trabajoRealizadoId,
      skuHistorico: line.skuHistorico,
      descripcionHistorica: line.descripcionHistorica,
      unidadMedidaHistorica: line.unidadMedidaHistorica,
      cantidad: line.cantidad.toFixed(3),
      precioUnitario: line.precioUnitario.toFixed(2),
      ...(includeCosts && line.tipoDetalle === 'REPUESTO'
        ? { costoUnitarioReferencia: line.costoUnitarioReferencia?.toFixed(2) ?? null }
        : {}),
      subtotal: line.subtotal.toFixed(2),
    })),
    totalServicios: '0.00',
    totalManoObra: totalManoObra.toFixed(2),
    totalRepuestos: totalRepuestos.toFixed(2),
    subtotal: total.toFixed(2),
    total: total.toFixed(2),
    observaciones: order.observaciones,
    huellaVistaPrevia: fingerprint(order, lines),
    moneda: 'HNL' as const,
  }
}

function orderWhere(filters: FiltrosOrdenesPendientes): Prisma.WorkOrderWhereInput {
  const where: Prisma.WorkOrderWhereInput = {
    estado: 'FINALIZADA',
    venta: { is: null },
    repuestos: { none: { activo: true, estadoInventario: 'PENDIENTE' } },
    OR: [
      { trabajos: { some: { activo: true, cantidad: { gt: 0 }, precioUnitario: { gt: 0 } } } },
      { repuestos: { some: {
        activo: true,
        estadoInventario: { in: ['DESCONTADO', 'DEVUELTO_PARCIALMENTE'] },
        cantidad: { gt: 0 },
        precioUnitario: { gt: 0 },
      } } },
    ],
  }
  const and: Prisma.WorkOrderWhereInput[] = []
  if (filters.numeroOrden) and.push({ numeroOrden: { contains: filters.numeroOrden, mode: 'insensitive' } })
  if (filters.q) {
    and.push({
      OR: [
        { numeroOrden: { contains: filters.q, mode: 'insensitive' } },
        { cliente: { name: { contains: filters.q, mode: 'insensitive' } } },
        { vehiculo: { plate: { contains: filters.q, mode: 'insensitive' } } },
      ],
    })
  }
  if (filters.clienteId) and.push({ clienteId: filters.clienteId })
  if (filters.placa) and.push({ vehiculo: { plate: { contains: filters.placa, mode: 'insensitive' } } })
  if (filters.fechaDesde || filters.fechaHasta) {
    const fechaCambio: Prisma.DateTimeFilter = {}
    if (filters.fechaDesde) fechaCambio.gte = new Date(`${filters.fechaDesde}T00:00:00-06:00`)
    if (filters.fechaHasta) {
      const end = new Date(`${filters.fechaHasta}T00:00:00-06:00`)
      end.setUTCDate(end.getUTCDate() + 1)
      fechaCambio.lt = end
    }
    and.push({ historialEstados: { some: { estadoNuevo: 'FINALIZADA', fechaCambio } } })
  }
  if (and.length) where.AND = and
  return where
}

function mapPending(order: BillingOrder) {
  const lines = linesFor(order)
  const preview = serializePreview(order, lines, false)
  return {
    id: order.id,
    numeroOrden: order.numeroOrden,
    cliente: order.cliente,
    vehiculo: order.vehiculo,
    fechaIngreso: order.fechaIngreso.toISOString(),
    fechaFinalizacion: order.historialEstados[0]?.fechaCambio.toISOString() ?? null,
    mecanicoResponsable: order.mecanicoResponsable,
    totalRepuestos: preview.totalRepuestos,
    totalManoObra: preview.totalManoObra,
    total: preview.total,
    estadoFacturacion: 'PENDIENTE' as const,
  }
}

export async function listarOrdenesPendientesFacturacion(filters: FiltrosOrdenesPendientes) {
  const where = orderWhere(filters)
  const [total, orders] = await Promise.all([
    prisma.workOrder.count({ where }),
    prisma.workOrder.findMany({
      where,
      include: billingOrderInclude,
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      orderBy: [{ fechaIngreso: 'desc' }, { id: 'desc' }],
    }),
  ])
  return {
    data: orders.map(mapPending),
    pagination: {
      page: filters.page,
      pageSize: filters.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.pageSize)),
    },
  }
}

async function readOrder(id: string, transaction?: Prisma.TransactionClient) {
  const client = transaction ?? prisma
  return client.workOrder.findUnique({ where: { id }, include: billingOrderInclude })
}

export async function obtenerVistaPreviaOrden(ordenId: string, includeCosts: boolean) {
  const order = await readOrder(ordenId)
  if (!order) fail(404, 'WORK_ORDER_NOT_FOUND', 'No se encontró la orden de trabajo.')
  if (order.venta)
    fail(409, 'WORK_ORDER_ALREADY_BILLED', `Esta orden ya tiene la venta ${order.venta.numeroVenta}.`)
  const lines = linesFor(order)
  return serializePreview(order, lines, includeCosts)
}

export async function confirmarVentaDesdeOrden(
  ordenId: string,
  usuarioId: string,
  includeCosts: boolean,
  idempotencyKey: string,
  previewHash: string,
) {
  const requestHash = createHash('sha256')
    .update(JSON.stringify({ ordenId, previewHash }))
    .digest('hex')
  try {
    const saleId = await prisma.$transaction(
      async (tx) => {
        const prior = await tx.venta.findUnique({
          where: { claveIdempotenciaConfirmacion: idempotencyKey },
          select: { id: true, huellaSolicitudConfirmacion: true, ordenTrabajoId: true },
        })
        if (prior) {
          if (prior.huellaSolicitudConfirmacion !== requestHash || prior.ordenTrabajoId !== ordenId)
            fail(409, 'IDEMPOTENCY_KEY_REUSED', 'La clave ya se usó con datos diferentes.')
          return prior.id
        }

        await tx.$queryRaw`SELECT "id" FROM "WorkOrder" WHERE "id" = ${ordenId}::uuid FOR UPDATE`
        const order = await readOrder(ordenId, tx)
        if (!order) fail(404, 'WORK_ORDER_NOT_FOUND', 'No se encontró la orden de trabajo.')
        if (order.venta)
          fail(409, 'WORK_ORDER_ALREADY_BILLED', `Esta orden ya tiene la venta ${order.venta.numeroVenta}.`)
        const lines = linesFor(order)
        const currentHash = fingerprint(order, lines)
        if (currentHash !== previewHash)
          fail(
            409,
            'WORK_ORDER_PREVIEW_STALE',
            'La orden cambió desde que revisaste la vista previa. Actualízala antes de confirmar.',
          )

        const total = amount(lines.map((line) => line.subtotal))
        const sale = await tx.venta.create({
          data: {
            numeroVenta: await generarNumeroVenta(tx),
            tipoVenta: 'ORDEN_TRABAJO',
            ordenTrabajoId: order.id,
            clienteId: order.clienteId,
            usuarioRegistroId: usuarioId,
            estado: 'CONFIRMADA',
            subtotal: total,
            total,
            descuentoTotal: new Prisma.Decimal(0),
            impuestoTotal: new Prisma.Decimal(0),
            observaciones: order.observaciones,
            fechaConfirmacion: new Date(),
            snapshotFacturacion: snapshot(order),
            claveIdempotenciaConfirmacion: idempotencyKey,
            huellaSolicitudConfirmacion: requestHash,
            detalles: {
              create: lines.map((line) => ({
                tipoDetalle: line.tipoDetalle,
                repuestoId: line.repuestoId,
                ordenTrabajoRepuestoId: line.ordenTrabajoRepuestoId,
                trabajoRealizadoId: line.trabajoRealizadoId,
                skuHistorico: line.skuHistorico,
                descripcionHistorica: line.descripcionHistorica,
                unidadMedidaHistorica: line.unidadMedidaHistorica,
                cantidad: line.cantidad,
                precioUnitario: line.precioUnitario,
                costoUnitarioReferencia: line.costoUnitarioReferencia,
                subtotal: line.subtotal,
                descuento: new Prisma.Decimal(0),
                impuesto: new Prisma.Decimal(0),
              })),
            },
          },
          select: { id: true },
        })
        return sale.id
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    )
    return await consultarVentaFacturadaDesdeOrden(saleId, includeCosts)
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === 'P2034' || error.code === 'P2002')
    ) {
      const repeated = await prisma.venta.findUnique({
        where: { claveIdempotenciaConfirmacion: idempotencyKey },
        select: { id: true, ordenTrabajoId: true, huellaSolicitudConfirmacion: true },
      })
      if (repeated) {
        if (repeated.ordenTrabajoId !== ordenId || repeated.huellaSolicitudConfirmacion !== requestHash)
          fail(409, 'IDEMPOTENCY_KEY_REUSED', 'La clave ya se usó con datos diferentes.')
        return consultarVentaFacturadaDesdeOrden(repeated.id, includeCosts)
      }
      const sale = await prisma.venta.findUnique({ where: { ordenTrabajoId: ordenId }, select: { id: true } })
      if (sale) fail(409, 'WORK_ORDER_ALREADY_BILLED', 'Otra solicitud ya facturó esta orden.')
      fail(409, 'WORK_ORDER_BILLING_CONFLICT', 'La orden cambió durante la confirmación. Revisa e inténtalo de nuevo.')
    }
    throw error
  }
}

export async function consultarVentaFacturadaDesdeOrden(ventaId: string, includeCosts: boolean) {
  return consultarVenta(ventaId, includeCosts)
}

export async function obtenerVentaDeOrden(ordenId: string, includeCosts: boolean) {
  const sale = await prisma.venta.findUnique({ where: { ordenTrabajoId: ordenId }, select: { id: true } })
  if (!sale) return null
  return consultarVenta(sale.id, includeCosts)
}
