import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ findUnique: vi.fn(), updateMany: vi.fn() }))
vi.mock('../../config/database.js', () => ({ prisma: { appointment: db } }))
import { acceptProposal, confirmationToken, readProposal } from './cita.confirmacion.js'

const proposal = {
  id: '5a0ac46b-a8ea-4f19-9cf3-1596c3a202de', status: 'PENDIENTE_CLIENTE',
  requestedAt: new Date('2030-01-03T16:00:00.000Z'), lookupTokenHash: 'a'.repeat(64),
  service: { name: 'Cambio de aceite' },
}

beforeEach(() => { vi.clearAllMocks(); db.findUnique.mockResolvedValue(proposal); db.updateMany.mockResolvedValue({ count: 1 }) })

describe('confirmación pública de una reprogramación', () => {
  it('acepta solo el enlace del horario actual y cambia el estado una vez', async () => {
    const token = confirmationToken(proposal)
    expect((await acceptProposal(proposal.id, token)).status).toBe('CONFIRMADA')
    expect(db.updateMany).toHaveBeenCalledWith({
      where: { id: proposal.id, requestedAt: proposal.requestedAt, status: 'PENDIENTE_CLIENTE' },
      data: { status: 'CONFIRMADA' },
    })
    await expect(readProposal(proposal.id, 'b'.repeat(64))).rejects.toMatchObject({ status: 404 })
    db.findUnique.mockResolvedValueOnce({ ...proposal, requestedAt: new Date('2030-01-04T16:00:00.000Z') })
    await expect(readProposal(proposal.id, token)).rejects.toMatchObject({ status: 404 })
  })

  it('rechaza una propuesta ya cambiada aunque dos personas pulsen aceptar', async () => {
    db.updateMany.mockResolvedValueOnce({ count: 0 })
    await expect(acceptProposal(proposal.id, confirmationToken(proposal))).rejects.toMatchObject({ status: 409 })
  })
})
