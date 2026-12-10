import { rateLimit } from 'express-rate-limit'

export function createPublicLimiter(limit: number, windowMs: number) {
  return rateLimit({
    limit,
    windowMs,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      error: { code: 'RATE_LIMITED', message: 'Se alcanzó el límite de solicitudes. Intenta más tarde.' },
    },
  })
}
