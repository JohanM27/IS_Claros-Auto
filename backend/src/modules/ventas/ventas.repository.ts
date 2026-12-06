import { prisma } from '../../config/database.js'
import { Prisma } from '../../generated/prisma/client.js'
import type { FiltrosVentas } from './ventas.validation.js'

function dateBoundary(value: string, endExclusive = false) {
  const date = new Date(`${value}T00:00:00-06:00`)
  if (endExclusive) date.setUTCDate(date.getUTCDate() + 1)
  return date
}

function hondurasDate(value: Date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Tegucigalpa',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(value)
}

export function crearWhereVentas(filters: FiltrosVentas): Prisma.VentaWhereInput {
  const where: Prisma.VentaWhereInput = {}
  const AND: Prisma.VentaWhereInput[] = []
  if (filters.q) {
    AND.push({
      OR: [
        { numeroVenta: { contains: filters.q, mode: 'insensitive' } },
        { cliente: { is: { name: { contains: filters.q, mode: 'insensitive' } } } },
        { cliente: { is: { phone: { contains: filters.q, mode: 'insensitive' } } } },
        { ordenTrabajo: { is: { numeroOrden: { contains: filters.q, mode: 'insensitive' } } } },
      ],
    })
  }
  if (filters.tipoVenta) AND.push({ tipoVenta: filters.tipoVenta })
  if (filters.estado) AND.push({ estado: filters.estado })
  if (filters.fechaDesde || filters.fechaHasta) {
    const fechaCreacion: Prisma.DateTimeFilter = {}
    if (filters.fechaDesde) fechaCreacion.gte = dateBoundary(filters.fechaDesde)
    if (filters.fechaHasta) fechaCreacion.lt = dateBoundary(filters.fechaHasta, true)
    AND.push({ fechaCreacion })
  }
  if (AND.length) where.AND = AND
  return where
}

function serializeSale(row: {
  id: string
  numeroVenta: string
  tipoVenta: string
  estado: string
  moneda: string
  subtotal: Prisma.Decimal
  descuentoTotal: Prisma.Decimal
  impuestoTotal: Prisma.Decimal
  total: Prisma.Decimal
  observaciones: string | null
  fechaCreacion: Date
  fechaActualizacion: Date
  fechaConfirmacion: Date | null
  fechaAnulacion: Date | null
  motivoAnulacion: string | null
  snapshotFacturacion: Prisma.JsonValue | null
  cliente: { id: string; name: string; phone: string } | null
  ordenTrabajo: { id: string; numeroOrden: string; estado: string } | null
  usuarioRegistro: { userId: string; displayName: string | null }
}) {
  const snapshot =
    row.snapshotFacturacion &&
    typeof row.snapshotFacturacion === 'object' &&
    !Array.isArray(row.snapshotFacturacion)
      ? row.snapshotFacturacion
      : null
  const snapshotCustomer =
    snapshot?.cliente && typeof snapshot.cliente === 'object' && !Array.isArray(snapshot.cliente)
      ? snapshot.cliente
      : null
  return {
    id: row.id,
    numeroVenta: row.numeroVenta,
    tipoVenta: row.tipoVenta,
    estado: row.estado,
    estadoPago: null,
    moneda: row.moneda.trim(),
    subtotal: row.subtotal.toFixed(2),
    descuentoTotal: row.descuentoTotal.toFixed(2),
    impuestoTotal: row.impuestoTotal.toFixed(2),
    total: row.total.toFixed(2),
    observaciones: row.observaciones,
    fechaCreacion: row.fechaCreacion.toISOString(),
    fechaActualizacion: row.fechaActualizacion.toISOString(),
    fechaConfirmacion: row.fechaConfirmacion?.toISOString() ?? null,
    fechaAnulacion: row.fechaAnulacion?.toISOString() ?? null,
    motivoAnulacion: row.motivoAnulacion,
    snapshotFacturacion: row.snapshotFacturacion,
    cliente: snapshotCustomer ?? row.cliente,
    ordenTrabajo: row.ordenTrabajo,
    usuarioRegistro: row.usuarioRegistro,
  }
}

export async function listarVentas(filters: FiltrosVentas) {
  const where = crearWhereVentas(filters)
  const [total, rows] = await Promise.all([
    prisma.venta.count({ where }),
    prisma.venta.findMany({
      where,
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
      orderBy: [{ fechaCreacion: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        numeroVenta: true,
        tipoVenta: true,
        estado: true,
        moneda: true,
        subtotal: true,
        descuentoTotal: true,
        impuestoTotal: true,
        total: true,
        observaciones: true,
        fechaCreacion: true,
        fechaActualizacion: true,
        fechaConfirmacion: true,
        fechaAnulacion: true,
        motivoAnulacion: true,
        snapshotFacturacion: true,
        cliente: { select: { id: true, name: true, phone: true } },
        ordenTrabajo: { select: { id: true, numeroOrden: true, estado: true } },
        usuarioRegistro: { select: { userId: true, displayName: true } },
      },
    }),
  ])
  return {
    data: rows.map(serializeSale),
    pagination: {
      page: filters.page,
      pageSize: filters.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.pageSize)),
    },
  }
}

export async function consultarVenta(id: string, includeCosts: boolean) {
  const row = await prisma.venta.findUnique({
    where: { id },
    select: {
      id: true,
      numeroVenta: true,
      tipoVenta: true,
      estado: true,
      moneda: true,
      subtotal: true,
      descuentoTotal: true,
      impuestoTotal: true,
      total: true,
      observaciones: true,
      fechaCreacion: true,
      fechaActualizacion: true,
      fechaConfirmacion: true,
      fechaAnulacion: true,
      motivoAnulacion: true,
      snapshotFacturacion: true,
      cliente: { select: { id: true, name: true, phone: true, email: true } },
      ordenTrabajo: {
        select: {
          id: true,
          numeroOrden: true,
          estado: true,
          fechaIngreso: true,
          descripcionProblema: true,
          mecanicoResponsable: true,
          kilometraje: true,
          historialEstados: {
            where: { estadoNuevo: 'FINALIZADA' },
            orderBy: [{ fechaCambio: 'desc' }, { id: 'desc' }],
            take: 1,
            select: { fechaCambio: true },
          },
          cliente: { select: { id: true, name: true } },
          vehiculo: { select: { make: true, model: true, year: true, plate: true } },
        },
      },
      usuarioRegistro: { select: { userId: true, displayName: true } },
      detalles: {
        orderBy: [{ fechaCreacion: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          tipoDetalle: true,
          repuestoId: true,
          ordenTrabajoRepuestoId: true,
          trabajoRealizadoId: true,
          skuHistorico: true,
          descripcionHistorica: true,
          unidadMedidaHistorica: true,
          cantidad: true,
          precioUnitario: true,
          ...(includeCosts ? { costoUnitarioReferencia: true } : {}),
          descuento: true,
          impuesto: true,
          subtotal: true,
          fechaCreacion: true,
        },
      },
    },
  })
  if (!row) return null
  return {
    ...serializeSale(row),
    detalles: row.detalles.map((detail) => ({
      ...detail,
      cantidad: detail.cantidad.toFixed(3),
      precioUnitario: detail.precioUnitario.toFixed(2),
      ...(includeCosts
        ? { costoUnitarioReferencia: detail.costoUnitarioReferencia?.toFixed(2) ?? null }
        : {}),
      descuento: detail.descuento.toFixed(2),
      impuesto: detail.impuesto.toFixed(2),
      subtotal: detail.subtotal.toFixed(2),
      fechaCreacion: detail.fechaCreacion.toISOString(),
    })),
  }
}

function amount(value: Prisma.Decimal | null) {
  return (value ?? new Prisma.Decimal(0)).toFixed(2)
}

export async function consultarResumenVentas(now = new Date()) {
  const today = hondurasDate(now)
  const [year, month] = today.split('-')
  const todayStart = dateBoundary(today)
  const tomorrowStart = dateBoundary(today, true)
  const monthStart = dateBoundary(`${year}-${month}-01`)
  const confirmed = { estado: 'CONFIRMADA' as const }
  const [ventasConfirmadas, all, ventasHoy, todayAggregate, ventasMes, monthAggregate] =
    await Promise.all([
      prisma.venta.count({ where: confirmed }),
      prisma.venta.aggregate({ where: confirmed, _sum: { total: true } }),
      prisma.venta.count({
        where: { ...confirmed, fechaConfirmacion: { gte: todayStart, lt: tomorrowStart } },
      }),
      prisma.venta.aggregate({
        where: { ...confirmed, fechaConfirmacion: { gte: todayStart, lt: tomorrowStart } },
        _sum: { total: true },
      }),
      prisma.venta.count({ where: { ...confirmed, fechaConfirmacion: { gte: monthStart } } }),
      prisma.venta.aggregate({
        where: { ...confirmed, fechaConfirmacion: { gte: monthStart } },
        _sum: { total: true },
      }),
    ])
  return {
    ventasConfirmadas,
    totalVendido: amount(all._sum.total),
    ventasHoy,
    totalVendidoHoy: amount(todayAggregate._sum.total),
    ventasMes,
    totalVendidoMes: amount(monthAggregate._sum.total),
    totalCobrado: null,
    saldoPendiente: null,
    gananciaBrutaEstimada: null,
    pagosDisponibles: false as const,
    moneda: 'HNL' as const,
  }
}
