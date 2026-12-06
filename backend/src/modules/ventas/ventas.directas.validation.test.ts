import { describe, expect, it } from 'vitest'
import {
  actualizarVentaDirectaSchema,
  buscarCatalogoVentasSchema,
  confirmarVentaDirectaSchema,
  crearVentaDirectaSchema,
} from './ventas.directas.validation.js'

const productId = '753fc1f2-35cd-4e95-8f63-563b960405a8'

describe('validación de ventas directas', () => {
  it('conserva el código de barras como cadena para mantener ceros iniciales', () => {
    expect(buscarCatalogoVentasSchema.parse({ q: '000012340056' }).q).toBe('000012340056')
  })

  it('acepta hasta cien UUID para recuperar todas las líneas de un borrador', () => {
    expect(buscarCatalogoVentasSchema.parse({ ids: `${productId},${productId}` }).ids).toEqual([
      productId,
      productId,
    ])
    expect(buscarCatalogoVentasSchema.safeParse({ ids: 'no-es-uuid' }).success).toBe(false)
  })

  it('acepta cantidad fraccionada positiva y cliente opcional', () => {
    expect(
      crearVentaDirectaSchema.safeParse({
        observaciones: null,
        detalles: [{ repuestoId: productId, cantidad: '4.500' }],
      }).success,
    ).toBe(true)
  })

  it('rechaza cantidad cero, negativa, superior a tres decimales y campos de precio enviados', () => {
    for (const cantidad of ['0', '-1', '1.0001']) {
      expect(
        crearVentaDirectaSchema.safeParse({ detalles: [{ repuestoId: productId, cantidad }] })
          .success,
      ).toBe(false)
    }
    expect(
      crearVentaDirectaSchema.safeParse({
        detalles: [{ repuestoId: productId, cantidad: '1', precioUnitario: '0.01' }],
      }).success,
    ).toBe(false)
  })

  it('requiere fecha de versión para cambios y UUID para confirmar', () => {
    expect(
      actualizarVentaDirectaSchema.safeParse({
        detalles: [{ repuestoId: productId, cantidad: '1' }],
      }).success,
    ).toBe(false)
    expect(
      confirmarVentaDirectaSchema.safeParse({
        claveIdempotencia: 'no-uuid',
        fechaActualizacionEsperada: '2026-12-05T10:00:00Z',
      }).success,
    ).toBe(false)
  })
})
