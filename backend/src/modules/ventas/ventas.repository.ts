import { prisma } from '../../config/database.js'
import { Prisma } from '../../generated/prisma/client.js'
import type { FiltrosVentas } from './ventas.validation.js'
import { calcularSaldoPendienteVenta } from './ventas.monetario.js'
import { sumarImportesVenta } from './ventas.monetario.js'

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
        ...(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(filters.q) ? [{ clienteId: filters.q }] : []),
        { cliente: { is: { name: { contains: filters.q, mode: 'insensitive' } } } },
        { cliente: { is: { phone: { contains: filters.q, mode: 'insensitive' } } } },
        { usuarioRegistro: { is: { displayName: { contains: filters.q, mode: 'insensitive' } } } },
        { ordenTrabajo: { is: { numeroOrden: { contains: filters.q, mode: 'insensitive' } } } },
        { ordenTrabajo: { is: { vehiculo: { is: { plate: { contains: filters.q, mode: 'insensitive' } } } } } },
        { detalles: { some: { OR: [
          { skuHistorico: { contains: filters.q, mode: 'insensitive' } },
          { descripcionHistorica: { contains: filters.q, mode: 'insensitive' } },
        ] } } },
        { operacionesCobro: { some: { numeroCobro: { contains: filters.q, mode: 'insensitive' } } } },
        { pagos: { some: { referencia: { contains: filters.q, mode: 'insensitive' } } } },
      ],
    })
  }
  if (filters.tipoVenta) AND.push({ tipoVenta: filters.tipoVenta })
  if (filters.estado) AND.push({ estado: filters.estado })
  if (filters.clienteId) AND.push({ clienteId: filters.clienteId })
  if (filters.vehiculoId) AND.push({ ordenTrabajo: { is: { vehiculo: { is: { id: filters.vehiculoId } } } } })
  if (filters.placa) AND.push({ ordenTrabajo: { is: { vehiculo: { is: { plate: { contains: filters.placa, mode: 'insensitive' } } } } } })
  if (filters.responsableId) AND.push({ usuarioRegistroId: filters.responsableId })
  if (filters.condicionPago) AND.push({ condicionPago: filters.condicionPago })
  if (filters.montoMin !== undefined || filters.montoMax !== undefined) {
    const total: Prisma.DecimalFilter = {}
    if (filters.montoMin !== undefined) total.gte = new Prisma.Decimal(filters.montoMin)
    if (filters.montoMax !== undefined) total.lte = new Prisma.Decimal(filters.montoMax)
    AND.push({ total })
  }
  if (filters.metodoPago || filters.fechaPagoDesde || filters.fechaPagoHasta) {
    const fechaRegistro: Prisma.DateTimeFilter = {}
    if (filters.fechaPagoDesde) fechaRegistro.gte = dateBoundary(filters.fechaPagoDesde)
    if (filters.fechaPagoHasta) fechaRegistro.lt = dateBoundary(filters.fechaPagoHasta, true)
    AND.push({ pagos: { some: {
      ...(filters.metodoPago ? { metodoPago: filters.metodoPago } : {}),
      ...(Object.keys(fechaRegistro).length ? { fechaRegistro } : {}),
    } } })
  }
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
  ordenTrabajo: { id: string; numeroOrden: string; estado: string; vehiculo?: { id?: string; plate?: string | null } } | null
  usuarioRegistro: { userId: string; displayName: string | null }
  pagos?: Array<{ monto: Prisma.Decimal }>
}) {
  const paid = sumarImportesVenta(row.pagos?.map((payment) => payment.monto) ?? [])
  const balance = calcularSaldoPendienteVenta(row.total, row.pagos?.map((payment) => payment.monto) ?? [])
  const percentage = row.total.isZero()
    ? new Prisma.Decimal(100)
    : paid.div(row.total).mul(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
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
    estadoPago: balance.isZero() ? 'PAGADO' : paid.isZero() ? 'PENDIENTE' : 'PAGO_PARCIAL',
    totalPagado: paid.toFixed(2),
    saldoPendiente: balance.toFixed(2),
    porcentajePagado: percentage.toFixed(2),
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
    cliente: row.cliente ?? snapshotCustomer,
    ordenTrabajo: row.ordenTrabajo,
    usuarioRegistro: row.usuarioRegistro,
  }
}

export async function listarVentas(filters: FiltrosVentas) {
  const where = crearWhereVentas(filters)
  const sortOrder = filters.orden ?? 'desc'
  const orderBy = [{ [filters.ordenarPor ?? 'fechaCreacion']: sortOrder }, { id: sortOrder }] as Prisma.VentaOrderByWithRelationInput[]
  let total: number
  let data: ReturnType<typeof serializeSale>[]
  if (filters.estadoPago) {
    const candidates = await prisma.venta.findMany({ where, select: { id: true, total: true, pagos: { select: { monto: true } } } })
    const matchingIds = candidates.filter((row) => estadoPagoVenta(row.total, row.pagos.map((payment) => payment.monto)) === filters.estadoPago).map((row) => row.id)
    total = matchingIds.length
    const rows = matchingIds.length ? await prisma.venta.findMany({
      where: { AND: [where, { id: { in: matchingIds } }] }, skip: (filters.page - 1) * filters.pageSize, take: filters.pageSize, orderBy,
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
        ordenTrabajo: { select: { id: true, numeroOrden: true, estado: true, vehiculo: { select: { id: true, plate: true } } } },
        usuarioRegistro: { select: { userId: true, displayName: true } },
        pagos: { select: { monto: true } },
      },
    }) : []
    data = rows.map(serializeSale)
  } else {
    const result = await Promise.all([
      prisma.venta.count({ where }),
      prisma.venta.findMany({ where, skip: (filters.page - 1) * filters.pageSize, take: filters.pageSize, orderBy, select: {
        id: true, numeroVenta: true, tipoVenta: true, estado: true, moneda: true, subtotal: true, descuentoTotal: true,
        impuestoTotal: true, total: true, observaciones: true, fechaCreacion: true, fechaActualizacion: true,
        fechaConfirmacion: true, fechaAnulacion: true, motivoAnulacion: true, snapshotFacturacion: true,
        cliente: { select: { id: true, name: true, phone: true } }, ordenTrabajo: { select: { id: true, numeroOrden: true, estado: true, vehiculo: { select: { id: true, plate: true } } } },
        usuarioRegistro: { select: { userId: true, displayName: true } }, pagos: { select: { monto: true } },
      } }),
    ])
    total = result[0]
    data = result[1].map(serializeSale)
  }
  return {
    data,
    pagination: {
      page: filters.page,
      pageSize: filters.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.pageSize)),
    },
  }
}

function estadoPagoVenta(total: Prisma.Decimal, pagos: Prisma.Decimal[]) {
  const paid = sumarImportesVenta(pagos)
  const balance = calcularSaldoPendienteVenta(total, pagos)
  return balance.isZero() ? 'PAGADO' : paid.isZero() ? 'PENDIENTE' : 'PAGO_PARCIAL'
}

export async function consultarResumenFiltradoVentas(filters: FiltrosVentas) {
  const where = crearWhereVentas(filters)
  const saleWhere = { AND: [where, { estado: 'CONFIRMADA' as const }] }
  const dateFilter: Prisma.DateTimeFilter = {}
  if (filters.fechaPagoDesde) dateFilter.gte = dateBoundary(filters.fechaPagoDesde)
  if (filters.fechaPagoHasta) dateFilter.lt = dateBoundary(filters.fechaPagoHasta, true)
  const paymentWhere: Prisma.PagoWhereInput = {
    venta: { is: saleWhere },
  }
  if (Object.keys(dateFilter).length) paymentWhere.fechaRegistro = dateFilter
  if (filters.metodoPago) paymentWhere.metodoPago = filters.metodoPago
  if (!filters.estadoPago) {
    const [groups, allPayments, payments] = await Promise.all([
      prisma.venta.groupBy({ by: ['estado'], where, _count: { _all: true }, _sum: { total: true } }),
      prisma.pago.aggregate({ where: { venta: { is: saleWhere } }, _sum: { monto: true } }),
      prisma.pago.aggregate({ where: paymentWhere, _sum: { monto: true }, _count: { id: true } }),
    ])
    const count = (estado: 'CONFIRMADA' | 'BORRADOR' | 'ANULADA') => groups.find((group) => group.estado === estado)?._count._all ?? 0
    const confirmedTotal = groups.find((group) => group.estado === 'CONFIRMADA')?._sum.total ?? new Prisma.Decimal(0)
    return {
      ventasEncontradas: groups.reduce((sum, group) => sum + group._count._all, 0),
      ventasConfirmadas: count('CONFIRMADA'),
      ventasBorrador: count('BORRADOR'),
      ventasAnuladas: count('ANULADA'),
      totalVentasConfirmadas: confirmedTotal.toFixed(2),
      saldoPendiente: confirmedTotal.minus(allPayments._sum.monto ?? 0).toFixed(2),
      cobrosEnPeriodo: Number(payments._count.id),
      totalCobradoEnPeriodo: (payments._sum.monto ?? new Prisma.Decimal(0)).toFixed(2),
      moneda: 'HNL' as const,
    }
  }
  const rows = await prisma.venta.findMany({ where, select: { id: true, estado: true, total: true, pagos: { select: { monto: true } } } })
  const selectedRows = rows.filter((row) => estadoPagoVenta(row.total, row.pagos.map((payment) => payment.monto)) === filters.estadoPago)
  const confirmed = selectedRows.filter((row) => row.estado === 'CONFIRMADA')
  paymentWhere.ventaId = { in: confirmed.map((row) => row.id) }
  const payments = await prisma.pago.aggregate({ where: paymentWhere, _sum: { monto: true }, _count: { id: true } })
  const confirmedTotal = confirmed.reduce((sum, row) => sum.plus(row.total), new Prisma.Decimal(0))
  const balance = confirmed.reduce((sum, row) => sum.plus(calcularSaldoPendienteVenta(row.total, row.pagos.map((payment) => payment.monto))), new Prisma.Decimal(0))
  return {
    ventasEncontradas: selectedRows.length,
    ventasConfirmadas: confirmed.length,
    ventasBorrador: selectedRows.filter((row) => row.estado === 'BORRADOR').length,
    ventasAnuladas: selectedRows.filter((row) => row.estado === 'ANULADA').length,
    totalVentasConfirmadas: confirmedTotal.toFixed(2),
    saldoPendiente: balance.toFixed(2),
    cobrosEnPeriodo: Number(payments._count.id),
    totalCobradoEnPeriodo: (payments._sum.monto ?? new Prisma.Decimal(0)).toFixed(2),
    moneda: 'HNL' as const,
  }
}

export async function exportarVentas(filters: FiltrosVentas, limit = 5000) {
  const where = crearWhereVentas(filters)
  const order = filters.orden ?? 'desc'
  const orderBy = [{ [filters.ordenarPor ?? 'fechaCreacion']: order }, { id: order }] as Prisma.VentaOrderByWithRelationInput[]
  const rows = await prisma.venta.findMany({ where, take: limit + 1, orderBy, select: {
    id: true, numeroVenta: true, tipoVenta: true, estado: true, moneda: true, total: true, fechaCreacion: true,
    fechaConfirmacion: true, condicionPago: true, fechaVencimiento: true,
    cliente: { select: { name: true, phone: true } }, ordenTrabajo: { select: { numeroOrden: true, vehiculo: { select: { plate: true } } } },
    usuarioRegistro: { select: { displayName: true } }, pagos: { select: { monto: true, metodoPago: true } },
  } })
  if (rows.length > limit) return { data: [], excedido: true, total: rows.length }
  const data = rows.filter((row) => !filters.estadoPago || estadoPagoVenta(row.total, row.pagos.map((payment) => payment.monto)) === filters.estadoPago).map((row) => {
    const paid = sumarImportesVenta(row.pagos.map((payment) => payment.monto))
    return {
      numeroVenta: row.numeroVenta, fecha: row.fechaCreacion.toISOString(), confirmada: row.fechaConfirmacion?.toISOString() ?? '',
      tipo: row.tipoVenta, estado: row.estado, cliente: row.cliente?.name ?? 'Sin cliente', telefono: row.cliente?.phone ?? '',
      orden: row.ordenTrabajo?.numeroOrden ?? '', placa: row.ordenTrabajo?.vehiculo.plate ?? '',
      responsable: row.usuarioRegistro.displayName ?? 'Empleado', condicionPago: row.condicionPago,
      estadoPago: estadoPagoVenta(row.total, row.pagos.map((payment) => payment.monto)), total: row.total.toFixed(2),
      pagado: paid.toFixed(2), saldo: calcularSaldoPendienteVenta(row.total, row.pagos.map((payment) => payment.monto)).toFixed(2),
      metodosPago: [...new Set(row.pagos.map((payment) => payment.metodoPago))].join(', '), moneda: row.moneda.trim(),
    }
  })
  return { data, excedido: false, total: data.length }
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
      pagos: { select: { monto: true } },
      operacionesCobro: {
        orderBy: [{ fechaRegistro: 'desc' }, { id: 'desc' }],
        include: {
          usuarioRegistro: { select: { userId: true, displayName: true } },
          pagos: {
            orderBy: [{ numeroPago: 'asc' }],
            include: { usuarioRegistro: { select: { userId: true, displayName: true } } },
          },
        },
      },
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
    historialPagos: [...row.operacionesCobro].sort((a, b) => a.numeroCobro.localeCompare(b.numeroCobro)).map((operation, index, operations) => ({
      id: operation.id,
      numeroCobro: operation.numeroCobro,
      totalCobrado: sumarImportesVenta(operation.pagos.map((payment) => payment.monto)).toFixed(2),
      saldoAnterior: calcularSaldoPendienteVenta(row.total, operations.slice(0, index).flatMap((item) => item.pagos.map((payment) => payment.monto))).toFixed(2),
      saldoPosterior: calcularSaldoPendienteVenta(row.total, operations.slice(0, index + 1).flatMap((item) => item.pagos.map((payment) => payment.monto))).toFixed(2),
      fechaRegistro: operation.fechaRegistro.toISOString(),
      efectivoRecibido: operation.efectivoRecibido.toFixed(2),
      cambioEntregado: operation.cambioEntregado.toFixed(2),
      observaciones: operation.observaciones,
      usuarioRegistro: operation.usuarioRegistro,
      pagos: operation.pagos.map((payment) => ({
        id: payment.id,
        metodoPago: payment.metodoPago,
        monto: payment.monto.toFixed(2),
        referencia: payment.referencia,
        entidadBancaria: payment.entidadBancaria,
        observaciones: payment.observaciones,
        fechaRegistro: payment.fechaRegistro.toISOString(),
        usuarioRegistro: payment.usuarioRegistro,
      })),
    })).reverse(),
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

export async function consultarResumenVentas(includeFinancials = false, now = new Date()) {
  const today = hondurasDate(now)
  const [year, month] = today.split('-')
  const todayStart = dateBoundary(today)
  const tomorrowStart = dateBoundary(today, true)
  const monthStart = dateBoundary(`${year}-${month}-01`)
  const confirmed = { estado: 'CONFIRMADA' as const }
  const [
    ventasConfirmadas,
    all,
    ventasHoy,
    todayAggregate,
    ventasMes,
    monthAggregate,
    paid,
    paidToday,
    paidMonth,
    balanceRows,
    paidByMethodToday,
    paidByMethodMonth,
  ] = await Promise.all([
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
      prisma.pago.aggregate({ _sum: { monto: true } }),
      prisma.pago.aggregate({ where: { fechaRegistro: { gte: todayStart, lt: tomorrowStart } }, _sum: { monto: true } }),
      prisma.pago.aggregate({ where: { fechaRegistro: { gte: monthStart } }, _sum: { monto: true } }),
      prisma.$queryRaw<Array<{ saldo: Prisma.Decimal | null; pagadas: bigint; pendientes: bigint }>>`
        SELECT COALESCE(SUM(GREATEST(v."total" - COALESCE(p.total_pagado, 0), 0)), 0) AS saldo,
               COUNT(*) FILTER (WHERE COALESCE(p.total_pagado, 0) >= v."total") AS pagadas,
               COUNT(*) FILTER (WHERE COALESCE(p.total_pagado, 0) < v."total") AS pendientes
        FROM "Venta" v
        LEFT JOIN (SELECT "ventaId", SUM("monto") AS total_pagado FROM "Pago" GROUP BY "ventaId") p
          ON p."ventaId" = v."id"
        WHERE v."estado" = 'CONFIRMADA'
      `,
      includeFinancials
        ? prisma.pago.groupBy({
            by: ['metodoPago'],
            where: { fechaRegistro: { gte: todayStart, lt: tomorrowStart } },
            _sum: { monto: true },
          })
        : Promise.resolve([]),
      includeFinancials
        ? prisma.pago.groupBy({
            by: ['metodoPago'],
            where: { fechaRegistro: { gte: monthStart } },
            _sum: { monto: true },
          })
        : Promise.resolve([]),
    ])
  const paymentMethodTotals = (rows: typeof paidByMethodToday) =>
    Object.fromEntries(
      (['EFECTIVO', 'TARJETA_DEBITO', 'TARJETA_CREDITO', 'TRANSFERENCIA_BANCARIA'] as const).map(
        (method) => [
          method,
          amount(rows.find((row) => row.metodoPago === method)?._sum.monto ?? null),
        ],
      ),
    )
  return {
    ventasConfirmadas,
    totalVendido: amount(all._sum.total),
    ventasHoy,
    totalVendidoHoy: amount(todayAggregate._sum.total),
    ventasMes,
    totalVendidoMes: amount(monthAggregate._sum.total),
    totalCobrado: includeFinancials ? amount(paid._sum.monto) : null,
    saldoPendiente: includeFinancials ? (balanceRows[0]?.saldo ?? new Prisma.Decimal(0)).toFixed(2) : null,
    ventasPagadas: includeFinancials ? Number(balanceRows[0]?.pagadas ?? 0) : null,
    ventasPendientesPago: includeFinancials ? Number(balanceRows[0]?.pendientes ?? 0) : null,
    totalCobradoHoy: includeFinancials ? amount(paidToday._sum.monto) : null,
    totalCobradoMes: includeFinancials ? amount(paidMonth._sum.monto) : null,
    pagosPorMetodoHoy: includeFinancials ? paymentMethodTotals(paidByMethodToday) : null,
    pagosPorMetodoMes: includeFinancials ? paymentMethodTotals(paidByMethodMonth) : null,
    gananciaBrutaEstimada: null,
    pagosDisponibles: true as const,
    resumenFinancieroDisponible: includeFinancials,
    moneda: 'HNL' as const,
  }
}
