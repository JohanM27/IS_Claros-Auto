import { randomUUID } from 'node:crypto'
import type { RequestHandler } from 'express'

export const requestTelemetry: RequestHandler = (request, response, next) => {
  const requestId = randomUUID()
  const started = process.hrtime.bigint()
  response.locals.requestId = requestId
  response.setHeader('X-Request-Id', requestId)

  response.on('finish', () => {
    const route = request.route ? `${request.baseUrl}${String(request.route.path)}` : '<unmatched>'
    const status = response.statusCode
    console.log(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info',
        module: 'http',
        event: 'request.completed',
        requestId,
        method: request.method,
        route,
        status,
        durationMs: Number(process.hrtime.bigint() - started) / 1_000_000,
      }),
    )
  })
  next()
}
