import { Prisma } from '../../generated/prisma/client.js'
import type { z } from 'zod'
import { prisma } from '../../config/database.js'
import { HttpError } from '../../utils/httpError.js'
import { validarCategoriaActivaParaRepuesto } from './categorias.repository.js'
import { generarSkuRepuesto } from './repuesto.sku.js'
import type { actualizarRepuestoSchema, nuevoRepuestoSchema } from './inventario.validation.js'
import {
  cantidadParaSuperarMinimo,
  clasificarDisponibilidad,
  permiteFracciones,
  validarStockMinimo,
} from './existencias.js'

export type FiltrosRepuestos = {
  q?: string
  categoriaId?: string
  marca?: string
  estado: 'TODOS' | 'ACTIVOS' | 'INACTIVOS'
  disponibilidad?: 'TODOS' | 'DISPONIBLE' | 'STOCK_BAJO' | 'AGOTADO' | 'INACTIVO'
  page: number
  pageSize: number
}
export type NuevoRepuestoInput = z.infer<typeof nuevoRepuestoSchema>
export type RepuestoPatchInput = z.infer<typeof actualizarRepuestoSchema>

function selectRepuesto(incluirCostos: boolean): Prisma.RepuestoSelect {
  return {
    id: true,
    sku: true,
    codigoBarras: true,
    nombre: true,
    descripcion: true,
    categoriaId: true,
    marca: true,
    numeroParte: true,
    unidadMedida: true,
    ...(incluirCostos ? { precioCompra: true } : {}),
    precioVenta: true,
    stockActual: true,
    stockMinimo: true,
    activo: true,
    fechaCreacion: true,
    fechaActualizacion: true,
    categoria: { select: { id: true, nombre: true, activo: true } },
  }
}

function presentarRepuesto<T extends object>(item: T) {
  const result = { ...item } as Record<string, unknown>
  for (const key of ['precioCompra', 'precioVenta', 'stockActual', 'stockMinimo']) {
    const value = result[key]
    if (value instanceof Prisma.Decimal) result[key] = value.toString()
  }
  if ('stockActual' in result && 'stockMinimo' in result && 'activo' in result) {
    result.estadoDisponibilidad = clasificarDisponibilidad(
      Boolean(result.activo),
      String(result.stockActual),
      String(result.stockMinimo),
    )
    result.cantidadParaSuperarMinimo = cantidadParaSuperarMinimo(
      String(result.stockActual),
      String(result.stockMinimo),
      String(result.unidadMedida),
    )
  }
  return result
}

function traducirConflicto(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      const target = Array.isArray(error.meta?.target) ? error.meta.target.join(',') : ''
      if (target.includes('codigoBarras')) {
        throw new HttpError(409, 'BARCODE_EXISTS', 'Ese código de barras ya está registrado.')
      }
      if (target.includes('sku')) {
        throw new HttpError(409, 'SKU_CONFLICT', 'No se pudo reservar el SKU. Intenta de nuevo.')
      }
      throw new HttpError(
        409,
        'PRODUCT_CONFLICT',
        'El repuesto coincide con un registro existente.',
      )
    }
    if (error.code === 'P2034') {
      throw new HttpError(
        409,
        'PRODUCT_CHANGED',
        'El repuesto cambió durante la operación. Actualiza la página e inténtalo de nuevo.',
      )
    }
    if (error.code === 'P2025') notFound()
  }
  throw error
}

function notFound(): never {
  throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'No se encontró el repuesto.')
}

export async function listarRepuestos(
  filters: FiltrosRepuestos,
  incluirCostos: boolean,
  soloActivos = false,
) {
  const conditions: Prisma.Sql[] = []
  const availability = filters.disponibilidad ?? 'TODOS'
  if (soloActivos) conditions.push(Prisma.sql`"activo" = true`)
  else if (availability === 'INACTIVO') conditions.push(Prisma.sql`"activo" = false`)
  else if (availability !== 'TODOS') conditions.push(Prisma.sql`"activo" = true`)
  else if (filters.estado === 'ACTIVOS') conditions.push(Prisma.sql`"activo" = true`)
  else if (filters.estado === 'INACTIVOS') conditions.push(Prisma.sql`"activo" = false`)
  if (filters.categoriaId) conditions.push(Prisma.sql`"categoriaId" = ${filters.categoriaId}::uuid`)
  if (filters.marca)
    conditions.push(Prisma.sql`lower(coalesce("marca", '')) = lower(${filters.marca})`)
  if (filters.q) {
    const q = filters.q
    conditions.push(Prisma.sql`(
      position(lower(${q}) in lower("nombre")) > 0 OR
      lower("sku") = lower(${q}) OR
      position(lower(${q}) in lower(coalesce("codigoBarras", ''))) > 0 OR
      position(lower(${q}) in lower(coalesce("numeroParte", ''))) > 0 OR
      position(lower(${q}) in lower(coalesce("marca", ''))) > 0
    )`)
  }
  if (availability === 'DISPONIBLE')
    conditions.push(Prisma.sql`"stockActual" > "stockMinimo" AND "stockActual" > 0`)
  if (availability === 'STOCK_BAJO')
    conditions.push(Prisma.sql`"stockActual" > 0 AND "stockActual" <= "stockMinimo"`)
  if (availability === 'AGOTADO') conditions.push(Prisma.sql`"stockActual" = 0`)
  const whereSql = conditions.length
    ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`
    : Prisma.empty
  const offset = (filters.page - 1) * filters.pageSize
  const [counts, rows] = await Promise.all([
    prisma.$queryRaw<
      Array<{ total: number }>
    >`SELECT count(*)::integer AS total FROM "Repuesto" ${whereSql}`,
    filters.q
      ? prisma.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "Repuesto" ${whereSql}
          ORDER BY CASE WHEN "codigoBarras" = ${filters.q} THEN 0 ELSE 1 END, lower("nombre"), "id"
          OFFSET ${offset} LIMIT ${filters.pageSize}`
      : prisma.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "Repuesto" ${whereSql}
          ORDER BY lower("nombre"), "id" OFFSET ${offset} LIMIT ${filters.pageSize}`,
  ])
  const total = counts[0]?.total ?? 0
  const ids = rows.map((row) => row.id)
  const data = ids.length
    ? await prisma.repuesto.findMany({
        where: { id: { in: ids } },
        select: selectRepuesto(incluirCostos),
      })
    : []
  const dataById = new Map(data.map((item) => [item.id, item]))
  const ordered = ids.flatMap((id) => {
    const item = dataById.get(id)
    return item ? [item] : []
  })
  return {
    data: ordered.map(presentarRepuesto),
    pagination: {
      page: filters.page,
      pageSize: filters.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.pageSize)),
    },
  }
}

export async function listarAlertasInventario(limite = 12) {
  const ids = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Repuesto"
    WHERE "activo" = true AND "stockActual" <= "stockMinimo"
    ORDER BY CASE WHEN "stockActual" = 0 THEN 0 ELSE 1 END, lower("nombre"), "id"
    LIMIT ${limite}
  `
  if (!ids.length) return []
  const found = await prisma.repuesto.findMany({
    where: { id: { in: ids.map(({ id }) => id) } },
    select: selectRepuesto(false),
  })
  const byId = new Map(found.map((item) => [item.id, item]))
  return ids.flatMap(({ id }) => {
    const item = byId.get(id)
    return item ? [presentarRepuesto(item)] : []
  })
}

export async function consultarDisponibilidadRepuesto(id: string, cantidadSolicitada: string) {
  const item = await prisma.repuesto.findUnique({
    where: { id },
    select: {
      id: true,
      sku: true,
      nombre: true,
      stockActual: true,
      stockMinimo: true,
      unidadMedida: true,
      activo: true,
    },
  })
  if (!item) return null
  if (!item.activo)
    throw new HttpError(
      409,
      'PRODUCT_INACTIVE',
      'El repuesto está inactivo y no tiene disponibilidad.',
    )
  const requested = new Prisma.Decimal(cantidadSolicitada)
  if (!permiteFracciones(item.unidadMedida) && !requested.isInteger()) {
    throw new HttpError(
      400,
      'INVALID_UNIT_QUANTITY',
      'La unidad de medida solo admite cantidades enteras.',
    )
  }
  const available = item.stockActual.greaterThanOrEqualTo(requested)
  return {
    id: item.id,
    sku: item.sku,
    nombre: item.nombre,
    stockActual: item.stockActual.toString(),
    cantidadSolicitada: requested.toString(),
    disponible: available,
    cantidadFaltante: available ? '0' : requested.minus(item.stockActual).toString(),
    unidadMedida: item.unidadMedida,
    estadoDisponibilidad: clasificarDisponibilidad(item.activo, item.stockActual, item.stockMinimo),
    nota: 'La consulta no reserva existencias. Verifica nuevamente dentro de la transacción que descuente stock.',
  }
}

export async function consultarRepuesto(id: string, incluirCostos: boolean, soloActivos = false) {
  const item = await prisma.repuesto.findFirst({
    where: { id, ...(soloActivos ? { activo: true } : {}) },
    select: selectRepuesto(incluirCostos),
  })
  return item ? presentarRepuesto(item) : null
}

export async function crearRepuesto(input: NuevoRepuestoInput) {
  const existing = await prisma.repuesto.findUnique({
    where: { claveIdempotencia: input.claveIdempotencia },
    select: selectRepuesto(true),
  })
  if (existing) return presentarRepuesto(existing)
  const sku = await generarSkuRepuesto()
  try {
    return await prisma.$transaction(async (transaction) => {
      await validarCategoriaActivaParaRepuesto(transaction, input.categoriaId)
      if (!validarStockMinimo(input.unidadMedida, input.stockMinimo)) {
        throw new HttpError(
          400,
          'INVALID_UNIT_QUANTITY',
          'El stock mínimo debe ser entero para esta unidad de medida.',
        )
      }
      const product = await transaction.repuesto.create({
        data: {
          claveIdempotencia: input.claveIdempotencia,
          sku,
          codigoBarras: input.codigoBarras ?? null,
          nombre: input.nombre.trim(),
          descripcion: input.descripcion ?? null,
          categoriaId: input.categoriaId,
          marca: input.marca ?? null,
          numeroParte: input.numeroParte ?? null,
          unidadMedida: input.unidadMedida,
          precioCompra: new Prisma.Decimal(input.precioCompra),
          precioVenta: new Prisma.Decimal(input.precioVenta),
          stockMinimo: new Prisma.Decimal(input.stockMinimo),
          stockActual: new Prisma.Decimal(0),
        },
        select: selectRepuesto(true),
      })
      return presentarRepuesto(product)
    })
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002' &&
      Array.isArray(error.meta?.target) &&
      error.meta.target.includes('claveIdempotencia')
    ) {
      const createdByRetry = await prisma.repuesto.findUnique({
        where: { claveIdempotencia: input.claveIdempotencia },
        select: selectRepuesto(true),
      })
      if (createdByRetry) return presentarRepuesto(createdByRetry)
    }
    traducirConflicto(error)
  }
}

export async function actualizarRepuesto(
  id: string,
  input: RepuestoPatchInput,
  incluirCostos: boolean,
) {
  try {
    return await prisma.$transaction(async (transaction) => {
      const locked = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Repuesto" WHERE "id" = ${id} FOR UPDATE
      `
      if (locked.length === 0) notFound()
      const current = await transaction.repuesto.findUnique({
        where: { id },
        select: {
          stockActual: true,
          unidadMedida: true,
          _count: { select: { movimientos: true } },
        },
      })
      if (!current) notFound()
      const effectiveUnit = input.unidadMedida ?? current.unidadMedida
      if (
        input.stockMinimo !== undefined &&
        !validarStockMinimo(effectiveUnit, input.stockMinimo)
      ) {
        throw new HttpError(
          400,
          'INVALID_UNIT_QUANTITY',
          'El stock mínimo debe ser entero para esta unidad de medida.',
        )
      }
      if (
        input.unidadMedida &&
        input.unidadMedida !== current.unidadMedida &&
        (!current.stockActual.isZero() || current._count.movimientos > 0)
      ) {
        throw new HttpError(
          409,
          'UNIT_HAS_STOCK',
          'No se puede cambiar la unidad si hay existencias o movimientos históricos.',
        )
      }
      if (input.categoriaId)
        await validarCategoriaActivaParaRepuesto(transaction, input.categoriaId)
      const product = await transaction.repuesto.update({
        where: { id },
        data: {
          ...(input.codigoBarras === undefined ? {} : { codigoBarras: input.codigoBarras }),
          ...(input.nombre === undefined ? {} : { nombre: input.nombre.trim() }),
          ...(input.descripcion === undefined ? {} : { descripcion: input.descripcion }),
          ...(input.categoriaId === undefined ? {} : { categoriaId: input.categoriaId }),
          ...(input.marca === undefined ? {} : { marca: input.marca }),
          ...(input.numeroParte === undefined ? {} : { numeroParte: input.numeroParte }),
          ...(input.unidadMedida === undefined ? {} : { unidadMedida: input.unidadMedida }),
          ...(input.precioCompra === undefined
            ? {}
            : { precioCompra: new Prisma.Decimal(input.precioCompra) }),
          ...(input.precioVenta === undefined
            ? {}
            : { precioVenta: new Prisma.Decimal(input.precioVenta) }),
          ...(input.stockMinimo === undefined
            ? {}
            : { stockMinimo: new Prisma.Decimal(input.stockMinimo) }),
        },
        select: selectRepuesto(incluirCostos),
      })
      return presentarRepuesto(product)
    })
  } catch (error) {
    traducirConflicto(error)
  }
}

export async function cambiarEstadoRepuesto(id: string, activo: boolean) {
  try {
    return await prisma.$transaction(async (transaction) => {
      const locked = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Repuesto" WHERE "id" = ${id} FOR UPDATE
      `
      if (locked.length === 0) notFound()
      const current = await transaction.repuesto.findUnique({
        where: { id },
        select: { activo: true, stockActual: true, categoriaId: true },
      })
      if (!current) notFound()
      if (current.activo === activo) {
        const unchanged = await transaction.repuesto.findUnique({
          where: { id },
          select: selectRepuesto(true),
        })
        return unchanged ? presentarRepuesto(unchanged) : notFound()
      }
      if (!activo && current.stockActual.greaterThan(0)) {
        throw new HttpError(
          409,
          'PRODUCT_HAS_STOCK',
          'No se puede desactivar un repuesto con existencias.',
        )
      }
      if (activo) await validarCategoriaActivaParaRepuesto(transaction, current.categoriaId)
      return presentarRepuesto(
        await transaction.repuesto.update({
          where: { id },
          data: { activo },
          select: selectRepuesto(true),
        }),
      )
    })
  } catch (error) {
    traducirConflicto(error)
  }
}
