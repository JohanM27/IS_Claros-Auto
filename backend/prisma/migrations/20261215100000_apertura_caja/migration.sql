CREATE TYPE "TipoConteoEfectivo" AS ENUM ('APERTURA', 'ARQUEO', 'CIERRE');
CREATE TYPE "TipoDenominacionEfectivo" AS ENUM ('BILLETE', 'MONEDA');

CREATE TABLE "ConteoEfectivo" (
  "id" UUID NOT NULL,
  "sesionCajaId" UUID NOT NULL,
  "arqueoCajaId" UUID,
  "tipoConteo" "TipoConteoEfectivo" NOT NULL,
  "tipoDenominacion" "TipoDenominacionEfectivo" NOT NULL,
  "denominacion" DECIMAL(8,2) NOT NULL,
  "cantidad" INTEGER NOT NULL,
  "subtotal" DECIMAL(14,2) NOT NULL,
  "fechaRegistro" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConteoEfectivo_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConteoEfectivo_cantidad_check" CHECK ("cantidad" >= 0),
  CONSTRAINT "ConteoEfectivo_subtotal_check" CHECK ("subtotal" = "denominacion" * "cantidad"),
  CONSTRAINT "ConteoEfectivo_denominaciones_check" CHECK (
    ("tipoDenominacion" = 'BILLETE' AND "denominacion" IN (1, 2, 5, 10, 20, 50, 100, 200, 500))
    OR
    ("tipoDenominacion" = 'MONEDA' AND "denominacion" IN (0.05, 0.10, 0.20, 0.50))
  )
);
CREATE INDEX "ConteoEfectivo_sesionCajaId_tipoConteo_fechaRegistro_idx"
  ON "ConteoEfectivo"("sesionCajaId", "tipoConteo", "fechaRegistro" DESC);
CREATE INDEX "ConteoEfectivo_arqueoCajaId_idx" ON "ConteoEfectivo"("arqueoCajaId");
CREATE UNIQUE INDEX "ConteoEfectivo_apertura_denominacion_key"
  ON "ConteoEfectivo"("sesionCajaId", "denominacion")
  WHERE "tipoConteo" = 'APERTURA' AND "arqueoCajaId" IS NULL;
ALTER TABLE "ConteoEfectivo" ADD CONSTRAINT "ConteoEfectivo_sesionCajaId_fkey"
  FOREIGN KEY ("sesionCajaId") REFERENCES "SesionCaja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
