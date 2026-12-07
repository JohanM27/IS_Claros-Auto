// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { SalesPage } from './SalesPage'

const mocks = vi.hoisted(() => ({
  session: { access_token: 'access-token' } as { access_token: string } | null,
  employee: { role: 'ADMINISTRADOR', displayName: 'Johan' } as {
    role: string
    displayName: string
  } | null,
  employeeLoading: false,
  loading: false,
  signOut: vi.fn(),
  list: vi.fn(),
  summary: vi.fn(),
  filteredSummary: vi.fn(),
  detail: vi.fn(),
}))

vi.mock('../auth/AuthContext', () => ({ useAuth: () => mocks }))
vi.mock('../services/api', () => ({
  getSales: mocks.list,
  getSalesSummary: mocks.summary,
  getFilteredSalesSummary: mocks.filteredSummary,
  exportSalesHistory: vi.fn(),
  getSale: mocks.detail,
}))

function renderPage() {
  return render(
    <MemoryRouter>
      <SalesPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.session = { access_token: 'access-token' }
  mocks.employee = { role: 'ADMINISTRADOR', displayName: 'Johan' }
  mocks.employeeLoading = false
  mocks.loading = false
  mocks.list.mockResolvedValue({
    data: [],
    pagination: { page: 1, pageSize: 10, total: 0, totalPages: 1 },
  })
  mocks.summary.mockResolvedValue({
    ventasConfirmadas: 0,
    totalVendido: '0.00',
    ventasHoy: 0,
    totalVendidoHoy: '0.00',
    ventasMes: 0,
    totalVendidoMes: '0.00',
    totalCobrado: '0.00',
    saldoPendiente: '0.00',
    ventasPagadas: 0,
    ventasPendientesPago: 0,
    totalCobradoHoy: '0.00',
    totalCobradoMes: '0.00',
    pagosPorMetodoHoy: { EFECTIVO: '0.00', TARJETA_DEBITO: '0.00', TARJETA_CREDITO: '0.00', TRANSFERENCIA_BANCARIA: '0.00' },
    pagosPorMetodoMes: { EFECTIVO: '0.00', TARJETA_DEBITO: '0.00', TARJETA_CREDITO: '0.00', TRANSFERENCIA_BANCARIA: '0.00' },
    gananciaBrutaEstimada: null,
    pagosDisponibles: true,
    resumenFinancieroDisponible: true,
    moneda: 'HNL',
  })
  mocks.filteredSummary.mockResolvedValue({ ventasEncontradas: 0, ventasConfirmadas: 0, ventasBorrador: 0, ventasAnuladas: 0, totalVentasConfirmadas: '0.00', saldoPendiente: '0.00', cobrosEnPeriodo: 0, totalCobradoEnPeriodo: '0.00', moneda: 'HNL' })
})

afterEach(() => {
  cleanup()
})

describe('página inicial de ventas', () => {
  it('muestra el estado vacío y el resumen de cobros disponible', async () => {
    renderPage()
    expect(await screen.findByText('Todavía no hay ventas registradas.')).toBeTruthy()
    expect(screen.getByText('Historial de cobros')).toBeTruthy()
    expect(screen.getByText('Total cobrado')).toBeTruthy()
    expect(screen.getByText('Cobros por método')).toBeTruthy()
    expect(mocks.list).toHaveBeenCalledWith('access-token', { page: 1, pageSize: 10, ordenarPor: 'fechaCreacion', orden: 'desc' })
    expect(mocks.summary).toHaveBeenCalledOnce()
  })

  it('no consulta ni muestra registros a mecánicos', async () => {
    mocks.employee = { role: 'MECANICO', displayName: 'Técnico' }
    renderPage()
    expect(
      await screen.findByText('Esta cuenta no tiene un rol autorizado para consultar ventas.'),
    ).toBeTruthy()
    expect(mocks.list).not.toHaveBeenCalled()
    expect(mocks.summary).not.toHaveBeenCalled()
  })

  it('pide iniciar sesión si no hay sesión', () => {
    mocks.session = null
    renderPage()
    expect(screen.queryByText('Historial de ventas')).toBeNull()
  })
})
