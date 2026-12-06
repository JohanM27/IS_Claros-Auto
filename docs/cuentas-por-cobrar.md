# Cuentas por cobrar

## Arquitectura y saldos

La cartera se deriva de ventas `CONFIRMADA` y pagos inmutables ya registrados. No hay una tabla paralela de deudas ni se crean saldos a partir de borradores o ventas anuladas. El servidor suma las líneas `Pago` con `Decimal`, resta el total vendido y excluye del listado pendiente los saldos en cero. Los saldos actuales no se filtran por fecha; el filtro de período afecta exclusivamente a los cobros recibidos.

La condición comercial se almacena en `Venta.condicionPago`: todas las filas existentes pasan a `CONTADO` por valor predeterminado. Autorizar crédito requiere cliente y administrador; establece vencimiento, fecha, plazo y responsable. Las autorizaciones y cambios de vencimiento se registran en `VentaCreditoAudit` con motivo, valores anterior/nuevo, usuario y hora. Vencimientos y estado de pago se mantienen separados.

La clasificación de vencimientos se calcula a la fecha de Tegucigalpa: sin vencimiento, al día, vence hoy, por vencer (siete días por defecto; configurable con `RECEIVABLE_DUE_SOON_DAYS`) o vencida. Antigüedad usa solo el saldo restante y mantiene por separado saldos sin vencimiento y no vencidos; los rangos vencidos son 1–30, 31–60, 61–90 y más de 90 días.

## Integraciones y permisos

La cartera usa `Venta`, `Pago`, `OperacionCobro`, `Customer` y perfiles de empleado. Cada pago desde cartera abre el flujo de cobro existente; no redistribuye pagos entre ventas ni afecta inventario. El estado de cuenta del cliente muestra ventas confirmadas históricas, totales, saldos y operaciones de abono agrupadas por cobro.

Administrador puede consultar indicadores globales, alertas, historial, autorizar créditos y cambiar vencimientos. Recepción puede consultar ventas/cartera autorizadas para su usuario, ver el estado del cliente y registrar abonos, pero no obtiene el resumen global ni puede autorizar o cambiar crédito. Mecánicos no acceden. Todos los controles se validan en Express.

## Rutas

- `GET /api/cuentas-por-cobrar`: búsqueda por cliente/venta, condición, vencimiento, ordenamiento y paginación.
- `GET /api/cuentas-por-cobrar/resumen`: indicadores globales para administración; filtros de cobros por hoy, 7/30 días, mes actual o intervalo personalizado.
- `GET /api/cuentas-por-cobrar/antiguedad`: montos y cantidades por rango.
- `GET /api/cuentas-por-cobrar/alertas`: próximos vencimientos, vence hoy, vencidas y ventas sin cliente.
- `GET /api/cuentas-por-cobrar/clientes/:clienteId`: historial comercial y abonos agrupados.
- `POST /api/cuentas-por-cobrar/ventas/:ventaId/autorizar-credito`: autorización administrativa con fecha y motivo.
- `PATCH /api/cuentas-por-cobrar/ventas/:ventaId/vencimiento`: modificación administrativa auditada.

## Interfaz y pruebas

La pantalla `/admin/ventas/cuentas-por-cobrar` incluye filtros, ordenamiento, paginación, alertas internas, indicadores, antigüedad y accesos al estado de cuenta/registro de abono. La vista de cliente presenta ventas pendientes, totales históricos y abonos. El panel administrativo muestra hasta seis alertas recientes.

La migración aditiva `20261211100000_cuentas_por_cobrar` agrega condición de crédito, fechas y auditoría; no se ha aplicado a producción. Las pruebas unitarias verifican clasificación y vencimientos; las pruebas PostgreSQL de integración cubren autorización, auditoría, saldo, abonos y reportes sobre la base aislada de CI.

No se incluyen intereses, recargos, condonaciones, cobros automáticos, comunicaciones externas ni conciliación bancaria.
