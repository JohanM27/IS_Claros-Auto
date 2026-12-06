CREATE TYPE "CondicionPagoVenta" AS ENUM ('CONTADO', 'CREDITO');
CREATE TYPE "AccionCreditoVenta" AS ENUM ('CREDITO_AUTORIZADO', 'VENCIMIENTO_ACTUALIZADO');

ALTER TABLE "Venta"
  ADD COLUMN "condicionPago" "CondicionPagoVenta" NOT NULL DEFAULT 'CONTADO',
  ADD COLUMN "fechaAutorizacionCredito" TIMESTAMPTZ(3),
  ADD COLUMN "creditoAutorizadoPorId" UUID,
  ADD COLUMN "plazoCreditoDias" INTEGER,
  ADD COLUMN "fechaVencimiento" DATE,
  ADD CONSTRAINT "Venta_credito_dias_check" CHECK ("plazoCreditoDias" IS NULL OR "plazoCreditoDias" BETWEEN 0 AND 3650),
  ADD CONSTRAINT "Venta_credito_datos_check" CHECK (
    ("condicionPago" = 'CONTADO' AND "fechaAutorizacionCredito" IS NULL AND "creditoAutorizadoPorId" IS NULL AND "plazoCreditoDias" IS NULL AND "fechaVencimiento" IS NULL)
    OR ("condicionPago" = 'CREDITO' AND "fechaAutorizacionCredito" IS NOT NULL AND "creditoAutorizadoPorId" IS NOT NULL AND "fechaVencimiento" IS NOT NULL)
  ),
  ADD CONSTRAINT "Venta_creditoAutorizadoPorId_fkey" FOREIGN KEY ("creditoAutorizadoPorId") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Venta_condicionPago_fechaVencimiento_idx" ON "Venta"("condicionPago", "fechaVencimiento");
CREATE INDEX "Venta_estado_fechaVencimiento_idx" ON "Venta"("estado", "fechaVencimiento");

CREATE TABLE "VentaCreditoAudit" (
  "id" UUID NOT NULL,
  "ventaId" UUID NOT NULL,
  "usuarioId" UUID NOT NULL,
  "accion" "AccionCreditoVenta" NOT NULL,
  "condicionAnterior" "CondicionPagoVenta",
  "condicionNueva" "CondicionPagoVenta" NOT NULL,
  "fechaVencimientoAnterior" DATE,
  "fechaVencimientoNueva" DATE NOT NULL,
  "motivo" VARCHAR(500) NOT NULL,
  "fechaCambio" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VentaCreditoAudit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VentaCreditoAudit_motivo_check" CHECK (length(btrim("motivo")) >= 8),
  CONSTRAINT "VentaCreditoAudit_ventaId_fkey" FOREIGN KEY ("ventaId") REFERENCES "Venta"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "VentaCreditoAudit_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "VentaCreditoAudit_ventaId_fechaCambio_id_idx" ON "VentaCreditoAudit"("ventaId", "fechaCambio", "id");
CREATE INDEX "VentaCreditoAudit_usuarioId_fechaCambio_idx" ON "VentaCreditoAudit"("usuarioId", "fechaCambio");

CREATE FUNCTION "proteger_auditoria_ventas"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'El historial de auditoría comercial es inmutable'
    USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "VentaClienteAudit_inmutable"
BEFORE UPDATE OR DELETE ON "VentaClienteAudit"
FOR EACH ROW EXECUTE FUNCTION "proteger_auditoria_ventas"();

CREATE TRIGGER "VentaCreditoAudit_inmutable"
BEFORE UPDATE OR DELETE ON "VentaCreditoAudit"
FOR EACH ROW EXECUTE FUNCTION "proteger_auditoria_ventas"();

ALTER TABLE "VentaCreditoAudit" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "VentaCreditoAudit" FROM anon, authenticated;
