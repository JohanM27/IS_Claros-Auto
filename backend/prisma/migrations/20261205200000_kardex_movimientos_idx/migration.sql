-- Acelera el listado global reciente y el recorrido cronológico por producto.
-- Los identificadores completan el orden cuando varios movimientos comparten fecha.
CREATE INDEX IF NOT EXISTS "MovimientoInventario_historial_fecha_id_idx"
  ON "MovimientoInventario" ("fechaCreacion" DESC, "id" DESC);

CREATE INDEX IF NOT EXISTS "MovimientoInventario_kardex_producto_fecha_id_idx"
  ON "MovimientoInventario" ("repuestoId", "fechaCreacion" ASC, "id" ASC);
