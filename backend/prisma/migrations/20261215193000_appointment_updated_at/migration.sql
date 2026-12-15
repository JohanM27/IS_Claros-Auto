ALTER TABLE "Appointment" ADD COLUMN "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Las propuestas aún pendientes se muestran arriba al publicar este cambio.
-- Para el resto, conservamos su orden histórico por fecha de creación.
UPDATE "Appointment" SET "updatedAt" = "createdAt" WHERE "status" <> 'PENDIENTE_CLIENTE';

CREATE INDEX "Appointment_updatedAt_createdAt_id_idx" ON "Appointment"("updatedAt" DESC, "createdAt" DESC, "id" DESC);
