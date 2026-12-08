import { permisosRouter } from './modules/auth/permissions.routes.js'
import { usuariosRouter } from './modules/configuracion/usuarios.routes.js'
import { configuracionRouter } from './modules/configuracion/configuracion.routes.js'
import cors from 'cors'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { errorHandler } from './middleware/errorHandler.js'
import { requestTelemetry } from './middleware/requestTelemetry.js'
import { crearRutasCitas } from './modules/citas/cita.routes.js'
import { crearRutasServicios } from './modules/servicios/servicio.routes.js'
import { createHealthRouter } from './routes/health.js'
import { apiConfig } from './config/api.js'
import { HttpError } from './utils/httpError.js'
import { createAuthRouter } from './modules/auth/auth.routes.js'
import { authenticateEmployee } from './modules/auth/auth.middleware.js'
import type { RequestHandler } from 'express'
import { createAdminRouter } from './modules/admin/admin.routes.js'
import { crearRutasOrdenesTrabajo } from './modules/ordenesTrabajo/ordenTrabajo.routes.js'
import { crearRutasRegistrosOrdenTrabajo } from './modules/ordenesTrabajo/ordenTrabajo.registros.routes.js'
import { crearRutasInventario } from './modules/inventario/inventario.routes.js'
import { crearRutasRepuestosOrdenTrabajo } from './modules/ordenesTrabajo/ordenTrabajo.repuestos.routes.js'
import { crearRutasVentas } from './modules/ventas/ventas.routes.js'
import { crearRutasCuentasPorCobrar } from './modules/cuentasPorCobrar/cuentas.routes.js'
import { crearRutasCaja } from './modules/caja/caja.routes.js'
import { crearRutasReportesCaja } from './modules/caja/caja.reportes.js'
import type { CorsOptions } from 'cors'
import { createDemandForecastRouter } from './modules/inteligenciaInventario/inteligenciaInventario.routes.js'

export type ApiDependencies = {
  listarServicios?: Parameters<typeof crearRutasServicios>[0]
  registrarCita?: Parameters<typeof crearRutasCitas>[0]
  consultarCita?: Parameters<typeof crearRutasCitas>[1]
  authenticateEmployee?: RequestHandler
  admin?: Parameters<typeof createAdminRouter>[1]
  ordenesTrabajo?: Parameters<typeof crearRutasOrdenesTrabajo>[1]
  registrosOrdenTrabajo?: Parameters<typeof crearRutasRegistrosOrdenTrabajo>[1]
  repuestosOrdenTrabajo?: Parameters<typeof crearRutasRepuestosOrdenTrabajo>[1]
  inventario?: Parameters<typeof crearRutasInventario>[1]
  ventas?: Parameters<typeof crearRutasVentas>[1]
  caja?: Parameters<typeof crearRutasCaja>[1]
  dataScience?: Parameters<typeof createDemandForecastRouter>[1]
}

export type AppOptions = {
  allowedOrigins?: ReadonlySet<string>
  readyCheck?: () => Promise<void>
}

export function createApp(dependencies: ApiDependencies = {}, options: AppOptions = {}) {
  const app = express()
  const allowedOrigins = options.allowedOrigins ?? apiConfig.allowedOrigins

  app.use(requestTelemetry)

  app.use(
    cors({
      credentials: false,
      origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true)
          return
        }
        callback(
          new HttpError(
            403,
            'ORIGIN_NOT_ALLOWED',
            'El origen de esta solicitud no está permitido.',
          ),
        )
      },
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Accept', 'Authorization', 'Content-Type', 'X-Requested-With'],
      exposedHeaders: ['X-Request-Id'],
      maxAge: 600,
    } satisfies CorsOptions),
  )
  app.use(express.json({ limit: '16kb' }))
  const healthRouter = createHealthRouter(options.readyCheck)
  app.use(healthRouter)
  app.use('/api', healthRouter)
  app.use(
    '/api/usuarios',
    usuariosRouter(dependencies.authenticateEmployee ?? authenticateEmployee),
  )
  app.use(
    '/api/configuracion',
    configuracionRouter(dependencies.authenticateEmployee ?? authenticateEmployee),
  )
  app.use('/api', permisosRouter(dependencies.authenticateEmployee ?? authenticateEmployee))
  app.use('/api/auth', createAuthRouter(dependencies.authenticateEmployee))
  app.use(
    '/api/ventas',
    crearRutasVentas(
      dependencies.authenticateEmployee ?? authenticateEmployee,
      dependencies.ventas,
    ),
  )
  app.use(
    '/api/cuentas-por-cobrar',
    crearRutasCuentasPorCobrar(dependencies.authenticateEmployee ?? authenticateEmployee),
  )
  app.use(
    '/api/caja',
    crearRutasCaja(dependencies.authenticateEmployee ?? authenticateEmployee, dependencies.caja),
  )
  app.use(
    '/api/reportes/caja',
    crearRutasReportesCaja(dependencies.authenticateEmployee ?? authenticateEmployee),
  )
  app.use(
    '/api/admin',
    createAdminRouter(
      dependencies.authenticateEmployee ?? authenticateEmployee,
      dependencies.admin,
    ),
  )
  app.use(
    '/api/admin/ordenes',
    crearRutasOrdenesTrabajo(
      dependencies.authenticateEmployee ?? authenticateEmployee,
      dependencies.ordenesTrabajo,
    ),
  )
  app.use(
    '/api/admin/inventario',
    crearRutasInventario(
      dependencies.authenticateEmployee ?? authenticateEmployee,
      dependencies.inventario,
    ),
  )
  app.use(
    '/api/admin/inteligencia-inventario',
    createDemandForecastRouter(dependencies.authenticateEmployee ?? authenticateEmployee, dependencies.dataScience),
  )
  app.use(
    '/api/admin/ordenes',
    crearRutasRegistrosOrdenTrabajo(
      dependencies.authenticateEmployee ?? authenticateEmployee,
      dependencies.registrosOrdenTrabajo,
    ),
  )
  app.use(
    '/api/admin/ordenes',
    crearRutasRepuestosOrdenTrabajo(
      dependencies.authenticateEmployee ?? authenticateEmployee,
      dependencies.repuestosOrdenTrabajo,
    ),
  )
  app.use('/api/servicios', crearRutasServicios(dependencies.listarServicios))
  app.use(
    '/api/citas',
    crearRutasCitas(
      dependencies.registrarCita,
      dependencies.consultarCita,
      rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: 10,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        message: {
          error: {
            code: 'RATE_LIMITED',
            message: 'Se alcanzó el límite de solicitudes. Intenta más tarde.',
          },
        },
      }),
    ),
  )
  app.use((_request, response) => {
    response.status(404).json({
      error: { code: 'NOT_FOUND', message: 'No se encontró el recurso solicitado.' },
    })
  })
  app.use(errorHandler)

  return app
}

export const app = createApp()
