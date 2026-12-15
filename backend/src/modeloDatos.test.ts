import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8')
const migration = readFileSync(
  new URL('../prisma/migrations/20261116000000_modelo_taller/migration.sql', import.meta.url),
  'utf8',
)
const appointmentReplyMigration = readFileSync(
  new URL('../prisma/migrations/20261214120000_confirmacion_reprogramacion_citas/migration.sql', import.meta.url),
  'utf8',
)
const statusHistoryMigration = readFileSync(
  new URL(
    '../prisma/migrations/20261122100000_historial_estados_orden/migration.sql',
    import.meta.url,
  ),
  'utf8',
)
const workOrderRecordsMigration = readFileSync(
  new URL(
    '../prisma/migrations/20261123100000_diagnosticos_trabajos/migration.sql',
    import.meta.url,
  ),
  'utf8',
)
const inventoryMigration = readFileSync(
  new URL(
    '../prisma/migrations/20261124120000_inventario_repuestos/migration.sql',
    import.meta.url,
  ),
  'utf8',
)
const inventorySecurityMigration = readFileSync(
  new URL('../prisma/migrations/20261124130000_proteger_inventario/migration.sql', import.meta.url),
  'utf8',
)
const inventoryIdempotencyMigration = readFileSync(
  new URL(
    '../prisma/migrations/20261126120000_idempotencia_repuestos/migration.sql',
    import.meta.url,
  ),
  'utf8',
)
const inventoryMovementsMigration = readFileSync(
  new URL(
    '../prisma/migrations/20261127100000_movimientos_inventario/migration.sql',
    import.meta.url,
  ),
  'utf8',
)
const workOrderInventoryMigration = readFileSync(
  new URL(
    '../prisma/migrations/20261205100000_descuento_repuestos_orden/migration.sql',
    import.meta.url,
  ),
  'utf8',
)
const salesMigration = readFileSync(
  new URL('../prisma/migrations/20261206100000_estructura_ventas/migration.sql', import.meta.url),
  'utf8',
)
const paymentsMigration = readFileSync(
  new URL('../prisma/migrations/20261209100000_metodos_pago_ventas/migration.sql', import.meta.url),
  'utf8',
)
const installmentMigration = readFileSync(
  new URL('../prisma/migrations/20261210100000_pagos_parciales_abonos/migration.sql', import.meta.url),
  'utf8',
)
const receivablesMigration = readFileSync(
  new URL('../prisma/migrations/20261211100000_cuentas_por_cobrar/migration.sql', import.meta.url),
  'utf8',
)
const modelData = JSON.parse(
  readFileSync(new URL('../../docs/modelo-datos.json', import.meta.url), 'utf8'),
) as {
  models: {
    name: string
    fields: { name: string; type: string }[]
    relations: { field: string; target: string }[]
  }[]
  enums: Record<string, string[]>
}

describe('modelo Prisma documentado', () => {
  it('mantiene los modelos y campos JSON sincronizados con Prisma', () => {
    const schemaModels = [...schema.matchAll(/model (\w+) \{([\s\S]*?)\n\}/g)]
    expect(modelData.models.map((model) => model.name).sort()).toEqual(
      schemaModels.map(([, name]) => name).sort(),
    )

    for (const [, modelName, block] of schemaModels) {
      const documented = modelData.models.find((model) => model.name === modelName)
      expect(documented).toBeDefined()
      const prismaFields = [...block.matchAll(/^\s+(\w+)\s+([\w]+)(?:\[\])?\??/gm)]
      const documentedFieldNames = [
        ...documented!.fields.map((field) => field.name),
        ...documented!.relations.map((relation) => relation.field),
      ]
      expect(documentedFieldNames.sort()).toEqual(prismaFields.map(([, name]) => name).sort())

      for (const [, fieldName, typeName] of prismaFields) {
        const documentedField = documented!.fields.find((field) => field.name === fieldName)
        if (documentedField) expect(documentedField.type).toBe(typeName)
      }
    }
  })

  it('registra la asociación de cliente a venta con auditoría restrictiva', () => {
    expect(installmentMigration).toContain('CREATE TABLE "VentaClienteAudit"')
    expect(installmentMigration).toContain('VentaClienteAudit_ventaId_fkey')
    expect(installmentMigration).toContain('VentaClienteAudit_clienteId_fkey')
    expect(installmentMigration).toContain('VentaClienteAudit_usuarioId_fkey')
    expect(installmentMigration).toContain('ENABLE ROW LEVEL SECURITY')
  })

  it('prepara crédito y vencimientos auditados sin cambiar ventas anteriores de contado', () => {
    expect(modelData.enums.CondicionPagoVenta).toEqual(['CONTADO', 'CREDITO'])
    expect(modelData.enums.AccionCreditoVenta).toEqual(['CREDITO_AUTORIZADO', 'VENCIMIENTO_ACTUALIZADO'])
    expect(receivablesMigration).toContain('ALTER TABLE "Venta"')
    expect(receivablesMigration).toContain("DEFAULT 'CONTADO'")
    expect(receivablesMigration).toContain('CREATE TABLE "VentaCreditoAudit"')
    expect(receivablesMigration).toContain('Venta_credito_datos_check')
    expect(receivablesMigration).toContain('VentaCreditoAudit_ventaId_fkey')
    expect(receivablesMigration).toContain('VentaCreditoAudit_usuarioId_fkey')
    expect(receivablesMigration).toContain('ENABLE ROW LEVEL SECURITY')
  })

  it('mantiene el enum y las claves foráneas con restricciones en la migración', () => {
    const enumBlock = schema.match(/enum AppointmentStatus \{([\s\S]*?)\n\}/)?.[1] ?? ''
    const enumValues = enumBlock
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    expect(modelData.enums.AppointmentStatus).toEqual(enumValues)
    expect(appointmentReplyMigration).toContain("ADD VALUE IF NOT EXISTS 'PENDIENTE_CLIENTE'")

    expect(migration).toContain('Vehicle_customerId_fkey')
    expect(migration).toContain('Appointment_customerId_fkey')
    expect(migration).toContain('Appointment_vehicleId_fkey')
    expect(migration).toContain('Appointment_serviceId_fkey')
    expect(migration).toContain('ON DELETE RESTRICT ON UPDATE CASCADE')
  })

  it('crea historial de estado con referencias restrictivas a orden y empleado', () => {
    expect(statusHistoryMigration).toContain('CREATE TABLE "WorkOrderStatusHistory"')
    expect(statusHistoryMigration).toContain('WorkOrderStatusHistory_ordenTrabajoId_fkey')
    expect(statusHistoryMigration).toContain('WorkOrderStatusHistory_usuarioId_fkey')
    expect(statusHistoryMigration.match(/ON DELETE RESTRICT ON UPDATE CASCADE/g)).toHaveLength(2)
  })

  it('prepara tablas aditivas de diagnóstico, trabajos y auditoría con importes exactos', () => {
    expect(workOrderRecordsMigration).toContain('CREATE TABLE "DiagnosticoOrden"')
    expect(workOrderRecordsMigration).toContain('CREATE TABLE "TrabajoRealizado"')
    expect(workOrderRecordsMigration).toContain('CREATE TABLE "WorkOrderRecordHistory"')
    expect(workOrderRecordsMigration).toContain('"precioUnitario" DECIMAL(12,2) NOT NULL')
    expect(workOrderRecordsMigration).toContain('"cantidad" > 0')
    expect(workOrderRecordsMigration).toContain('"precioUnitario" >= 0')
    expect(workOrderRecordsMigration).toContain('ON DELETE RESTRICT ON UPDATE CASCADE')
    expect(schema).toContain('enum WorkOrderRecordAction')
    expect(schema).toMatch(/idempotencyKey\s+String\s+@unique\s+@db\.Uuid/)
  })

  it('prepara inventario con SKU secuencial, cantidades decimales y relaciones restrictivas', () => {
    expect(inventoryMigration).toContain('CREATE SEQUENCE "RepuestoSku_seq"')
    expect(inventoryMigration).toContain('CREATE TABLE "CategoriaRepuesto"')
    expect(inventoryMigration).toContain('CREATE TABLE "Repuesto"')
    expect(inventoryMigration).toContain('"codigoBarras" VARCHAR(80)')
    expect(inventoryMigration).toContain('"stockActual" DECIMAL(12,3) NOT NULL DEFAULT 0')
    expect(inventoryMigration).toContain('"precioCompra" >= 0')
    expect(inventoryMigration).toContain('"stockActual" >= 0')
    expect(inventoryMigration).toContain('ON DELETE RESTRICT ON UPDATE CASCADE')
    expect(inventoryMigration).not.toMatch(/ubicaci[oó]n|bodega|estante|gaveta/i)
  })

  it('protege las tablas de inventario con RLS y niega acceso directo desde la API pública', () => {
    expect(inventorySecurityMigration).toContain(
      'ALTER TABLE "CategoriaRepuesto" ENABLE ROW LEVEL SECURITY',
    )
    expect(inventorySecurityMigration).toContain('ALTER TABLE "Repuesto" ENABLE ROW LEVEL SECURITY')
    expect(inventorySecurityMigration).toContain(
      'REVOKE ALL ON TABLE "CategoriaRepuesto", "Repuesto" FROM anon, authenticated',
    )
  })

  it('agrega idempotencia de forma segura para los repuestos existentes', () => {
    expect(inventoryIdempotencyMigration).toContain('ADD COLUMN "claveIdempotencia" UUID')
    expect(inventoryIdempotencyMigration).toContain(
      'CREATE UNIQUE INDEX "Repuesto_claveIdempotencia_key"',
    )
  })

  it('crea movimientos trazables con relaciones restrictivas, idempotencia y existencias coherentes', () => {
    expect(inventoryMovementsMigration).toContain('CREATE TABLE "MovimientoInventario"')
    expect(inventoryMovementsMigration).toContain('MovimientoInventario_repuestoId_fkey')
    expect(inventoryMovementsMigration).toContain('MovimientoInventario_usuarioId_fkey')
    expect(inventoryMovementsMigration).toContain('MovimientoInventario_claveIdempotencia_key')
    expect(inventoryMovementsMigration).toContain('"cantidad" > 0')
    expect(inventoryMovementsMigration).toContain('"stockPosterior" >= 0')
    expect(inventoryMovementsMigration).toContain('MovimientoInventario_motivo_tipo_check')
    expect(inventoryMovementsMigration).toContain(
      '"costoUnitario" IS NOT NULL AND "costoTotal" IS NOT NULL',
    )
    expect(inventoryMovementsMigration).toContain('NOT "costoEstimado" OR')
    expect(inventoryMovementsMigration).toContain('ENABLE ROW LEVEL SECURITY')
    expect(inventoryMovementsMigration).not.toMatch(/proveedor|ubicaci[oó]n|bodega|estante|gaveta/i)
  })

  it('vincula descuentos y devoluciones a órdenes mediante operaciones protegidas', () => {
    expect(workOrderInventoryMigration).toContain('CREATE TYPE "EstadoInventarioOrdenRepuesto"')
    expect(workOrderInventoryMigration).toContain('CREATE TYPE "TipoOperacionInventarioOrden"')
    expect(workOrderInventoryMigration).toContain('CREATE TABLE "OperacionInventarioOrden"')
    expect(workOrderInventoryMigration).toContain('MovimientoInventario_repuestoOrdenId_fkey')
    expect(workOrderInventoryMigration).toContain('MovimientoInventario_operacionId_fkey')
    expect(workOrderInventoryMigration).toContain('CONSUMO_ORDEN_TRABAJO')
    expect(workOrderInventoryMigration).toContain('DEVOLUCION_ORDEN_TRABAJO')
    expect(workOrderInventoryMigration).toContain(
      'REVOKE ALL ON TABLE "OperacionInventarioOrden" FROM anon, authenticated',
    )
    expect(modelData.enums.MotivoMovimientoInventario).toContain('CONSUMO_ORDEN_TRABAJO')
    expect(modelData.enums.MotivoMovimientoInventario).toContain('DEVOLUCION_ORDEN_TRABAJO')
    expect(modelData.enums.EstadoInventarioOrdenRepuesto).toEqual([
      'PENDIENTE',
      'DESCONTADO',
      'DEVUELTO_PARCIALMENTE',
      'DEVUELTO',
      'RETIRADO',
    ])
  })

  it('prepara ventas y detalles históricos con secuencia interna y sin tocar existencias', () => {
    expect(modelData.enums.TipoVenta).toEqual(['VENTA_DIRECTA', 'ORDEN_TRABAJO'])
    expect(modelData.enums.EstadoVenta).toEqual(['BORRADOR', 'CONFIRMADA', 'ANULADA'])
    expect(modelData.enums.TipoDetalleVenta).toEqual(['REPUESTO', 'SERVICIO', 'MANO_OBRA'])
    expect(schema).toMatch(/model Venta \{[\s\S]*numeroVenta\s+String\s+@unique/)
    expect(schema).toMatch(/ordenTrabajoId\s+String\?\s+@unique/)
    expect(schema).toMatch(/model DetalleVenta \{[\s\S]*costoUnitarioReferencia\s+Decimal\?/)
    expect(schema).toContain('cliente            Customer?')
    expect(schema).toContain('ordenTrabajo       WorkOrder?')
    expect(salesMigration).toContain(
      'CREATE SEQUENCE "Venta_numeroVenta_seq" AS BIGINT START WITH 1 INCREMENT BY 1 NO CYCLE',
    )
    expect(salesMigration).toContain('CREATE UNIQUE INDEX "Venta_numeroVenta_key"')
    expect(salesMigration).toContain('CREATE UNIQUE INDEX "Venta_ordenTrabajoId_key"')
    expect(salesMigration).toContain('"moneda" = \'HNL\'')
    expect(salesMigration).toContain('"costoUnitarioReferencia" DECIMAL(12,2)')
    expect(salesMigration).toContain('ON DELETE RESTRICT ON UPDATE CASCADE')
    expect(salesMigration).toContain('ENABLE ROW LEVEL SECURITY')
    expect(salesMigration).not.toMatch(
      /UPDATE "Repuesto"|UPDATE "MovimientoInventario"|INSERT INTO "MovimientoInventario"/,
    )
  })

  it('prepara pagos completos con numeración, integridad e historial inmutable', () => {
    expect(paymentsMigration).toContain('CREATE TYPE "MetodoPago"')
    expect(paymentsMigration).toContain('CREATE SEQUENCE "OperacionCobro_numeroCobro_seq"')
    expect(paymentsMigration).toContain('CREATE TABLE "OperacionCobro"')
    expect(paymentsMigration).toContain('CREATE TABLE "Pago"')
    expect(paymentsMigration).toContain('"monto" DECIMAL(14,2) NOT NULL')
    expect(paymentsMigration).toContain('OperacionCobro_pagos_required')
    expect(paymentsMigration).toContain('OperacionCobro_inmutable')
    expect(paymentsMigration).toContain('Pago_inmutable')
    expect(paymentsMigration).toContain('ENABLE ROW LEVEL SECURITY')
    expect(paymentsMigration).toContain('REVOKE ALL ON TABLE "OperacionCobro", "Pago" FROM anon, authenticated')
    expect(modelData.enums.MetodoPago).toEqual([
      'EFECTIVO',
      'TARJETA_DEBITO',
      'TARJETA_CREDITO',
      'TRANSFERENCIA_BANCARIA',
    ])
  })
})
