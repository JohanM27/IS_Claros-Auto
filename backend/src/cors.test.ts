import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { parseCorsOrigins } from './config/api.js'

const productionFrontend = 'https://isclaros-auto-production.up.railway.app'
const localFrontend = 'http://localhost:5173'

describe('CORS de la API', () => {
  it('incluye los orígenes configurados y conserva localhost fuera de producción', () => {
    expect(parseCorsOrigins(productionFrontend, 'development')).toEqual(
      new Set([productionFrontend, localFrontend]),
    )
  })

  it('usa solo los orígenes configurados en producción', () => {
    expect(
      parseCorsOrigins(`${productionFrontend}, https://admin.clarosauto.hn`, 'production'),
    ).toEqual(new Set([productionFrontend, 'https://admin.clarosauto.hn']))
  })

  it('rechaza comodines y valores que no sean orígenes HTTP(S) exactos', () => {
    expect(() => parseCorsOrigins('*', 'production')).toThrow(/wildcard/i)
    expect(() => parseCorsOrigins(`${productionFrontend}/ruta`, 'production')).toThrow(
      /without paths/i,
    )
  })

  it.each(['/api/servicios', '/api/auth/me'])(
    'responde al preflight de %s con el origen de producción y los encabezados de la API',
    async (path) => {
      const app = createApp({}, { allowedOrigins: new Set([productionFrontend, localFrontend]) })

      const response = await request(app)
        .options(path)
        .set('Origin', productionFrontend)
        .set('Access-Control-Request-Method', 'GET')
        .set('Access-Control-Request-Headers', 'authorization,content-type')

      expect(response.status).toBe(204)
      expect(response.headers['access-control-allow-origin']).toBe(productionFrontend)
      expect(response.headers['access-control-allow-methods']).toContain('GET')
      expect(response.headers['access-control-allow-headers']).toContain('Authorization')
      expect(response.headers['access-control-allow-headers']).toContain('Content-Type')
      expect(response.headers['access-control-allow-credentials']).toBeUndefined()
    },
  )

  it('permite preflight local y rechaza orígenes que no estén en la lista', async () => {
    const app = createApp({}, { allowedOrigins: new Set([productionFrontend, localFrontend]) })

    const localResponse = await request(app)
      .options('/api/servicios')
      .set('Origin', localFrontend)
      .set('Access-Control-Request-Method', 'GET')
    expect(localResponse.status).toBe(204)
    expect(localResponse.headers['access-control-allow-origin']).toBe(localFrontend)

    const blockedResponse = await request(app)
      .options('/api/servicios')
      .set('Origin', 'https://sitio-no-autorizado.example')
      .set('Access-Control-Request-Method', 'GET')
    expect(blockedResponse.status).toBe(403)
    expect(blockedResponse.headers['access-control-allow-origin']).toBeUndefined()
  })
})
