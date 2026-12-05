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
  detail: vi.fn(),
}))

vi.mock('../auth/AuthContext', () => ({ useAuth: () => mocks }))
vi.mock('../services/api', () => ({
  getSales: mocks.list,
  getSalesSummary: mocks.summary,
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
    totalCobrado: null,
    saldoPendiente: null,
    gananciaBrutaEstimada: null,
    pagosDisponibles: false,
    moneda: 'HNL',
  })
})

afterEach(() => {
  cleanup()
})

describe('página inicial de ventas', () => {
  it('muestra el estado vacío real y aclara que los pagos no están disponibles', async () => {
    renderPage()
    expect(await screen.findByText('Todavía no hay ventas registradas.')).toBeTruthy()
    expect(screen.getAllByText(/No disponible · módulo de pagos pendiente/)).toHaveLength(3)
    expect(mocks.list).toHaveBeenCalledWith('access-token', { page: 1, pageSize: 10 })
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
