import { Prisma } from '../../generated/prisma/client.js'

export function redondearImporteVenta(value: Prisma.Decimal | string) {
  return new Prisma.Decimal(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
}

export function calcularSubtotalDetalleVenta(
  cantidad: Prisma.Decimal | string,
  precioUnitario: Prisma.Decimal | string,
) {
  return redondearImporteVenta(new Prisma.Decimal(cantidad).mul(new Prisma.Decimal(precioUnitario)))
}

export function sumarImportesVenta(values: Array<Prisma.Decimal | string>) {
  return values.reduce<Prisma.Decimal>(
    (sum, value) => sum.plus(redondearImporteVenta(value)),
    new Prisma.Decimal(0),
  )
}

export function calcularSaldoPendienteVenta(
  total: Prisma.Decimal | string,
  pagosRegistrados: Array<Prisma.Decimal | string>,
) {
  return redondearImporteVenta(total).minus(sumarImportesVenta(pagosRegistrados))
}
