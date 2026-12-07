import express from 'express'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { assertAccountChange, personSchema, userSchema } from './usuarios.validation.js'
import { createAuthenticateEmployee } from '../auth/auth.middleware.js'
import { errorHandler } from '../../middleware/errorHandler.js'
import { usuariosRouter } from './usuarios.routes.js'
const id='78f2d3b1-85f9-44db-a511-54cbd2a9e7d4'
describe('cuentas del personal',()=>{
 it('solo admite roles del personal autorizado y correos válidos',()=>{
  const input={firstName:'Ana',lastName:'López',phone:null,email:'ANA@example.test',role:'RECEPCIONISTA',active:true}
  expect(userSchema.parse(input).email).toBe('ana@example.test')
  expect(userSchema.safeParse({...input,role:'MECANICO'}).success).toBe(false)
  expect(userSchema.safeParse({...input,email:'invalido'}).success).toBe(false)
  expect(personSchema.safeParse({firstName:'Ana',lastName:'López',phone:null,role:'ADMINISTRADOR'}).success).toBe(false)
 })
 it('protege último administrador, cuenta propia y caja abierta',()=>{
  const target={userId:id,role:'ADMINISTRADOR',active:true}
  expect(()=>assertAccountChange(target,{role:'RECEPCIONISTA',active:true},'otro',1,false)).toThrow('administrador activo')
  expect(()=>assertAccountChange(target,{role:'ADMINISTRADOR',active:false},id,2,false)).toThrow('propia cuenta')
  expect(()=>assertAccountChange(target,{role:'ADMINISTRADOR',active:false},'otro',2,true)).toThrow('caja abierta')
  expect(()=>assertAccountChange(target,{role:'RECEPCIONISTA',active:true},'otro',2,false)).not.toThrow()
 })
 it('rechaza una sesión previamente iniciada cuando la cuenta se desactiva',async()=>{
  const findProfile=vi.fn().mockResolvedValue({role:'RECEPCIONISTA',displayName:'Ana',active:false})
  const app=express();app.use(createAuthenticateEmployee({verifyAccessToken:async()=>({id,email:'ana@example.test'}),findProfile}));app.get('/operacion',(_req,res)=>res.json({ok:true}));app.use(errorHandler)
  const response=await request(app).get('/operacion').set('Authorization','Bearer token')
  expect(response.status).toBe(403);expect(response.body.error.code).toBe('ACCOUNT_INACTIVE')
 })
 it('bloquea administración y escalamiento por HTTP antes de tocar datos',async()=>{
  const app=express();app.use(express.json());app.use('/api/usuarios',usuariosRouter(createAuthenticateEmployee({verifyAccessToken:async()=>({id,email:'ana@example.test'}),findProfile:async()=>({role:'RECEPCIONISTA',displayName:'Ana',active:true})})));app.use(errorHandler)
  expect((await request(app).get('/api/usuarios').set('Authorization','Bearer token')).status).toBe(403)
  expect((await request(app).post('/api/usuarios').set('Authorization','Bearer token').send({role:'ADMINISTRADOR'})).status).toBe(403)
  expect((await request(app).patch('/api/usuarios/me').set('Authorization','Bearer token').send({firstName:'Ana',lastName:'López',phone:null,role:'ADMINISTRADOR'})).status).toBe(400)
 })
})
