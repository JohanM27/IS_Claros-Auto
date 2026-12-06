import { z } from 'zod'

export const filtrosOrdenesPendientesSchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    numeroOrden: z.string().trim().max(30).optional(),
    clienteId: z.uuid().optional(),
    placa: z.string().trim().max(20).optional(),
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

export type FiltrosOrdenesPendientes = z.infer<typeof filtrosOrdenesPendientesSchema>

export const confirmarVentaOrdenSchema = z
  .object({
    idempotencyKey: z.uuid(),
    huellaVistaPrevia: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict()
