// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { AppointmentProposalPage } from './AppointmentProposalPage'

const api = vi.hoisted(() => ({ get: vi.fn(), accept: vi.fn() }))
vi.mock('../services/api', () => ({ getAppointmentProposal: api.get, acceptAppointmentProposal: api.accept }))
vi.mock('../components/PageMetadata', () => ({ PageMetadata: () => null }))
afterEach(() => { cleanup(); vi.clearAllMocks() })

it('solo confirma cuando el cliente pulsa aceptar', async () => {
  const user = userEvent.setup()
  const pending = { id: 'appointment-1', status: 'PENDIENTE_CLIENTE', requestedAt: '2030-01-03T16:00:00Z', service: { name: 'Cambio de aceite' } }
  api.get.mockResolvedValue(pending)
  api.accept.mockResolvedValue({ ...pending, status: 'CONFIRMADA' })
  render(<MemoryRouter initialEntries={['/citas/confirmar?id=appointment-1&token=secret']}><AppointmentProposalPage /></MemoryRouter>)
  expect(await screen.findByRole('button', { name: 'Aceptar nueva fecha' })).toBeTruthy()
  expect(api.accept).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Aceptar nueva fecha' }))
  expect(api.accept).toHaveBeenCalledWith('appointment-1', 'secret')
  expect(await screen.findByText(/taller ya recibió tu respuesta/i)).toBeTruthy()
})
