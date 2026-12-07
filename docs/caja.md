# Caja y control financiero

## Arquitectura

El módulo guarda el efectivo físico en `Caja`, `SesionCaja`, `MovimientoCaja`, `ConteoEfectivo` y `ArqueoCaja`. Se mantiene una caja principal y las relaciones financieras son históricas y restrictivas. Los importes se almacenan con `Decimal` en HNL.

```mermaid
erDiagram
  Caja ||--o{ SesionCaja : contiene
  StaffProfile ||--o{ SesionCaja : abre
  SesionCaja ||--o{ MovimientoCaja : registra
  SesionCaja ||--o{ ConteoEfectivo : cuenta
  SesionCaja ||--o{ ArqueoCaja : verifica
  Venta ||--o{ MovimientoCaja : relaciona
  OperacionCobro ||--o{ MovimientoCaja : relaciona
  Pago ||--o| MovimientoCaja : efectivo
```

## Flujos

- **Apertura:** se crea o recupera la caja principal, se serializa la apertura, se verifica que no haya una sesión abierta y se registra el fondo directo o por denominaciones. La clave de idempotencia identifica reintentos.
- **Ingresos:** solo los pagos en efectivo generan movimientos físicos. Tarjeta y transferencia quedan en pagos, pero no aumentan el efectivo.
- **Egresos:** retiros, depósitos bancarios y egresos operativos simples se registran como egresos de caja. Retiros y depósitos no se clasifican como gastos del taller.
- **Arqueo:** captura un conteo de efectivo y un snapshot de movimientos; si cambió mientras se contaba, se rechaza el snapshot. El arqueo no modifica el saldo.
- **Cierre:** bloquea la sesión en transacción, valida el snapshot más reciente, guarda conteo, saldo esperado y diferencia. Una sesión cerrada queda protegida por triggers PostgreSQL contra movimientos, cambios o borrado.
- **Historial:** las consultas usan filtros y paginación del servidor. Los saldos anterior/posterior de movimientos quedan nulos cuando no pueden reconstruirse con fiabilidad.

## Cálculos y alcance financiero

`saldo esperado = fondo inicial + ingresos de caja − egresos de caja`.

`flujo neto de caja = ingresos de caja − egresos de caja`.

Ventas, cobros y dinero físico se muestran como métricas separadas. Los reportes pueden estimar margen de repuestos solo en líneas que conservan costo histórico. La ganancia neta permanece indisponible porque no existe un registro completo de gastos, salarios, impuestos y otros costos. Los reportes son internos y no certificados.

Los reportes comerciales interpretan fechas en `America/Tegucigalpa` y consultan instantes UTC. El alcance de cada indicador identifica si se refiere al período, al historial de sesiones o a la sesión activa.

## Permisos

- `ADMINISTRADOR`: apertura, egresos, autorización de diferencias, cierre, historial, exportaciones, auditoría de integridad y reportes financieros completos.
- `RECEPCIONISTA`: apertura, cobros integrados, arqueos, cierre cuadrado de la sesión propia y consulta operativa de esa sesión. No ve exportaciones completas, auditoría, responsables ni margen de repuestos.
- `MECANICO`: sin acceso administrativo al módulo de caja.

El backend valida los roles. La interfaz no es el límite de seguridad.

## Endpoints principales

Todos viven bajo `/api` y requieren token de Supabase Auth.

| Recurso | Uso |
| --- | --- |
| `GET /caja/estado`, `GET /caja/resumen` | Estado actual y resumen operativo |
| `POST /caja/apertura` | Abrir caja con fondo inicial |
| `POST /caja/egresos` | Registrar egreso autorizado |
| `GET /caja/arqueos`, `POST /caja/arqueos` | Consultar y registrar arqueos |
| `POST /caja/cierre`, `GET /caja/sesiones/:id/comprobante/pdf` | Cerrar e imprimir comprobante carta/80 mm |
| `GET /caja/sesiones`, `GET /caja/sesiones/:id` | Historial paginado y detalle |
| `GET /caja/movimientos`, `GET /caja/diferencias` | Historial paginado |
| `GET /caja/exportar` | XLSX/PDF; solo administrador, hasta 5,000 registros |
| `GET /caja/integridad` | Auditoría administrativa de solo lectura |
| `GET /reportes/caja/{resumen,flujo-efectivo,sesiones,diferencias,responsables,comparacion,exportar}` | Reportes internos y exportación autorizada |

Filtros de historial aceptan fechas con zona horaria ISO, número de sesión, responsable, estado, tipo, concepto, resultado, referencia y orden. Paginación permitida: 10, 25, 50 o 100.

## Transacciones, idempotencia y migraciones

Las aperturas, cobros en efectivo, egresos, arqueos y cierres guardan sus datos relacionados en transacciones serializables. Los reintentos utilizan claves y huellas de solicitud; reutilizar una clave con otra carga se rechaza. Restricciones de PostgreSQL respaldan la única sesión abierta y la inmutabilidad de los cierres.

Las migraciones Prisma se mantienen en `backend/prisma/migrations`. Ejecutar `npm --prefix backend run db:migrate:status` y `npm --prefix backend run db:migrate:deploy` únicamente con una URL de una base autorizada y respaldo apropiado. No usar `migrate reset` en datos compartidos. La migración de cierre todavía requiere aplicarse a la base remota para habilitar la protección a nivel de base de datos.

## Exportaciones y seguridad

El XLSX se genera con celdas de texto escapadas y los valores con prefijo de fórmula se neutralizan. El PDF se etiqueta como reporte interno. Las exportaciones financieras completas están protegidas en Express; se limitan a 5,000 registros. La auditoría de integridad no cambia datos históricos.

## Limitaciones

- El detalle de sesión incluye como máximo 100 movimientos relacionados.
- La auditoría revisa una ventana acotada y reporta el límite; no corrige inconsistencias.
- Las exportaciones de historial se limitan a 5,000 filas. Diferencias se construyen con las 1,000 sesiones y 1,000 arqueos más recientes por consulta.
- No se verificaron impresoras físicas ni existe un entorno aislado configurado para las pruebas de concurrencia contra PostgreSQL.
- Un deployment no implica que la migración de la base se haya aplicado.
