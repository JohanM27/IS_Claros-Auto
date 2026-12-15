import { isDeepStrictEqual } from 'node:util'
import type { Prisma } from '../../generated/prisma/client.js'
import { Router,type RequestHandler } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireRoles } from '../auth/auth.middleware.js'
import { HttpError } from '../../utils/httpError.js'
import { assertAccountChange, personSchema, staffRole, userSchema } from './usuarios.validation.js'
import { canRetryStaffInvitation, checkAuthError, staffAuthProvider, staffInvitationReady } from './usuarios.provider.js'

const selection={userId:true,firstName:true,lastName:true,displayName:true,email:true,phone:true,role:true,active:true,invitationStatus:true,createdAt:true,updatedAt:true} as const
const accountLock=async(tx:Prisma.TransactionClient)=>{await tx.$queryRaw`WITH account_lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(81910083)) SELECT 1 FROM account_lock`}
async function completeProvision(jobId:string,authId:string){
 return prisma.$transaction(async tx=>{
  await accountLock(tx)
  const job=await tx.provisionCuenta.findUniqueOrThrow({where:{id:jobId}})
  const input=userSchema.parse(job.datos)
  const existing=await tx.staffProfile.findUnique({where:{userId:authId}})
  if(existing){if(existing.email!==job.email)throw new HttpError(409,'ACCOUNT_CONFLICT','El identificador ya pertenece a otro perfil.');return existing}
  const profile=await tx.staffProfile.create({data:{userId:authId,...input,displayName:input.firstName+' '+input.lastName,invitationStatus:'INVITACION_ENVIADA'},select:selection})
  await tx.provisionCuenta.update({where:{id:job.id},data:{authUserId:authId,estado:'COMPLETADA'}})
  return profile
 })
}
export function usuariosRouter(auth:RequestHandler){
 const r=Router();r.use(auth)
 r.get('/me/permisos',(req,res)=>res.set('Cache-Control','no-store').json({data:req.employeeIdentity?.permissions??[]}))
 r.get('/me',async(req,res,next)=>{try{res.set('Cache-Control','no-store').json({data:await prisma.staffProfile.findUniqueOrThrow({where:{userId:req.employeeIdentity!.userId},select:selection})})}catch(e){next(e)}})
 r.patch('/me',async(req,res,next)=>{try{const input=personSchema.parse(req.body);res.json({data:await prisma.staffProfile.update({where:{userId:req.employeeIdentity!.userId},data:{...input,displayName:input.firstName+' '+input.lastName},select:selection})})}catch(e){next(e)}})
 r.use(requireRoles('ADMINISTRADOR'))
 r.patch('/:id/correo',async(req,res,next)=>{try{
  const id=z.uuid().parse(req.params.id),body=z.object({email:z.email().max(254).transform(x=>x.toLowerCase())}).strict().parse(req.body),provider=staffAuthProvider()
  const original=await provider.client.auth.admin.getUserById(id);checkAuthError(original.error)
  if(!original.data.user?.email)throw new HttpError(409,'AUTH_EMAIL_MISSING','Supabase no confirmó el correo actual de esta cuenta.')
  const oldEmail=original.data.user.email
  const result=await prisma.$transaction(async tx=>{
   await accountLock(tx)
   if(await tx.staffProfile.findFirst({where:{email:body.email,userId:{not:id}}}))throw new HttpError(409,'EMAIL_EXISTS','El correo ya está en uso.')
   await tx.staffProfile.findUniqueOrThrow({where:{userId:id}})
   const changed=await provider.client.auth.admin.updateUserById(id,{email:body.email});checkAuthError(changed.error)
   try{return await tx.staffProfile.update({where:{userId:id},data:{email:body.email},select:selection})}
   catch(e){const rollback=await provider.client.auth.admin.updateUserById(id,{email:oldEmail});if(rollback.error)throw new HttpError(502,'EMAIL_RECONCILIATION_REQUIRED','El proveedor cambió el correo, pero falló la sincronización interna. Revisa ambos registros antes de reintentar.');throw e}
  },{timeout:20000})
  res.json({data:result})
 }catch(e){next(e)}})
 r.get('/',async(req,res,next)=>{try{
  const q=z.object({q:z.string().trim().max(150).optional(),role:staffRole.optional(),active:z.enum(['true','false']).optional(),page:z.coerce.number().int().min(1).default(1),pageSize:z.coerce.number().refine(x=>[10,25,50].includes(x)).default(25)}).parse(req.query)
  const where={role:q.role??{in:['ADMINISTRADOR','RECEPCIONISTA'] as ('ADMINISTRADOR'|'RECEPCIONISTA')[]},...(q.active?{active:q.active==='true'}:{}),...(q.q?{OR:['displayName','email','phone'].map(field=>({[field]:{contains:q.q,mode:'insensitive' as const}}))}:{})}
  const [rows,total,counts,pending]=await Promise.all([prisma.staffProfile.findMany({where,select:selection,skip:(q.page-1)*q.pageSize,take:q.pageSize,orderBy:[{createdAt:'desc'},{userId:'asc'}]}),prisma.staffProfile.count({where}),prisma.staffProfile.groupBy({by:['role','active'],_count:{_all:true},where:{role:{in:['ADMINISTRADOR','RECEPCIONISTA']}}}),prisma.provisionCuenta.findMany({where:{estado:{not:'COMPLETADA'}},select:{id:true,email:true,estado:true,authUserId:true,updatedAt:true},take:50,orderBy:{updatedAt:'desc'}})])
  res.set('Cache-Control','no-store').json({data:{rows,pagination:{page:q.page,pageSize:q.pageSize,total,totalPages:Math.max(1,Math.ceil(total/q.pageSize))},counts,pending,invitationReady:staffInvitationReady()}})
 }catch(e){next(e)}})
 r.post('/',async(req,res,next)=>{try{
  const {claveIdempotencia,...input}=userSchema.extend({claveIdempotencia:z.uuid()}).parse(req.body)
  const provider=staffAuthProvider()
  const job=await prisma.$transaction(async tx=>{
   await accountLock(tx)
   const old=await tx.provisionCuenta.findUnique({where:{id:claveIdempotencia}})
   if(old){if(!isDeepStrictEqual(old.datos,input))throw new HttpError(409,'IDEMPOTENCY_CONFLICT','La solicitud no coincide con la original.');return old}
   if(await tx.staffProfile.findUnique({where:{email:input.email}})||await tx.provisionCuenta.findUnique({where:{email:input.email}}))throw new HttpError(409,'EMAIL_EXISTS','El correo ya tiene cuenta o una invitación pendiente de revisión.')
   if(!input.active)throw new HttpError(400,'INACTIVE_INVITATION','Las cuentas nuevas deben estar activas para aceptar la invitación.')
   return tx.provisionCuenta.create({data:{id:claveIdempotencia,email:input.email,datos:input,estado:'SOLICITADA',responsableId:req.employeeIdentity!.userId}})
  })
  if(job.authUserId){res.json({data:await completeProvision(job.id,job.authUserId)});return}
  if(job.estado!=='SOLICITADA')throw new HttpError(409,'INVITATION_REVIEW_REQUIRED','Revisa la invitación pendiente antes de reintentar.')
  const claim=await prisma.provisionCuenta.updateMany({where:{id:job.id,estado:'SOLICITADA'},data:{estado:'ENVIANDO'}})
  if(!claim.count)throw new HttpError(409,'INVITATION_IN_PROGRESS','La invitación está en proceso.')
  try{
   const {data,error}=await provider.client.auth.admin.inviteUserByEmail(input.email,{redirectTo:provider.redirect})
   checkAuthError(error)
   if(!data.user)throw new HttpError(502,'AUTH_ACCOUNT_MISSING','No se obtuvo la cuenta de Supabase.')
   await prisma.provisionCuenta.update({where:{id:job.id},data:{authUserId:data.user.id,estado:'AUTH_CREADA'}})
   res.status(201).json({data:await completeProvision(job.id,data.user.id),message:'Supabase aceptó el envío de la invitación; no confirma su recepción.'})
  }catch(e){await prisma.provisionCuenta.updateMany({where:{id:job.id,estado:'ENVIANDO'},data:{estado:canRetryStaffInvitation(e)?'SOLICITADA':'REVISAR'}});throw e}
 }catch(e){next(e)}})
 r.post('/provisiones/:id/reconciliar',async(req,res,next)=>{try{
  const id=z.uuid().parse(req.params.id),body=z.object({authUserId:z.uuid()}).strict().parse(req.body),job=await prisma.provisionCuenta.findUniqueOrThrow({where:{id}}),provider=staffAuthProvider()
  const {data,error}=await provider.client.auth.admin.getUserById(body.authUserId);checkAuthError(error)
  if(data.user?.email?.toLowerCase()!==job.email)throw new HttpError(409,'AUTH_EMAIL_MISMATCH','El usuario de Supabase no coincide con el correo pendiente.')
  res.json({data:await completeProvision(id,body.authUserId)})
 }catch(e){next(e)}})
 r.get('/:id',async(req,res,next)=>{try{const id=z.uuid().parse(req.params.id);res.set('Cache-Control','no-store').json({data:await prisma.staffProfile.findUniqueOrThrow({where:{userId:id},select:selection})})}catch(e){next(e)}})
 for(const action of ['','/estado','/rol'])r.patch('/:id'+action,async(req,res,next)=>{try{
  const id=z.uuid().parse(req.params.id),input=(action==='/estado'?z.object({active:z.boolean()}):action==='/rol'?z.object({role:staffRole}):personSchema.extend({role:staffRole,active:z.boolean()})).strict().parse(req.body)
  const row=await prisma.$transaction(async tx=>{
   await accountLock(tx)
   const target=await tx.staffProfile.findUniqueOrThrow({where:{userId:id}}),nextState={role:'role' in input?input.role:target.role,active:'active' in input?input.active:target.active}
   const open=await tx.sesionCaja.findFirst({where:{usuarioAperturaId:id,estado:'ABIERTA'},select:{id:true}})
   assertAccountChange(target,nextState,req.employeeIdentity!.userId,await tx.staffProfile.count({where:{active:true,role:'ADMINISTRADOR'}}),!!open)
   return tx.staffProfile.update({where:{userId:id},data:{...input,...('firstName' in input&&'lastName' in input?{displayName:String(input.firstName)+' '+String(input.lastName)}:{})},select:selection})
  })
  let warning:null|string=null
  if('active' in input){try{const provider=staffAuthProvider();const result=await provider.client.auth.admin.updateUserById(id,{ban_duration:input.active?'none':'876000h'});checkAuthError(result.error)}catch{warning='El estado interno se guardó. No se pudo sincronizar el bloqueo con Supabase; el backend aplica el estado interno inmediatamente.'}}
  res.json({data:{...row,warning}})
 }catch(e){next(e)}})
 for(const action of ['invitacion','recuperar-contrasena'])r.post('/:id/'+action,async(req,res,next)=>{try{
  const id=z.uuid().parse(req.params.id),row=await prisma.staffProfile.findUniqueOrThrow({where:{userId:id}}),provider=staffAuthProvider()
  if(!row.active||!row.email)throw new HttpError(409,'ACCOUNT_NOT_INVITABLE','La cuenta debe tener correo y estar activa.')
  if(action==='invitacion'){const result=await provider.client.auth.admin.inviteUserByEmail(row.email,{redirectTo:provider.redirect});checkAuthError(result.error)}
  else {const result=await provider.client.auth.resetPasswordForEmail(row.email,{redirectTo:provider.redirect});checkAuthError(result.error)}
  res.json({data:{aceptado:true,message:'Supabase aceptó la solicitud de correo; no confirma su recepción.'}})
 }catch(e){next(e)}})
 return r
}
