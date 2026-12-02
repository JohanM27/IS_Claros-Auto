CREATE TYPE "TipoMovimientoInventario" AS ENUM ('ENTRADA', 'SALIDA');

CREATE TYPE "MotivoMovimientoInventario" AS ENUM (
  'INVENTARIO_INICIAL',
  'COMPRA',
  'DEVOLUCION_CLIENTE',
  'AJUSTE_POSITIVO',
  'PRODUCTO_DANADO',
  'PERDIDA',
  'DEVOLUCION_COMPRA',
  'AJUSTE_NEGATIVO',
  'OTRO'
);

CREATE TABLE "MovimientoInventario" (
  "id" UUID NOT NULL,
  "repuestoId" UUID NOT NULL,
  "tipoMovimiento" "TipoMovimientoInventario" NOT NULL,
  "motivo" "MotivoMovimientoInventario" NOT NULL,
  "cantidad" DECIMAL(12,3) NOT NULL,
  "stockAnterior" DECIMAL(12,3) NOT NULL,
  "stockPosterior" DECIMAL(12,3) NOT NULL,
  "costoUnitario" DECIMAL(12,2),
  "costoTotal" DECIMAL(14,2),
  "costoEstimado" BOOLEAN NOT NULL DEFAULT false,
  "referencia" VARCHAR(120),
  "observaciones" VARCHAR(1000),
  "usuarioId" UUID NOT NULL,
  "movimientoOrigenId" UUID,
  "claveIdempotencia" UUID NOT NULL,
  "huellaSolicitud" CHAR(64) NOT NULL,
  "fechaCreacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MovimientoInventario_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MovimientoInventario_cantidad_check" CHECK ("cantidad" > 0),
  CONSTRAINT "MovimientoInventario_stockAnterior_check" CHECK ("stockAnterior" >= 0),
  CONSTRAINT "MovimientoInventario_stockPosterior_check" CHECK ("stockPosterior" >= 0),
  CONSTRAINT "MovimientoInventario_costos_check" CHECK (
    ("costoUnitario" IS NULL AND "costoTotal" IS NULL)
    OR (
      "costoUnitario" IS NOT NULL AND "costoTotal" IS NOT NULL
      AND "costoUnitario" >= 0 AND "costoTotal" >= 0
    )
  ),
  CONSTRAINT "MovimientoInventario_motivo_tipo_check" CHECK (
    ("motivo" IN ('INVENTARIO_INICIAL', 'COMPRA', 'DEVOLUCION_CLIENTE', 'AJUSTE_POSITIVO') AND "tipoMovimiento" = 'ENTRADA')
    OR ("motivo" IN ('PRODUCTO_DANADO', 'PERDIDA', 'DEVOLUCION_COMPRA', 'AJUSTE_NEGATIVO') AND "tipoMovimiento" = 'SALIDA')
    OR "motivo" = 'OTRO'
  ),
  CONSTRAINT "MovimientoInventario_costoEstimado_check" CHECK (
    NOT "costoEstimado" OR ("tipoMovimiento" = 'SALIDA' AND "costoUnitario" IS NOT NULL AND "costoTotal" IS NOT NULL)
  ),
  CONSTRAINT "MovimientoInventario_cantidad_stock_check" CHECK (
    ("tipoMovimiento" = 'ENTRADA' AND "stockPosterior" = "stockAnterior" + "cantidad")
    OR ("tipoMovimiento" = 'SALIDA' AND "stockPosterior" = "stockAnterior" - "cantidad")
  ),
  CONSTRAINT "MovimientoInventario_huella_check" CHECK ("huellaSolicitud" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "MovimientoInventario_origen_no_self_check" CHECK (
    "movimientoOrigenId" IS NULL OR "movimientoOrigenId" <> "id"
  ),
  CONSTRAINT "MovimientoInventario_repuestoId_fkey"
    FOREIGN KEY ("repuestoId") REFERENCES "Repuesto"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MovimientoInventario_usuarioId_fkey"
    FOREIGN KEY ("usuarioId") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MovimientoInventario_movimientoOrigenId_fkey"
    FOREIGN KEY ("movimientoOrigenId") REFERENCES "MovimientoInventario"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "MovimientoInventario_claveIdempotencia_key"
  ON "MovimientoInventario"("claveIdempotencia");
CREATE UNIQUE INDEX "MovimientoInventario_repuesto_inventario_inicial_key"
  ON "MovimientoInventario"("repuestoId") WHERE "motivo" = 'INVENTARIO_INICIAL';
CREATE INDEX "MovimientoInventario_repuestoId_fechaCreacion_idx"
  ON "MovimientoInventario"("repuestoId", "fechaCreacion" DESC);
CREATE INDEX "MovimientoInventario_tipoMovimiento_fechaCreacion_idx"
  ON "MovimientoInventario"("tipoMovimiento", "fechaCreacion" DESC);
CREATE INDEX "MovimientoInventario_motivo_fechaCreacion_idx"
  ON "MovimientoInventario"("motivo", "fechaCreacion" DESC);
CREATE INDEX "MovimientoInventario_usuarioId_fechaCreacion_idx"
  ON "MovimientoInventario"("usuarioId", "fechaCreacion" DESC);

ALTER TABLE "MovimientoInventario" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "MovimientoInventario" FROM anon, authenticated;
