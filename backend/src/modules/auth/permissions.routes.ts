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
const profileUpdateSchema = z
  .object({
    permisos: z
      .array(z.enum(configurablePermissions as [string, ...string[]]))
      .max(configurablePermissions.length)
      .refine((x) => new Set(x).size === x.length),
    revision: z.number().int().min(0),
    confirmar: z.literal(true),
  })
  .strict()
const profileRestoreSchema = z
  .object({ revision: z.number().int().min(0), confirmar: z.literal(true) })
  .strict()
export function permisosRouter(auth: RequestHandler) {
  const r = Router()
  r.use(['/roles', '/permisos', '/perfiles'], auth, requireRoles('ADMINISTRADOR'))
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
  r.get('/perfiles', async (_req, res, next) => {
    try {
      const [roleSettings, profiles] = await Promise.all([
        prisma.configuracionPermisos.findUnique({ where: { rol: 'RECEPCIONISTA' } }),
        prisma.staffProfile.findMany({
          where: { role: 'RECEPCIONISTA' },
          select: { userId: true, firstName: true, lastName: true, displayName: true, email: true, active: true },
          orderBy: [{ active: 'desc' }, { displayName: 'asc' }, { userId: 'asc' }],
        }),
      ])
      const defaultPermissions = effectivePermissions('RECEPCIONISTA', roleSettings?.revocados)
      const profileSettings = await prisma.configuracionPermisosPerfil.findMany({
        where: { userId: { in: profiles.map((profile) => profile.userId) } },
      })
      const settingsByUserId = new Map(profileSettings.map((settings) => [settings.userId, settings]))
      res.set('Cache-Control', 'no-store').json({
        data: {
          catalogo: permissionCatalog.map(([codigo, modulo, nombre, configurable]) => ({
            codigo,
            modulo,
            nombre,
            configurable,
          })),
          defaultPermissions,
          perfiles: profiles.map((profile) => {
            const settings = settingsByUserId.get(profile.userId)
            return {
              ...profile,
              nombre:
                profile.displayName ||
                [profile.firstName, profile.lastName].filter(Boolean).join(' ') ||
                profile.email ||
                'Recepcionista',
              heredaPredeterminados: !settings || settings.heredaPredeterminados,
              permisos: settings && !settings.heredaPredeterminados ? settings.permisos : defaultPermissions,
              revision: settings?.revision ?? 0,
            }
          }),
        },
      })
    } catch (e) {
      next(e)
    }
  })
  r.put('/perfiles/:id/permisos', async (req, res, next) => {
    try {
      const userId = z.uuid().parse(req.params.id)
      const input = profileUpdateSchema.parse(req.body)
      const row = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`WITH permission_lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(81910085)) SELECT 1 FROM permission_lock`
        const profile = await tx.staffProfile.findUnique({
          where: { userId },
          select: { role: true },
        })
        if (!profile) throw new HttpError(404, 'STAFF_PROFILE_NOT_FOUND', 'No se encontró el perfil.')
        if (profile.role !== 'RECEPCIONISTA')
          throw new HttpError(403, 'PROTECTED_ROLE', 'Solo se pueden cambiar permisos de perfiles de recepción.')
        const previous = await tx.configuracionPermisosPerfil.findUnique({ where: { userId } })
        if ((previous?.revision ?? 0) !== input.revision)
          throw new HttpError(409, 'PERMISSIONS_CHANGED', 'Los permisos cambiaron. Recarga el perfil antes de guardar.')
        return tx.configuracionPermisosPerfil.upsert({
          where: { userId },
          create: {
            userId,
            permisos: input.permisos,
            heredaPredeterminados: false,
            usuarioActualizacionId: req.employeeIdentity!.userId,
          },
          update: {
            permisos: input.permisos,
            heredaPredeterminados: false,
            revision: { increment: 1 },
            usuarioActualizacionId: req.employeeIdentity!.userId,
          },
        })
      })
      res.set('Cache-Control', 'no-store').json({ data: row })
    } catch (e) {
      next(e)
    }
  })
  r.post('/perfiles/:id/permisos/restaurar', async (req, res, next) => {
    try {
      const userId = z.uuid().parse(req.params.id)
      const input = profileRestoreSchema.parse(req.body)
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`WITH permission_lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(81910085)) SELECT 1 FROM permission_lock`
        const profile = await tx.staffProfile.findUnique({
          where: { userId },
          select: { role: true },
        })
        if (!profile) throw new HttpError(404, 'STAFF_PROFILE_NOT_FOUND', 'No se encontró el perfil.')
        if (profile.role !== 'RECEPCIONISTA')
          throw new HttpError(403, 'PROTECTED_ROLE', 'Solo se pueden cambiar permisos de perfiles de recepción.')
        const previous = await tx.configuracionPermisosPerfil.findUnique({ where: { userId } })
        if ((previous?.revision ?? 0) !== input.revision)
          throw new HttpError(409, 'PERMISSIONS_CHANGED', 'Los permisos cambiaron. Recarga el perfil antes de guardar.')
        await tx.configuracionPermisosPerfil.upsert({
          where: { userId },
          create: {
            userId,
            permisos: [],
            heredaPredeterminados: true,
            usuarioActualizacionId: req.employeeIdentity!.userId,
          },
          update: {
            permisos: [],
            heredaPredeterminados: true,
            revision: { increment: 1 },
            usuarioActualizacionId: req.employeeIdentity!.userId,
          },
        })
      })
      res.set('Cache-Control', 'no-store').json({ data: { restored: true } })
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
