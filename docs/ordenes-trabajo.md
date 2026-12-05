# Órdenes de trabajo

El panel administrativo de órdenes está disponible en `/admin/ordenes`. Solo `ADMINISTRADOR` y `RECEPCIONISTA` pueden consultar y gestionar órdenes; el rol `MECANICO` no obtiene acceso al sistema.

## Repuestos y materiales

El detalle de una orden permite buscar el catálogo por nombre, SKU, código de barras, número de parte o marca, filtrar por categoría y paginar resultados. Se consulta el endpoint paginado del inventario; el navegador no descarga el catálogo completo. Solo se ofrecen productos y categorías activos.

Al agregar repuestos, Express obtiene precio, costo de referencia, SKU, nombre, número de parte y unidad desde el catálogo. El usuario no puede enviar esos importes. La cantidad debe ser positiva; solo unidades fraccionables del catálogo admiten fracciones. La API valida la cantidad en la orden junto con las existencias actuales bajo transacción y bloqueos, y evita líneas duplicadas activas. Las solicitudes de alta son idempotentes.

El precio de venta y la descripción identificativa se conservan como datos históricos. Si el precio del catálogo cambia, la línea mantiene su precio original y la pantalla lo indica; la API no mezcla cantidades a precios diferentes. El costo de referencia se conserva en la base y solo se entrega al rol administrador. No representa un costo contable definitivo.

Los subtotales, el total de repuestos y el total general estimado se calculan en Express con Decimal. El total general combina repuestos activos con la mano de obra activa existente. La interfaz muestra importes en HNL. No es una factura ni un cobro confirmado.

Se pueden editar cantidad y observaciones, o retirar una línea mediante retiro lógico. Las operaciones requieren una orden en estado `ABIERTA`, `EN_DIAGNOSTICO` o `EN_PROCESO`, verifican permisos y registran el actor en `WorkOrderRecordHistory`. Los datos históricos no se eliminan físicamente.

### Confirmación, descuento y devoluciones

Los repuestos recién agregados quedan en `PENDIENTE` y no cambian el stock. ADMINISTRADOR y RECEPCIONISTA pueden confirmar una línea o todos los pendientes de una orden. El servidor vuelve a validar el estado de la orden, producto, unidad y existencias dentro de una transacción serializable; bloquea la orden y los productos en orden de ID. Si falta stock en una confirmación conjunta, la operación completa se revierte y devuelve el detalle de los productos con faltante. Cada consumo genera un movimiento `SALIDA / CONSUMO_ORDEN_TRABAJO` vinculado a la línea y la operación, y deja el estado `DESCONTADO`.

Las confirmaciones y devoluciones requieren claves de idempotencia UUID. Una clave repetida con la misma solicitud devuelve el resultado anterior; reutilizarla con otros datos genera conflicto. Si se desconoce si una solicitud se completó, reintentar con la misma clave evita descontar dos veces. Una línea confirmada no se edita directamente; se puede agregar otra línea pendiente para cantidades adicionales.

La devolución parcial o total de unidades reutilizables crea un movimiento `ENTRADA / DEVOLUCION_ORDEN_TRABAJO` relacionado con el consumo original, actualiza existencias y recalcula la cantidad neta utilizada. No se admiten devoluciones por encima del saldo descontado. Piezas dañadas o consumidas no se devuelven mediante esta acción; se registran por los flujos de inventario que correspondan. El historial de movimientos se muestra en la orden; recepción no recibe costos de compra.

El total estimado incluye lo pendiente más el neto utilizado. `totalFinal` incluye únicamente los repuestos netos procesados y la mano de obra activa. No es una factura ni un cobro confirmado.

Al finalizar una orden se bloquea la transición mientras haya líneas activas pendientes o estados/movimientos inconsistentes. Las líneas `RETIRADO` no generan movimientos. Cancelar una orden con movimientos requiere ADMINISTRADOR; cancelar no repone stock automáticamente. Antes de cancelar, las piezas físicamente recuperables se devuelven mediante el flujo autorizado, mientras que consumos y pérdidas conservan su salida histórica.

### Endpoints

Todos los endpoints requieren autenticación Bearer y rol administrativo autorizado:

| Método | Ruta                                               | Uso                                                |
| ------ | -------------------------------------------------- | -------------------------------------------------- |
| GET    | `/api/admin/ordenes/:id/repuestos`                 | Líneas activas, disponibilidad y totales estimados |
| POST   | `/api/admin/ordenes/:id/repuestos`                 | Agregar o sumar cantidad, con idempotencia         |
| PATCH  | `/api/admin/ordenes/:id/repuestos/:lineId`         | Cambiar cantidad y observaciones                   |
| PATCH  | `/api/admin/ordenes/:id/repuestos/:lineId/retirar` | Retiro lógico                                      |
| POST   | `/api/admin/ordenes/:id/repuestos/:lineId/confirmar` | Confirmar y descontar una línea pendiente          |
| POST   | `/api/admin/ordenes/:id/repuestos/confirmar-pendientes` | Confirmación atómica de todos los pendientes       |
| POST   | `/api/admin/ordenes/:id/repuestos/:lineId/devolver` | Devolución parcial o total con motivo               |
| GET    | `/api/admin/ordenes/:id/movimientos-inventario`    | Historial de consumos y devoluciones de la orden   |

El POST recibe únicamente `repuestoId`, `cantidad`, `observaciones` opcionales y `idempotencyKey`; el backend resuelve los precios y los datos históricos. Repetir un producto activo suma cantidad a su línea si el precio del catálogo sigue igual y la suma cabe en el stock actual. Si el precio cambió, la operación informa del cambio y conserva la línea existente; no mezcla precios.

## Migración y pruebas

El commit 37 prepara `20261203120000_orden_trabajo_repuestos`; el commit 38 prepara `20261205100000_descuento_repuestos_orden`, con estados, operaciones idempotentes y relaciones normalizadas para movimientos de órdenes. Esta migración nueva no se ha aplicado a Supabase. Revisa el SQL y confirma que `backend/.env` apunta a la base de datos correcta antes de ejecutarla con `npm --prefix backend run db:migrate:deploy`. No uses `migrate reset`.

Desde la raíz:

```powershell
npm test -- backend/src/modules/ordenesTrabajo/ordenTrabajo.repuestos
npm run lint
npm --prefix backend run db:validate
npm run build
```

Las pruebas automatizadas usan sustitutos y no escriben en la base real. La persistencia/concurrencia real requiere una base de pruebas aislada; no se afirma una verificación en Supabase para este commit.
