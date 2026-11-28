# Inventario de repuestos y movimientos

## Catálogo de repuestos

El panel `/admin/inventario` enlaza el catálogo `/admin/inventario/repuestos`, categorías `/admin/inventario/categorias` y movimientos `/admin/inventario/movimientos`. El catálogo permite registrar, consultar, buscar, paginar, editar y desactivar/reactivar repuestos mediante Express, Prisma y PostgreSQL.

El backend genera el SKU con la secuencia `RepuestoSku_seq`. Código de barras y números de parte se guardan como texto. Los precios usan `Decimal(12,2)` y las cantidades `Decimal(12,3)`. El stock inicial del catálogo es cero y solo cambia al registrar movimientos. Los cambios de unidad se rechazan cuando el producto tiene existencias o historia de movimientos.

El catálogo aplica idempotencia al alta con `claveIdempotencia` y una restricción única. Los costos de compra se entregan solo a administradores; la recepcionista consulta productos activos, existencias y precios de venta.

## Movimientos

La página `/admin/inventario/movimientos` permite registrar entradas, salidas, inventario inicial y ajustes, consultar detalle, buscar y filtrar por producto, tipo, motivo y fechas, con paginación de 10 movimientos por página.

Motivos de entrada: `INVENTARIO_INICIAL`, `COMPRA`, `DEVOLUCION_CLIENTE`, `AJUSTE_POSITIVO` y `OTRO`. Motivos de salida: `PRODUCTO_DANADO`, `PERDIDA`, `DEVOLUCION_COMPRA`, `AJUSTE_NEGATIVO` y `OTRO`. Para `OTRO` y ajustes las observaciones son obligatorias. Una corrección puede referenciar el movimiento original; el original no se edita ni elimina.

Cada operación bloquea la fila del repuesto con `SELECT ... FOR UPDATE` dentro de una transacción. Lee el stock actual después de adquirir el bloqueo, calcula el stock posterior con `Prisma.Decimal`, actualiza el repuesto de forma condicional y crea el movimiento en la misma transacción. Si falla cualquiera de los pasos, se revierte todo. Las salidas que superan existencias se rechazan.

Solo unidades fraccionables (`LITRO`, `GALON`, `MILILITRO`, `KILOGRAMO`, `GRAMO`, `METRO`) admiten cantidades decimales; unidades, juegos, pares, cajas y botellas requieren enteros. No se hacen conversiones.

El costo unitario de una entrada es opcional: `null` significa desconocido y `0.00` es un valor conocido. El costo total se calcula en el servidor con Decimal y no modifica el precio de compra del catálogo. En una salida se conserva un costo estimado a partir del precio de compra del catálogo solo cuando es mayor que cero; si no existe referencia positiva, los costos se guardan como desconocidos. Esto no es una valoración contable ni usa PEPS/promedio.

La clave UUID de idempotencia y una huella SHA-256 de los datos normalizados impiden duplicar el movimiento y cambiar existencias dos veces ante reintentos. Reutilizar la clave con datos distintos produce `409 IDEMPOTENCY_KEY_REUSED`. El frontend conserva la misma clave al reintentar el mismo formulario y crea otra al modificar datos.

## Endpoints

Todos requieren autenticación Bearer y autorización de administrador bajo `/api/admin/inventario`.

| Método | Ruta                   | Función                                                           |
| ------ | ---------------------- | ----------------------------------------------------------------- |
| GET    | `/movimientos`         | Búsqueda, filtros y paginación, fecha descendente                 |
| GET    | `/movimientos/:id`     | Detalle autorizado del movimiento                                 |
| POST   | `/movimientos/entrada` | Entrada, compra, devolución, inventario inicial o ajuste positivo |
| POST   | `/movimientos/salida`  | Salida manual o ajuste negativo                                   |

El cliente envía repuesto, motivo, cantidad, observaciones/referencia y clave de idempotencia. No puede enviar stock anterior/posterior, costo total, usuario ni fecha. No existen rutas de edición o eliminación de movimientos.

## Roles

| Operación                                          | Administrador | Recepcionista | Mecánico |
| -------------------------------------------------- | ------------- | ------------- | -------- |
| Consultar repuestos activos y precio de venta      | Sí            | Sí            | No       |
| Registrar/consultar movimientos y ver sus costos   | Sí            | No            | No       |
| Crear/editar/desactivar repuestos y ver sus costos | Sí            | No            | No       |

Los roles se verifican en Express en cada solicitud. Los mecánicos no tienen cuentas ni acceso al panel.

## Esquema y migración

El commit 35 añade `MovimientoInventario`, enums controlados, relaciones restrictivas con repuesto y `StaffProfile`, relación opcional de corrección, índices históricos, restricción única de idempotencia e índice parcial que permite un único inventario inicial por producto. La migración `20261127100000_movimientos_inventario` habilita RLS y revoca privilegios a `anon` y `authenticated`.

La migración se preparó y validó localmente; no se aplicó a Supabase. No se alteraron migraciones previas. La conexión de estado sí informó que el esquema configurado estaba actualizado antes de crear esta nueva migración. La persistencia de movimientos contra una base PostgreSQL aislada no se verificó desde esta suite.

## Pruebas

Desde la raíz del proyecto:

```powershell
npm test -- backend/src/modules/inventario frontend/src/pages/InventoryMovementsPage.test.tsx
npm run lint
npm --prefix backend run db:validate
npm run build
```

Las pruebas automatizadas no escriben en Supabase. Para verificar persistencia y concurrencia se necesita una base de pruebas aislada; no se debe apuntar una prueba destructiva a la base real del taller.
