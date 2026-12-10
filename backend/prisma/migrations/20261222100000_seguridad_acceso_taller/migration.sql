BEGIN;

-- Prisma uses the server connection. Browser roles access workshop data through the API.
DO $$
DECLARE
  app_table text;
BEGIN
  FOREACH app_table IN ARRAY ARRAY[
    'Appointment', 'ArqueoCaja', 'Caja', 'CategoriaRepuesto', 'ConfiguracionComercial',
    'ConfiguracionPermisos', 'ConfiguracionTaller', 'ConteoEfectivo', 'Customer', 'DetalleVenta',
    'DiagnosticoOrden', 'DiagnosticoOrdenHistory', 'DocumentoComercial', 'MovimientoCaja',
    'MovimientoInventario', 'OperacionCobro', 'OperacionInventarioOrden', 'OrdenTrabajoRepuesto',
    'OrdenTrabajoRepuestoSolicitud', 'Pago', 'ProvisionCuenta', 'Repuesto', 'Service', 'SesionCaja',
    'StaffProfile', 'TrabajoRealizado', 'Vehicle', 'Venta', 'VentaClienteAudit', 'VentaCreditoAudit',
    'WorkOrder', 'WorkOrderRecordHistory', 'WorkOrderStatusHistory'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', app_table);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', app_table);
  END LOOP;
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    ALTER TABLE public._prisma_migrations ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public._prisma_migrations FROM PUBLIC, anon, authenticated;
  END IF;
END;
$$;

REVOKE ALL ON SEQUENCE public.work_order_number_seq, public."RepuestoSku_seq",
  public."Venta_numeroVenta_seq", public."OperacionCobro_numeroCobro_seq",
  public."SesionCaja_numeroSesion_seq", public."ArqueoCaja_numeroArqueo_seq"
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_receive_admin_appointment_updates()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public."StaffProfile" AS staff
    WHERE staff."userId" = (SELECT auth.uid()) AND staff.active
      AND (staff.role = 'ADMINISTRADOR' OR (staff.role = 'RECEPCIONISTA' AND NOT EXISTS (
        SELECT 1 FROM public."ConfiguracionPermisos"
        WHERE rol = 'RECEPCIONISTA' AND 'citas.ver' = ANY(revocados)
      )))
  );
$$;
REVOKE ALL ON FUNCTION public.can_receive_admin_appointment_updates() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_receive_admin_appointment_updates() TO authenticated;

CREATE OR REPLACE FUNCTION public.broadcast_admin_appointment_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  -- Subscribers only use the event to refresh through the permission-checked API.
  PERFORM realtime.send('{}'::jsonb, 'appointment_changed', 'admin-appointments', TRUE);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.broadcast_admin_appointment_change() FROM PUBLIC, anon, authenticated;
COMMIT;
