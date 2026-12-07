import { z } from 'zod'
import { HttpError } from '../../utils/httpError.js'
export const staffRole=z.enum(['ADMINISTRADOR','RECEPCIONISTA'])
export const personSchema=z.object({firstName:z.string().trim().min(1).max(80),lastName:z.string().trim().min(1).max(80),phone:z.string().trim().max(30).regex(/^[+\d\s().-]*$/).nullable()}).strict()
export const userSchema=personSchema.extend({email:z.email().max(254).transform(x=>x.toLowerCase()),role:staffRole,active:z.boolean()})
export function assertAccountChange(target:{userId:string;role:string;active:boolean},next:{role:string;active:boolean},actorId:string,activeAdmins:number,openCash:boolean){
 if(target.userId===actorId&&!next.active)throw new HttpError(409,'SELF_DEACTIVATION','No puedes desactivar tu propia cuenta.')
 if(target.active&&target.role==='ADMINISTRADOR'&&(!next.active||next.role!=='ADMINISTRADOR')&&activeAdmins<=1)throw new HttpError(409,'LAST_ADMINISTRATOR','Debe permanecer al menos un administrador activo.')
 if(!next.active&&openCash)throw new HttpError(409,'OPEN_CASH_SESSION','El usuario tiene una caja abierta. Revisa y cierra la sesión por el procedimiento autorizado antes de desactivarlo.')
}
