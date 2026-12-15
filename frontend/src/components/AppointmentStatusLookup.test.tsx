// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppointmentStatusLookup } from './AppointmentStatusLookup'

const getAppointmentStatus = vi.hoisted(() => vi.fn())
vi.mock('../services/api', () => ({ getAppointmentStatus }))
afterEach(cleanup)

describe('consulta pública de citas', () => {
  it('muestra la cancelación y orienta al cliente para pedir otra fecha', async () => {
    const user = userEvent.setup()
    getAppointmentStatus.mockResolvedValue({
      id: '5a0ac46b-a8ea-4f19-9cf3-1596c3a202de',
      status: 'CANCELADA',
      requestedAt: '2030-01-02T16:30:00Z',
      service: { name: 'Diagnóstico' },
    })
    render(<AppointmentStatusLookup />)
    await user.type(screen.getByLabelText('Número de solicitud'), '5a0ac46b-a8ea-4f19-9cf3-1596c3a202de')
    await user.type(screen.getByLabelText('Token privado'), 'a'.repeat(64))
    await user.click(screen.getByRole('button', { name: 'Consultar estado' }))

    expect(getAppointmentStatus).toHaveBeenCalledWith('5a0ac46b-a8ea-4f19-9cf3-1596c3a202de', 'a'.repeat(64))
    expect((await screen.findByRole('status')).textContent).toContain('Cancelada')
    expect(screen.getByText(/solicitar otra fecha/i)).toBeTruthy()
  })

  it('muestra que la nueva fecha está esperando respuesta del cliente', async () => {
    const user = userEvent.setup()
    getAppointmentStatus.mockResolvedValue({
      id: '5a0ac46b-a8ea-4f19-9cf3-1596c3a202de',
      status: 'PENDIENTE_CLIENTE',
      requestedAt: '2030-01-02T16:30:00Z',
      service: { name: 'Diagnóstico' },
    })
    render(<AppointmentStatusLookup credentials={{ id: '5a0ac46b-a8ea-4f19-9cf3-1596c3a202de', lookupToken: 'a'.repeat(64) }} />)
    await user.click(screen.getByRole('button', { name: 'Consultar estado' }))
    expect((await screen.findByRole('status')).textContent).toContain('Esperando tu respuesta')
    expect(screen.getByText(/enlace de confirmación/i)).toBeTruthy()
  })
})
