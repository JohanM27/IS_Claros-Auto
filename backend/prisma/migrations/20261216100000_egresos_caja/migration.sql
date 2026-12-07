ALTER TABLE "MovimientoCaja"
  ADD CONSTRAINT "MovimientoCaja_tipo_concepto_check" CHECK (
    ("tipoMovimiento" = 'INGRESO' AND "concepto" IN ('COBRO_VENTA', 'COBRO_ABONO', 'INGRESO_EXTRAORDINARIO', 'AJUSTE_POSITIVO'))
    OR
    ("tipoMovimiento" = 'EGRESO' AND "concepto" IN ('RETIRO_EFECTIVO', 'DEPOSITO_BANCARIO', 'EGRESO_OPERATIVO', 'AJUSTE_NEGATIVO'))
  );
