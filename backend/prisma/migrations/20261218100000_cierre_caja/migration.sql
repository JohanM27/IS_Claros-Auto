ALTER TABLE "SesionCaja"
  ADD COLUMN "claveIdempotenciaCierre" UUID,
  ADD COLUMN "huellaSolicitudCierre" CHAR(64);

CREATE UNIQUE INDEX "SesionCaja_claveIdempotenciaCierre_key"
  ON "SesionCaja"("claveIdempotenciaCierre");
ALTER TABLE "SesionCaja" ADD CONSTRAINT "SesionCaja_cierre_idempotencia_check"
  CHECK (("claveIdempotenciaCierre" IS NULL AND "huellaSolicitudCierre" IS NULL)
      OR ("claveIdempotenciaCierre" IS NOT NULL AND "huellaSolicitudCierre" IS NOT NULL AND LENGTH(BTRIM("huellaSolicitudCierre")) = 64));

CREATE FUNCTION "caja_validar_movimiento_en_sesion_abierta"() RETURNS trigger AS $$
DECLARE estado_sesion "EstadoSesionCaja";
BEGIN
  SELECT "estado" INTO estado_sesion FROM "SesionCaja" WHERE "id" = NEW."sesionCajaId" FOR UPDATE;
  IF estado_sesion IS DISTINCT FROM 'ABIERTA' THEN
    RAISE EXCEPTION 'No se pueden registrar movimientos en una sesión cerrada' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "MovimientoCaja_sesion_abierta_insert"
  BEFORE INSERT ON "MovimientoCaja"
  FOR EACH ROW EXECUTE FUNCTION "caja_validar_movimiento_en_sesion_abierta"();

CREATE TRIGGER "ConteoEfectivo_cierre_sesion_abierta_insert"
  BEFORE INSERT ON "ConteoEfectivo"
  FOR EACH ROW WHEN (NEW."tipoConteo" = 'CIERRE')
  EXECUTE FUNCTION "caja_validar_movimiento_en_sesion_abierta"();

CREATE FUNCTION "caja_proteger_sesion_cerrada"() RETURNS trigger AS $$
BEGIN
  IF OLD."estado" = 'CERRADA' THEN
    RAISE EXCEPTION 'Una sesión cerrada es inmutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "SesionCaja_cerrada_inmutable"
  BEFORE UPDATE ON "SesionCaja"
  FOR EACH ROW EXECUTE FUNCTION "caja_proteger_sesion_cerrada"();

CREATE FUNCTION "caja_proteger_sesion_cerrada_delete"() RETURNS trigger AS $$
BEGIN
  IF OLD."estado" = 'CERRADA' THEN
    RAISE EXCEPTION 'Una sesión cerrada no se puede eliminar' USING ERRCODE = '23514';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "SesionCaja_cerrada_inmutable_delete"
  BEFORE DELETE ON "SesionCaja"
  FOR EACH ROW EXECUTE FUNCTION "caja_proteger_sesion_cerrada_delete"();
