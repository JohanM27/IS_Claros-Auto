# Ventas y facturación interna

El módulo comparte historial, detalle, indicadores y numeración interna entre ventas directas y ventas originadas en órdenes de trabajo. Las ventas son registros comerciales internos; no constituyen documentos fiscales ni registran dinero recibido.

## Venta directa

La venta directa se inicia en `/admin/ventas/nueva`. El catálogo se consulta en PostgreSQL y permite buscar por nombre, SKU, código de barras, número de parte, marca o categoría. Se guarda un borrador con precios históricos y sin cambiar existencias. Al confirmar, el backend vuelve a validar precios y stock, actualiza existencias y genera un movimiento `VENTA_DIRECTA` por detalle dentro de una transacción.

Las recepcionistas y administradores pueden vender y ver precios. Solo el administrador puede ver costos de referencia. Se admiten cantidades fraccionadas según la unidad de medida del producto.

## Facturación desde órdenes de trabajo

La sección **Facturar órdenes de trabajo** está en `/admin/ventas/ordenes`. La lista muestra órdenes `FINALIZADA`, sin venta relacionada y sin repuestos activos pendientes. Incluye filtros de texto por número de orden o cliente, placa, fechas de finalización y paginación desde Express. Las órdenes canceladas quedan fuera.

El detalle de una orden elegible muestra **Generar venta**. Si ya existe una venta relacionada, presenta **Ver venta**. La pantalla de revisión está en `/admin/ventas/facturar-orden/:ordenId` y recupera el cliente, vehículo, kilometraje, mecánico, trabajos, repuestos y observaciones originales.

La mano de obra proviene de `TrabajoRealizado` activo; los diagnósticos y servicios de cita no se convierten en cargos si no tienen un precio registrado en el trabajo realizado. Los repuestos facturables provienen únicamente de líneas activas confirmadas. Se calcula la cantidad neta como consumo registrado menos devoluciones registradas. Las líneas pendientes bloquean la operación, las retiradas se excluyen y las líneas devueltas por completo no generan un detalle.

Los precios de venta y de costo de los repuestos se copian de los registros históricos de la orden y del movimiento original. Los importes definitivos se calculan en Express con `Prisma.Decimal`; el frontend no envía precios ni cantidades definitivas. La vista previa incluye una huella SHA-256 de los datos facturables. Si la orden cambia antes de confirmar, el backend rechaza esa huella y solicita revisar de nuevo.

La confirmación usa una transacción serializable, bloquea la orden, verifica estado, pendientes, historial y duplicados, asigna el número `VEN-*`, registra `Venta` y `DetalleVenta`, guarda el usuario/fecha responsable y congela los datos de cliente y vehículo en `snapshotFacturacion`. Una restricción única en `Venta.ordenTrabajoId`, la clave de idempotencia y el bloqueo concurrente evitan facturar dos veces. Repetir la misma clave con la misma huella recupera el resultado; una clave con otra huella se rechaza.

La confirmación desde órdenes **no cambia existencias**, no crea movimientos y no modifica el Kardex. Los detalles conservan referencias a la orden, la línea de repuesto o el trabajo original. Esto es distinto de una venta directa, que sí descuenta stock.

```mermaid
flowchart TD
  A[Orden FINALIZADA] --> B{Sin venta y sin repuestos pendientes}
  B -->|No| C[Mostrar estado bloqueado o Ver venta]
  B -->|Sí| D[Vista previa desde datos históricos]
  D --> E[Confirmar con huella e idempotencia]
  E --> F{Revalidar y bloquear orden en transacción}
  F -->|Datos cambiaron o duplicado| G[Rechazar y solicitar revisión]
  F -->|Válido| H[Crear Venta y DetalleVenta]
  H --> I[Historial e indicadores existentes]
  H -.-> J[Sin pagos ni movimientos de inventario]
```

El detalle de venta distingue el origen, presenta la orden original y el vehículo congelado. Los costos históricos se incluyen solo para administradores. El historial usa los filtros y la paginación existentes; el resumen suma ventas confirmadas, sin incrementar cobros ni ganancias realizadas.

## Endpoints

Todos requieren un token de Supabase válido y rol `ADMINISTRADOR` o `RECEPCIONISTA`. Express valida autenticación y autorización; mecánicos y visitantes no tienen acceso.

- `GET /api/ventas/ordenes-pendientes`: búsqueda, filtros y paginación de órdenes elegibles.
- `GET /api/ventas/ordenes/:ordenId/vista-previa`: datos facturables y huella de versión. Los costos no se exponen a recepcionistas.
- `POST /api/ventas/ordenes/:ordenId/confirmar`: recibe únicamente `idempotencyKey` y `huellaVistaPrevia`; calcula importes en servidor.
- `GET /api/ventas/ordenes/:ordenId/venta`: consulta la venta relacionada, si existe.
- `GET /api/ventas/:id`: detalle compartido de venta directa o desde orden.
- `GET /api/ventas`: historial compartido con tipo, estado, cliente, número de orden y fechas.
- `GET /api/ventas/resumen`: indicadores de ventas confirmadas, sin pagos.

La interfaz de órdenes usa `/admin/ventas/ordenes` y `/admin/ventas/facturar-orden/:ordenId`. El detalle de venta se consulta en `/admin/ventas/:id`.

## Esquema y migración

Se reutilizan `Venta`, `DetalleVenta`, `WorkOrder`, `OrdenTrabajoRepuesto`, `MovimientoInventario`, `Customer`, `Vehicle`, `StaffProfile` y `TrabajoRealizado`. El esquema ya disponía de la relación única entre venta y orden, tipos `ORDEN_TRABAJO`/`CONFIRMADA`, referencias históricas de detalle e idempotencia. La nueva columna nullable `Venta.snapshotFacturacion` conserva cliente, vehículo, placa, kilometraje, mecánico y fechas al confirmar.

La migración aditiva `20261208100000_snapshot_facturacion_orden_trabajo` agrega únicamente esa columna JSONB. Está preparada en el repositorio; **no se aplicó a Supabase de producción**. Antes de desplegar el código, aplicar la migración en el entorno correspondiente de acuerdo con el procedimiento de despliegue. No usar `migrate reset` ni sobrescribir migraciones anteriores.

## Funcionalidad pendiente

No se implementan pagos, abonos, cuentas por cobrar, caja, descuentos, promociones, impuestos definitivos, CAI, numeración fiscal, anulaciones de ventas confirmadas ni impresión de documentos. Una venta confirmada no significa que esté pagada y no debe presentarse como factura fiscal ante el SAR.

## Verificaciones

- `npm test` ejecuta las pruebas unitarias y de API.
- Las pruebas PostgreSQL de venta directa y facturación desde órdenes requieren `RUN_INVENTORY_PG_TESTS=1` y `INVENTORY_TEST_DATABASE_URL` apuntando a una base descartable con las migraciones aplicadas. No apuntar esas pruebas a la base real del taller.
- `npm run lint` revisa frontend y backend.
- `npm --prefix backend run db:validate` valida el esquema Prisma sin conectarse a la base.
- `npm --prefix backend run build` y `npm --prefix frontend run build` compilan los servicios.
