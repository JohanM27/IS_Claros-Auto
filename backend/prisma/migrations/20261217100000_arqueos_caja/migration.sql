CREATE TYPE "ResultadoArqueoCaja" AS ENUM ('CUADRADO', 'FALTANTE', 'SOBRANTE');
CREATE SEQUENCE "ArqueoCaja_numeroArqueo_seq";

CREATE TABLE "ArqueoCaja" (
  "id" UUID NOT NULL,
  "sesionCajaId" UUID NOT NULL,
  "numeroArqueo" VARCHAR(20) NOT NULL,
  "usuarioRegistroId" UUID NOT NULL,
  "fondoInicial" DECIMAL(14,2) NOT NULL,
  "totalIngresos" DECIMAL(14,2) NOT NULL,
  "totalEgresos" DECIMAL(14,2) NOT NULL,
  "saldoEsperado" DECIMAL(14,2) NOT NULL,
  "efectivoContado" DECIMAL(14,2) NOT NULL,
  "diferencia" DECIMAL(14,2) NOT NULL,
  "resultado" "ResultadoArqueoCaja" NOT NULL,
  "observaciones" VARCHAR(2000),
  "versionMovimientos" CHAR(64) NOT NULL,
  "cantidadMovimientos" INTEGER NOT NULL,
  "claveIdempotencia" UUID NOT NULL,
  "huellaSolicitud" CHAR(64) NOT NULL,
  "fechaRegistro" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ArqueoCaja_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ArqueoCaja_totales_check" CHECK (
    "fondoInicial" >= 0 AND "totalIngresos" >= 0 AND "totalEgresos" >= 0 AND "saldoEsperado" >= 0 AND "efectivoContado" >= 0 AND "cantidadMovimientos" >= 0
    AND "saldoEsperado" = "fondoInicial" + "totalIngresos" - "totalEgresos"
    AND "diferencia" = "efectivoContado" - "saldoEsperado"
  ),
  CONSTRAINT "ArqueoCaja_resultado_check" CHECK (
    ("resultado" = 'CUADRADO' AND "diferencia" = 0)
    OR ("resultado" = 'FALTANTE' AND "diferencia" < 0 AND NULLIF(BTRIM("observaciones"), '') IS NOT NULL)
    OR ("resultado" = 'SOBRANTE' AND "diferencia" > 0 AND NULLIF(BTRIM("observaciones"), '') IS NOT NULL)
  )
);
CREATE UNIQUE INDEX "ArqueoCaja_numeroArqueo_key" ON "ArqueoCaja"("numeroArqueo");
CREATE UNIQUE INDEX "ArqueoCaja_claveIdempotencia_key" ON "ArqueoCaja"("claveIdempotencia");
CREATE INDEX "ArqueoCaja_sesionCajaId_fechaRegistro_idx" ON "ArqueoCaja"("sesionCajaId", "fechaRegistro" DESC);
CREATE INDEX "ArqueoCaja_usuarioRegistroId_fechaRegistro_idx" ON "ArqueoCaja"("usuarioRegistroId", "fechaRegistro" DESC);
CREATE INDEX "ArqueoCaja_resultado_fechaRegistro_idx" ON "ArqueoCaja"("resultado", "fechaRegistro" DESC);
ALTER TABLE "ArqueoCaja" ADD CONSTRAINT "ArqueoCaja_sesionCajaId_fkey"
  FOREIGN KEY ("sesionCajaId") REFERENCES "SesionCaja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ArqueoCaja" ADD CONSTRAINT "ArqueoCaja_usuarioRegistroId_fkey"
  FOREIGN KEY ("usuarioRegistroId") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConteoEfectivo" ADD CONSTRAINT "ConteoEfectivo_arqueoCajaId_fkey"
  FOREIGN KEY ("arqueoCajaId") REFERENCES "ArqueoCaja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "ConteoEfectivo_arqueo_denominacion_key"
  ON "ConteoEfectivo"("arqueoCajaId", "denominacion") WHERE "arqueoCajaId" IS NOT NULL;
