CREATE TYPE "TipoDocumentoComercial" AS ENUM ('COMPROBANTE_VENTA', 'COMPROBANTE_COBRO', 'ESTADO_CUENTA');

CREATE TABLE "ConfiguracionComercial" (
  "id" VARCHAR(20) NOT NULL,
  "nombre" VARCHAR(150) NOT NULL,
  "rtn" VARCHAR(30),
  "direccion" VARCHAR(500),
  "telefono" VARCHAR(50),
  "correo" VARCHAR(254),
  "mensajePie" VARCHAR(500),
  "actualizadoPor" UUID NOT NULL,
  "actualizadoEn" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "ConfiguracionComercial_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConfiguracionComercial_actualizadoPor_fkey" FOREIGN KEY ("actualizadoPor") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "DocumentoComercial" (
  "id" UUID NOT NULL,
  "tipo" "TipoDocumentoComercial" NOT NULL,
  "ventaId" UUID,
  "operacionCobroId" UUID,
  "creadoPor" UUID NOT NULL,
  "contenido" JSONB NOT NULL,
  "fechaCreacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocumentoComercial_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DocumentoComercial_ventaId_fkey" FOREIGN KEY ("ventaId") REFERENCES "Venta"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentoComercial_operacionCobroId_fkey" FOREIGN KEY ("operacionCobroId") REFERENCES "OperacionCobro"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentoComercial_creadoPor_fkey" FOREIGN KEY ("creadoPor") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DocumentoComercial_target_check" CHECK (
    ("tipo" = 'COMPROBANTE_VENTA' AND "ventaId" IS NOT NULL AND "operacionCobroId" IS NULL) OR
    ("tipo" = 'COMPROBANTE_COBRO' AND "ventaId" IS NULL AND "operacionCobroId" IS NOT NULL) OR
    ("tipo" = 'ESTADO_CUENTA' AND "ventaId" IS NULL AND "operacionCobroId" IS NULL)
  )
);

CREATE INDEX "DocumentoComercial_ventaId_fechaCreacion_idx" ON "DocumentoComercial"("ventaId", "fechaCreacion" DESC);
CREATE INDEX "DocumentoComercial_operacionCobroId_fechaCreacion_idx" ON "DocumentoComercial"("operacionCobroId", "fechaCreacion" DESC);
CREATE INDEX "DocumentoComercial_tipo_fechaCreacion_idx" ON "DocumentoComercial"("tipo", "fechaCreacion" DESC);
CREATE UNIQUE INDEX "DocumentoComercial_venta_receipt_key" ON "DocumentoComercial"("ventaId") WHERE "tipo" = 'COMPROBANTE_VENTA';
CREATE UNIQUE INDEX "DocumentoComercial_payment_receipt_key" ON "DocumentoComercial"("operacionCobroId") WHERE "tipo" = 'COMPROBANTE_COBRO';
