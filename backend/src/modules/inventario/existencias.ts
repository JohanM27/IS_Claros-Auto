import { Prisma } from '../../generated/prisma/client.js'

export type EstadoDisponibilidad = 'DISPONIBLE' | 'STOCK_BAJO' | 'AGOTADO' | 'INACTIVO'

const fractionalUnits = new Set(['LITRO', 'GALON', 'MILILITRO', 'METRO', 'KILOGRAMO', 'GRAMO'])

export function permiteFracciones(unidadMedida: string) {
  return fractionalUnits.has(unidadMedida)
}

export function clasificarDisponibilidad(
  activo: boolean,
  stockActual: Prisma.Decimal | string | number,
  stockMinimo: Prisma.Decimal | string | number,
): EstadoDisponibilidad {
  if (!activo) return 'INACTIVO'
  const stock = new Prisma.Decimal(stockActual)
  const minimo = new Prisma.Decimal(stockMinimo)
  if (stock.isZero()) return 'AGOTADO'
  return stock.lessThanOrEqualTo(minimo) ? 'STOCK_BAJO' : 'DISPONIBLE'
}

export function cantidadParaSuperarMinimo(
  stockActual: Prisma.Decimal | string | number,
  stockMinimo: Prisma.Decimal | string | number,
  unidadMedida: string,
) {
  const incremento = permiteFracciones(unidadMedida)
    ? new Prisma.Decimal('0.001')
    : new Prisma.Decimal(1)
  return Prisma.Decimal.max(
    new Prisma.Decimal(0),
    new Prisma.Decimal(stockMinimo).plus(incremento).minus(stockActual),
  ).toFixed(3)
}

export function validarStockMinimo(unidadMedida: string, stockMinimo: string) {
  return permiteFracciones(unidadMedida) || new Prisma.Decimal(stockMinimo).isInteger()
}
