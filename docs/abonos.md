# Pagos parciales y abonos

Los pagos se siguen registrando como `OperacionCobro` y sus líneas `Pago`. Cada abono es una operación nueva, protegida por la misma transacción serializable, bloqueo de la venta e idempotencia del cobro completo. El total abonado y el saldo se derivan de los pagos; los importes usan `Decimal` en el servidor. Se admite un importe positivo no mayor al saldo vigente y los pagos combinados quedan agrupados en una sola operación.

Una operación parcial requiere una venta confirmada con cliente. Si la venta no tiene cliente, únicamente un administrador puede asociarlo antes del primer pago. La relación queda en `VentaClienteAudit` con el empleado, el motivo y la hora. Las ventas con saldo cero se reportan como `PAGADO`, incluidas las ventas con total cero, sin crear cobros ficticios.

El historial deriva los saldos anterior y posterior en orden de fecha e identificador; se presenta más reciente primero. El cambio se calcula solo respecto a la línea de efectivo. La migración `20261210100000_pagos_parciales_abonos` crea únicamente la auditoría de asociación y no se ha aplicado a producción.

## Rutas

- `GET /api/ventas/:ventaId/resumen-pago`: saldo, total abonado y porcentaje pagado.
- `POST /api/ventas/:ventaId/pagos`: registrar pago total o parcial con clave de idempotencia.
- `GET /api/ventas/:ventaId/pagos`: operaciones y saldos históricos derivados.
- `PATCH /api/ventas/:ventaId/cliente`: asociación auditada, solo administrador.

Administrador y recepcionista pueden registrar pagos en ventas autorizadas; solo el administrador asocia clientes a ventas confirmadas sin pagos. Los pagos confirmados siguen siendo inmutables. No se toca inventario al registrar abonos.
