CREATE TYPE "EstadoInventarioOrdenRepuesto" AS ENUM (
  'PENDIENTE',
  'DESCONTADO',
  'DEVUELTO_PARCIALMENTE',
  'DEVUELTO',
  'RETIRADO'
);

CREATE TYPE "TipoOperacionInventarioOrden" AS ENUM ('CONFIRMAR', 'DEVOLVER');

ALTER TABLE "MovimientoInventario" DROP CONSTRAINT "MovimientoInventario_motivo_tipo_check";
ALTER TYPE "MotivoMovimientoInventario" ADD VALUE 'CONSUMO_ORDEN_TRABAJO';
ALTER TYPE "MotivoMovimientoInventario" ADD VALUE 'DEVOLUCION_ORDEN_TRABAJO';

ALTER TABLE "OrdenTrabajoRepuesto"
  ADD COLUMN "estadoInventario" "EstadoInventarioOrdenRepuesto" NOT NULL DEFAULT 'PENDIENTE';

DROP INDEX "OrdenTrabajoRepuesto_unico_activo_idx";
CREATE UNIQUE INDEX "OrdenTrabajoRepuesto_unico_pendiente_idx"
  ON "OrdenTrabajoRepuesto"("ordenTrabajoId", "repuestoId")
  WHERE "activo" AND "estadoInventario" = 'PENDIENTE';

CREATE TABLE "OperacionInventarioOrden" (
  "id" UUID NOT NULL,
  "ordenTrabajoId" UUID NOT NULL,
  "usuarioId" UUID NOT NULL,
  "tipo" "TipoOperacionInventarioOrden" NOT NULL,
  "idempotencyKey" UUID NOT NULL,
  "requestHash" CHAR(64) NOT NULL,
  "fechaCreacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OperacionInventarioOrden_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OperacionInventarioOrden_hash_check" CHECK ("requestHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "OperacionInventarioOrden_ordenTrabajoId_fkey"
    FOREIGN KEY ("ordenTrabajoId") REFERENCES "WorkOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "OperacionInventarioOrden_usuarioId_fkey"
    FOREIGN KEY ("usuarioId") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "OperacionInventarioOrden_idempotencyKey_key"
  ON "OperacionInventarioOrden"("idempotencyKey");
CREATE INDEX "OperacionInventarioOrden_orden_fecha_idx"
  ON "OperacionInventarioOrden"("ordenTrabajoId", "fechaCreacion");
CREATE INDEX "OperacionInventarioOrden_usuario_fecha_idx"
  ON "OperacionInventarioOrden"("usuarioId", "fechaCreacion");

ALTER TABLE "MovimientoInventario"
  ADD COLUMN "repuestoOrdenId" UUID,
  ADD COLUMN "operacionId" UUID;

ALTER TABLE "MovimientoInventario"
  ADD CONSTRAINT "MovimientoInventario_repuestoOrdenId_fkey"
    FOREIGN KEY ("repuestoOrdenId") REFERENCES "OrdenTrabajoRepuesto"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "MovimientoInventario_operacionId_fkey"
    FOREIGN KEY ("operacionId") REFERENCES "OperacionInventarioOrden"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "MovimientoInventario_orden_context_check" CHECK (
    (("motivo"::text IN ('CONSUMO_ORDEN_TRABAJO', 'DEVOLUCION_ORDEN_TRABAJO'))
      AND "repuestoOrdenId" IS NOT NULL AND "operacionId" IS NOT NULL)
    OR ("motivo"::text NOT IN ('CONSUMO_ORDEN_TRABAJO', 'DEVOLUCION_ORDEN_TRABAJO')
      AND "repuestoOrdenId" IS NULL AND "operacionId" IS NULL)
  ),
  ADD CONSTRAINT "MovimientoInventario_motivo_tipo_check" CHECK (
    ("motivo"::text IN ('INVENTARIO_INICIAL', 'COMPRA', 'DEVOLUCION_CLIENTE', 'AJUSTE_POSITIVO') AND "tipoMovimiento" = 'ENTRADA')
    OR ("motivo"::text IN ('PRODUCTO_DANADO', 'PERDIDA', 'DEVOLUCION_COMPRA', 'AJUSTE_NEGATIVO') AND "tipoMovimiento" = 'SALIDA')
    OR ("motivo"::text = 'OTRO')
    OR ("motivo"::text = 'CONSUMO_ORDEN_TRABAJO' AND "tipoMovimiento" = 'SALIDA')
    OR ("motivo"::text = 'DEVOLUCION_ORDEN_TRABAJO' AND "tipoMovimiento" = 'ENTRADA')
  );

CREATE INDEX "MovimientoInventario_repuestoOrden_fecha_idx"
  ON "MovimientoInventario"("repuestoOrdenId", "fechaCreacion");
CREATE INDEX "MovimientoInventario_operacion_idx"
  ON "MovimientoInventario"("operacionId");

ALTER TABLE "OperacionInventarioOrden" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "OperacionInventarioOrden" FROM anon, authenticated;
