# Matriz de roles y permisos

La autorización usa StaffProfile y una lista de revocaciones por rol. Administración conserva todos los permisos esenciales. Recepción solo tiene los permisos operativos predeterminados que no hayan sido revocados. Los permisos protegidos no pueden concederse mediante esta configuración. Las restricciones de propiedad, estados, inmutabilidad y costos de los módulos permanecen vigentes.

| Código                    | Módulo               | Acción                                      | Administrador       | Recepcionista predeterminada | Configurable          |
| ------------------------- | -------------------- | ------------------------------------------- | ------------------- | ---------------------------- | --------------------- |
| clientes.ver              | Clientes y vehículos | Consultar clientes y vehículos relacionados | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| citas.ver                 | Citas                | Consultar citas y disponibilidad            | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| citas.crear               | Citas                | Registrar citas administrativas             | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| citas.editar              | Citas                | Confirmar o reprogramar citas               | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| citas.cancelar            | Citas                | Cancelar citas pendientes                   | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| ordenes.ver               | Órdenes              | Consultar órdenes                           | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| ordenes.crear             | Órdenes              | Crear órdenes                               | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| ordenes.editar            | Órdenes              | Registrar diagnóstico y trabajos            | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| ordenes.cambiar_estado    | Órdenes              | Cambiar estado                              | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| ordenes.repuestos         | Órdenes              | Gestionar consumo autorizado                | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| inventario.ver            | Inventario           | Consultar disponibilidad y precio de venta  | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| inventario.editar         | Inventario           | Modificar productos, categorías o precios   | Concedido protegido | Denegado protegido           | No                    |
| inventario.ver_costos     | Inventario           | Consultar costos                            | Concedido protegido | Denegado protegido           | No                    |
| inventario.ajustar        | Inventario           | Registrar movimientos manuales              | Concedido protegido | Denegado protegido           | No                    |
| inventario.exportar       | Inventario           | Exportar inventario                         | Concedido protegido | Denegado protegido           | No                    |
| ventas.ver                | Ventas               | Consultar ventas y comprobantes autorizados | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| ventas.crear              | Ventas               | Registrar o editar ventas directas          | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| ventas.confirmar          | Ventas               | Confirmar ventas y facturar órdenes         | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| pagos.ver                 | Pagos                | Consultar pagos autorizados                 | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| pagos.registrar           | Pagos                | Registrar cobros                            | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| pagos.registrar_abono     | Pagos                | Registrar abonos                            | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| cuentas.ver               | Cuentas por cobrar   | Consultar cartera autorizada                | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| credito.autorizar         | Cuentas por cobrar   | Autorizar crédito o vencimiento             | Concedido protegido | Denegado protegido           | No                    |
| caja.ver                  | Caja                 | Consultar caja autorizada                   | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| caja.abrir                | Caja                 | Abrir caja                                  | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| caja.arqueo               | Caja                 | Realizar arqueos                            | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| caja.cerrar               | Caja                 | Cerrar caja cuadrada                        | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| caja.registrar_egreso     | Caja                 | Registrar retiros y egresos                 | Concedido protegido | Denegado protegido           | No                    |
| caja.autorizar_diferencia | Caja                 | Autorizar diferencias                       | Concedido protegido | Denegado protegido           | No                    |
| reportes.ver_operativos   | Reportes             | Consultar reportes de sesión propia         | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| reportes.ver_financieros  | Reportes             | Consultar finanzas completas                | Concedido protegido | Denegado protegido           | No                    |
| reportes.ver_margenes     | Reportes             | Consultar márgenes                          | Concedido protegido | Denegado protegido           | No                    |
| reportes.exportar         | Reportes             | Exportar información financiera             | Concedido protegido | Denegado protegido           | No                    |
| configuracion.ver         | Configuración        | Consultar horarios                          | Concedido protegido | Concedido                    | Sí, revocar/restaurar |
| configuracion.editar      | Configuración        | Modificar configuración general             | Concedido protegido | Denegado protegido           | No                    |
| usuarios.ver              | Usuarios             | Consultar personal                          | Concedido protegido | Denegado protegido           | No                    |
| usuarios.crear            | Usuarios             | Invitar personal                            | Concedido protegido | Denegado protegido           | No                    |
| usuarios.editar           | Usuarios             | Editar cuentas y correos                    | Concedido protegido | Denegado protegido           | No                    |
| usuarios.cambiar_rol      | Usuarios             | Asignar roles                               | Concedido protegido | Denegado protegido           | No                    |
| usuarios.cambiar_estado   | Usuarios             | Activar o desactivar                        | Concedido protegido | Denegado protegido           | No                    |
| permisos.ver              | Permisos             | Consultar matriz                            | Concedido protegido | Denegado protegido           | No                    |
| permisos.editar           | Permisos             | Modificar permisos operativos               | Concedido protegido | Denegado protegido           | No                    |
