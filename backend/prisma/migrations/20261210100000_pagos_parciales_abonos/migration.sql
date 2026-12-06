CREATE TABLE "VentaClienteAudit" (
  "id" UUID NOT NULL,
  "ventaId" UUID NOT NULL,
  "clienteId" UUID NOT NULL,
  "usuarioId" UUID NOT NULL,
  "motivo" VARCHAR(500) NOT NULL,
  "fechaCambio" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VentaClienteAudit_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VentaClienteAudit_motivo_check" CHECK (length(btrim("motivo")) >= 8),
  CONSTRAINT "VentaClienteAudit_ventaId_fkey" FOREIGN KEY ("ventaId") REFERENCES "Venta"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "VentaClienteAudit_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "VentaClienteAudit_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "VentaClienteAudit_ventaId_fechaCambio_id_idx" ON "VentaClienteAudit"("ventaId", "fechaCambio", "id");
CREATE INDEX "VentaClienteAudit_clienteId_fechaCambio_idx" ON "VentaClienteAudit"("clienteId", "fechaCambio");
ALTER TABLE "VentaClienteAudit" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "VentaClienteAudit" FROM anon, authenticated;
