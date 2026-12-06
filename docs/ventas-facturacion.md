# Ventas directas de repuestos

El módulo registra ventas internas de repuestos desde `/admin/ventas`. El punto de venta permite buscar por nombre, SKU, código de barras, número de parte, marca o categoría; filtrar por categoría y marca; consultar existencias; y armar un carrito con cantidades enteras o fraccionadas según la unidad. Los lectores USB/Bluetooth que emulan teclado pueden escribir el código y usar Enter. Los ceros iniciales se conservan y la búsqueda prioriza coincidencia exacta. No se generan ni imprimen códigos.

## Borradores y confirmación

Crear o editar el carrito guarda un borrador en PostgreSQL, con cliente opcional, empleado, observaciones y detalles de precio histórico. Los borradores no cambian stock ni crean movimientos. Se pueden retomar desde el historial. El descarte elimina solo borradores y sus detalles.

El backend toma precios del catálogo y calcula totales con `Prisma.Decimal`, redondeados a dos decimales. Si el catálogo cambia después de guardar, la confirmación actualiza el borrador y responde `SALE_PRICE_CHANGED` para que el usuario revise y vuelva a aceptar el total. Las existencias se bloquean por ID de producto en orden ascendente, se verifican de nuevo y se actualizan con el servicio de movimientos existente. Una falta de stock revierte toda la transacción y devuelve producto, solicitado, disponible y faltante.

Una confirmación crea una venta `CONFIRMADA`, conserva SKU, descripción, unidad, precio y costo histórico, y registra una salida `VENTA_DIRECTA` por cada detalle. Cada movimiento conserva el número de venta, el empleado, el producto, las existencias antes/después y las llaves foráneas a venta y detalle. El `detalleVentaId` único evita salidas dobles. La transacción PostgreSQL incluye confirmación, movimientos y existencias. Claves de idempotencia y huellas de solicitud protegen creación y confirmación.

El detalle de venta enlaza a los movimientos; el historial general y el Kardex muestran el motivo «Venta directa» y permiten abrir la venta. Las salidas aparecen en las exportaciones existentes usando el número de venta como referencia. Costos de referencia se incluyen solo a administradores. Las recepcionistas pueden consultar precios, stock y totales, pero no costos.

No se registra dinero recibido: una venta confirmada no significa que esté pagada. Los importes son internos y no son una factura fiscal. No se implementan pagos, impuestos definitivos, descuentos, anulaciones, devoluciones, caja ni créditos.

## Endpoints

Todos requieren token válido y rol `ADMINISTRADOR` o `RECEPCIONISTA`. Express verifica los permisos; mecánicos y visitantes no tienen acceso.

- `GET /api/ventas/directas/catalogo`: productos activos de categorías activas, búsqueda/filtros y paginación; nunca incluye costo de compra.
- `GET /api/ventas/directas/categorias`: categorías activas.
- `GET /api/ventas/directas/clientes?q=...`: busca en el módulo existente de clientes. Consumidor final se representa con `clienteId: null`; no se crea un cliente ficticio.
- `POST /api/ventas/directas`: crea o recupera un borrador. Requiere header `Idempotency-Key` UUID.
- `PATCH /api/ventas/:id`: reemplaza detalles y cliente de un borrador con `fechaActualizacionEsperada`; el responsable puede editar el suyo y administración cualquiera.
- `POST /api/ventas/:id/confirmar`: confirma una venta directa con `claveIdempotencia` y `fechaActualizacionEsperada` en el cuerpo.
- `POST /api/ventas/:id/descartar`: descarta un borrador con `fechaActualizacionEsperada`.
- `GET /api/ventas/:id/movimientos-inventario`: movimientos ligados a la venta.
- `GET /api/ventas`, `GET /api/ventas/:id` y `GET /api/ventas/resumen`: historial, detalle y resumen existentes.

## Migración y pruebas

La migración aditiva `20261207100000_ventas_directas_repuestos` agrega idempotencia al modelo Venta, el motivo de movimiento, enlaces a venta/detalle y restricciones/índices. Conserva registros existentes. **Está preparada en el repositorio; no se aplicó a producción.** Para un entorno aislado se usa `npm --prefix backend run db:migrate:deploy`; nunca apuntar las pruebas a la base real del taller.

Pruebas de contrato y validación se ejecutan con `npm test`. Pruebas de PostgreSQL aislado para borradores sin cambios de stock, confirmación idempotente, concurrencia de ventas y cambios de precio se ejecutan con `RUN_INVENTORY_PG_TESTS=1` y `INVENTORY_TEST_DATABASE_URL` apuntando a una base desechable con migraciones aplicadas. Las verificaciones generales son `npm run lint`, typecheck del frontend incluido en su build, `npm --prefix backend run db:validate` y `npm run build`.
