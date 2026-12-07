CREATE TABLE "ConfiguracionTaller" (
  "id" VARCHAR(20) PRIMARY KEY DEFAULT 'principal' CHECK ("id" = 'principal'),
  "datos" JSONB NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1 CHECK ("revision" > 0),
  "usuarioActualizacionId" UUID NOT NULL REFERENCES "StaffProfile"("userId") ON DELETE RESTRICT,
  "fechaCreacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "fechaActualizacion" TIMESTAMPTZ(3) NOT NULL
);
ALTER TABLE "ConfiguracionTaller" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Appointment" ADD COLUMN "durationMinutes" INTEGER NOT NULL DEFAULT 60 CHECK ("durationMinutes" BETWEEN 5 AND 480), ADD COLUMN "reservationKey" UUID, ADD COLUMN "reservationHash" CHAR(64);
CREATE UNIQUE INDEX "Appointment_reservationKey_key" ON "Appointment"("reservationKey");
