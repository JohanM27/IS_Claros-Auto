const localFrontendOrigin = 'http://localhost:5173'

export function parseCorsOrigins(
  configuredOrigins = process.env.CORS_ORIGIN ?? '',
  nodeEnv = process.env.NODE_ENV,
): Set<string> {
  const origins = configuredOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  if (nodeEnv !== 'production') {
    origins.push(localFrontendOrigin)
  }

  const normalizedOrigins = origins.map((origin) => {
    if (origin === '*') {
      throw new Error('CORS_ORIGIN must list explicit origins; wildcard origins are not allowed.')
    }

    let parsedOrigin: URL
    try {
      parsedOrigin = new URL(origin)
    } catch {
      throw new Error('CORS_ORIGIN contains an invalid origin.')
    }

    if (!['http:', 'https:'].includes(parsedOrigin.protocol) || parsedOrigin.origin !== origin) {
      throw new Error('CORS_ORIGIN must contain only HTTP(S) origins without paths or credentials.')
    }
    if (nodeEnv === 'production' && parsedOrigin.protocol !== 'https:') {
      throw new Error('CORS_ORIGIN requires HTTPS in production.')
    }

    return parsedOrigin.origin
  })

  return new Set(normalizedOrigins)
}

export const apiConfig = {
  allowedOrigins: parseCorsOrigins(),
}
