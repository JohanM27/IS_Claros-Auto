-- Estructura inicial del módulo comercial. No crea ventas ni modifica existencias.
CREATE TYPE "TipoVenta" AS ENUM ('VENTA_DIRECTA', 'ORDEN_TRABAJO');
CREATE TYPE "EstadoVenta" AS ENUM ('BORRADOR', 'CONFIRMADA', 'ANULADA');
CREATE TYPE "TipoDetalleVenta" AS ENUM ('REPUESTO', 'SERVICIO', 'MANO_OBRA');

-- nextval es atómico en PostgreSQL y no recicla números aunque una transacción falle.
CREATE SEQUENCE "Venta_numeroVenta_seq" AS BIGINT START WITH 1 INCREMENT BY 1 NO CYCLE;

CREATE TABLE "Venta" (
  "id" UUID NOT NULL,
  "numeroVenta" VARCHAR(20) NOT NULL,
  "tipoVenta" "TipoVenta" NOT NULL,
  "clienteId" UUID,
  "ordenTrabajoId" UUID,
  "usuarioRegistroId" UUID NOT NULL,
  "estado" "EstadoVenta" NOT NULL DEFAULT 'BORRADOR',
  "moneda" CHAR(3) NOT NULL DEFAULT 'HNL',
  "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "descuentoTotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "impuestoTotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "observaciones" VARCHAR(2000),
  "fechaCreacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "fechaActualizacion" TIMESTAMPTZ(3) NOT NULL,
  "fechaConfirmacion" TIMESTAMPTZ(3),
  "fechaAnulacion" TIMESTAMPTZ(3),
  "motivoAnulacion" VARCHAR(1000),
  CONSTRAINT "Venta_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Venta_numeroVenta_check" CHECK ("numeroVenta" ~ '^VEN-[0-9]{6,}$'),
  CONSTRAINT "Venta_moneda_check" CHECK ("moneda" = 'HNL'),
  CONSTRAINT "Venta_origen_check" CHECK (
    ("tipoVenta" = 'VENTA_DIRECTA' AND "ordenTrabajoId" IS NULL)
    OR ("tipoVenta" = 'ORDEN_TRABAJO' AND "ordenTrabajoId" IS NOT NULL)
  ),
  CONSTRAINT "Venta_importes_check" CHECK (
    "subtotal" >= 0 AND "descuentoTotal" >= 0 AND "impuestoTotal" >= 0 AND "total" >= 0
  ),
  CONSTRAINT "Venta_anulacion_motivo_check" CHECK (
    "motivoAnulacion" IS NULL OR length(btrim("motivoAnulacion")) > 0
  ),
  CONSTRAINT "Venta_clienteId_fkey" FOREIGN KEY ("clienteId")
    REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Venta_ordenTrabajoId_fkey" FOREIGN KEY ("ordenTrabajoId")
    REFERENCES "WorkOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Venta_usuarioRegistroId_fkey" FOREIGN KEY ("usuarioRegistroId")
    REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Venta_numeroVenta_key" ON "Venta"("numeroVenta");
CREATE UNIQUE INDEX "Venta_ordenTrabajoId_key" ON "Venta"("ordenTrabajoId");
CREATE INDEX "Venta_estado_fechaCreacion_idx" ON "Venta"("estado", "fechaCreacion" DESC);
CREATE INDEX "Venta_tipoVenta_fechaCreacion_idx" ON "Venta"("tipoVenta", "fechaCreacion" DESC);
CREATE INDEX "Venta_clienteId_fechaCreacion_idx" ON "Venta"("clienteId", "fechaCreacion" DESC);
CREATE INDEX "Venta_usuarioRegistroId_fechaCreacion_idx" ON "Venta"("usuarioRegistroId", "fechaCreacion" DESC);

CREATE TABLE "DetalleVenta" (
  "id" UUID NOT NULL,
  "ventaId" UUID NOT NULL,
  "tipoDetalle" "TipoDetalleVenta" NOT NULL,
  "repuestoId" UUID,
  "ordenTrabajoRepuestoId" UUID,
  "trabajoRealizadoId" UUID,
  "skuHistorico" VARCHAR(20),
  "descripcionHistorica" VARCHAR(300) NOT NULL,
  "unidadMedidaHistorica" VARCHAR(30),
  "cantidad" DECIMAL(12,3) NOT NULL,
  "precioUnitario" DECIMAL(12,2) NOT NULL,
  "costoUnitarioReferencia" DECIMAL(12,2),
  "descuento" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "impuesto" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "subtotal" DECIMAL(14,2) NOT NULL,
  "fechaCreacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DetalleVenta_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DetalleVenta_cantidad_check" CHECK ("cantidad" > 0),
  CONSTRAINT "DetalleVenta_importes_check" CHECK (
    "precioUnitario" >= 0 AND "descuento" >= 0 AND "impuesto" >= 0 AND "subtotal" >= 0
  ),
  CONSTRAINT "DetalleVenta_costo_check" CHECK (
    "costoUnitarioReferencia" IS NULL OR "costoUnitarioReferencia" >= 0
  ),
  CONSTRAINT "DetalleVenta_descripcion_check" CHECK (length(btrim("descripcionHistorica")) > 0),
  CONSTRAINT "DetalleVenta_tipo_referencia_check" CHECK (
    ("tipoDetalle" = 'REPUESTO' AND "repuestoId" IS NOT NULL AND "trabajoRealizadoId" IS NULL)
    OR ("tipoDetalle" IN ('SERVICIO', 'MANO_OBRA') AND "repuestoId" IS NULL AND "ordenTrabajoRepuestoId" IS NULL)
  ),
  CONSTRAINT "DetalleVenta_ventaId_fkey" FOREIGN KEY ("ventaId")
    REFERENCES "Venta"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DetalleVenta_repuestoId_fkey" FOREIGN KEY ("repuestoId")
    REFERENCES "Repuesto"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DetalleVenta_ordenTrabajoRepuestoId_fkey" FOREIGN KEY ("ordenTrabajoRepuestoId")
    REFERENCES "OrdenTrabajoRepuesto"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DetalleVenta_trabajoRealizadoId_fkey" FOREIGN KEY ("trabajoRealizadoId")
    REFERENCES "TrabajoRealizado"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "DetalleVenta_ventaId_fechaCreacion_id_idx" ON "DetalleVenta"("ventaId", "fechaCreacion", "id");
CREATE INDEX "DetalleVenta_repuestoId_idx" ON "DetalleVenta"("repuestoId");
CREATE INDEX "DetalleVenta_ordenTrabajoRepuestoId_idx" ON "DetalleVenta"("ordenTrabajoRepuestoId");
CREATE INDEX "DetalleVenta_trabajoRealizadoId_idx" ON "DetalleVenta"("trabajoRealizadoId");

ALTER TABLE "Venta" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DetalleVenta" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "Venta", "DetalleVenta" FROM anon, authenticated;
