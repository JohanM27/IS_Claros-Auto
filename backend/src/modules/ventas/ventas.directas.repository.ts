import { createHash, randomUUID } from 'node:crypto'
import { Prisma } from '../../generated/prisma/client.js'
import { prisma } from '../../config/database.js'
import { HttpError } from '../../utils/httpError.js'
import { permiteFracciones } from '../inventario/existencias.js'
import { registrarMovimiento } from '../inventario/movimientos.repository.js'
import { calcularSubtotalDetalleVenta, sumarImportesVenta } from './ventas.monetario.js'
import { generarNumeroVenta } from './ventas.number.js'
import type {
  CreateDirectSaleInput,
  DirectSaleLineInput,
  UpdateDirectSaleInput,
} from './ventas.directas.validation.js'

function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function normalizeLines(lines: DirectSaleLineInput[]) {
  const combined = new Map<string, Prisma.Decimal>()
  for (const line of lines) {
    const quantity = new Prisma.Decimal(line.cantidad)
    combined.set(
      line.repuestoId,
      (combined.get(line.repuestoId) ?? new Prisma.Decimal(0)).plus(quantity),
    )
  }
  return [...combined.entries()].map(([repuestoId, cantidad]) => ({ repuestoId, cantidad }))
}

function fail(status: number, code: string, message: string, details?: unknown): never {
  throw new HttpError(status, code, message, details)
}

async function getProducts(tx: Prisma.TransactionClient, ids: string[]) {
  const rows = await tx.repuesto.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      sku: true,
      codigoBarras: true,
      numeroParte: true,
      nombre: true,
      marca: true,
      unidadMedida: true,
      precioVenta: true,
      precioCompra: true,
      stockActual: true,
      activo: true,
      categoria: { select: { nombre: true, activo: true } },
    },
  })
  if (rows.length !== ids.length)
    fail(404, 'PRODUCT_NOT_FOUND', 'Uno o más repuestos ya no existen.')
  for (const row of rows) {
    if (!row.activo) fail(409, 'PRODUCT_INACTIVE', `El repuesto ${row.sku} está inactivo.`)
    if (!row.categoria.activo)
      fail(409, 'CATEGORY_INACTIVE', `La categoría de ${row.sku} está inactiva.`)
  }
  return new Map(rows.map((row) => [row.id, row]))
}

function totalFor(details: Array<{ cantidad: Prisma.Decimal; precioUnitario: Prisma.Decimal }>) {
  return sumarImportesVenta(
    details.map((detail) => calcularSubtotalDetalleVenta(detail.cantidad, detail.precioUnitario)),
  )
}

async function snapshotLines(tx: Prisma.TransactionClient, lines: DirectSaleLineInput[]) {
  const normalized = normalizeLines(lines)
  const products = await getProducts(
    tx,
    normalized.map((line) => line.repuestoId),
  )
  const details = normalized.map((line) => {
    const product = products.get(line.repuestoId)!
    if (!permiteFracciones(product.unidadMedida) && !line.cantidad.isInteger())
      fail(400, 'INVALID_UNIT_QUANTITY', `${product.nombre} solo admite cantidades enteras.`)
    if (line.cantidad.greaterThan(product.stockActual)) {
      fail(409, 'INSUFFICIENT_STOCK', `No hay existencias suficientes de ${product.nombre}.`, {
        producto: product.nombre,
        cantidadSolicitada: line.cantidad.toFixed(3),
        stockDisponible: product.stockActual.toFixed(3),
        cantidadFaltante: line.cantidad.minus(product.stockActual).toFixed(3),
      })
    }
    return {
      tipoDetalle: 'REPUESTO' as const,
      repuestoId: product.id,
      skuHistorico: product.sku,
      descripcionHistorica: product.nombre,
      unidadMedidaHistorica: product.unidadMedida,
      cantidad: line.cantidad,
      precioUnitario: product.precioVenta,
      costoUnitarioReferencia: product.precioCompra,
      descuento: new Prisma.Decimal(0),
      impuesto: new Prisma.Decimal(0),
      subtotal: calcularSubtotalDetalleVenta(line.cantidad, product.precioVenta),
    }
  })
  return { details, total: totalFor(details), products }
}

export async function buscarCatalogoVentas(filters: {
  q?: string
  categoriaId?: string
  marca?: string
  ids?: string[]
  page: number
  pageSize: number
}) {
  const where: Prisma.RepuestoWhereInput = {
    activo: true,
    categoria: { is: { activo: true } },
    ...(filters.categoriaId ? { categoriaId: filters.categoriaId } : {}),
    ...(filters.ids ? { id: { in: filters.ids } } : {}),
    ...(filters.marca ? { marca: { contains: filters.marca, mode: 'insensitive' } } : {}),
    ...(filters.q
      ? {
          OR: [
            { nombre: { contains: filters.q, mode: 'insensitive' } },
            { sku: { equals: filters.q, mode: 'insensitive' } },
            { codigoBarras: { contains: filters.q } },
            { numeroParte: { contains: filters.q, mode: 'insensitive' } },
            { marca: { contains: filters.q, mode: 'insensitive' } },
            { categoria: { is: { nombre: { contains: filters.q, mode: 'insensitive' } } } },
          ],
        }
      : {}),
  }
  const [total, rows, exactBarcode] = await Promise.all([
    prisma.repuesto.count({ where }),
    prisma.repuesto.findMany({
      where,
      skip: filters.ids ? 0 : (filters.page - 1) * filters.pageSize,
      take: filters.ids?.length ?? filters.pageSize,
      orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        sku: true,
        codigoBarras: true,
        numeroParte: true,
        nombre: true,
        marca: true,
        unidadMedida: true,
        precioVenta: true,
        stockActual: true,
        categoria: { select: { id: true, nombre: true } },
      },
    }),
    filters.q && filters.page === 1
      ? prisma.repuesto.findFirst({
          where: { activo: true, codigoBarras: filters.q, categoria: { is: { activo: true } } },
          select: { id: true },
        })
      : Promise.resolve(null),
  ])
  const prioritized = exactBarcode
    ? [exactBarcode.id, ...rows.map((row) => row.id).filter((id) => id !== exactBarcode.id)].slice(
        0,
        filters.pageSize,
      )
    : rows.map((row) => row.id)
  const orderedRows = prioritized.length
    ? await prisma.repuesto.findMany({
        where: { id: { in: prioritized } },
        select: {
          id: true,
          sku: true,
          codigoBarras: true,
          numeroParte: true,
          nombre: true,
          marca: true,
          unidadMedida: true,
          precioVenta: true,
          stockActual: true,
          categoria: { select: { id: true, nombre: true } },
        },
      })
    : []
  const byId = new Map(orderedRows.map((row) => [row.id, row]))
  const data = prioritized.flatMap((id) => {
    const row = byId.get(id)
    return row ? [row] : []
  })
  return {
    data: data.map((row) => ({
      ...row,
      precioVenta: row.precioVenta.toFixed(2),
      stockActual: row.stockActual.toFixed(3),
    })),
    pagination: {
      page: filters.page,
      pageSize: filters.ids?.length ?? filters.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / (filters.ids?.length ?? filters.pageSize))),
    },
  }
}

export async function listarCategoriasVentas() {
  return prisma.categoriaRepuesto.findMany({
    where: { activo: true },
    orderBy: { nombre: 'asc' },
    select: { id: true, nombre: true },
  })
}

export async function crearBorradorVentaDirecta(
  input: CreateDirectSaleInput,
  usuarioId: string,
  idempotencyKey: string,
  includeCosts: boolean,
) {
  const requestHash = hash({
    ...input,
    detalles: normalizeLines(input.detalles).map((line) => ({
      repuestoId: line.repuestoId,
      cantidad: line.cantidad.toFixed(3),
    })),
  })
  try {
    const id = await prisma.$transaction(
      async (tx) => {
        const prior = await tx.venta.findUnique({
          where: { claveIdempotenciaCreacion: idempotencyKey },
          select: { id: true, huellaSolicitudCreacion: true },
        })
        if (prior) {
          if (prior.huellaSolicitudCreacion !== requestHash)
            fail(
              409,
              'IDEMPOTENCY_KEY_REUSED',
              'La clave de idempotencia ya se usó con datos diferentes.',
            )
          return prior.id
        }
        if (
          input.clienteId &&
          !(await tx.customer.findUnique({ where: { id: input.clienteId }, select: { id: true } }))
        )
          fail(404, 'CUSTOMER_NOT_FOUND', 'No se encontró el cliente.')
        const snapshot = await snapshotLines(tx, input.detalles)
        const sale = await tx.venta.create({
          data: {
            numeroVenta: await generarNumeroVenta(tx),
            tipoVenta: 'VENTA_DIRECTA',
            clienteId: input.clienteId ?? null,
            usuarioRegistroId: usuarioId,
            estado: 'BORRADOR',
            observaciones: input.observaciones?.trim() || null,
            subtotal: snapshot.total,
            total: snapshot.total,
            claveIdempotenciaCreacion: idempotencyKey,
            huellaSolicitudCreacion: requestHash,
            detalles: { create: snapshot.details },
          },
          select: { id: true },
        })
        return sale.id
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    )
    return consultarVentaDirecta(id, includeCosts)
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034')
      fail(
        409,
        'SALE_CONCURRENT_CONFLICT',
        'La venta cambió durante el guardado. Intenta de nuevo.',
      )
    throw error
  }
}

export async function actualizarBorradorVentaDirecta(
  id: string,
  input: UpdateDirectSaleInput,
  usuarioId: string,
  admin: boolean,
  includeCosts: boolean,
) {
  try {
    await prisma.$transaction(
      async (tx) => {
        const sale = await tx.venta.findUnique({
          where: { id },
          select: {
            estado: true,
            tipoVenta: true,
            usuarioRegistroId: true,
            fechaActualizacion: true,
          },
        })
        if (!sale || sale.tipoVenta !== 'VENTA_DIRECTA')
          fail(404, 'SALE_NOT_FOUND', 'No se encontró la venta directa.')
        if (sale.estado !== 'BORRADOR')
          fail(409, 'SALE_NOT_EDITABLE', 'Solo se pueden modificar borradores.')
        if (!admin && sale.usuarioRegistroId !== usuarioId)
          fail(403, 'SALE_FORBIDDEN', 'Solo quien creó el borrador puede modificarlo.')
        if (
          sale.fechaActualizacion.toISOString() !==
          new Date(input.fechaActualizacionEsperada).toISOString()
        )
          fail(409, 'SALE_CHANGED', 'El borrador cambió. Recarga la venta antes de guardar.')
        if (
          input.clienteId &&
          !(await tx.customer.findUnique({ where: { id: input.clienteId }, select: { id: true } }))
        )
          fail(404, 'CUSTOMER_NOT_FOUND', 'No se encontró el cliente.')
        const snapshot = await snapshotLines(tx, input.detalles)
        await tx.detalleVenta.deleteMany({ where: { ventaId: id } })
        await tx.detalleVenta.createMany({
          data: snapshot.details.map((detail) => ({ ...detail, ventaId: id })),
        })
        await tx.venta.update({
          where: { id },
          data: {
            clienteId: input.clienteId ?? null,
            observaciones: input.observaciones?.trim() || null,
            subtotal: snapshot.total,
            total: snapshot.total,
            descuentoTotal: 0,
            impuestoTotal: 0,
          },
        })
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    )
    return consultarVentaDirecta(id, includeCosts)
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034')
      fail(409, 'SALE_CONCURRENT_CONFLICT', 'El borrador cambió durante el guardado.')
    throw error
  }
}

export async function confirmarBorradorVentaDirecta(
  id: string,
  usuarioId: string,
  admin: boolean,
  idempotencyKey: string,
  expectedUpdatedAt: string,
  includeCosts: boolean,
) {
  const requestHash = hash({ id, expectedUpdatedAt: new Date(expectedUpdatedAt).toISOString() })
  try {
    const result = await prisma.$transaction(
      async (tx) => {
        const prior = await tx.venta.findUnique({
          where: { claveIdempotenciaConfirmacion: idempotencyKey },
          select: { id: true, huellaSolicitudConfirmacion: true },
        })
        if (prior) {
          if (prior.id !== id || prior.huellaSolicitudConfirmacion !== requestHash)
            fail(
              409,
              'IDEMPOTENCY_KEY_REUSED',
              'La clave de confirmación ya se usó con otra solicitud.',
            )
          return { priceChanged: false, saleId: id }
        }
        await tx.$queryRaw`SELECT "id" FROM "Venta" WHERE "id" = ${id}::uuid FOR UPDATE`
        const sale = await tx.venta.findUnique({
          where: { id },
          include: { detalles: { orderBy: { id: 'asc' } } },
        })
        if (!sale || sale.tipoVenta !== 'VENTA_DIRECTA')
          fail(404, 'SALE_NOT_FOUND', 'No se encontró la venta directa.')
        if (sale.estado === 'CONFIRMADA')
          fail(409, 'SALE_ALREADY_CONFIRMED', 'La venta ya está confirmada.')
        if (sale.estado !== 'BORRADOR')
          fail(409, 'SALE_NOT_CONFIRMABLE', 'La venta no puede confirmarse.')
        if (!admin && sale.usuarioRegistroId !== usuarioId)
          fail(403, 'SALE_FORBIDDEN', 'No puedes confirmar un borrador de otro usuario.')
        if (sale.fechaActualizacion.toISOString() !== new Date(expectedUpdatedAt).toISOString())
          fail(409, 'SALE_CHANGED', 'El borrador cambió. Revísalo antes de confirmar.')
        if (!sale.detalles.length)
          fail(409, 'SALE_EMPTY', 'Agrega al menos un producto antes de confirmar.')
        const productIds = [
          ...new Set(
            sale.detalles.flatMap((detail) => (detail.repuestoId ? [detail.repuestoId] : [])),
          ),
        ].sort()
        for (const productId of productIds)
          await tx.$queryRaw`SELECT "id" FROM "Repuesto" WHERE "id" = ${productId}::uuid FOR UPDATE`
        const products = await getProducts(tx, productIds)
        const priceChanges = sale.detalles.flatMap((detail) => {
          const product = products.get(detail.repuestoId!)!
          return product.precioVenta.equals(detail.precioUnitario)
            ? []
            : [{ detailId: detail.id, product }]
        })
        if (priceChanges.length) {
          let total = new Prisma.Decimal(0)
          for (const detail of sale.detalles) {
            const product = products.get(detail.repuestoId!)!
            const subtotal = calcularSubtotalDetalleVenta(detail.cantidad, product.precioVenta)
            total = total.plus(subtotal)
            await tx.detalleVenta.update({
              where: { id: detail.id },
              data: {
                precioUnitario: product.precioVenta,
                costoUnitarioReferencia: product.precioCompra,
                subtotal,
              },
            })
          }
          total = total.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
          await tx.venta.update({ where: { id }, data: { subtotal: total, total } })
          return { priceChanged: true, saleId: id }
        }
        const insufficient = sale.detalles.flatMap((detail) => {
          const product = products.get(detail.repuestoId!)!
          return detail.cantidad.greaterThan(product.stockActual)
            ? [
                {
                  producto: product.nombre,
                  sku: product.sku,
                  cantidadSolicitada: detail.cantidad.toFixed(3),
                  stockDisponible: product.stockActual.toFixed(3),
                  cantidadFaltante: detail.cantidad.minus(product.stockActual).toFixed(3),
                },
              ]
            : []
        })
        if (insufficient.length)
          fail(
            409,
            'INSUFFICIENT_STOCK',
            'No hay existencias suficientes para confirmar la venta.',
            { productos: insufficient },
          )
        for (const detail of sale.detalles) {
          const product = products.get(detail.repuestoId!)!
          if (!permiteFracciones(product.unidadMedida) && !detail.cantidad.isInteger())
            fail(400, 'INVALID_UNIT_QUANTITY', `${product.nombre} solo admite cantidades enteras.`)
          await registrarMovimiento(
            'SALIDA',
            {
              repuestoId: product.id,
              cantidad: detail.cantidad.toFixed(3),
              motivo: 'VENTA_DIRECTA',
              referencia: sale.numeroVenta,
              observaciones: sale.observaciones,
              claveIdempotencia: randomUUID(),
            },
            usuarioId,
            tx,
            { ventaId: id, detalleVentaId: detail.id },
          )
        }
        await tx.venta.update({
          where: { id },
          data: {
            estado: 'CONFIRMADA',
            fechaConfirmacion: new Date(),
            claveIdempotenciaConfirmacion: idempotencyKey,
            huellaSolicitudConfirmacion: requestHash,
          },
        })
        return { priceChanged: false, saleId: id }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    )
    if (result.priceChanged)
      fail(
        409,
        'SALE_PRICE_CHANGED',
        'El precio de uno o más repuestos cambió. Revisa los importes actualizados y confirma nuevamente.',
        { venta: await consultarVentaDirecta(id, includeCosts) },
      )
    return consultarVentaDirecta(id, includeCosts)
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034')
      fail(
        409,
        'SALE_CONCURRENT_CONFLICT',
        'El inventario cambió durante la confirmación. Actualiza la venta e inténtalo de nuevo.',
      )
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const prior = await prisma.venta.findUnique({
        where: { claveIdempotenciaConfirmacion: idempotencyKey },
        select: { id: true, huellaSolicitudConfirmacion: true },
      })
      if (prior?.id === id && prior.huellaSolicitudConfirmacion === requestHash)
        return consultarVentaDirecta(id, includeCosts)
    }
    throw error
  }
}

export async function descartarBorradorVentaDirecta(
  id: string,
  usuarioId: string,
  admin: boolean,
  expectedUpdatedAt: string,
) {
  await prisma.$transaction(
    async (tx) => {
      const sale = await tx.venta.findUnique({
        where: { id },
        select: {
          tipoVenta: true,
          estado: true,
          usuarioRegistroId: true,
          fechaActualizacion: true,
        },
      })
      if (!sale || sale.tipoVenta !== 'VENTA_DIRECTA')
        fail(404, 'SALE_NOT_FOUND', 'No se encontró la venta directa.')
      if (sale.estado !== 'BORRADOR')
        fail(409, 'SALE_NOT_DISCARDABLE', 'Solo se pueden descartar borradores.')
      if (!admin && sale.usuarioRegistroId !== usuarioId)
        fail(403, 'SALE_FORBIDDEN', 'No puedes descartar el borrador de otro usuario.')
      if (sale.fechaActualizacion.toISOString() !== new Date(expectedUpdatedAt).toISOString())
        fail(409, 'SALE_CHANGED', 'El borrador cambió. Recarga la venta antes de descartarlo.')
      await tx.detalleVenta.deleteMany({ where: { ventaId: id } })
      await tx.venta.delete({ where: { id } })
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  )
  return { id, descartada: true }
}

export async function consultarVentaDirecta(id: string, includeCosts: boolean) {
  const sale = await prisma.venta.findUnique({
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
      cliente: { select: { id: true, name: true, phone: true, email: true } },
      usuarioRegistro: { select: { userId: true, displayName: true } },
      detalles: {
        orderBy: [{ fechaCreacion: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          tipoDetalle: true,
          repuestoId: true,
          skuHistorico: true,
          descripcionHistorica: true,
          unidadMedidaHistorica: true,
          cantidad: true,
          precioUnitario: true,
          ...(includeCosts ? { costoUnitarioReferencia: true } : {}),
          descuento: true,
          impuesto: true,
          subtotal: true,
        },
      },
    },
  })
  if (!sale || sale.tipoVenta !== 'VENTA_DIRECTA') return null
  return {
    ...sale,
    moneda: sale.moneda.trim(),
    subtotal: sale.subtotal.toFixed(2),
    descuentoTotal: sale.descuentoTotal.toFixed(2),
    impuestoTotal: sale.impuestoTotal.toFixed(2),
    total: sale.total.toFixed(2),
    fechaCreacion: sale.fechaCreacion.toISOString(),
    fechaActualizacion: sale.fechaActualizacion.toISOString(),
    fechaConfirmacion: sale.fechaConfirmacion?.toISOString() ?? null,
    estadoPago: null,
    detalles: sale.detalles.map((detail) => ({
      ...detail,
      cantidad: detail.cantidad.toFixed(3),
      precioUnitario: detail.precioUnitario.toFixed(2),
      subtotal: detail.subtotal.toFixed(2),
      descuento: detail.descuento.toFixed(2),
      impuesto: detail.impuesto.toFixed(2),
      ...(includeCosts
        ? { costoUnitarioReferencia: detail.costoUnitarioReferencia?.toFixed(2) ?? null }
        : {}),
    })),
  }
}

export async function listarMovimientosVenta(id: string) {
  return prisma.movimientoInventario
    .findMany({
      where: { ventaId: id },
      orderBy: [{ fechaCreacion: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        repuestoId: true,
        tipoMovimiento: true,
        motivo: true,
        cantidad: true,
        stockAnterior: true,
        stockPosterior: true,
        referencia: true,
        fechaCreacion: true,
        repuesto: { select: { sku: true, nombre: true } },
        usuario: { select: { userId: true, displayName: true } },
      },
    })
    .then((rows) =>
      rows.map((row) => ({
        ...row,
        cantidad: row.cantidad.toFixed(3),
        stockAnterior: row.stockAnterior.toFixed(3),
        stockPosterior: row.stockPosterior.toFixed(3),
        fechaCreacion: row.fechaCreacion.toISOString(),
      })),
    )
}
