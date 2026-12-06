import { Prisma } from '../../generated/prisma/client.js'
import { prisma } from '../../config/database.js'
import type { DocumentoSnapshot } from './documentos.pdf.js'

const defaultName = 'Claros Auto'
const configId = 'TALLER'
const legal = 'Documento interno de control. No es factura fiscal ni comprobante fiscal autorizado.'

function taller(
  config: {
    nombre: string
    rtn: string | null
    direccion: string | null
    telefono: string | null
    correo: string | null
    mensajePie: string | null
  } | null,
) {
  return (
    config ?? {
      nombre: defaultName,
      rtn: null,
      direccion: null,
      telefono: null,
      correo: null,
      mensajePie: null,
    }
  )
}

function documentSnapshot(content: Prisma.JsonValue) {
  return content as unknown as DocumentoSnapshot
}

function money(value: Prisma.Decimal) {
  return value.toFixed(2)
}

function reference(value: string | null) {
  if (!value) return null
  const digits = value.replace(/\D/g, '')
  return digits.length >= 12 ? `••••${digits.slice(-4)}` : value
}

async function existingDocument(where: { ventaId?: string; operacionCobroId?: string }) {
  const row = await prisma.documentoComercial.findFirst({
    where,
    orderBy: [{ fechaCreacion: 'asc' }, { id: 'asc' }],
    select: { id: true, tipo: true, contenido: true, fechaCreacion: true },
  })
  return row ? { ...row, contenido: documentSnapshot(row.contenido) } : null
}

export async function consultarConfiguracionComercial() {
  return prisma.configuracionComercial.findUnique({
    where: { id: configId },
    select: {
      nombre: true,
      rtn: true,
      direccion: true,
      telefono: true,
      correo: true,
      mensajePie: true,
      actualizadoEn: true,
    },
  })
}

export async function guardarConfiguracionComercial(
  input: {
    nombre: string
    rtn?: string | null
    direccion?: string | null
    telefono?: string | null
    correo?: string | null
    mensajePie?: string | null
  },
  usuarioId: string,
) {
  return prisma.configuracionComercial.upsert({
    where: { id: configId },
    create: {
      id: configId,
      nombre: input.nombre,
      rtn: input.rtn ?? null,
      direccion: input.direccion ?? null,
      telefono: input.telefono ?? null,
      correo: input.correo ?? null,
      mensajePie: input.mensajePie ?? null,
      actualizadoPor: usuarioId,
    },
    update: {
      nombre: input.nombre,
      rtn: input.rtn ?? null,
      direccion: input.direccion ?? null,
      telefono: input.telefono ?? null,
      correo: input.correo ?? null,
      mensajePie: input.mensajePie ?? null,
      actualizadoPor: usuarioId,
    },
    select: {
      nombre: true,
      rtn: true,
      direccion: true,
      telefono: true,
      correo: true,
      mensajePie: true,
      actualizadoEn: true,
    },
  })
}

async function storeDocument(input: {
  tipo: 'COMPROBANTE_VENTA' | 'COMPROBANTE_COBRO' | 'ESTADO_CUENTA'
  ventaId?: string
  operacionCobroId?: string
  creadoPor: string
  contenido: DocumentoSnapshot
}) {
  const existing =
    input.tipo === 'ESTADO_CUENTA'
      ? null
      : await existingDocument({ ventaId: input.ventaId, operacionCobroId: input.operacionCobroId })
  if (existing) return existing
  try {
    const row = await prisma.documentoComercial.create({
      data: {
        tipo: input.tipo,
        ventaId: input.ventaId,
        operacionCobroId: input.operacionCobroId,
        creadoPor: input.creadoPor,
        contenido: input.contenido as Prisma.InputJsonValue,
      },
      select: { id: true, tipo: true, contenido: true, fechaCreacion: true },
    })
    return { ...row, contenido: documentSnapshot(row.contenido) }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const repeated = await existingDocument({
        ventaId: input.ventaId,
        operacionCobroId: input.operacionCobroId,
      })
      if (repeated) return repeated
    }
    throw error
  }
}

function shortDate(value: Date) {
  return new Intl.DateTimeFormat('es-HN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'America/Tegucigalpa',
  }).format(value)
}

export async function generarComprobanteVenta(ventaId: string, usuarioId: string) {
  const existing = await existingDocument({ ventaId })
  if (existing) return existing
  const [sale, config] = await Promise.all([
    prisma.venta.findUnique({
      where: { id: ventaId },
      select: {
        id: true,
        numeroVenta: true,
        estado: true,
        moneda: true,
        subtotal: true,
        descuentoTotal: true,
        impuestoTotal: true,
        total: true,
        fechaConfirmacion: true,
        fechaCreacion: true,
        observaciones: true,
        cliente: { select: { name: true, phone: true, email: true } },
        detalles: {
          orderBy: [{ fechaCreacion: 'asc' }, { id: 'asc' }],
          select: {
            descripcionHistorica: true,
            cantidad: true,
            precioUnitario: true,
            subtotal: true,
          },
        },
        pagos: { select: { monto: true } },
      },
    }),
    consultarConfiguracionComercial(),
  ])
  if (!sale) return null
  if (sale.estado !== 'CONFIRMADA') return { error: 'SALE_NOT_CONFIRMED' as const }
  const paid = sale.pagos.reduce((sum, payment) => sum.plus(payment.monto), new Prisma.Decimal(0))
  const content: DocumentoSnapshot = {
    titulo: 'Comprobante interno de venta',
    numero: sale.numeroVenta,
    fecha: shortDate(sale.fechaConfirmacion ?? sale.fechaCreacion),
    taller: taller(config),
    cliente: {
      nombre: sale.cliente?.name ?? 'Venta sin cliente asociado',
      telefono: sale.cliente?.phone ?? null,
      correo: sale.cliente?.email ?? null,
    },
    filas: sale.detalles.map((item) => ({
      descripcion: item.descripcionHistorica,
      cantidad: item.cantidad.toFixed(3),
      precio: money(item.precioUnitario),
      subtotal: money(item.subtotal),
    })),
    totales: [
      { etiqueta: 'Subtotal', valor: money(sale.subtotal) },
      ...(sale.descuentoTotal.greaterThan(0)
        ? [{ etiqueta: 'Descuento', valor: money(sale.descuentoTotal) }]
        : []),
      ...(sale.impuestoTotal.greaterThan(0)
        ? [{ etiqueta: 'Impuestos', valor: money(sale.impuestoTotal) }]
        : []),
      { etiqueta: 'Total', valor: money(sale.total) },
      { etiqueta: 'Pagado', valor: money(paid) },
      { etiqueta: 'Saldo pendiente', valor: money(sale.total.minus(paid)) },
    ],
    notas: sale.observaciones ? [`Observaciones: ${sale.observaciones}`] : [],
    legal,
  }
  return storeDocument({
    tipo: 'COMPROBANTE_VENTA',
    ventaId,
    creadoPor: usuarioId,
    contenido: content,
  })
}

export async function generarComprobanteCobro(operacionCobroId: string, usuarioId: string) {
  const existing = await existingDocument({ operacionCobroId })
  if (existing) return existing
  const [operation, config] = await Promise.all([
    prisma.operacionCobro.findUnique({
      where: { id: operacionCobroId },
      select: {
        id: true,
        numeroCobro: true,
        fechaRegistro: true,
        efectivoRecibido: true,
        cambioEntregado: true,
        observaciones: true,
        venta: {
          select: {
            numeroVenta: true,
            estado: true,
            total: true,
            moneda: true,
            pagos: { select: { monto: true } },
            cliente: { select: { name: true, phone: true, email: true } },
          },
        },
        pagos: {
          orderBy: { numeroPago: 'asc' },
          select: { metodoPago: true, monto: true, referencia: true, observaciones: true },
        },
      },
    }),
    consultarConfiguracionComercial(),
  ])
  if (!operation) return null
  if (operation.venta.estado !== 'CONFIRMADA') return { error: 'SALE_NOT_CONFIRMED' as const }
  const total = operation.pagos.reduce(
    (sum, payment) => sum.plus(payment.monto),
    new Prisma.Decimal(0),
  )
  const paidOnSale = operation.venta.pagos.reduce(
    (sum, payment) => sum.plus(payment.monto),
    new Prisma.Decimal(0),
  )
  const content: DocumentoSnapshot = {
    titulo: 'Comprobante interno de cobro',
    numero: operation.numeroCobro,
    fecha: shortDate(operation.fechaRegistro),
    taller: taller(config),
    cliente: {
      nombre: operation.venta.cliente?.name ?? 'Venta sin cliente asociado',
      telefono: operation.venta.cliente?.phone ?? null,
      correo: operation.venta.cliente?.email ?? null,
    },
    filas: operation.pagos.map((payment) => ({
      descripcion: `${payment.metodoPago.replaceAll('_', ' ')}${reference(payment.referencia) ? ` · Ref. ${reference(payment.referencia)}` : ''}${payment.observaciones ? ` · ${payment.observaciones}` : ''}`,
      cantidad: '1',
      precio: money(payment.monto),
      subtotal: money(payment.monto),
    })),
    totales: [
      { etiqueta: 'Venta relacionada', valor: operation.venta.numeroVenta },
      { etiqueta: 'Total recibido', valor: money(total) },
      { etiqueta: 'Efectivo recibido', valor: money(operation.efectivoRecibido) },
      { etiqueta: 'Cambio entregado', valor: money(operation.cambioEntregado) },
      { etiqueta: 'Total de la venta', valor: money(operation.venta.total) },
      { etiqueta: 'Saldo pendiente', valor: money(operation.venta.total.minus(paidOnSale)) },
    ],
    notas: operation.observaciones ? [`Observaciones: ${operation.observaciones}`] : [],
    legal,
  }
  return storeDocument({
    tipo: 'COMPROBANTE_COBRO',
    operacionCobroId,
    creadoPor: usuarioId,
    contenido: content,
  })
}

export async function generarEstadoCuenta(clienteId: string, usuarioId: string) {
  const [customer, config] = await Promise.all([
    prisma.customer.findUnique({
      where: { id: clienteId },
      select: { name: true, phone: true, email: true },
    }),
    consultarConfiguracionComercial(),
  ])
  if (!customer) return null
  const sales = await prisma.venta.findMany({
    where: { clienteId, estado: 'CONFIRMADA' },
    orderBy: [{ fechaConfirmacion: 'asc' }, { id: 'asc' }],
    select: {
      numeroVenta: true,
      total: true,
      moneda: true,
      fechaConfirmacion: true,
      pagos: {
        orderBy: [{ fechaRegistro: 'asc' }, { id: 'asc' }],
        select: { monto: true, fechaRegistro: true, metodoPago: true },
      },
    },
  })
  let balance = new Prisma.Decimal(0)
  const rows: DocumentoSnapshot['filas'] = []
  let paidTotal = new Prisma.Decimal(0)
  let salesTotal = new Prisma.Decimal(0)
  for (const sale of sales) {
    salesTotal = salesTotal.plus(sale.total)
    balance = balance.plus(sale.total)
    rows.push({
      descripcion: `Venta ${sale.numeroVenta} · ${shortDate(sale.fechaConfirmacion ?? new Date())}`,
      cantidad: '1',
      precio: money(sale.total),
      subtotal: money(sale.total),
    })
    for (const payment of sale.pagos) {
      paidTotal = paidTotal.plus(payment.monto)
      balance = balance.minus(payment.monto)
      rows.push({
        descripcion: `Abono ${payment.metodoPago.replaceAll('_', ' ')} · ${shortDate(payment.fechaRegistro)}`,
        cantidad: '1',
        precio: `-${money(payment.monto)}`,
        subtotal: `-${money(payment.monto)}`,
      })
    }
  }
  const now = new Date()
  const content: DocumentoSnapshot = {
    titulo: 'Estado de cuenta del cliente',
    numero: `EST-${now.getTime()}`,
    fecha: shortDate(now),
    taller: taller(config),
    cliente: { nombre: customer.name, telefono: customer.phone, correo: customer.email },
    filas: rows,
    totales: [
      { etiqueta: 'Ventas confirmadas', valor: money(salesTotal) },
      { etiqueta: 'Pagos recibidos', valor: money(paidTotal) },
      { etiqueta: 'Saldo pendiente', valor: money(balance) },
    ],
    notas: [],
    legal,
  }
  return storeDocument({ tipo: 'ESTADO_CUENTA', creadoPor: usuarioId, contenido: content })
}

export async function consultarDocumento(id: string) {
  const row = await prisma.documentoComercial.findUnique({
    where: { id },
    select: { id: true, tipo: true, contenido: true, fechaCreacion: true },
  })
  return row ? { ...row, contenido: documentSnapshot(row.contenido) } : null
}
