// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CashDeskPage } from './CashDeskPage'

const mocks = vi.hoisted(() => ({ status: vi.fn(), sessions: vi.fn() }))
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    session: { access_token: 'token' },
    employee: { id: 'admin', role: 'ADMINISTRADOR', displayName: 'Admin' },
    loading: false,
    employeeLoading: false,
    signOut: vi.fn(),
  }),
}))
vi.mock('../services/api', () => ({ getCashStatus: mocks.status, getCashSessions: mocks.sessions }))
beforeEach(() => {
  vi.resetAllMocks()
  mocks.sessions.mockResolvedValue({ data: [], pagination: { totalPages: 1 } })
})
afterEach(cleanup)
const renderPage = () =>
  render(
    <MemoryRouter initialEntries={['/admin/caja']}>
      <CashDeskPage />
    </MemoryRouter>,
  )

describe('acciones de la caja unificada', () => {
  it('muestra apertura cuando la caja está cerrada y no ofrece cierre ni arqueo', async () => {
    mocks.status.mockResolvedValue({ caja: { nombre: 'Caja principal' }, sesionActiva: null })
    renderPage()
    expect(await screen.findByRole('button', { name: 'Abrir caja' })).toBeTruthy()
    expect(screen.getByLabelText('Efectivo inicial (L)')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Cerrar caja' })).toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Secciones de caja' })).toBeNull()
  })

  it('reúne arqueo, egresos y cierre en el resumen de una sesión abierta', async () => {
    mocks.status.mockResolvedValue({
      caja: { nombre: 'Caja principal' },
      sesionActiva: {
        numeroSesion: 'CAJ-001',
        usuarioApertura: { displayName: 'Admin' },
        fechaApertura: '2026-12-07T12:00:00Z',
        fondoInicial: '100.00',
        ingresos: '200.00',
        egresos: '0.00',
        saldoEsperado: '300.00',
      },
    })
    renderPage()
    expect(await screen.findByRole('button', { name: 'Cerrar caja' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Vender productos' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Cobrar una orden' })).toBeTruthy()
    await userEvent.click(screen.getByText('Más opciones'))
    expect(screen.getByRole('link', { name: 'Contar efectivo sin cerrar' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Registrar salida de efectivo' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Abrir caja' })).toBeNull()
  })

  it('no presenta la caja como cerrada mientras no puede conocer su estado', async () => {
    mocks.status.mockRejectedValue(new Error('Sin conexión'))
    renderPage()
    expect((await screen.findByRole('alert')).textContent).toContain('Sin conexión')
    expect(screen.queryByText('Caja cerrada')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Abrir caja' })).toBeNull()
  })
})
