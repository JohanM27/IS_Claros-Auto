ALTER TYPE "WorkOrderRecordType" ADD VALUE IF NOT EXISTS 'REPUESTO';

CREATE TABLE "OrdenTrabajoRepuesto" (
  "id" UUID NOT NULL,
  "ordenTrabajoId" UUID NOT NULL,
  "repuestoId" UUID NOT NULL,
  "skuHistorico" VARCHAR(20) NOT NULL,
  "nombreHistorico" VARCHAR(180) NOT NULL,
  "numeroParteHistorico" VARCHAR(100),
  "unidadMedidaHistorica" "UnidadMedidaRepuesto" NOT NULL,
  "cantidad" DECIMAL(12,3) NOT NULL,
  "precioUnitario" DECIMAL(12,2) NOT NULL,
  "costoUnitarioReferencia" DECIMAL(12,2),
  "observaciones" VARCHAR(1000),
  "usuarioRegistroId" UUID NOT NULL,
  "usuarioActualizacionId" UUID NOT NULL,
  "activo" BOOLEAN NOT NULL DEFAULT true,
  "fechaRetiro" TIMESTAMPTZ(3),
  "fechaCreacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "fechaActualizacion" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "OrdenTrabajoRepuesto_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OrdenTrabajoRepuesto_cantidad_check" CHECK ("cantidad" > 0),
  CONSTRAINT "OrdenTrabajoRepuesto_precio_check" CHECK ("precioUnitario" >= 0),
  CONSTRAINT "OrdenTrabajoRepuesto_costo_check" CHECK ("costoUnitarioReferencia" IS NULL OR "costoUnitarioReferencia" >= 0),
  CONSTRAINT "OrdenTrabajoRepuesto_retirado_check" CHECK (("activo" AND "fechaRetiro" IS NULL) OR (NOT "activo" AND "fechaRetiro" IS NOT NULL)),
  CONSTRAINT "OrdenTrabajoRepuesto_ordenTrabajoId_fkey" FOREIGN KEY ("ordenTrabajoId") REFERENCES "WorkOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "OrdenTrabajoRepuesto_repuestoId_fkey" FOREIGN KEY ("repuestoId") REFERENCES "Repuesto"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "OrdenTrabajoRepuesto_usuarioRegistroId_fkey" FOREIGN KEY ("usuarioRegistroId") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "OrdenTrabajoRepuesto_usuarioActualizacionId_fkey" FOREIGN KEY ("usuarioActualizacionId") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "OrdenTrabajoRepuesto_unico_activo_idx" ON "OrdenTrabajoRepuesto"("ordenTrabajoId", "repuestoId") WHERE "activo";
CREATE INDEX "OrdenTrabajoRepuesto_orden_activo_fecha_idx" ON "OrdenTrabajoRepuesto"("ordenTrabajoId", "activo", "fechaCreacion");
CREATE INDEX "OrdenTrabajoRepuesto_repuesto_activo_idx" ON "OrdenTrabajoRepuesto"("repuestoId", "activo");
CREATE INDEX "OrdenTrabajoRepuesto_usuarioRegistro_fecha_idx" ON "OrdenTrabajoRepuesto"("usuarioRegistroId", "fechaCreacion");
CREATE INDEX "OrdenTrabajoRepuesto_usuarioActualizacion_idx" ON "OrdenTrabajoRepuesto"("usuarioActualizacionId");

CREATE TABLE "OrdenTrabajoRepuestoSolicitud" (
  "id" UUID NOT NULL,
  "repuestoOrdenId" UUID NOT NULL,
  "idempotencyKey" UUID NOT NULL,
  "requestHash" CHAR(64) NOT NULL,
  "fechaCreacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrdenTrabajoRepuestoSolicitud_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OrdenTrabajoRepuestoSolicitud_huella_check" CHECK ("requestHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "OrdenTrabajoRepuestoSolicitud_repuestoOrdenId_fkey" FOREIGN KEY ("repuestoOrdenId") REFERENCES "OrdenTrabajoRepuesto"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OrdenTrabajoRepuestoSolicitud_idempotencyKey_key" ON "OrdenTrabajoRepuestoSolicitud"("idempotencyKey");
CREATE INDEX "OrdenTrabajoRepuestoSolicitud_repuestoOrden_fecha_idx" ON "OrdenTrabajoRepuestoSolicitud"("repuestoOrdenId", "fechaCreacion");

CREATE OR REPLACE FUNCTION "actualizarFechaOrdenTrabajoRepuesto"() RETURNS TRIGGER AS $$
BEGIN
  NEW."fechaActualizacion" = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "OrdenTrabajoRepuesto_actualizarFecha" BEFORE UPDATE ON "OrdenTrabajoRepuesto"
FOR EACH ROW EXECUTE FUNCTION "actualizarFechaOrdenTrabajoRepuesto"();

ALTER TABLE "OrdenTrabajoRepuesto" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "OrdenTrabajoRepuesto" FROM anon, authenticated;
ALTER TABLE "OrdenTrabajoRepuestoSolicitud" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "OrdenTrabajoRepuestoSolicitud" FROM anon, authenticated;
