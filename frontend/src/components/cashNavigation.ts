type Can = (permission: string) => boolean
export type CashSection = 'resumen' | 'operaciones' | 'pendientes' | 'historial'
export type CashLink = { label: string; to: string; permission: string }

export const cashOperations: CashLink[] = [
  { label: 'Venta de productos', to: '/admin/caja/venta-directa', permission: 'ventas.crear' },
  {
    label: 'Órdenes por cobrar',
    to: '/admin/caja/ordenes-finalizadas',
    permission: 'ventas.confirmar',
  },
]
export const cashHistory: CashLink[] = [
  { label: 'Ventas', to: '/admin/caja/historial/ventas', permission: 'ventas.ver' },
  { label: 'Cobros', to: '/admin/caja/cobros', permission: 'pagos.ver' },
  { label: 'Sesiones y movimientos', to: '/admin/caja/historial', permission: 'caja.ver' },
  { label: 'Reportes', to: '/admin/caja/reportes', permission: 'reportes.ver_operativos' },
]

export function isCashWorkspace(path: string) {
  return (
    path === '/admin/caja' ||
    path.startsWith('/admin/caja/') ||
    path === '/admin/ventas' ||
    path.startsWith('/admin/ventas/')
  )
}

export function cashSectionForPath(path: string): CashSection {
  if (path.includes('/cuentas-por-cobrar')) return 'pendientes'
  if (
    path === '/admin/ventas' ||
    path.endsWith('/pagos') ||
    path.includes('/historial') ||
    path.endsWith('/cobros') ||
    path.endsWith('/reportes')
  )
    return 'historial'
  if (
    path === '/admin/caja' ||
    ['/apertura', '/egresos', '/arqueo', '/cierre'].some((suffix) => path.endsWith(suffix))
  )
    return 'resumen'
  return 'operaciones'
}

export function cashSections(can: Can): Array<{ id: CashSection; label: string; to: string }> {
  const summary = [
    ['caja.ver', '/admin/caja'],
    ['caja.abrir', '/admin/caja/apertura'],
    ['caja.arqueo', '/admin/caja/arqueo'],
    ['caja.cerrar', '/admin/caja/cierre'],
    ['caja.registrar_egreso', '/admin/caja/egresos'],
  ].find(([permission]) => can(permission))
  const operation = cashOperations.find((link) => can(link.permission))
  const history = cashHistory.find((link) => can(link.permission))
  return [
    ...(summary ? [{ id: 'resumen' as const, label: 'Resumen', to: summary[1] }] : []),
    ...(operation
      ? [{ id: 'operaciones' as const, label: 'Vender y cobrar', to: operation.to }]
      : []),
    ...(can('cuentas.ver')
      ? [
          {
            id: 'pendientes' as const,
            label: 'Cuentas pendientes',
            to: '/admin/caja/cuentas-por-cobrar',
          },
        ]
      : []),
    ...(history ? [{ id: 'historial' as const, label: 'Historial', to: history.to }] : []),
  ]
}
