# Ventas y facturación: estructura inicial

Este avance prepara el módulo, pero no registra ni confirma ventas. La migración `20261206100000_estructura_ventas` está versionada en el repositorio y debe aplicarse mediante un despliegue controlado. No fue aplicada a Supabase ni a otra base de producción.

## Modelos y relaciones

- `Venta` representa una operación interna y conserva número, origen, cliente opcional, orden opcional, empleado responsable, estado comercial, moneda HNL, importes `Decimal`, observaciones y fechas del servidor.
- `DetalleVenta` conserva una descripción, SKU y unidad históricos, cantidad decimal, precio, costo de referencia nullable y subtotal. Un costo desconocido queda en `NULL`, distinto de un costo igual a cero.
- `Customer` puede tener varias ventas. Una venta puede ser anónima hasta que las reglas comerciales y fiscales permitan concretar las condiciones de venta directa.
- `WorkOrder` admite como máximo una venta relacionada. Su cliente, vehículo, diagnóstico, trabajos, repuestos netos y precios permanecen en la orden original; no se copian automáticamente en este avance.
- Los detalles pueden vincularse al catálogo de repuestos, a una línea de repuesto de orden o a un trabajo realizado. Los campos históricos guardan la descripción y el precio del evento. Los servicios siguen usando su catálogo existente; no se agrega un segundo catálogo.
- `MATERIAL` se clasifica dentro de `REPUESTO` para reutilizar existencias y evitar categorías redundantes.

Las claves foráneas usan borrado restrictivo para preservar el historial. Los importes son HNL `Decimal`; la conversión a dos decimales se centraliza en `ventas.monetario.ts`. No hay reglas de impuesto ni descuentos comerciales habilitadas.

## Origen, numeración y estados

`VENTA_DIRECTA` no exige cliente, vehículo ni mecánico. `ORDEN_TRABAJO` requiere vínculo a una orden. Una venta comercial puede ser `BORRADOR`, `CONFIRMADA` o `ANULADA`; el estado de pago se mantiene separado y se deriva de pagos reales cuando exista ese módulo.

La secuencia PostgreSQL `Venta_numeroVenta_seq` asigna números crecientes y no cíclicos. El backend los formatea como `VEN-000001`, `VEN-000002`, etc.; no se usa el conteo de filas y no se reutilizan números consumidos. La restricción única de `numeroVenta` protege la integridad. Es una numeración interna que no representa factura fiscal, CAI ni autorización SAR.

## Endpoints y permisos implementados

Todos requieren token Supabase válido y rol `ADMINISTRADOR` o `RECEPCIONISTA`; el backend rechaza mecánicos y visitantes:

- `GET /api/ventas`: búsqueda por número, cliente o número de orden; filtros por tipo, estado comercial y fechas; paginación desde PostgreSQL.
- `GET /api/ventas/:id`: consulta de venta, origen y detalles históricos. El costo de referencia solo se incluye para administración.
- `GET /api/ventas/resumen`: conteos y totales de ventas confirmadas, hoy y este mes, calculados con registros reales y fecha de Honduras.

La API no ofrece crear, editar, confirmar, anular, cobrar ni emitir comprobantes. No acepta importes desde el frontend. Las rutas son de lectura y no generan movimientos de inventario.

## Frontend y módulos futuros

`/admin/ventas` presenta indicadores confirmables e historial paginado. Los valores cobrados, saldos y ganancias se muestran como no disponibles, no como cero. No hay botón de venta, pago o factura que aparente estar operativo.

Los repuestos de órdenes ya descuentan existencias al confirmar su utilización. Una venta originada en una orden no debe volver a descontarlos. Una venta directa futura necesitará emitir su propio movimiento trazable; ese flujo no está implementado. Tampoco hay métodos de pago, abonos, cuentas por cobrar, caja, impresión, impuestos definidos, documento fiscal ni CAI. El comprobante interno futuro deberá distinguirse del documento fiscal y seguir los requisitos verificados del SAR.

## Verificación local

Desde la raíz, `npm test`, `npm run lint`, `npm run build` y `npm --prefix backend run db:validate` cubren las verificaciones automatizadas de este avance. El despliegue de la migración es una operación independiente y no se realiza desde las pruebas.
