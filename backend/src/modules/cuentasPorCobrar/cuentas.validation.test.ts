import { describe, expect, it } from 'vitest'
import { fechaCreditoSchema, filtrosCarteraSchema, rangoCobrosSchema } from './cuentas.validation.js'

describe('validación de filtros y cambios de crédito', () => {
  it('aplica orden y paginación segura por defecto', () => {
    expect(filtrosCarteraSchema.parse({})).toMatchObject({ orden: 'SALDO_DESC', page: 1, pageSize: 25 })
    expect(filtrosCarteraSchema.safeParse({ page: 0, pageSize: 500 }).success).toBe(false)
  })

  it('valida fecha y motivo de autorización', () => {
    expect(fechaCreditoSchema.safeParse({ fechaVencimiento: '2026-12-20', motivo: 'Aprobación del administrador' }).success).toBe(true)
    expect(fechaCreditoSchema.safeParse({ fechaVencimiento: 'ayer', motivo: 'corto' }).success).toBe(false)
  })

  it('acepta intervalos personalizados completos y rechaza intervalos incompletos o invertidos', () => {
    expect(rangoCobrosSchema.safeParse({ periodo: 'PERSONALIZADO', desde: '2026-12-01', hasta: '2026-12-05' }).success).toBe(true)
    expect(rangoCobrosSchema.safeParse({ periodo: 'PERSONALIZADO', desde: '2026-12-05' }).success).toBe(false)
    expect(rangoCobrosSchema.safeParse({ periodo: 'PERSONALIZADO', desde: '2026-12-06', hasta: '2026-12-05' }).success).toBe(false)
  })
})
