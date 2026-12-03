# Órdenes de trabajo

El panel administrativo de órdenes está disponible en `/admin/ordenes`. Solo `ADMINISTRADOR` y `RECEPCIONISTA` pueden consultar y gestionar órdenes; el rol `MECANICO` no obtiene acceso al sistema.

## Repuestos y materiales

El detalle de una orden permite buscar el catálogo por nombre, SKU, código de barras, número de parte o marca, filtrar por categoría y paginar resultados. Se consulta el endpoint paginado del inventario; el navegador no descarga el catálogo completo. Solo se ofrecen productos y categorías activos.

Al agregar repuestos, Express obtiene precio, costo de referencia, SKU, nombre, número de parte y unidad desde el catálogo. El usuario no puede enviar esos importes. La cantidad debe ser positiva; solo unidades fraccionables del catálogo admiten fracciones. La API valida la cantidad en la orden junto con las existencias actuales bajo transacción y bloqueos, y evita líneas duplicadas activas. Las solicitudes de alta son idempotentes.

El precio de venta y la descripción identificativa se conservan como datos históricos. Si el precio del catálogo cambia, la línea mantiene su precio original y la pantalla lo indica; la API no mezcla cantidades a precios diferentes. El costo de referencia se conserva en la base y solo se entrega al rol administrador. No representa un costo contable definitivo.

Los subtotales, el total de repuestos y el total general estimado se calculan en Express con Decimal. El total general combina repuestos activos con la mano de obra activa existente. La interfaz muestra importes en HNL. No es una factura ni un cobro confirmado.

Se pueden editar cantidad y observaciones, o retirar una línea mediante retiro lógico. Las operaciones requieren una orden en estado `ABIERTA`, `EN_DIAGNOSTICO` o `EN_PROCESO`, verifican permisos y registran el actor en `WorkOrderRecordHistory`. Los datos históricos no se eliminan físicamente.

### Existencias y limitaciones actuales

Los repuestos agregados son estimaciones pendientes de procesar: esta versión no reserva ni descuenta existencias, ni crea movimientos de inventario. La disponibilidad puede cambiar entre la consulta y el procesamiento futuro. La API vuelve a validar el stock actual al agregar o actualizar, pero el descuento definitivo y atómico pertenece al commit 38. Por eso no se permite finalizar una orden con repuestos activos pendientes; las órdenes sin repuestos mantienen su transición normal.

### Endpoints

Todos los endpoints requieren autenticación Bearer y rol administrativo autorizado:

| Método | Ruta                                               | Uso                                                |
| ------ | -------------------------------------------------- | -------------------------------------------------- |
| GET    | `/api/admin/ordenes/:id/repuestos`                 | Líneas activas, disponibilidad y totales estimados |
| POST   | `/api/admin/ordenes/:id/repuestos`                 | Agregar o sumar cantidad, con idempotencia         |
| PATCH  | `/api/admin/ordenes/:id/repuestos/:lineId`         | Cambiar cantidad y observaciones                   |
| PATCH  | `/api/admin/ordenes/:id/repuestos/:lineId/retirar` | Retiro lógico                                      |

El POST recibe únicamente `repuestoId`, `cantidad`, `observaciones` opcionales y `idempotencyKey`; el backend resuelve los precios y los datos históricos. Repetir un producto activo suma cantidad a su línea si el precio del catálogo sigue igual y la suma cabe en el stock actual. Si el precio cambió, la operación informa del cambio y conserva la línea existente; no mezcla precios.

## Migración y pruebas

El commit 37 prepara `20261203120000_orden_trabajo_repuestos`. La migración añade la relación histórica, restricciones e índices, amplía el tipo de auditoría y aplica RLS con privilegios revocados para `anon` y `authenticated`. No se ejecutó contra Supabase. Antes de aplicarla al proyecto remoto, revisar el SQL y confirmar el destino configurado en `backend/.env`; luego usar `npm --prefix backend run db:migrate:deploy`. No usar `migrate reset`.

Desde la raíz:

```powershell
npm test -- backend/src/modules/ordenesTrabajo/ordenTrabajo.repuestos
npm run lint
npm --prefix backend run db:validate
npm run build
```

Las pruebas automatizadas usan sustitutos y no escriben en la base real. La persistencia/concurrencia real requiere una base de pruebas aislada; no se afirma una verificación en Supabase para este commit.
