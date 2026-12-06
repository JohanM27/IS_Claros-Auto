-- Preserva datos del cliente y vehículo en el momento de confirmar una venta de orden.
ALTER TABLE "Venta"
  ADD COLUMN "snapshotFacturacion" JSONB;
