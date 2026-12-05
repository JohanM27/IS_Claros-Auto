import { z } from 'zod'

export const tiposVenta = ['VENTA_DIRECTA', 'ORDEN_TRABAJO'] as const
export const estadosVenta = ['BORRADOR', 'CONFIRMADA', 'ANULADA'] as const

export const filtrosVentasSchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    tipoVenta: z.enum(tiposVenta).optional(),
    estado: z.enum(estadosVenta).optional(),
    fechaDesde: z.iso.date().optional(),
    fechaHasta: z.iso.date().optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    pageSize: z.coerce
      .number()
      .int()
      .refine((value) => [10, 25, 50, 100].includes(value))
      .default(10),
  })
  .strict()
  .refine(({ fechaDesde, fechaHasta }) => !fechaDesde || !fechaHasta || fechaDesde <= fechaHasta, {
    path: ['fechaHasta'],
    message: 'La fecha final debe ser igual o posterior a la inicial.',
  })

export type FiltrosVentas = z.infer<typeof filtrosVentasSchema>
