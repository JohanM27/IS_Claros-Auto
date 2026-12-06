CREATE TYPE "MetodoPago" AS ENUM (
  'EFECTIVO',
  'TARJETA_DEBITO',
  'TARJETA_CREDITO',
  'TRANSFERENCIA_BANCARIA'
);

CREATE SEQUENCE "OperacionCobro_numeroCobro_seq" AS BIGINT START WITH 1 INCREMENT BY 1 NO CYCLE;

CREATE TABLE "OperacionCobro" (
  "id" UUID NOT NULL,
  "numeroCobro" VARCHAR(20) NOT NULL,
  "ventaId" UUID NOT NULL,
  "efectivoRecibido" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "cambioEntregado" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "observaciones" VARCHAR(1000),
  "usuarioRegistroId" UUID NOT NULL,
  "claveIdempotencia" UUID NOT NULL,
  "huellaSolicitud" CHAR(64) NOT NULL,
  "fechaRegistro" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OperacionCobro_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OperacionCobro_id_ventaId_usuarioRegistroId_key" UNIQUE ("id", "ventaId", "usuarioRegistroId"),
  CONSTRAINT "OperacionCobro_numeroCobro_key" UNIQUE ("numeroCobro"),
  CONSTRAINT "OperacionCobro_claveIdempotencia_key" UNIQUE ("claveIdempotencia"),
  CONSTRAINT "OperacionCobro_caja_check" CHECK (
    "efectivoRecibido" >= 0 AND "cambioEntregado" >= 0 AND "cambioEntregado" <= "efectivoRecibido"
  ),
  CONSTRAINT "OperacionCobro_ventaId_fkey" FOREIGN KEY ("ventaId") REFERENCES "Venta"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "OperacionCobro_usuarioRegistroId_fkey" FOREIGN KEY ("usuarioRegistroId") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "Pago" (
  "id" UUID NOT NULL,
  "ventaId" UUID NOT NULL,
  "operacionCobroId" UUID NOT NULL,
  "numeroPago" INTEGER NOT NULL,
  "metodoPago" "MetodoPago" NOT NULL,
  "monto" DECIMAL(14,2) NOT NULL,
  "moneda" CHAR(3) NOT NULL DEFAULT 'HNL',
  "referencia" VARCHAR(150),
  "entidadBancaria" VARCHAR(120),
  "observaciones" VARCHAR(1000),
  "usuarioRegistroId" UUID NOT NULL,
  "fechaRegistro" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Pago_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Pago_operacionCobroId_numeroPago_key" UNIQUE ("operacionCobroId", "numeroPago"),
  CONSTRAINT "Pago_numeroPago_check" CHECK ("numeroPago" > 0),
  CONSTRAINT "Pago_monto_check" CHECK ("monto" > 0),
  CONSTRAINT "Pago_moneda_check" CHECK ("moneda" = 'HNL'),
  CONSTRAINT "Pago_referencia_check" CHECK (
    ("metodoPago" = 'EFECTIVO' AND "referencia" IS NULL)
    OR ("metodoPago" IN ('TARJETA_DEBITO', 'TARJETA_CREDITO', 'TRANSFERENCIA_BANCARIA') AND NULLIF(BTRIM("referencia"), '') IS NOT NULL)
  ),
  CONSTRAINT "Pago_transferencia_banco_check" CHECK (
    "metodoPago" <> 'TRANSFERENCIA_BANCARIA' OR NULLIF(BTRIM("entidadBancaria"), '') IS NOT NULL
  ),
  CONSTRAINT "Pago_ventaId_fkey" FOREIGN KEY ("ventaId") REFERENCES "Venta"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Pago_operacionCobroId_ventaId_usuarioRegistroId_fkey" FOREIGN KEY ("operacionCobroId", "ventaId", "usuarioRegistroId") REFERENCES "OperacionCobro"("id", "ventaId", "usuarioRegistroId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Pago_usuarioRegistroId_fkey" FOREIGN KEY ("usuarioRegistroId") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "OperacionCobro_ventaId_fechaRegistro_idx" ON "OperacionCobro"("ventaId", "fechaRegistro" DESC);
CREATE INDEX "OperacionCobro_usuarioRegistroId_fechaRegistro_idx" ON "OperacionCobro"("usuarioRegistroId", "fechaRegistro" DESC);
CREATE INDEX "Pago_ventaId_fechaRegistro_idx" ON "Pago"("ventaId", "fechaRegistro" DESC);
CREATE INDEX "Pago_metodoPago_fechaRegistro_idx" ON "Pago"("metodoPago", "fechaRegistro" DESC);
CREATE INDEX "Pago_usuarioRegistroId_fechaRegistro_idx" ON "Pago"("usuarioRegistroId", "fechaRegistro" DESC);

CREATE FUNCTION "validar_operacion_cobro_con_pagos"() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Pago" WHERE "operacionCobroId" = NEW."id") THEN
    RAISE EXCEPTION 'Una operación de cobro debe contener al menos un pago'
      USING ERRCODE = '23514', CONSTRAINT = 'OperacionCobro_pagos_required';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "OperacionCobro_pagos_required"
AFTER INSERT ON "OperacionCobro"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION "validar_operacion_cobro_con_pagos"();

CREATE FUNCTION "proteger_historial_cobro"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Los cobros confirmados son inmutables; use un procedimiento de reverso auditado'
    USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "OperacionCobro_inmutable"
BEFORE UPDATE OR DELETE ON "OperacionCobro"
FOR EACH ROW EXECUTE FUNCTION "proteger_historial_cobro"();

CREATE TRIGGER "Pago_inmutable"
BEFORE UPDATE OR DELETE ON "Pago"
FOR EACH ROW EXECUTE FUNCTION "proteger_historial_cobro"();

ALTER TABLE "OperacionCobro" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Pago" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "OperacionCobro", "Pago" FROM anon, authenticated;
