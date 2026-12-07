import { Router } from 'express'
import { warmDatabaseConnection } from '../config/database.js'

export function createHealthRouter(checkReady: () => Promise<void> = warmDatabaseConnection) {
  const router = Router()

  router.get('/health', (_request, response) => {
    response.status(200).json({ status: 'ok', service: 'claros-auto-api' })
  })

  router.get('/ready', async (_request, response) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        checkReady(),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('Database readiness timeout')), 2_000)
        }),
      ])
      response.status(200).json({ status: 'ready' })
    } catch {
      response.status(503).json({ status: 'unavailable' })
    } finally {
      if (timer) clearTimeout(timer)
    }
  })
  return router
}

export const healthRouter = createHealthRouter()
