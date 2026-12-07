import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { app, createApp } from './app.js'

describe('GET /api/health', () => {
  it('returns the API health status as JSON', async () => {
    const response = await request(app).get('/api/health')

    expect(response.status).toBe(200)
    expect(response.body).toEqual({ status: 'ok', service: 'claros-auto-api' })
  })
})

describe('salud y telemetría', () => {
  it('expone liveness y readiness separadas', async () => {
    const ready = createApp({}, { readyCheck: async () => {} })
    expect((await request(ready).get('/health')).status).toBe(200)
    expect((await request(ready).get('/ready')).body).toEqual({ status: 'ready' })
    expect((await request(ready).get('/api/ready')).status).toBe(200)

    const unavailable = createApp(
      {},
      {
        readyCheck: async () => {
          throw new Error('private database detail')
        },
      },
    )
    const response = await request(unavailable).get('/ready')
    expect(response.status).toBe(503)
    expect(response.body).toEqual({ status: 'unavailable' })
  })

  it('asigna un identificador y registra solo datos seguros de la ruta', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      const response = await request(createApp())
        .get('/api/health?token=secreto')
        .set('Authorization', 'Bearer secreto')
      expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/)
      expect(log).toHaveBeenCalled()
      const entry = JSON.parse(String(log.mock.calls.at(-1)?.[0]))
      expect(entry).toMatchObject({
        module: 'http',
        event: 'request.completed',
        route: '/api/health',
        status: 200,
      })
      expect(JSON.stringify(entry)).not.toContain('secreto')
    } finally {
      log.mockRestore()
    }
  })
})
