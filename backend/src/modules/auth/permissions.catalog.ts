export const permissionCatalog = [
  ['clientes.ver', 'Clientes y vehículos', 'Consultar clientes y vehículos relacionados', true],
  ['citas.ver', 'Citas', 'Consultar citas y disponibilidad', true],
  ['citas.crear', 'Citas', 'Registrar citas administrativas', true],
  ['citas.editar', 'Citas', 'Confirmar o reprogramar citas', true],
  ['citas.cancelar', 'Citas', 'Cancelar citas pendientes', true],
  ['ordenes.ver', 'Órdenes', 'Consultar órdenes', true],
  ['ordenes.crear', 'Órdenes', 'Crear órdenes', true],
  ['ordenes.editar', 'Órdenes', 'Registrar diagnóstico y trabajos', true],
  ['ordenes.cambiar_estado', 'Órdenes', 'Cambiar estado', true],
  ['ordenes.repuestos', 'Órdenes', 'Gestionar consumo autorizado', true],
  ['inventario.ver', 'Inventario', 'Consultar disponibilidad y precio de venta', true],
  ['inventario.editar', 'Inventario', 'Modificar productos, categorías o precios', false],
  ['inventario.ver_costos', 'Inventario', 'Consultar costos', false],
  ['inventario.ajustar', 'Inventario', 'Registrar movimientos manuales', false],
  ['inventario.exportar', 'Inventario', 'Exportar inventario', false],
  ['ventas.ver', 'Ventas', 'Consultar ventas y comprobantes autorizados', true],
  ['ventas.crear', 'Ventas', 'Registrar o editar ventas directas', true],
  ['ventas.confirmar', 'Ventas', 'Confirmar ventas y facturar órdenes', true],
  ['pagos.ver', 'Pagos', 'Consultar pagos autorizados', true],
  ['pagos.registrar', 'Pagos', 'Registrar cobros', true],
  ['pagos.registrar_abono', 'Pagos', 'Registrar abonos', true],
  ['cuentas.ver', 'Cuentas por cobrar', 'Consultar cartera autorizada', true],
  ['credito.autorizar', 'Cuentas por cobrar', 'Autorizar crédito o vencimiento', false],
  ['caja.ver', 'Caja', 'Consultar caja autorizada', true],
  ['caja.abrir', 'Caja', 'Abrir caja', true],
  ['caja.arqueo', 'Caja', 'Realizar arqueos', true],
  ['caja.cerrar', 'Caja', 'Cerrar caja cuadrada', true],
  ['caja.registrar_egreso', 'Caja', 'Registrar retiros y egresos', false],
  ['caja.autorizar_diferencia', 'Caja', 'Autorizar diferencias', false],
  ['reportes.ver_operativos', 'Reportes', 'Consultar reportes de sesión propia', true],
  ['reportes.ver_financieros', 'Reportes', 'Consultar finanzas completas', false],
  ['reportes.ver_margenes', 'Reportes', 'Consultar márgenes', false],
  ['reportes.exportar', 'Reportes', 'Exportar información financiera', false],
  ['configuracion.ver', 'Configuración', 'Consultar horarios', true],
  ['configuracion.editar', 'Configuración', 'Modificar configuración general', false],
  ['usuarios.ver', 'Usuarios', 'Consultar personal', false],
  ['usuarios.crear', 'Usuarios', 'Invitar personal', false],
  ['usuarios.editar', 'Usuarios', 'Editar cuentas y correos', false],
  ['usuarios.cambiar_rol', 'Usuarios', 'Asignar roles', false],
  ['usuarios.cambiar_estado', 'Usuarios', 'Activar o desactivar', false],
  ['permisos.ver', 'Permisos', 'Consultar matriz', false],
  ['permisos.editar', 'Permisos', 'Modificar permisos operativos', false],
] as const
export type PermissionCode = (typeof permissionCatalog)[number][0]
export const configurablePermissions = permissionCatalog.filter((x) => x[3]).map((x) => x[0])
export function effectivePermissions(
  role: string,
  revoked: readonly string[] = [],
): PermissionCode[] {
  if (role === 'ADMINISTRADOR') return permissionCatalog.map((x) => x[0])
  if (role === 'RECEPCIONISTA')
    return configurablePermissions.filter((code) => !revoked.includes(code))
  return []
}
export function requiredPermissions(
  method: string,
  rawPath: string,
  body?: unknown,
): PermissionCode[] {
  const path = decodeURIComponent(rawPath.split('?')[0]).toLowerCase().replace(/\/+$/, '')
  const read = method === 'GET' || method === 'HEAD'
  if (
    path === '/api/auth/me' ||
    path === '/api/auth/permisos' ||
    path === '/api/usuarios/me' ||
    path === '/api/usuarios/me/permisos'
  )
    return []
  if (path.startsWith('/api/roles') || path === '/api/permisos')
    return [read ? 'permisos.ver' : 'permisos.editar']
  if (path.startsWith('/api/usuarios'))
    return [
      read
        ? 'usuarios.ver'
        : method === 'POST' && path === '/api/usuarios'
          ? 'usuarios.crear'
          : path.endsWith('/rol')
            ? 'usuarios.cambiar_rol'
            : path.endsWith('/estado')
              ? 'usuarios.cambiar_estado'
              : 'usuarios.editar',
      ...(!read && method === 'PATCH' && !path.endsWith('/correo')
        ? (['usuarios.cambiar_rol', 'usuarios.cambiar_estado'] as const)
        : []),
    ]
  if (path.startsWith('/api/configuracion/citas'))
    return [method === 'POST' ? 'citas.crear' : 'citas.editar']
  if (path.startsWith('/api/configuracion/disponibilidad')) return ['citas.ver']
  if (path.startsWith('/api/configuracion'))
    return [read ? 'configuracion.ver' : 'configuracion.editar']
  if (path.startsWith('/api/reportes/caja'))
    return [
      path.endsWith('/exportar')
        ? 'reportes.exportar'
        : path.endsWith('/responsables') || path.endsWith('/diferencias')
          ? 'reportes.ver_financieros'
          : 'reportes.ver_operativos',
    ]
  if (path.startsWith('/api/caja'))
    return [
      'caja.ver',
      ...(path.endsWith('/exportar') || path.endsWith('/integridad')
        ? (['reportes.exportar'] as const)
        : method === 'POST'
          ? ([
              path.endsWith('/apertura')
                ? 'caja.abrir'
                : path.endsWith('/arqueos')
                  ? 'caja.arqueo'
                  : path.endsWith('/cierre')
                    ? 'caja.cerrar'
                    : 'caja.registrar_egreso',
            ] as const)
          : []),
    ]
  if (path.startsWith('/api/admin/citas'))
    return [
      read
        ? 'citas.ver'
        : typeof body === 'object' &&
            body !== null &&
            'status' in body &&
            body.status === 'CANCELADA'
          ? 'citas.cancelar'
          : 'citas.editar',
    ]
  if (path.startsWith('/api/admin/ordenes'))
    return path.endsWith('/clientes')
      ? ['clientes.ver']
      : path.endsWith('/citas')
        ? ['citas.ver']
        : [
            'ordenes.ver',
            ...(!read
              ? ([
                  path.includes('/repuestos')
                    ? 'ordenes.repuestos'
                    : path.endsWith('/estado')
                      ? 'ordenes.cambiar_estado'
                      : method === 'POST' && path === '/api/admin/ordenes'
                        ? 'ordenes.crear'
                        : 'ordenes.editar',
                ] as const)
              : []),
          ]
  if (path.startsWith('/api/admin/inventario'))
    return [
      'inventario.ver',
      ...(path.endsWith('/exportar')
        ? (['inventario.exportar'] as const)
        : !read
          ? ([path.includes('/movimientos/') ? 'inventario.ajustar' : 'inventario.editar'] as const)
          : []),
    ]
  if (path.startsWith('/api/admin/inteligencia-inventario')) return ['permisos.editar']
  if (path.startsWith('/api/cuentas-por-cobrar'))
    return [read ? 'cuentas.ver' : 'credito.autorizar']
  if (path.startsWith('/api/ventas')) {
    if (path.includes('/pagos') || path.endsWith('/resumen-pago'))
      return read ? ['pagos.ver'] : ['pagos.registrar']
    if (path.endsWith('/clientes')) return ['clientes.ver']
    if (path.includes('/directas/catalogo') || path.includes('/directas/categorias'))
      return ['ventas.ver', 'inventario.ver']
    return [
      'ventas.ver',
      ...(!read
        ? ([
            path.endsWith('/confirmar')
              ? 'ventas.confirmar'
              : path.endsWith('/cliente')
                ? 'usuarios.editar'
                : 'ventas.crear',
          ] as const)
        : []),
    ]
  }
  // Un recurso autenticado nuevo requiere una política explícita.
  return ['permisos.editar']
}
