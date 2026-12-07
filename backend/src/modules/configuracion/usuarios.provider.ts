import { createClient } from '@supabase/supabase-js'
import { HttpError } from '../../utils/httpError.js'
export function staffAuthProvider(){
 const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY,redirect=process.env.STAFF_AUTH_REDIRECT_URL
 if(!url||!key||!redirect)throw new HttpError(503,'STAFF_AUTH_NOT_CONFIGURED','Configura SUPABASE_SERVICE_ROLE_KEY y STAFF_AUTH_REDIRECT_URL en el backend para administrar cuentas.')
 const target=new URL(redirect)
 if(target.protocol!=='https:' || ['localhost','127.0.0.1'].includes(target.hostname))throw new HttpError(503,'INVALID_AUTH_REDIRECT','La URL de acceso del personal debe ser HTTPS y estar autorizada en Supabase.')
 return {client:createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}),redirect}
}
export function checkAuthError(error:unknown){if(error)throw new HttpError(502,'STAFF_AUTH_ERROR','Supabase no completó la operación. Revisa el estado de la cuenta antes de reintentar.')}
