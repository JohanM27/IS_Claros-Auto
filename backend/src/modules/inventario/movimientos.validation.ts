import { z } from 'zod'

export const motivosEntrada = [
  'INVENTARIO_INICIAL',
  'COMPRA',
  'DEVOLUCION_CLIENTE',
  'AJUSTE_POSITIVO',
  'OTRO',
] as const
export const motivosSalida = [
  'PRODUCTO_DANADO',
  'PERDIDA',
  'DEVOLUCION_COMPRA',
  'AJUSTE_NEGATIVO',
  'OTRO',
] as const
export const tiposMovimiento = ['ENTRADA', 'SALIDA'] as const

const cantidadPositiva = z
  .string()
  .regex(/^\d{1,9}(?:\.\d{1,3})?$/)
  .refine((value) => Number(value) > 0, 'La cantidad debe ser mayor que cero.')
const costoUnitarioSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
  z
    .string()
    .regex(/^\d{1,10}(?:\.\d{1,2})?$/)
    .nullable()
    .optional(),
)
const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z.string().trim().max(max).nullable().optional(),
  )

const commonMovementFields = {
  repuestoId: z.uuid(),
  cantidad: cantidadPositiva,
  referencia: optionalText(120),
  observaciones: optionalText(1000),
  movimientoOrigenId: z.uuid().nullable().optional(),
  claveIdempotencia: z.uuid(),
}

function requireCorrectionNotes(
  value: { motivo: string; observaciones?: string | null; movimientoOrigenId?: string | null },
  ctx: z.RefinementCtx,
) {
  if (
    (value.motivo.startsWith('AJUSTE_') || value.motivo === 'OTRO') &&
    !value.observaciones?.trim()
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['observaciones'],
      message: 'Explica el ajuste u otro motivo.',
    })
  }
  if (value.movimientoOrigenId && !value.motivo.startsWith('AJUSTE_')) {
    ctx.addIssue({
      code: 'custom',
      path: ['movimientoOrigenId'],
      message: 'Solo un ajuste puede corregir otro movimiento.',
    })
  }
}

export const entradaInventarioSchema = z
  .object({
    ...commonMovementFields,
    motivo: z.enum(motivosEntrada),
    costoUnitario: costoUnitarioSchema,
  })
  .strict()
  .superRefine(requireCorrectionNotes)

export const salidaInventarioSchema = z
  .object({ ...commonMovementFields, motivo: z.enum(motivosSalida) })
  .strict()
  .superRefine(requireCorrectionNotes)

export const filtrosMovimientosSchema = z
  .object({
    q: z.string().trim().max(180).optional(),
    tipoMovimiento: z.enum(tiposMovimiento).optional(),
    motivo: z
      .enum([
        ...motivosEntrada.filter((reason) => reason !== 'OTRO'),
        ...motivosSalida.filter((reason) => reason !== 'OTRO'),
        'OTRO',
      ])
      .optional(),
    fechaDesde: z.iso.date().optional(),
    fechaHasta: z.iso.date().optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(10),
  })
  .strict()
  .refine(({ fechaDesde, fechaHasta }) => !fechaDesde || !fechaHasta || fechaDesde <= fechaHasta, {
    path: ['fechaHasta'],
    message: 'La fecha final debe ser igual o posterior a la inicial.',
  })

export type EntradaInventarioInput = z.infer<typeof entradaInventarioSchema>
export type SalidaInventarioInput = z.infer<typeof salidaInventarioSchema>
export type FiltrosMovimientos = z.infer<typeof filtrosMovimientosSchema>
