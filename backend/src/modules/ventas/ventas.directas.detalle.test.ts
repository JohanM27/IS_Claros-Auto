import { beforeEach, describe, expect, it, vi } from 'vitest'
import { consultarVentaDirecta } from './ventas.directas.repository.js'

const mocks = vi.hoisted(() => ({ detail: vi.fn() }))
vi.mock('./ventas.repository.js', () => ({ consultarVenta: mocks.detail }))

beforeEach(() => vi.resetAllMocks())

describe('contrato de detalle de venta directa', () => {
  it.each([true, false])(
    'conserva historial de pagos y saldo en la respuesta (costos: %s)',
    async (includeCosts) => {
      const detail = {
        id: 'venta',
        tipoVenta: 'VENTA_DIRECTA',
        estado: 'CONFIRMADA',
        estadoPago: 'PENDIENTE',
        totalPagado: '0.00',
        saldoPendiente: '200.00',
        historialPagos: [],
        detalles: [{ id: 'detalle', subtotal: '200.00' }],
      }
      mocks.detail.mockResolvedValue(detail)
      expect(await consultarVentaDirecta('venta', includeCosts)).toEqual(detail)
      expect(mocks.detail).toHaveBeenCalledWith('venta', includeCosts)
    },
  )

  it('conserva pagos existentes y sus importes', async () => {
    const detail = {
      tipoVenta: 'VENTA_DIRECTA',
      estadoPago: 'PAGO_PARCIAL',
      totalPagado: '50.00',
      saldoPendiente: '150.00',
      historialPagos: [{ id: 'pago', totalCobrado: '50.00' }],
    }
    mocks.detail.mockResolvedValue(detail)
    expect(await consultarVentaDirecta('venta', true)).toEqual(detail)
  })

  it.each([null, { tipoVenta: 'ORDEN_TRABAJO' }])(
    'rechaza ventas que no son directas o no existen',
    async (detail) => {
      mocks.detail.mockResolvedValue(detail)
      expect(await consultarVentaDirecta('venta', false)).toBeNull()
    },
  )
})
