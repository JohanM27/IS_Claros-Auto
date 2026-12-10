import { prisma } from '../../config/database.js'
import { configurablePermissions, effectivePermissions } from './permissions.catalog.js'
export async function loadPermissions(role: string, userId?: string) {
  if (role !== 'RECEPCIONISTA') return effectivePermissions(role)
  const [roleSettings, profileSettings] = await Promise.all([
    prisma.configuracionPermisos.findUnique({ where: { rol: 'RECEPCIONISTA' } }),
    userId
      ? prisma.configuracionPermisosPerfil.findUnique({ where: { userId } })
      : Promise.resolve(null),
  ])
  if (profileSettings && !profileSettings.heredaPredeterminados)
    return configurablePermissions.filter((permission) => profileSettings.permisos.includes(permission))
  return effectivePermissions(role, roleSettings?.revocados ?? [])
}
