ALTER TYPE "MotivoMovimientoInventario" ADD VALUE IF NOT EXISTS 'VENTA_DIRECTA';

ALTER TABLE "MovimientoInventario"
  DROP CONSTRAINT "MovimientoInventario_motivo_tipo_check";

ALTER TABLE "Venta"
  ADD COLUMN "claveIdempotenciaCreacion" UUID,
  ADD COLUMN "huellaSolicitudCreacion" CHAR(64),
  ADD COLUMN "claveIdempotenciaConfirmacion" UUID,
  ADD COLUMN "huellaSolicitudConfirmacion" CHAR(64),
  ADD CONSTRAINT "Venta_idempotencia_creacion_check"
    CHECK (("claveIdempotenciaCreacion" IS NULL) = ("huellaSolicitudCreacion" IS NULL)),
  ADD CONSTRAINT "Venta_idempotencia_confirmacion_check"
    CHECK (("claveIdempotenciaConfirmacion" IS NULL) = ("huellaSolicitudConfirmacion" IS NULL));

CREATE UNIQUE INDEX "Venta_claveIdempotenciaCreacion_key"
  ON "Venta"("claveIdempotenciaCreacion");
CREATE UNIQUE INDEX "Venta_claveIdempotenciaConfirmacion_key"
  ON "Venta"("claveIdempotenciaConfirmacion");

ALTER TABLE "MovimientoInventario"
  ADD COLUMN "ventaId" UUID,
  ADD COLUMN "detalleVentaId" UUID;

ALTER TABLE "MovimientoInventario"
  ADD CONSTRAINT "MovimientoInventario_ventaId_fkey"
    FOREIGN KEY ("ventaId") REFERENCES "Venta"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "MovimientoInventario_detalleVentaId_fkey"
    FOREIGN KEY ("detalleVentaId") REFERENCES "DetalleVenta"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "MovimientoInventario_venta_detalle_check"
    CHECK (("ventaId" IS NULL) = ("detalleVentaId" IS NULL)),
  ADD CONSTRAINT "MovimientoInventario_venta_directa_check"
    CHECK ("motivo" <> 'VENTA_DIRECTA' OR ("tipoMovimiento" = 'SALIDA' AND "ventaId" IS NOT NULL));

CREATE UNIQUE INDEX "MovimientoInventario_detalleVentaId_key"
  ON "MovimientoInventario"("detalleVentaId");
CREATE INDEX "MovimientoInventario_ventaId_fechaCreacion_idx"
  ON "MovimientoInventario"("ventaId", "fechaCreacion" DESC);

ALTER TABLE "MovimientoInventario"
  ADD CONSTRAINT "MovimientoInventario_motivo_tipo_check" CHECK (
    ("motivo"::text IN ('INVENTARIO_INICIAL', 'COMPRA', 'DEVOLUCION_CLIENTE', 'AJUSTE_POSITIVO') AND "tipoMovimiento" = 'ENTRADA')
    OR ("motivo"::text IN ('PRODUCTO_DANADO', 'PERDIDA', 'DEVOLUCION_COMPRA', 'AJUSTE_NEGATIVO') AND "tipoMovimiento" = 'SALIDA')
    OR ("motivo"::text = 'OTRO')
    OR ("motivo"::text = 'CONSUMO_ORDEN_TRABAJO' AND "tipoMovimiento" = 'SALIDA')
    OR ("motivo"::text = 'DEVOLUCION_ORDEN_TRABAJO' AND "tipoMovimiento" = 'ENTRADA')
    OR ("motivo"::text = 'VENTA_DIRECTA' AND "tipoMovimiento" = 'SALIDA')
  );
