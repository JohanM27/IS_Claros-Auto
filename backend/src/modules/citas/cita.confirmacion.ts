import { createHmac, timingSafeEqual } from 'node:crypto'
import { prisma } from '../../config/database.js'
import { HttpError } from '../../utils/httpError.js'

type Proposal = { id: string; requestedAt: Date; lookupTokenHash: string; status: string }

export function confirmationToken(proposal: Proposal) {
  return createHmac('sha256', proposal.lookupTokenHash)
    .update(`${proposal.id}:${proposal.requestedAt.toISOString()}`)
    .digest('hex')
}

function validToken(proposal: Proposal, token: string | undefined) {
  return !!token && /^[a-f0-9]{64}$/i.test(token) &&
    timingSafeEqual(Buffer.from(confirmationToken(proposal), 'hex'), Buffer.from(token, 'hex'))
}

export async function readProposal(id: string, token: string | undefined) {
  const proposal = await prisma.appointment.findUnique({
    where: { id },
    select: { id: true, status: true, requestedAt: true, lookupTokenHash: true, service: { select: { name: true } } },
  })
  if (!proposal || !validToken(proposal, token)) throw new HttpError(404, 'PROPOSAL_NOT_FOUND', 'El enlace de confirmación no es válido.')
  return { id: proposal.id, status: proposal.status, requestedAt: proposal.requestedAt, service: proposal.service }
}

export async function acceptProposal(id: string, token: string | undefined) {
  const proposal = await readProposal(id, token)
  if (proposal.status === 'CONFIRMADA') return proposal
  if (proposal.status !== 'PENDIENTE_CLIENTE') throw new HttpError(409, 'PROPOSAL_NO_LONGER_PENDING', 'Esta propuesta ya no está pendiente. Consulta con el taller.')
  if (proposal.requestedAt <= new Date()) throw new HttpError(409, 'PROPOSAL_EXPIRED', 'Este horario ya pasó. Contacta al taller.')
  const updated = await prisma.appointment.updateMany({
    where: { id, requestedAt: proposal.requestedAt, status: 'PENDIENTE_CLIENTE' },
    data: { status: 'CONFIRMADA' },
  })
  if (updated.count !== 1) throw new HttpError(409, 'PROPOSAL_CHANGED', 'El horario cambió. Solicita un nuevo enlace al taller.')
  return { ...proposal, status: 'CONFIRMADA' }
}
