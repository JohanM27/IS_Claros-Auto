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

La página `/admin/inventario/movimientos` permite registrar entradas, salidas, inventario inicial y ajustes, consultar detalle, buscar y filtrar por producto, tipo, motivo y fechas, con paginación de 10, 25, 50 o 100 movimientos por página.

Motivos de entrada: `INVENTARIO_INICIAL`, `COMPRA`, `DEVOLUCION_CLIENTE`, `AJUSTE_POSITIVO` y `OTRO`. Motivos de salida: `PRODUCTO_DANADO`, `PERDIDA`, `DEVOLUCION_COMPRA`, `AJUSTE_NEGATIVO` y `OTRO`. Para `OTRO` y ajustes las observaciones son obligatorias. Una corrección puede referenciar el movimiento original; el original no se edita ni elimina.

Cada operación bloquea la fila del repuesto con `SELECT ... FOR UPDATE` dentro de una transacción. Lee el stock actual después de adquirir el bloqueo, calcula el stock posterior con `Prisma.Decimal`, actualiza el repuesto de forma condicional y crea el movimiento en la misma transacción. Si falla cualquiera de los pasos, se revierte todo. Las salidas que superan existencias se rechazan.

Solo unidades fraccionables (`LITRO`, `GALON`, `MILILITRO`, `KILOGRAMO`, `GRAMO`, `METRO`) admiten cantidades decimales; unidades, juegos, pares, cajas y botellas requieren enteros. No se hacen conversiones.

El costo unitario de una entrada es opcional: `null` significa desconocido y `0.00` es un valor conocido. El costo total se calcula en el servidor con Decimal y no modifica el precio de compra del catálogo. En una salida se conserva un costo estimado a partir del precio de compra del catálogo solo cuando es mayor que cero; si no existe referencia positiva, los costos se guardan como desconocidos. Esto no es una valoración contable ni usa PEPS/promedio.

La clave UUID de idempotencia y una huella SHA-256 de los datos normalizados impiden duplicar el movimiento y cambiar existencias dos veces ante reintentos. Reutilizar la clave con datos distintos produce `409 IDEMPOTENCY_KEY_REUSED`. El frontend conserva la misma clave al reintentar el mismo formulario y crea otra al modificar datos.

Las órdenes de trabajo pueden consultar el catálogo paginado y asociar productos al estimado de materiales. Esa asociación conserva el precio histórico y vuelve a validar la cantidad acumulada contra el stock. La confirmación crea salidas `CONSUMO_ORDEN_TRABAJO`; las devoluciones de piezas reutilizables crean entradas `DEVOLUCION_ORDEN_TRABAJO`. Estos dos motivos no se admiten desde los formularios ni endpoints manuales: solo los generan las operaciones protegidas de la orden dentro de la transacción que actualiza existencias y estado de la línea. Consulta el flujo y sus permisos en [ordenes-trabajo.md](ordenes-trabajo.md).

## Historial general y Kardex (commit 39)

La vista de movimientos contiene las pestañas **Historial general** y **Kardex por producto**. Ambas leen los mismos registros `MovimientoInventario`; no existe una tabla Kardex separada. El historial se ordena por fecha descendente y UUID descendente. Sus filtros se aplican desde PostgreSQL: nombre/SKU/código/número de parte, referencia y número de orden; tipo, motivo, fecha, categoría, marca y responsable. La paginación de servidor ofrece 10, 25, 50 y 100 filas. Los rangos rápidos usan la zona horaria `America/Tegucigalpa`.

El Kardex busca por nombre, SKU, código de barras o número de parte. El administrador puede consultar productos activos e inactivos; recepción solo ve productos activos. Muestra stock actual, mínimo vigente y disponibilidad, saldo inicial/final e indicadores del período, detalle ascendente y evolución agrupada por día en PostgreSQL. El saldo inicial proviene del último `stockPosterior` anterior al rango o del `stockAnterior` del primer movimiento del período; las entradas y salidas se suman usando cantidades `Decimal` de los movimientos. Si no hubo movimientos en el rango, el saldo previo se mantiene y el gráfico muestra el saldo constante cuando el historial lo permite. Sin historial no se presenta un saldo final inventado. Si el historial no inicia con inventario inicial en cero, el sistema marca que no puede verificar el histórico completo y no inventa valores. El gráfico usa el stock mínimo vigente; no hay historial de cambios de ese mínimo.

La verificación de integridad es de solo lectura y exclusiva para administradores. Revisa los cambios de saldo, negativos, continuidad, coincidencia del último saldo con el stock actual, relaciones de órdenes, devoluciones excesivas y repeticiones por operación. Los movimientos con la misma fecha y hora se identifican como ambiguos porque el modelo no guarda una secuencia monotónica; el UUID permite mostrar un orden determinista, pero no demuestra el orden real de eventos concurrentes. Un historial sin inventario inicial tampoco se declara completamente verificable.

La exportación genera un libro `.xlsx` válido para el historial filtrado o el Kardex, hasta 5,000 movimientos por archivo. Incluye datos del reporte, usuario, período y encabezados. Las celdas se generan como texto para que valores ingresados por usuarios no se interpreten como fórmulas. Los costos históricos solo se exponen a administración; costos desconocidos siguen siendo “No registrado” y los estimados se identifican como tales. El Kardex no es una valoración contable.

Rutas nuevas bajo `/api/admin/inventario`:

| Método | Ruta | Acceso | Función |
| ------ | ---- | ------ | ------- |
| GET | `/movimientos` | Administrador y recepcionista | Historial filtrado y paginado; oculta costos a recepción |
| GET | `/movimientos/:id` | Administrador y recepcionista | Detalle operativo; costos solo para administración |
| GET | `/movimientos/exportar` | Administrador | Historial XLSX filtrado |
| GET | `/kardex/buscar?q=...` | Administrador y recepcionista | Búsqueda de productos; activos e inactivos para administración y solo activos para recepción |
| GET | `/kardex/:repuestoId` | Administrador y recepcionista | Saldos, indicadores y página de movimientos |
| GET | `/kardex/:repuestoId/evolucion` | Administrador y recepcionista | Evolución diaria agrupada desde PostgreSQL |
| GET | `/kardex/:repuestoId/exportar` | Administrador | Reporte XLSX del Kardex |
| GET | `/integridad/:repuestoId` | Administrador | Comprobación de integridad de solo lectura |

La recepcionista consulta el historial operativo y el Kardex de productos activos sin recibir costos. No puede exportar reportes ni ejecutar verificaciones administrativas. La creación de movimientos manuales sigue reservada al administrador.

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
| GET    | `/movimientos/exportar`                      | Historial XLSX filtrado para administración, máximo 5,000 filas    |
| GET    | `/kardex/buscar?q=...`                        | Búsqueda de productos disponibles para el Kardex                    |
| GET    | `/kardex/:repuestoId`                         | Saldos del período, indicadores y movimientos paginados              |
| GET    | `/kardex/:repuestoId/evolucion`               | Evolución de existencias agrupada por día                            |
| GET    | `/kardex/:repuestoId/exportar`                | Reporte XLSX del Kardex para administración                         |
| GET    | `/integridad/:repuestoId`                     | Comprobación de inventario de solo lectura                          |
| POST   | `/movimientos/entrada`                       | Entrada, compra, devolución, inventario inicial o ajuste positivo  |
| POST   | `/movimientos/salida`                        | Salida manual o ajuste negativo                                    |

El cliente envía repuesto, motivo, cantidad, observaciones/referencia y clave de idempotencia. No puede enviar stock anterior/posterior, costo total, usuario ni fecha. No existen rutas de edición o eliminación de movimientos.

## Roles

| Operación                                           | Administrador | Recepcionista | Mecánico |
| --------------------------------------------------- | ------------- | ------------- | -------- |
| Consultar productos, estado, alertas y precio venta | Sí            | Sí (activos)  | No       |
| Consultar costos y valoración total                 | Sí            | No            | No       |
| Configurar stock mínimo                             | Sí            | No            | No       |
| Registrar movimientos manuales                      | Sí            | No            | No       |
| Consultar historial operativo y Kardex              | Sí            | Sí (activos)  | No       |
| Consultar costos históricos                         | Sí            | No            | No       |
| Exportar reportes y verificar integridad            | Sí            | No            | No       |
| Crear/editar/desactivar repuestos y ver sus costos  | Sí            | No            | No       |

Los roles se verifican en Express en cada solicitud. Los mecánicos no tienen cuentas ni acceso al panel.

## Esquema y migración

El commit 35 añade `MovimientoInventario`, enums controlados, relaciones restrictivas con repuesto y `StaffProfile`, relación opcional de corrección, índices históricos, restricción única de idempotencia e índice parcial que permite un único inventario inicial por producto. La migración `20261127100000_movimientos_inventario` habilita RLS y revoca privilegios a `anon` y `authenticated`.

Las migraciones anteriores añaden las relaciones entre movimientos y órdenes, operaciones idempotentes y devoluciones. El commit 39 no crea tabla Kardex ni modifica datos; prepara dos índices para historial reciente y lectura cronológica por producto en `20261205200000_kardex_movimientos_idx`. No ejecuté migraciones contra Supabase/producción durante este avance. Antes de desplegar el backend, revisa el SQL y aplica la migración en el entorno elegido con `npm --prefix backend run db:migrate:deploy`; no ejecutes `migrate reset`.

## Pruebas PostgreSQL de inventario (commit 40)

La prueba `backend/src/modules/inventario/inventario.postgres.integration.test.ts` cubre el flujo de entrada, orden, consumo, devolución, cálculo de total, historial, Kardex, XLSX y rechazo de cambios a órdenes cerradas. También ejecuta confirmaciones y devoluciones concurrentes, verifica que el stock no quede negativo, que una clave repetida no consuma dos veces y que una transacción fallida revierta stock y movimiento. Una prueba adicional compite la finalización de una orden con la confirmación del repuesto.

Estas pruebas requieren PostgreSQL real y aislado. GitHub Actions levanta PostgreSQL 16 efímero, aplica exclusivamente ahí las migraciones versionadas y activa la suite mediante `RUN_INVENTORY_PG_TESTS=1`. No apuntes `INVENTORY_TEST_DATABASE_URL` ni `DATABASE_URL` de pruebas a Railway/Supabase de producción. Para correrla localmente, crea una base desechable, genera Prisma, aplica migraciones con `db:migrate:deploy`, y ejecuta:

```powershell
$env:INVENTORY_TEST_DATABASE_URL = 'postgresql://usuario:clave@localhost:5432/claros_auto_test?schema=public'
$env:RUN_INVENTORY_PG_TESTS = '1'
npm --prefix backend run db:generate
npm --prefix backend run db:migrate:deploy
npm test -- backend/src/modules/inventario/inventario.postgres.integration.test.ts
```

La suite limpia las filas que crea al finalizar cada escenario. La base debe ser exclusiva de pruebas, puesto que las migraciones del esquema se aplican al inicio.

La configuración actual no incluye Playwright ni un proveedor de cobertura de Vitest. Los reportes y limitaciones de verificación están en [pruebas-inventario.md](pruebas-inventario.md); el manual de operación está en [manual-inventario.md](manual-inventario.md).

## Pruebas

Desde la raíz del proyecto:

```powershell
npm test -- backend/src/modules/inventario frontend/src/pages/InventoryMovementsPage.test.tsx
npm test -- backend/src/modules/inventario/inventario.kardex.api.test.ts backend/src/modules/inventario/xlsx.test.ts
npm test -- backend/src/modules/inventario/existencias.test.ts frontend/src/pages/InventoryPage.test.tsx frontend/src/pages/InventoryPartsPage.test.tsx
npm run lint
npm --prefix backend run db:validate
npm run build
```

Las pruebas automatizadas no escriben en Supabase. Para verificar persistencia y concurrencia se necesita una base de pruebas aislada; no se debe apuntar una prueba destructiva a la base real del taller.
