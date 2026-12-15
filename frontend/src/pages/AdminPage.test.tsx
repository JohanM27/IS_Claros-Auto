// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AdminPage } from './AdminPage'

const mocks = vi.hoisted(() => ({
  session: { access_token: 'token' },
  employee: {
    id: 'employee-1',
    email: 'recepcion@example.com',
    role: 'RECEPCIONISTA',
    displayName: 'Recepción',
  } as { id: string; email: string; role: string; displayName: string } | null,
  list: vi.fn(),
  update: vi.fn(),
  signOut: vi.fn(),
}))

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    session: mocks.session,
    employee: mocks.employee,
    employeeLoading: false,
    loading: false,
    signOut: mocks.signOut,
  }),
}))
vi.mock('../services/api', () => ({
  ApiError: class ApiError extends Error {
    constructor(
      message: string,
      readonly status: number,
    ) {
      super(message)
    }
  },
  getAdminAppointments: mocks.list,
  setAppointmentStatus: mocks.update,
}))
vi.mock('../auth/supabaseClient', () => ({ supabase: null }))
vi.mock('../components/AdminAvailability', () => ({
  AdminAvailability: ({ onRescheduled }: { onRescheduled?: (id: string, requestedAt: string, updatedAt: string, status: string) => void }) => (
    <button onClick={() => onRescheduled?.('appointment-4', '2030-01-03T16:00:00.000Z', '2029-12-03T12:00:00.000Z', 'PENDIENTE_CLIENTE')}>
      Elegir nuevo horario
    </button>
  ),
}))

afterEach(cleanup)
beforeEach(() => {
  vi.clearAllMocks()
  mocks.employee = {
    id: 'employee-1',
    email: 'recepcion@example.com',
    role: 'RECEPCIONISTA',
    displayName: 'Recepción',
  }
  mocks.list.mockResolvedValue([
    {
      id: 'appointment-1',
      status: 'PENDIENTE',
      requestedAt: '2030-01-01T16:00:00.000Z',
      createdAt: '2029-12-01T12:00:00.000Z',
      notes: null,
      customer: { name: 'María López', phone: '+504 9999 0000', email: null },
      vehicle: { make: 'Toyota', model: 'Corolla', year: 2020 },
      service: { id: 'diagnostico', name: 'Diagnóstico' },
    },
  ])
  mocks.update.mockResolvedValue({
    id: 'appointment-1',
    status: 'CONFIRMADA',
    requestedAt: '2030-01-01T16:00:00.000Z',
    createdAt: '2029-12-01T12:00:00.000Z',
  })
})

function renderAdmin() {
  return render(
    <MemoryRouter>
      <AdminPage />
    </MemoryRouter>,
  )
}

describe('panel administrativo', () => {
  it('consulta el API con la sesión y presenta la solicitud de cita', async () => {
    renderAdmin()
    expect(await screen.findByText('María López')).toBeTruthy()
    expect(mocks.list).toHaveBeenCalledWith('token')
  })

  it('pone primero las solicitudes recién recibidas aunque su cita sea posterior', async () => {
    mocks.employee = { ...mocks.employee!, id: 'employee-order' }
    const older = {
      id: 'older', status: 'PENDIENTE', requestedAt: '2030-01-10T16:00:00.000Z',
      createdAt: '2029-12-01T12:00:00.000Z', notes: null,
      customer: { name: 'Solicitud anterior', phone: '99990000', email: null },
      vehicle: { make: 'Toyota', model: 'Corolla', year: 2020 },
      service: { id: 'diagnostico', name: 'Diagnóstico' },
    }
    mocks.list.mockResolvedValueOnce([
      older,
      { ...older, id: 'newer', customer: { ...older.customer, name: 'Solicitud nueva' }, requestedAt: '2030-01-02T16:00:00.000Z', createdAt: '2029-12-02T12:00:00.000Z' },
    ])
    renderAdmin()
    await screen.findByText('Solicitud nueva')
    const names = Array.from(document.querySelectorAll('.admin-appointment-customer h4')).map((node) => node.textContent)
    expect(names).toEqual(['Solicitud nueva', 'Solicitud anterior'])
  })

  it('sube una cita reprogramada al principio y conserva el orden tras actualizar', async () => {
    const user = userEvent.setup()
    mocks.employee = { ...mocks.employee!, id: 'employee-reorder' }
    const older = {
      id: 'appointment-4', status: 'CONFIRMADA', requestedAt: '2030-01-10T16:00:00.000Z',
      createdAt: '2029-12-01T12:00:00.000Z', updatedAt: '2029-12-01T12:00:00.000Z', notes: null,
      customer: { name: 'Cita reprogramada', phone: '97050420', email: null },
      vehicle: { make: 'Toyota', model: 'Corolla', year: 2020 },
      service: { id: 'diagnostico', name: 'Diagnóstico' },
    }
    const newer = {
      ...older, id: 'appointment-6', status: 'CANCELADA',
      createdAt: '2029-12-02T12:00:00.000Z', updatedAt: '2029-12-02T12:00:00.000Z',
      customer: { ...older.customer, name: 'Solicitud reciente' },
    }
    mocks.list.mockResolvedValueOnce([newer, older]).mockResolvedValue([
      { ...older, status: 'PENDIENTE_CLIENTE', updatedAt: '2029-12-03T12:00:00.000Z', confirmationToken: 'a'.repeat(64) },
      newer,
    ])
    renderAdmin()
    await screen.findByText('Cita reprogramada')
    const names = () => Array.from(document.querySelectorAll('.admin-appointment-customer h4')).map((node) => node.textContent)
    expect(names()).toEqual(['Solicitud reciente', 'Cita reprogramada'])
    await user.click(screen.getByRole('button', { name: 'Reprogramar' }))
    await user.click(screen.getByRole('button', { name: 'Elegir nuevo horario' }))
    expect(names()).toEqual(['Cita reprogramada', 'Solicitud reciente'])
    await user.click(screen.getByRole('button', { name: 'Actualizar' }))
    expect(names()).toEqual(['Cita reprogramada', 'Solicitud reciente'])
  })

  it('carga las citas usando el perfil de empleado ya conservado en autenticación', () => {
    mocks.list.mockImplementation(() => new Promise(() => {}))
    const view = renderAdmin()

    expect(mocks.list).toHaveBeenCalledWith('token')
    view.unmount()
  })

  it('permite actualizar la lista de citas manualmente', async () => {
    const user = userEvent.setup()
    renderAdmin()
    await user.click(await screen.findByRole('button', { name: 'Actualizar' }))
    expect(mocks.list).toHaveBeenCalledTimes(2)
  })

  it('envía la confirmación al API y actualiza el estado presentado', async () => {
    const user = userEvent.setup()
    renderAdmin()
    await user.click(await screen.findByRole('button', { name: 'Confirmar' }))
    expect(mocks.update).toHaveBeenCalledWith('token', 'appointment-1', 'CONFIRMADA', false)
    expect(await screen.findByText('Confirmada', { exact: true })).toBeTruthy()
  })

  it('permite cancelar una cita confirmada y prepara el aviso al cliente', async () => {
    const user = userEvent.setup()
    const confirmation = vi.spyOn(window, 'confirm').mockReturnValue(true)
    mocks.employee = { ...mocks.employee!, id: 'employee-2' }
    mocks.list.mockResolvedValueOnce([{
      id: 'appointment-2', status: 'CONFIRMADA', requestedAt: '2030-01-01T16:00:00.000Z',
      createdAt: '2029-12-01T12:00:00.000Z', notes: null,
      customer: { name: 'Ana López', phone: '+504 9999 0000', email: null },
      vehicle: { make: 'Toyota', model: 'Corolla', year: 2020 },
      service: { id: 'diagnostico', name: 'Diagnóstico' },
    }])
    mocks.update.mockResolvedValueOnce({ id: 'appointment-2', status: 'CANCELADA' })
    renderAdmin()
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }))

    expect(mocks.update).toHaveBeenCalledWith('token', 'appointment-2', 'CANCELADA', false)
    expect(await screen.findByText('Cita cancelada.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Avisar al cliente' }).getAttribute('href')).toContain('wa.me/50499990000')
    confirmation.mockRestore()
  })

  it('avisa a recepción cuando el cliente confirma desde su enlace', async () => {
    const user = userEvent.setup()
    mocks.employee = { ...mocks.employee!, id: 'employee-3' }
    const pending = {
      id: 'appointment-3', status: 'PENDIENTE_CLIENTE', requestedAt: '2030-01-02T16:00:00.000Z',
      createdAt: '2029-12-01T12:00:00.000Z', notes: null,
      customer: { name: 'Ana López', phone: '+504 9999 0000', email: null },
      vehicle: { make: 'Toyota', model: 'Corolla', year: 2020 },
      service: { id: 'diagnostico', name: 'Diagnóstico' },
      confirmationToken: 'a'.repeat(64),
    }
    mocks.list.mockResolvedValueOnce([pending]).mockResolvedValueOnce([{ ...pending, status: 'CONFIRMADA' }])
    renderAdmin()
    await screen.findByText('Ana López')
    await user.click(screen.getByRole('button', { name: 'Actualizar' }))
    expect(await screen.findByText('El cliente aceptó el nuevo horario. La cita ya está confirmada.')).toBeTruthy()
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('muestra las acciones de seguimiento tras reprogramar una cita confirmada', async () => {
    const user = userEvent.setup()
    mocks.employee = { ...mocks.employee!, id: 'employee-4' }
    const confirmed = {
      id: 'appointment-4', status: 'CONFIRMADA', requestedAt: '2030-01-02T16:00:00.000Z',
      createdAt: '2029-12-01T12:00:00.000Z', notes: null,
      customer: { name: 'Juan Pérez', phone: '97050420', email: null },
      vehicle: { make: 'Toyota', model: 'Tacoma', year: 2020 },
      service: { id: 'aceite', name: 'Cambio de aceite' },
    }
    mocks.list.mockResolvedValueOnce([confirmed]).mockResolvedValueOnce([{
      ...confirmed, status: 'PENDIENTE_CLIENTE', requestedAt: '2030-01-03T16:00:00.000Z', confirmationToken: 'a'.repeat(64),
    }])
    renderAdmin()
    await user.click(await screen.findByRole('button', { name: 'Reprogramar' }))
    await user.click(screen.getByRole('button', { name: 'Elegir nuevo horario' }))

    expect(screen.getAllByText('Esperando al cliente', { exact: true }).length).toBeGreaterThan(1)
    expect(screen.queryByRole('button', { name: 'Cliente aceptó' })).toBeNull()
    const message = decodeURIComponent(screen.getByRole('link', { name: 'Enviar propuesta' }).getAttribute('href') ?? '')
    expect(message).toContain('wa.me/50497050420')
    expect(message).toContain('https://claros-auto.onrender.com/citas/confirmar?id=appointment-4&token=')
  })

  it('descarta una carga antigua que termina después de cambiar el estado', async () => {
    const user = userEvent.setup()
    let resolveOldList!: (rows: unknown[]) => void
    mocks.employee = { ...mocks.employee!, id: 'employee-5' }
    const confirmed = {
      id: 'appointment-5', status: 'CONFIRMADA', requestedAt: '2030-01-02T16:00:00.000Z',
      createdAt: '2029-12-01T12:00:00.000Z', notes: null,
      customer: { name: 'Ana López', phone: '99990000', email: null },
      vehicle: { make: 'Toyota', model: 'Corolla', year: 2020 },
      service: { id: 'diagnostico', name: 'Diagnóstico' },
    }
    mocks.list.mockResolvedValueOnce([confirmed])
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOldList = resolve }))
    mocks.update.mockResolvedValueOnce({ id: confirmed.id, status: 'CANCELADA' })
    const confirmation = vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderAdmin()
    await screen.findByText('Ana López')
    await user.click(screen.getByRole('button', { name: 'Actualizar' }))
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(await screen.findByText('Cancelada', { exact: true })).toBeTruthy()
    await act(async () => { resolveOldList([confirmed]) })
    expect(screen.getByText('Cancelada', { exact: true })).toBeTruthy()
    confirmation.mockRestore()
  })

  it('permite cerrar la sesión desde el panel', async () => {
    const user = userEvent.setup()
    renderAdmin()
    await user.click(await screen.findByRole('button', { name: 'Cerrar sesión' }))
    expect(mocks.signOut).toHaveBeenCalledOnce()
  })

  it('explica cuando la cuenta no tiene perfil autorizado', async () => {
    mocks.employee = null
    renderAdmin()
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(mocks.list).not.toHaveBeenCalled()
  })
})
