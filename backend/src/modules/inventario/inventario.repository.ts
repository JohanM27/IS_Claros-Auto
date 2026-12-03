import { prisma } from '../../config/database.js'
import { Prisma } from '../../generated/prisma/client.js'

export type ResumenInventario = {
  totalRepuestos: number
  productosActivos: number
  productosInactivos: number
  productosDisponibles: number
  productosStockBajo: number
  productosAgotados: number
  distribucionCategorias: Array<{ categoriaId: string; categoria: string; productos: number }>
  valorEstimadoCompra?: string
  valorPotencialVenta?: string
  diferenciaBrutaPotencial?: string
  costosDesconocidos?: number
  valorInventario?: string
}

type ConteosInventario = Pick<
  ResumenInventario,
  | 'totalRepuestos'
  | 'productosActivos'
  | 'productosInactivos'
  | 'productosDisponibles'
  | 'productosStockBajo'
  | 'productosAgotados'
>

export async function consultarResumenInventario(
  incluirCostos: boolean,
): Promise<ResumenInventario> {
  const [conteos] = await prisma.$queryRaw<Array<ConteosInventario>>`
    SELECT
      COUNT(*)::integer AS "totalRepuestos",
      COUNT(*) FILTER (WHERE "activo")::integer AS "productosActivos",
      COUNT(*) FILTER (WHERE NOT "activo")::integer AS "productosInactivos",
      COUNT(*) FILTER (WHERE "activo" AND "stockActual" > "stockMinimo" AND "stockActual" > 0)::integer AS "productosDisponibles",
      COUNT(*) FILTER (
        WHERE "activo" AND "stockActual" > 0 AND "stockActual" <= "stockMinimo"
      )::integer AS "productosStockBajo",
      COUNT(*) FILTER (WHERE "activo" AND "stockActual" = 0)::integer AS "productosAgotados"
    FROM "Repuesto"
  `

  if (!conteos) throw new Error('No se pudo consultar el resumen del inventario.')

  const distribucionCategorias = await prisma.$queryRaw<
    Array<{ categoriaId: string; categoria: string; productos: number }>
  >`
    SELECT c."id" AS "categoriaId", c."nombre" AS "categoria", count(r."id")::integer AS "productos"
    FROM "CategoriaRepuesto" c
    LEFT JOIN "Repuesto" r ON r."categoriaId" = c."id"
    GROUP BY c."id", c."nombre"
    ORDER BY lower(c."nombre"), c."id"
  `
  if (!incluirCostos) return { ...conteos, distribucionCategorias }

  const [valor] = await prisma.$queryRaw<
    Array<{ compra: string; venta: string; desconocidos: number }>
  >`
    SELECT
      COALESCE(SUM("stockActual" * "precioCompra") FILTER (WHERE "precioCompra" IS NOT NULL), 0)::text AS compra,
      COALESCE(SUM("stockActual" * "precioVenta") FILTER (WHERE "precioVenta" IS NOT NULL), 0)::text AS venta,
      count(*) FILTER (WHERE "stockActual" > 0 AND ("precioCompra" IS NULL OR "precioVenta" IS NULL))::integer AS desconocidos
    FROM "Repuesto"
    WHERE "activo" = true AND "stockActual" > 0
  `

  const compra = new Prisma.Decimal(valor?.compra ?? '0').toFixed(2)
  const venta = new Prisma.Decimal(valor?.venta ?? '0').toFixed(2)
  return {
    ...conteos,
    distribucionCategorias,
    valorInventario: compra,
    valorEstimadoCompra: compra,
    valorPotencialVenta: venta,
    diferenciaBrutaPotencial: new Prisma.Decimal(venta).minus(compra).toFixed(2),
    costosDesconocidos: valor?.desconocidos ?? 0,
  }
}
