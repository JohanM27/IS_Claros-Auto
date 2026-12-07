import { z } from 'zod'

export const tiposVenta = ['VENTA_DIRECTA', 'ORDEN_TRABAJO'] as const
export const estadosVenta = ['BORRADOR', 'CONFIRMADA', 'ANULADA'] as const
export const estadosPagoVenta = ['PENDIENTE', 'PAGO_PARCIAL', 'PAGADO'] as const
export const metodosPagoVenta = ['EFECTIVO', 'TARJETA_DEBITO', 'TARJETA_CREDITO', 'TRANSFERENCIA_BANCARIA'] as const

export const filtrosVentasSchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    tipoVenta: z.enum(tiposVenta).optional(),
    estado: z.enum(estadosVenta).optional(),
    estadoPago: z.enum(estadosPagoVenta).optional(),
    metodoPago: z.enum(metodosPagoVenta).optional(),
    condicionPago: z.enum(['CONTADO', 'CREDITO']).optional(),
    clienteId: z.uuid().optional(),
    vehiculoId: z.uuid().optional(),
    placa: z.string().trim().min(1).max(20).optional(),
    responsableId: z.uuid().optional(),
    fechaDesde: z.iso.date().optional(),
    fechaHasta: z.iso.date().optional(),
    fechaPagoDesde: z.iso.date().optional(),
    fechaPagoHasta: z.iso.date().optional(),
    montoMin: z.coerce.number().finite().min(0).optional(),
    montoMax: z.coerce.number().finite().min(0).optional(),
    ordenarPor: z.enum(['fechaCreacion', 'total', 'numeroVenta']).default('fechaCreacion'),
    orden: z.enum(['asc', 'desc']).default('desc'),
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
  .refine(({ fechaPagoDesde, fechaPagoHasta }) => !fechaPagoDesde || !fechaPagoHasta || fechaPagoDesde <= fechaPagoHasta, {
    path: ['fechaPagoHasta'], message: 'La fecha final de pago debe ser igual o posterior a la inicial.',
  })
  .refine(({ montoMin, montoMax }) => montoMin === undefined || montoMax === undefined || montoMin <= montoMax, {
    path: ['montoMax'], message: 'El importe máximo debe ser igual o superior al mínimo.',
  })

export type FiltrosVentas = z.infer<typeof filtrosVentasSchema>
