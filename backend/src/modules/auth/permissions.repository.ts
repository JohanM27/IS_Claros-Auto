import { prisma } from '../../config/database.js'
import { effectivePermissions } from './permissions.catalog.js'
export async function loadPermissions(role: string) {
  if (role !== 'RECEPCIONISTA') return effectivePermissions(role)
  const row = await prisma.configuracionPermisos.findUnique({ where: { rol: 'RECEPCIONISTA' } })
  return effectivePermissions(role, row?.revocados ?? [])
}
