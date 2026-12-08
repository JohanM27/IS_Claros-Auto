// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DirectSalePage } from './DirectSalePage'

const mocks = vi.hoisted(() => ({
  sale: vi.fn(),
  categories: vi.fn(),
  catalog: vi.fn(),
  movements: vi.fn(),
}))
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    session: { access_token: 'token' },
    employee: { role: 'ADMINISTRADOR', displayName: 'Admin' },
    employeeLoading: false,
    loading: false,
    signOut: vi.fn(),
  }),
}))
vi.mock('../components/AdminNavigation', () => ({ AdminNavigation: () => null }))
vi.mock('../services/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/api')>()),
  getSale: mocks.sale,
  getSaleCategories: mocks.categories,
  searchSaleCatalog: mocks.catalog,
  getDirectSaleMovements: mocks.movements,
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('detalle de venta en caja', () => {
  it.each([undefined, []])(
    'muestra una venta confirmada sin derribar la vista cuando no hay historial (%j)',
    async (historialPagos) => {
      mocks.sale.mockResolvedValue({
        id: 'sale-id',
        numeroVenta: 'VEN-000002',
        tipoVenta: 'VENTA_DIRECTA',
        estado: 'CONFIRMADA',
        estadoPago: 'PENDIENTE',
        total: '200.00',
        totalPagado: '0.00',
        saldoPendiente: '200.00',
        cliente: null,
        usuarioRegistro: { displayName: 'Admin' },
        fechaConfirmacion: '2026-12-07T12:00:00Z',
        historialPagos,
        detalles: [
          {
            id: 'line-id',
            descripcionHistorica: 'Filtro de aceite',
            skuHistorico: 'REP-001',
            cantidad: '1',
            precioUnitario: '200.00',
            subtotal: '200.00',
          },
        ],
      })
      mocks.categories.mockResolvedValue([])
      mocks.catalog.mockResolvedValue({ data: [], pagination: { totalPages: 1 } })
      mocks.movements.mockResolvedValue([])
      render(
        <MemoryRouter initialEntries={['/admin/caja/ventas/sale-id']}>
          <Routes>
            <Route path="/admin/caja/ventas/:id" element={<DirectSalePage />} />
          </Routes>
        </MemoryRouter>,
      )
      expect(await screen.findByText('Filtro de aceite')).toBeTruthy()
      expect(screen.getByText('Todavía no hay pagos registrados.')).toBeTruthy()
      expect(
        screen.getByRole('link', { name: 'Registrar cobro en caja' }).getAttribute('href'),
      ).toBe('/admin/caja/ventas/sale-id/cobrar')
      expect(screen.getByRole('button', { name: 'Comprobante de venta' })).toBeTruthy()
    },
  )
})
