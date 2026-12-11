import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'

const dist = resolve('dist')
const backend = process.env.BACKEND_ORIGIN
const port = Number(process.env.PORT ?? 3000)
const production = process.env.NODE_ENV === 'production'
const cookieName = production ? '__Host-claros_session' : 'claros_session'
const mime = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
}

if (!backend || !/^https?:\/\//.test(backend)) throw new Error('BACKEND_ORIGIN es obligatorio')
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT inválido')

function sessionCookie(token, maxAge) {
  return `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${production ? '; Secure' : ''}`
}

function tokenFromCookie(request) {
  const raw = request.headers.cookie?.split(';').map((part) => part.trim()) ?? []
  return raw.find((part) => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1) ?? ''
}

async function verify(token) {
  try {
    const response = await fetch(new URL('/api/auth/me', backend), {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    })
    if (response.status === 200) return 'valid'
    if (response.status === 401 || response.status === 403) return 'invalid'
  } catch {
    // Una falla del backend nunca permite servir el documento privado.
  }
  return 'unavailable'
}

function send(response, status, body, headers = {}) {
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  })
  response.end(body)
}

async function serveFile(response, pathname, method, privatePage = false) {
  const file = resolve(dist, `.${pathname}`)
  if (file !== dist && !file.startsWith(`${dist}${sep}`)) {
    send(response, 404, 'No encontrado')
    return
  }
  try {
    const contents = await readFile(file)
    response.writeHead(200, {
      'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
      'Content-Length': contents.length,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': privatePage || extname(file) === '.html' ? 'no-store' : 'public, max-age=3600',
    })
    response.end(method === 'HEAD' ? undefined : contents)
  } catch {
    send(response, 404, 'No encontrado')
  }
}

async function proxyApi(request, response, url) {
  try {
    const headers = { ...request.headers }
    for (const name of ['host', 'cookie', 'connection', 'content-length', 'transfer-encoding', 'accept-encoding', 'origin', 'referer']) delete headers[name]
    const upstream = await fetch(new URL(url.pathname + url.search, backend), {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request,
      duplex: 'half',
      signal: AbortSignal.timeout(30000),
    })
    const outgoing = Object.fromEntries(upstream.headers)
    delete outgoing['transfer-encoding']
    delete outgoing['content-encoding']
    delete outgoing['content-length']
    outgoing['Cache-Control'] = 'no-store'
    response.writeHead(upstream.status, outgoing)
    response.end(Buffer.from(await upstream.arrayBuffer()))
  } catch {
    send(response, 503, 'API no disponible')
  }
}

createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost')
  let pathname
  try {
    pathname = decodeURIComponent(url.pathname)
  } catch {
    send(response, 400, 'Ruta inválida')
    return
  }
  const method = request.method ?? 'GET'

  if (pathname.startsWith('/api/')) {
    await proxyApi(request, response, url)
    return
  }

  if (pathname === '/internal/session') {
    if (method === 'DELETE') {
      send(response, 204, '', { 'Set-Cookie': sessionCookie('', 0) })
      return
    }
    if (method !== 'POST') {
      send(response, 405, 'Método no permitido')
      return
    }
    const token = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? '')?.[1]
    if (!token) {
      send(response, 401, 'Sesión requerida')
      return
    }
    const result = await verify(token)
    if (result === 'unavailable') send(response, 503, 'Autenticación no disponible')
    else if (result === 'invalid') send(response, 401, 'Sesión inválida')
    else send(response, 204, '', { 'Set-Cookie': sessionCookie(token, 3600) })
    return
  }

  if (method !== 'GET' && method !== 'HEAD') {
    send(response, 405, 'Método no permitido')
    return
  }

  if (/^\/admin(?:\/|$)/.test(pathname)) {
    const token = tokenFromCookie(request)
    const result = token ? await verify(token) : 'invalid'
    if (result === 'unavailable') {
      send(response, 503, 'Autenticación no disponible')
      return
    }
    if (result === 'invalid') {
      send(response, 401, '<!doctype html><html lang="es"><meta charset="utf-8"><title>Acceso restringido</title><a href="/login">Iniciar sesión</a></html>', {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': sessionCookie('', 0),
        Vary: 'Cookie',
      })
      return
    }
    await serveFile(response, '/index.html', method, true)
    return
  }

  const document = pathname === '/' || !extname(pathname)
  await serveFile(response, document ? '/index.html' : pathname, method)
}).listen(port, () => console.log(`Frontend seguro en puerto ${port}`))
