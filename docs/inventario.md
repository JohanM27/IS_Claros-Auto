# Inventario de repuestos y movimientos

## Catálogo de repuestos

El panel `/admin/inventario` enlaza el catálogo `/admin/inventario/repuestos`, categorías `/admin/inventario/categorias` y movimientos `/admin/inventario/movimientos`. El catálogo permite registrar, consultar, buscar, paginar, editar y desactivar/reactivar repuestos mediante Express, Prisma y PostgreSQL.

El backend genera el SKU con la secuencia `RepuestoSku_seq`. Código de barras y números de parte se guardan como texto. Los precios usan `Decimal(12,2)` y las cantidades `Decimal(12,3)`. El stock inicial del catálogo es cero y solo cambia al registrar movimientos. Los cambios de unidad se rechazan cuando el producto tiene existencias o historia de movimientos.

El catálogo aplica idempotencia al alta con `claveIdempotencia` y una restricción única. Los costos de compra se entregan solo a administradores; la recepcionista consulta productos activos, existencias y precios de venta.

## Control de existencias y alertas (commit 36)

La disponibilidad no se almacena: se calcula desde `activo`, `stockActual` y `stockMinimo`. `DISPONIBLE` significa stock mayor al mínimo; `STOCK_BAJO`, stock positivo menor o igual al mínimo; `AGOTADO`, stock cero; y `INACTIVO`, producto desactivado. Los productos inactivos no aparecen en alertas. Las unidades de pieza, juego, par, caja y botella requieren stock mínimo entero; las unidades fraccionables admiten hasta tres decimales. Editar el mínimo no cambia stock ni crea movimientos.

El panel calcula conteos de total, activos, inactivos, disponibles, stock bajo y agotados, más una distribución por categoría. El administrador ve también el valor estimado de existencias a precio de compra, el valor potencial a precio de venta y su diferencia bruta potencial, calculados en SQL/PostgreSQL con valores monetarios `Decimal` y presentados en HNL. Se incluyen solo productos activos con stock positivo. No son ganancias realizadas ni una valoración contable y no aplican PEPS, UEPS o promedio ponderado. La recepcionista no recibe esos campos en la API. Los precios del catálogo son obligatorios, por lo que el contador de costos desconocidos normalmente será cero.

Las alertas se derivan de productos activos que están agotados o bajo el mínimo; se ordenan agotados primero. Cada una permite abrir el detalle del producto y, al administrador, iniciar el formulario de entrada. La cantidad orientativa es lo mínimo para superar el umbral (incremento de 1 para unidades enteras o 0.001 para fraccionables); no usa demanda ni crea compras.

El listado filtra desde PostgreSQL por disponibilidad, categoría, marca y búsqueda (nombre, SKU, código de barras, número de parte o marca), con paginación conservada al cambiar de página. El servidor devuelve el estado calculado y la cantidad mínima para superar el umbral. `GET /repuestos/:id/disponibilidad?cantidad=...` comprueba existencia, estado activo, precisión de unidad y stock; no reserva ni modifica existencias, por lo que el stock se debe volver a validar dentro de la transacción que lo descuente.

El panel y el catálogo actualizan sus consultas al volver a recibir foco. Las lecturas de alertas/resumen se vuelven a realizar desde PostgreSQL; no hay tabla de alertas ni se requiere Realtime.

## Movimientos

La página `/admin/inventario/movimientos` permite registrar entradas, salidas, inventario inicial y ajustes, consultar detalle, buscar y filtrar por producto, tipo, motivo y fechas, con paginación de 10 movimientos por página.

Motivos de entrada: `INVENTARIO_INICIAL`, `COMPRA`, `DEVOLUCION_CLIENTE`, `AJUSTE_POSITIVO` y `OTRO`. Motivos de salida: `PRODUCTO_DANADO`, `PERDIDA`, `DEVOLUCION_COMPRA`, `AJUSTE_NEGATIVO` y `OTRO`. Para `OTRO` y ajustes las observaciones son obligatorias. Una corrección puede referenciar el movimiento original; el original no se edita ni elimina.

Cada operación bloquea la fila del repuesto con `SELECT ... FOR UPDATE` dentro de una transacción. Lee el stock actual después de adquirir el bloqueo, calcula el stock posterior con `Prisma.Decimal`, actualiza el repuesto de forma condicional y crea el movimiento en la misma transacción. Si falla cualquiera de los pasos, se revierte todo. Las salidas que superan existencias se rechazan.

Solo unidades fraccionables (`LITRO`, `GALON`, `MILILITRO`, `KILOGRAMO`, `GRAMO`, `METRO`) admiten cantidades decimales; unidades, juegos, pares, cajas y botellas requieren enteros. No se hacen conversiones.

El costo unitario de una entrada es opcional: `null` significa desconocido y `0.00` es un valor conocido. El costo total se calcula en el servidor con Decimal y no modifica el precio de compra del catálogo. En una salida se conserva un costo estimado a partir del precio de compra del catálogo solo cuando es mayor que cero; si no existe referencia positiva, los costos se guardan como desconocidos. Esto no es una valoración contable ni usa PEPS/promedio.

La clave UUID de idempotencia y una huella SHA-256 de los datos normalizados impiden duplicar el movimiento y cambiar existencias dos veces ante reintentos. Reutilizar la clave con datos distintos produce `409 IDEMPOTENCY_KEY_REUSED`. El frontend conserva la misma clave al reintentar el mismo formulario y crea otra al modificar datos.

Las órdenes de trabajo pueden consultar el catálogo paginado y asociar productos al estimado de materiales. Esa asociación conserva el precio histórico y vuelve a validar la cantidad acumulada contra el stock. La confirmación crea salidas `CONSUMO_ORDEN_TRABAJO`; las devoluciones de piezas reutilizables crean entradas `DEVOLUCION_ORDEN_TRABAJO`. Estos dos motivos no se admiten desde los formularios ni endpoints manuales: solo los generan las operaciones protegidas de la orden dentro de la transacción que actualiza existencias y estado de la línea. Consulta el flujo y sus permisos en [ordenes-trabajo.md](ordenes-trabajo.md).

## Endpoints

Todos requieren autenticación Bearer bajo `/api/admin/inventario`; las rutas y la información financiera se autorizan en Express según el rol.

| Método | Ruta                                         | Función                                                            |
| ------ | -------------------------------------------- | ------------------------------------------------------------------ |
| GET    | `/resumen`                                   | Indicadores operativos; montos financieros solo para administrador |
| GET    | `/alertas`                                   | Alertas derivadas de productos activos en stock bajo o agotados    |
| GET    | `/repuestos`                                 | Catálogo con búsqueda, filtros por disponibilidad y paginación     |
| GET    | `/repuestos/:id/disponibilidad?cantidad=...` | Consulta sin reserva de existencias                                |
| GET    | `/movimientos`                               | Búsqueda, filtros y paginación, fecha descendente                  |
| GET    | `/movimientos/:id`                           | Detalle autorizado del movimiento                                  |
| POST   | `/movimientos/entrada`                       | Entrada, compra, devolución, inventario inicial o ajuste positivo  |
| POST   | `/movimientos/salida`                        | Salida manual o ajuste negativo                                    |

El cliente envía repuesto, motivo, cantidad, observaciones/referencia y clave de idempotencia. No puede enviar stock anterior/posterior, costo total, usuario ni fecha. No existen rutas de edición o eliminación de movimientos.

## Roles

| Operación                                           | Administrador | Recepcionista | Mecánico |
| --------------------------------------------------- | ------------- | ------------- | -------- |
| Consultar productos, estado, alertas y precio venta | Sí            | Sí (activos)  | No       |
| Consultar costos y valoración total                 | Sí            | No            | No       |
| Configurar stock mínimo                             | Sí            | No            | No       |
| Registrar/consultar movimientos y ver sus costos    | Sí            | No            | No       |
| Crear/editar/desactivar repuestos y ver sus costos  | Sí            | No            | No       |

Los roles se verifican en Express en cada solicitud. Los mecánicos no tienen cuentas ni acceso al panel.

## Esquema y migración

El commit 35 añade `MovimientoInventario`, enums controlados, relaciones restrictivas con repuesto y `StaffProfile`, relación opcional de corrección, índices históricos, restricción única de idempotencia e índice parcial que permite un único inventario inicial por producto. La migración `20261127100000_movimientos_inventario` habilita RLS y revoca privilegios a `anon` y `authenticated`.

La migración `20261127100000_movimientos_inventario` ya se había aplicado a Supabase antes de este avance. El commit 38 prepara `20261205100000_descuento_repuestos_orden`; no se ha ejecutado en la base remota. Antes de desplegar el backend con este esquema, revisa el SQL y confirma el destino de `backend/.env`, luego aplica las migraciones pendientes. No ejecutes `migrate reset`.

## Pruebas

Desde la raíz del proyecto:

```powershell
npm test -- backend/src/modules/inventario frontend/src/pages/InventoryMovementsPage.test.tsx
npm test -- backend/src/modules/inventario/existencias.test.ts frontend/src/pages/InventoryPage.test.tsx frontend/src/pages/InventoryPartsPage.test.tsx
npm run lint
npm --prefix backend run db:validate
npm run build
```

Las pruebas automatizadas no escriben en Supabase. Para verificar persistencia y concurrencia se necesita una base de pruebas aislada; no se debe apuntar una prueba destructiva a la base real del taller.
