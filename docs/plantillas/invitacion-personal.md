# Invitación del personal

**Asunto:** Activa tu acceso a Claros Auto

El cuerpo HTML está en [invitacion-personal.html](invitacion-personal.html). Conserva `{{ .ConfirmationURL }}`: Supabase genera para cada destinatario un enlace de activación individual. No reemplaces esa variable por una URL fija ni compartas enlaces recibidos por correo.

En Supabase, abre **Authentication → Emails → Invite user**, pega el asunto y el cuerpo y guarda. La cuenta Free con el correo predeterminado de Supabase mantiene bloqueada la edición de plantillas; para activarla se necesita SMTP propio o un Send Email Hook. La opción de personalizar con el servicio de correo de Supabase requiere el plan Pro. Este archivo es una propuesta lista para aplicar cuando esté disponible una de esas opciones; no altera los correos enviados actualmente.
