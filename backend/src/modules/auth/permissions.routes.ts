import { requireRoles } from './auth.middleware.js'
import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { HttpError } from '../../utils/httpError.js'
import {
  configurablePermissions,
  effectivePermissions,
  permissionCatalog,
} from './permissions.catalog.js'
const updateSchema = z
  .object({
    revocados: z
      .array(z.enum(configurablePermissions as [string, ...string[]]))
      .max(configurablePermissions.length)
      .refine((x) => new Set(x).size === x.length),
    revision: z.number().int().min(0),
    confirmar: z.literal(true),
  })
  .strict()
export function permisosRouter(auth: RequestHandler) {
  const r = Router()
  r.use(['/roles', '/permisos'], auth, requireRoles('ADMINISTRADOR'))
  const snapshot = async () => ({
    catalogo: permissionCatalog.map(([codigo, modulo, nombre, configurable]) => ({
      codigo,
      modulo,
      nombre,
      configurable,
    })),
    roles: ['ADMINISTRADOR', 'RECEPCIONISTA'],
    configuracion: await prisma.configuracionPermisos.findUnique({
      where: { rol: 'RECEPCIONISTA' },
    }),
    usuariosAfectados: await prisma.staffProfile.count({
      where: { role: 'RECEPCIONISTA', active: true },
    }),
  })
  r.get('/permisos', async (_req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store').json({ data: await snapshot() })
    } catch (e) {
      next(e)
    }
  })
  r.get('/roles', (_req, res) => res.json({ data: ['ADMINISTRADOR', 'RECEPCIONISTA'] }))
  r.get('/roles/:rol/permisos', async (req, res, next) => {
    try {
      const role = z.enum(['ADMINISTRADOR', 'RECEPCIONISTA']).parse(req.params.rol)
      const data = await snapshot()
      res
        .set('Cache-Control', 'no-store')
        .json({
          data: { ...data, efectivos: effectivePermissions(role, data.configuracion?.revocados) },
        })
    } catch (e) {
      next(e)
    }
  })
  for (const action of ['', '/restaurar'])
    r[action ? 'post' : 'put']('/roles/:rol/permisos' + action, async (req, res, next) => {
      try {
        if (req.params.rol !== 'RECEPCIONISTA')
          throw new HttpError(
            403,
            'PROTECTED_ROLE',
            'Los permisos esenciales de administración están protegidos.',
          )
        const input = updateSchema.parse(action ? { ...req.body, revocados: [] } : req.body)
        const row = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`WITH permission_lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(81910084)) SELECT 1 FROM permission_lock`
          const previous = await tx.configuracionPermisos.findUnique({
            where: { rol: 'RECEPCIONISTA' },
          })
          if ((previous?.revision ?? 0) !== input.revision)
            throw new HttpError(
              409,
              'PERMISSIONS_CHANGED',
              'Los permisos cambiaron. Revisa nuevamente la matriz.',
            )
          return tx.configuracionPermisos.upsert({
            where: { rol: 'RECEPCIONISTA' },
            create: {
              rol: 'RECEPCIONISTA',
              revocados: input.revocados,
              usuarioActualizacionId: req.employeeIdentity!.userId,
            },
            update: {
              revocados: input.revocados,
              revision: { increment: 1 },
              usuarioActualizacionId: req.employeeIdentity!.userId,
            },
          })
        })
        res.json({ data: row })
      } catch (e) {
        next(e)
      }
    })
  return r
}
