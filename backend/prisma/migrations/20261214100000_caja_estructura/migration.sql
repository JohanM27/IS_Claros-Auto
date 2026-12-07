CREATE TYPE "EstadoSesionCaja" AS ENUM ('ABIERTA', 'CERRADA');
CREATE TYPE "TipoMovimientoCaja" AS ENUM ('INGRESO', 'EGRESO');
CREATE TYPE "ConceptoMovimientoCaja" AS ENUM (
  'COBRO_VENTA',
  'COBRO_ABONO',
  'INGRESO_EXTRAORDINARIO',
  'RETIRO_EFECTIVO',
  'DEPOSITO_BANCARIO',
  'EGRESO_OPERATIVO',
  'AJUSTE_POSITIVO',
  'AJUSTE_NEGATIVO'
);

CREATE TABLE "Caja" (
  "id" UUID NOT NULL,
  "codigo" VARCHAR(30) NOT NULL,
  "nombre" VARCHAR(120) NOT NULL,
  "descripcion" VARCHAR(500),
  "activo" BOOLEAN NOT NULL DEFAULT true,
  "fechaCreacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "fechaActualizacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Caja_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Caja_codigo_key" ON "Caja"("codigo");
CREATE INDEX "Caja_activo_nombre_idx" ON "Caja"("activo", "nombre");

CREATE SEQUENCE "SesionCaja_numeroSesion_seq";
CREATE TABLE "SesionCaja" (
  "id" UUID NOT NULL,
  "cajaId" UUID NOT NULL,
  "numeroSesion" VARCHAR(20) NOT NULL,
  "usuarioAperturaId" UUID NOT NULL,
  "usuarioCierreId" UUID,
  "usuarioAutorizacionCierreId" UUID,
  "fondoInicial" DECIMAL(14,2) NOT NULL,
  "estado" "EstadoSesionCaja" NOT NULL DEFAULT 'ABIERTA',
  "fechaApertura" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "fechaCierre" TIMESTAMPTZ(3),
  "saldoEsperadoCierre" DECIMAL(14,2),
  "efectivoContadoCierre" DECIMAL(14,2),
  "diferenciaCierre" DECIMAL(14,2),
  "observacionesApertura" VARCHAR(1000),
  "observacionesCierre" VARCHAR(2000),
  "claveIdempotencia" UUID NOT NULL,
  "huellaSolicitud" CHAR(64) NOT NULL,
  "fechaCreacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "fechaActualizacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SesionCaja_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SesionCaja_fondoInicial_check" CHECK ("fondoInicial" >= 0),
  CONSTRAINT "SesionCaja_cierre_campos_check" CHECK (
    ("estado" = 'ABIERTA' AND "fechaCierre" IS NULL AND "saldoEsperadoCierre" IS NULL AND "efectivoContadoCierre" IS NULL AND "diferenciaCierre" IS NULL)
    OR
    ("estado" = 'CERRADA' AND "fechaCierre" IS NOT NULL AND "saldoEsperadoCierre" IS NOT NULL AND "efectivoContadoCierre" IS NOT NULL AND "diferenciaCierre" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX "SesionCaja_numeroSesion_key" ON "SesionCaja"("numeroSesion");
CREATE UNIQUE INDEX "SesionCaja_claveIdempotencia_key" ON "SesionCaja"("claveIdempotencia");
CREATE UNIQUE INDEX "SesionCaja_una_abierta_por_caja" ON "SesionCaja"("cajaId") WHERE "estado" = 'ABIERTA';
CREATE INDEX "SesionCaja_cajaId_fechaApertura_idx" ON "SesionCaja"("cajaId", "fechaApertura" DESC);
CREATE INDEX "SesionCaja_usuarioAperturaId_fechaApertura_idx" ON "SesionCaja"("usuarioAperturaId", "fechaApertura" DESC);
CREATE INDEX "SesionCaja_estado_fechaApertura_idx" ON "SesionCaja"("estado", "fechaApertura" DESC);
ALTER TABLE "SesionCaja" ADD CONSTRAINT "SesionCaja_cajaId_fkey" FOREIGN KEY ("cajaId") REFERENCES "Caja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SesionCaja" ADD CONSTRAINT "SesionCaja_usuarioAperturaId_fkey" FOREIGN KEY ("usuarioAperturaId") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SesionCaja" ADD CONSTRAINT "SesionCaja_usuarioCierreId_fkey" FOREIGN KEY ("usuarioCierreId") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SesionCaja" ADD CONSTRAINT "SesionCaja_usuarioAutorizacionCierreId_fkey" FOREIGN KEY ("usuarioAutorizacionCierreId") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "MovimientoCaja" (
  "id" UUID NOT NULL,
  "sesionCajaId" UUID NOT NULL,
  "tipoMovimiento" "TipoMovimientoCaja" NOT NULL,
  "concepto" "ConceptoMovimientoCaja" NOT NULL,
  "monto" DECIMAL(14,2) NOT NULL,
  "moneda" CHAR(3) NOT NULL DEFAULT 'HNL',
  "referencia" VARCHAR(150),
  "observaciones" VARCHAR(1000),
  "ventaId" UUID,
  "operacionCobroId" UUID,
  "pagoId" UUID,
  "usuarioRegistroId" UUID NOT NULL,
  "movimientoOrigenId" UUID,
  "claveIdempotencia" UUID NOT NULL,
  "huellaSolicitud" CHAR(64) NOT NULL,
  "fechaRegistro" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MovimientoCaja_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MovimientoCaja_monto_check" CHECK ("monto" > 0),
  CONSTRAINT "MovimientoCaja_moneda_check" CHECK ("moneda" = 'HNL'),
  CONSTRAINT "MovimientoCaja_correccion_origen_check" CHECK (
    ("concepto" IN ('AJUSTE_POSITIVO', 'AJUSTE_NEGATIVO') AND "movimientoOrigenId" IS NOT NULL)
    OR
    ("concepto" NOT IN ('AJUSTE_POSITIVO', 'AJUSTE_NEGATIVO') AND "movimientoOrigenId" IS NULL)
  )
);
CREATE UNIQUE INDEX "MovimientoCaja_pagoId_key" ON "MovimientoCaja"("pagoId");
CREATE UNIQUE INDEX "MovimientoCaja_claveIdempotencia_key" ON "MovimientoCaja"("claveIdempotencia");
CREATE INDEX "MovimientoCaja_sesionCajaId_fechaRegistro_id_idx" ON "MovimientoCaja"("sesionCajaId", "fechaRegistro" DESC, "id" DESC);
CREATE INDEX "MovimientoCaja_tipoMovimiento_fechaRegistro_idx" ON "MovimientoCaja"("tipoMovimiento", "fechaRegistro" DESC);
CREATE INDEX "MovimientoCaja_concepto_fechaRegistro_idx" ON "MovimientoCaja"("concepto", "fechaRegistro" DESC);
CREATE INDEX "MovimientoCaja_usuarioRegistroId_fechaRegistro_idx" ON "MovimientoCaja"("usuarioRegistroId", "fechaRegistro" DESC);
CREATE INDEX "MovimientoCaja_ventaId_fechaRegistro_idx" ON "MovimientoCaja"("ventaId", "fechaRegistro" DESC);
CREATE INDEX "MovimientoCaja_operacionCobroId_idx" ON "MovimientoCaja"("operacionCobroId");
ALTER TABLE "MovimientoCaja" ADD CONSTRAINT "MovimientoCaja_sesionCajaId_fkey" FOREIGN KEY ("sesionCajaId") REFERENCES "SesionCaja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MovimientoCaja" ADD CONSTRAINT "MovimientoCaja_ventaId_fkey" FOREIGN KEY ("ventaId") REFERENCES "Venta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MovimientoCaja" ADD CONSTRAINT "MovimientoCaja_operacionCobroId_fkey" FOREIGN KEY ("operacionCobroId") REFERENCES "OperacionCobro"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MovimientoCaja" ADD CONSTRAINT "MovimientoCaja_pagoId_fkey" FOREIGN KEY ("pagoId") REFERENCES "Pago"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MovimientoCaja" ADD CONSTRAINT "MovimientoCaja_usuarioRegistroId_fkey" FOREIGN KEY ("usuarioRegistroId") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MovimientoCaja" ADD CONSTRAINT "MovimientoCaja_movimientoOrigenId_fkey" FOREIGN KEY ("movimientoOrigenId") REFERENCES "MovimientoCaja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "Caja" ("id", "codigo", "nombre", "descripcion", "activo")
VALUES ('7b45cd3a-4aef-4f45-91f2-b2e93a3d5f04', 'CAJA-PRINCIPAL', 'Caja principal', 'Caja física inicial del taller.', true)
ON CONFLICT ("codigo") DO NOTHING;
