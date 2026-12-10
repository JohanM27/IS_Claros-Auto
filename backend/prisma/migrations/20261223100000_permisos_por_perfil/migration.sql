BEGIN;

CREATE TABLE public."ConfiguracionPermisosPerfil" (
  "userId" UUID PRIMARY KEY REFERENCES public."StaffProfile"("userId") ON DELETE CASCADE,
  permisos TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "heredaPredeterminados" BOOLEAN NOT NULL DEFAULT FALSE,
  revision INTEGER NOT NULL DEFAULT 1,
  "usuarioActualizacionId" UUID NOT NULL REFERENCES public."StaffProfile"("userId") ON DELETE RESTRICT,
  "fechaActualizacion" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE public."ConfiguracionPermisosPerfil" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public."ConfiguracionPermisosPerfil" FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_receive_admin_appointment_updates()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public."StaffProfile" AS staff
    WHERE staff."userId" = (SELECT auth.uid()) AND staff.active
      AND (
        staff.role = 'ADMINISTRADOR'
        OR (
          staff.role = 'RECEPCIONISTA'
          AND (
            EXISTS (
              SELECT 1 FROM public."ConfiguracionPermisosPerfil" AS profile_permissions
              WHERE profile_permissions."userId" = staff."userId"
                AND (
                  (
                    NOT profile_permissions."heredaPredeterminados"
                    AND 'citas.ver' = ANY(profile_permissions.permisos)
                  )
                  OR (
                    profile_permissions."heredaPredeterminados"
                    AND NOT EXISTS (
                      SELECT 1 FROM public."ConfiguracionPermisos" AS role_permissions
                      WHERE role_permissions.rol = 'RECEPCIONISTA'
                        AND 'citas.ver' = ANY(role_permissions.revocados)
                    )
                  )
                )
            )
            OR (
              NOT EXISTS (
                SELECT 1 FROM public."ConfiguracionPermisosPerfil" AS profile_permissions
                WHERE profile_permissions."userId" = staff."userId"
              )
              AND NOT EXISTS (
                SELECT 1 FROM public."ConfiguracionPermisos" AS role_permissions
                WHERE role_permissions.rol = 'RECEPCIONISTA'
                  AND 'citas.ver' = ANY(role_permissions.revocados)
              )
            )
          )
        )
      )
  );
$$;
REVOKE ALL ON FUNCTION public.can_receive_admin_appointment_updates() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_receive_admin_appointment_updates() TO authenticated;

COMMIT;
