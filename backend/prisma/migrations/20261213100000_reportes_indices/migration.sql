-- Índices para agrupar ventas confirmadas y pagos por sus fechas comerciales.
CREATE INDEX "Venta_estado_fechaConfirmacion_idx"
  ON "Venta" ("estado", "fechaConfirmacion");

CREATE INDEX "Pago_fechaRegistro_idx"
  ON "Pago" ("fechaRegistro");
