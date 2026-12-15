// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AdminAvailability } from './AdminAvailability'

const mocks = vi.hoisted(() => ({
  getAvailability: vi.fn(),
  adminSettingsRequest: vi.fn(),
  getAdminAppointments: vi.fn(),
  getServices: vi.fn(),
}))
vi.mock('../services/api', () => mocks)
vi.mock('../auth/PermissionGuard', () => ({ usePermissions: () => ({ can: () => true }) }))
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks() })

describe('reprogramación de citas', () => {
  it('abre citas vencidas desde hoy y bloquea fechas anteriores', () => {
    mocks.getAvailability.mockResolvedValue({ horarios: [] })
    render(<AdminAvailability token="token" appointment={{
      id: 'appointment-old', status: 'CONFIRMADA', requestedAt: '2020-01-02T15:00:00.000Z',
      createdAt: '2020-01-01T12:00:00.000Z', notes: null,
      customer: { name: 'Ana López', phone: '99990000', email: null },
      vehicle: { make: 'Toyota', model: 'Corolla', year: 2020 },
      service: { id: 'diagnostico', name: 'Diagnóstico' },
    }} />)
    const date = screen.getByLabelText('Fecha') as HTMLInputElement
    expect(date.value).toBe(date.min)
    expect(date.value).not.toBe('2020-01-02')
  })

  it('reserva el horario y comunica que falta la respuesta del cliente', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const onRescheduled = vi.fn()
    mocks.getAvailability.mockResolvedValue({
      horarios: [{ inicio: '2030-01-03T15:00:00.000Z', disponible: true, motivo: null }],
    })
    mocks.adminSettingsRequest.mockResolvedValue({
      id: 'appointment-1', requestedAt: '2030-01-03T15:00:00.000Z', updatedAt: '2029-12-03T12:00:00.000Z', status: 'PENDIENTE_CLIENTE',
    })

    render(<AdminAvailability token="token" appointment={{
      id: 'appointment-1', status: 'CONFIRMADA', requestedAt: '2030-01-02T15:00:00.000Z',
      createdAt: '2030-01-01T12:00:00.000Z', notes: null,
      customer: { name: 'Ana López', phone: '99990000', email: null },
      vehicle: { make: 'Toyota', model: 'Corolla', year: 2020 },
      service: { id: 'diagnostico', name: 'Diagnóstico' },
    }} onRescheduled={onRescheduled} />)

    await user.click(await screen.findByRole('button', { name: /Disponible/ }))
    expect(confirm).toHaveBeenCalled()
    expect(mocks.adminSettingsRequest).toHaveBeenCalledWith(
      '/configuracion/citas/appointment-1/reprogramar', 'token', 'PATCH',
      { requestedAt: '2030-01-03T15:00:00.000Z' },
    )
    expect(onRescheduled).toHaveBeenCalledWith('appointment-1', '2030-01-03T15:00:00.000Z', '2029-12-03T12:00:00.000Z', 'PENDIENTE_CLIENTE')
    expect((await screen.findByRole('status')).textContent).toContain('aceptarla desde el enlace')
  })
})
