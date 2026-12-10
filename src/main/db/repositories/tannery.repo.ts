import { v4 as uuidv4 } from 'uuid'
import { getDb } from '../client'
import { saveProductionMaterial } from './production.repo'

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100
const round4 = (n: number) => Math.round((Number(n) || 0) * 10000) / 10000

export type TanneryChemicalCategory =
  | 'sal_conservacion'
  | 'cal_pelambre'
  | 'desencalante_rendido'
  | 'acido_piquel'
  | 'curtiente_cromo'
  | 'recurtiente_vegetal'
  | 'engrasante'
  | 'anilina_colorante'
  | 'acabado_laca'
  | 'otro'

export type TanneryChemicalRow = {
  id: string
  tenantId: string
  code: string
  name: string
  category: TanneryChemicalCategory
  unit: 'kg' | 'litro'
  stockOnHand: number
  minStock: number
  unitCost: number
  supplierName?: string | null
  safetySheet?: string | null
  notes?: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export type SaveTanneryChemicalInput = {
  tenantId: string
  id?: string
  code: string
  name: string
  category: TanneryChemicalCategory
  unit: 'kg' | 'litro'
  stockOnHand?: number
  minStock?: number
  unitCost: number
  supplierName?: string | null
  safetySheet?: string | null
  notes?: string | null
  isActive?: boolean
}

export type TanneryRecipeItemRow = {
  id: string
  tenantId: string
  recipeId: string
  chemicalId: string
  chemicalCode: string
  chemicalName: string
  stageOrder: number
  stageName: string
  percentageOnHideWeight: number
  temperatureC?: number
  durationMinutes?: number
  notes?: string | null
}

export type TanneryRecipeRow = {
  id: string
  tenantId: string
  code: string
  name: string
  processStage: string
  rawType: 'piel_cruda_salada' | 'piel_fresca' | 'wet_blue' | 'crust'
  targetLeatherType: string
  targetCalibreMm: string
  expectedYieldDm2PerKg: number
  maxVariancePct: number
  estimatedLaborCostPerKg: number
  estimatedOverheadPerKg: number
  notes?: string | null
  isActive: boolean
  items?: TanneryRecipeItemRow[]
  createdAt: string
  updatedAt: string
}

export type SaveTanneryRecipeInput = {
  tenantId: string
  id?: string
  code: string
  name: string
  processStage?: string
  rawType?: 'piel_cruda_salada' | 'piel_fresca' | 'wet_blue' | 'crust'
  targetLeatherType?: string
  targetCalibreMm?: string
  expectedYieldDm2PerKg?: number
  maxVariancePct?: number
  estimatedLaborCostPerKg?: number
  estimatedOverheadPerKg?: number
  notes?: string | null
  isActive?: boolean
  items: Array<{
    chemicalId: string
    chemicalCode?: string
    chemicalName?: string
    stageOrder?: number
    stageName?: string
    percentageOnHideWeight: number
    temperatureC?: number
    durationMinutes?: number
    notes?: string
  }>
}

export type TanneryBatchRow = {
  id: string
  tenantId: string
  batchFolio: string
  rawType: string
  supplierName: string
  originRastro?: string | null
  hidesCount: number
  inputWeightKg: number
  rawCostPerKg: number
  rawTotalCost: number
  recipeId?: string | null
  recipeCode?: string | null
  recipeName?: string | null
  drumCode: string
  targetColor?: string | null
  targetCalibreMm?: string | null
  targetFinish?: string | null
  currentStage: string
  status: 'in_progress' | 'blocked_variance' | 'completed' | 'cancelled'
  theoreticalChemicalsCost: number
  actualChemicalsCost: number
  laborCost: number
  overheadCost: number
  totalBatchCost: number
  expectedYieldDm2PerKg: number
  expectedOutputDm2: number
  actualOutputDm2: number
  yieldDm2PerKg: number
  yieldEfficiencyPct: number
  mermaDm2: number
  mermaPct: number
  unitCostPerDm2: number
  hasVarianceAlert: boolean
  startedAt: string
  completedAt?: string | null
  notes?: string | null
  createdBy?: string | null
  createdAt: string
  updatedAt: string
  consumptions?: TanneryBatchConsumptionRow[]
  outputs?: TanneryOutputRow[]
}

export type TanneryBatchConsumptionRow = {
  id: string
  tenantId: string
  batchId: string
  chemicalId: string
  chemicalCode: string
  chemicalName: string
  stageName: string
  unit: string
  recipePercentage: number
  theoreticalQtyKg: number
  actualQtyKg: number
  varianceKg: number
  variancePct: number
  maxAllowedVariancePct: number
  unitCost: number
  theoreticalCost: number
  actualCost: number
  requiresApproval: boolean
  approvalStatus: 'auto_approved' | 'pending_supabase_approval' | 'approved_remote' | 'rejected'
  approvedBy?: string | null
  approvedAt?: string | null
  approvalSignature?: string | null
  justification?: string | null
  createdAt: string
  updatedAt: string
}

export type TanneryOutputRow = {
  id: string
  tenantId: string
  batchId: string
  batchFolio: string
  outputFolio: string
  leatherSku: string
  leatherName: string
  calibreMm: string
  color: string
  finishType: string
  qualityGrade: 'primera' | 'segunda' | 'tercera' | 'retazo'
  hidesCount: number
  outputDm2: number
  allocatedCostTotal: number
  unitCostPerDm2: number
  productionMaterialId?: string | null
  syncedToFootwearWarehouse: boolean
  availableDm2: number
  consumedByCuttingDm2: number
  notes?: string | null
  createdAt: string
  updatedAt: string
}

export type TanneryStatsSummary = {
  activeBatchesCount: number
  blockedBatchesCount: number
  completedBatchesCount: number
  totalHidesProcessed: number
  totalRawKgProcessed: number
  totalProducedDm2: number
  averageYieldDm2PerKg: number
  averageEfficiencyPct: number
  averageMermaPct: number
  lowStockChemicalsCount: number
  pendingApprovalsCount: number
}

// ----------------------------------------------------------------------------
// 1. QUÍMICOS Y SALES DE TENERÍA
// ----------------------------------------------------------------------------

export function listTanneryChemicals(params: { tenantId: string }): TanneryChemicalRow[] {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT
        id,
        tenant_id as tenantId,
        code,
        name,
        category,
        unit,
        stock_on_hand as stockOnHand,
        min_stock as minStock,
        unit_cost as unitCost,
        supplier_name as supplierName,
        safety_sheet as safetySheet,
        notes,
        is_active as isActive,
        created_at as createdAt,
        updated_at as updatedAt
       FROM tannery_chemicals
       WHERE tenant_id = ?
       ORDER BY category ASC, code ASC`
    )
    .all(params.tenantId) as TanneryChemicalRow[]
  return rows.map((r) => ({ ...r, isActive: Boolean(r.isActive) }))
}

export function saveTanneryChemical(input: SaveTanneryChemicalInput): TanneryChemicalRow {
  const db = getDb()
  const id = input.id || uuidv4()
  const now = new Date().toISOString()
  const cleanCode = input.code.trim().toUpperCase()

  const existing = db
    .prepare('SELECT id FROM tannery_chemicals WHERE tenant_id = ? AND id = ?')
    .get(input.tenantId, id) as any

  if (existing) {
    db.prepare(
      `UPDATE tannery_chemicals
       SET code = ?, name = ?, category = ?, unit = ?, stock_on_hand = ?, min_stock = ?,
           unit_cost = ?, supplier_name = ?, safety_sheet = ?, notes = ?, is_active = ?,
           updated_at = ?, version = version + 1
       WHERE tenant_id = ? AND id = ?`
    ).run(
      cleanCode,
      input.name.trim(),
      input.category,
      input.unit,
      input.stockOnHand ?? 0,
      input.minStock ?? 50,
      input.unitCost,
      input.supplierName || null,
      input.safetySheet || null,
      input.notes || null,
      input.isActive === false ? 0 : 1,
      now,
      input.tenantId,
      id
    )
  } else {
    db.prepare(
      `INSERT INTO tannery_chemicals (
        id, tenant_id, code, name, category, unit, stock_on_hand, min_stock,
        unit_cost, supplier_name, safety_sheet, notes, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.tenantId,
      cleanCode,
      input.name.trim(),
      input.category,
      input.unit,
      input.stockOnHand ?? 0,
      input.minStock ?? 50,
      input.unitCost,
      input.supplierName || null,
      input.safetySheet || null,
      input.notes || null,
      input.isActive === false ? 0 : 1,
      now,
      now
    )
  }

  const saved = db
    .prepare(
      `SELECT
        id, tenant_id as tenantId, code, name, category, unit, stock_on_hand as stockOnHand,
        min_stock as minStock, unit_cost as unitCost, supplier_name as supplierName,
        safety_sheet as safetySheet, notes, is_active as isActive, created_at as createdAt, updated_at as updatedAt
       FROM tannery_chemicals WHERE tenant_id = ? AND id = ?`
    )
    .get(input.tenantId, id) as TanneryChemicalRow
  return { ...saved, isActive: Boolean(saved.isActive) }
}

// ----------------------------------------------------------------------------
// 2. RECETAS MAESTRAS DE CURTIDO Y ACABADO
// ----------------------------------------------------------------------------

export function listTanneryRecipes(params: { tenantId: string }): TanneryRecipeRow[] {
  const db = getDb()
  const rows = db
    .prepare(
      `SELECT
        id, tenant_id as tenantId, code, name, process_stage as processStage,
        raw_type as rawType, target_leather_type as targetLeatherType,
        target_calibre_mm as targetCalibreMm, expected_yield_dm2_per_kg as expectedYieldDm2PerKg,
        max_variance_pct as maxVariancePct, estimated_labor_cost_per_kg as estimatedLaborCostPerKg,
        estimated_overhead_per_kg as estimatedOverheadPerKg, notes, is_active as isActive,
        created_at as createdAt, updated_at as updatedAt
       FROM tannery_recipes
       WHERE tenant_id = ?
       ORDER BY code ASC`
    )
    .all(params.tenantId) as TanneryRecipeRow[]
  return rows.map((r) => ({ ...r, isActive: Boolean(r.isActive) }))
}

export function getTanneryRecipe(params: { tenantId: string; id: string }): TanneryRecipeRow | null {
  const db = getDb()
  const row = db
    .prepare(
      `SELECT
        id, tenant_id as tenantId, code, name, process_stage as processStage,
        raw_type as rawType, target_leather_type as targetLeatherType,
        target_calibre_mm as targetCalibreMm, expected_yield_dm2_per_kg as expectedYieldDm2PerKg,
        max_variance_pct as maxVariancePct, estimated_labor_cost_per_kg as estimatedLaborCostPerKg,
        estimated_overhead_per_kg as estimatedOverheadPerKg, notes, is_active as isActive,
        created_at as createdAt, updated_at as updatedAt
       FROM tannery_recipes
       WHERE tenant_id = ? AND id = ?`
    )
    .get(params.tenantId, params.id) as TanneryRecipeRow | undefined

  if (!row) return null

  const items = db
    .prepare(
      `SELECT
        id, tenant_id as tenantId, recipe_id as recipeId, chemical_id as chemicalId,
        chemical_code as chemicalCode, chemical_name as chemicalName, stage_order as stageOrder,
        stage_name as stageName, percentage_on_hide_weight as percentageOnHideWeight,
        temperature_c as temperatureC, duration_minutes as durationMinutes, notes
       FROM tannery_recipe_items
       WHERE recipe_id = ?
       ORDER BY stage_order ASC`
    )
    .all(params.id) as TanneryRecipeItemRow[]

  return { ...row, isActive: Boolean(row.isActive), items }
}

export function saveTanneryRecipe(input: SaveTanneryRecipeInput): TanneryRecipeRow {
  const db = getDb()
  const id = input.id || uuidv4()
  const now = new Date().toISOString()
  const cleanCode = input.code.trim().toUpperCase()

  const tx = db.transaction(() => {
    const existing = db
      .prepare('SELECT id FROM tannery_recipes WHERE tenant_id = ? AND id = ?')
      .get(input.tenantId, id) as any

    if (existing) {
      db.prepare(
        `UPDATE tannery_recipes
         SET code = ?, name = ?, process_stage = ?, raw_type = ?, target_leather_type = ?,
             target_calibre_mm = ?, expected_yield_dm2_per_kg = ?, max_variance_pct = ?,
             estimated_labor_cost_per_kg = ?, estimated_overhead_per_kg = ?, notes = ?,
             is_active = ?, updated_at = ?, version = version + 1
         WHERE tenant_id = ? AND id = ?`
      ).run(
        cleanCode,
        input.name.trim(),
        input.processStage || 'proceso_completo',
        input.rawType || 'wet_blue',
        input.targetLeatherType || 'Crazy Horse',
        input.targetCalibreMm || '1.8 - 2.0 mm',
        input.expectedYieldDm2PerKg ?? 16.5,
        input.maxVariancePct ?? 5.0,
        input.estimatedLaborCostPerKg ?? 4.5,
        input.estimatedOverheadPerKg ?? 2.0,
        input.notes || null,
        input.isActive === false ? 0 : 1,
        now,
        input.tenantId,
        id
      )
    } else {
      db.prepare(
        `INSERT INTO tannery_recipes (
          id, tenant_id, code, name, process_stage, raw_type, target_leather_type,
          target_calibre_mm, expected_yield_dm2_per_kg, max_variance_pct,
          estimated_labor_cost_per_kg, estimated_overhead_per_kg, notes, is_active,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        input.tenantId,
        cleanCode,
        input.name.trim(),
        input.processStage || 'proceso_completo',
        input.rawType || 'wet_blue',
        input.targetLeatherType || 'Crazy Horse',
        input.targetCalibreMm || '1.8 - 2.0 mm',
        input.expectedYieldDm2PerKg ?? 16.5,
        input.maxVariancePct ?? 5.0,
        input.estimatedLaborCostPerKg ?? 4.5,
        input.estimatedOverheadPerKg ?? 2.0,
        input.notes || null,
        input.isActive === false ? 0 : 1,
        now,
        now
      )
    }

    // Reemplazar partidas de ingredientes
    db.prepare('DELETE FROM tannery_recipe_items WHERE recipe_id = ?').run(id)
    const insItem = db.prepare(
      `INSERT INTO tannery_recipe_items (
        id, tenant_id, recipe_id, chemical_id, chemical_code, chemical_name,
        stage_order, stage_name, percentage_on_hide_weight, temperature_c,
        duration_minutes, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )

    let order = 1
    for (const item of input.items || []) {
      const chem = db
        .prepare('SELECT code, name FROM tannery_chemicals WHERE tenant_id = ? AND id = ?')
        .get(input.tenantId, item.chemicalId) as any
      insItem.run(
        uuidv4(),
        input.tenantId,
        id,
        item.chemicalId,
        item.chemicalCode || chem?.code || 'CHEM',
        item.chemicalName || chem?.name || 'Químico',
        item.stageOrder ?? order++,
        item.stageName || 'Recurtido y Engrase',
        item.percentageOnHideWeight,
        item.temperatureC ?? 40,
        item.durationMinutes ?? 60,
        item.notes || null,
        now,
        now
      )
    }
  })

  tx()
  const recipe = getTanneryRecipe({ tenantId: input.tenantId, id })
  if (!recipe) throw new Error('Error al guardar receta de tenería.')
  return recipe
}

// ----------------------------------------------------------------------------
// 3. LOTES / TAMBORES DE PRODUCCIÓN (Entradas en Kg, Consumos y Conversión a dm2)
// ----------------------------------------------------------------------------

function nextBatchFolio(db: any, tenantId: string): string {
  const row = db
    .prepare('SELECT COUNT(*) as c FROM tannery_batches WHERE tenant_id = ?')
    .get(tenantId) as any
  let n = (row?.c || 0) + 1
  let folio = `LOTE-TAN-${String(n).padStart(4, '0')}`
  while (db.prepare('SELECT 1 FROM tannery_batches WHERE tenant_id = ? AND batch_folio = ?').get(tenantId, folio)) {
    n++
    folio = `LOTE-TAN-${String(n).padStart(4, '0')}`
  }
  return folio
}

export function listTanneryBatches(params: { tenantId: string; status?: string }): TanneryBatchRow[] {
  const db = getDb()
  const sql = `
    SELECT
      id, tenant_id as tenantId, batch_folio as batchFolio, raw_type as rawType,
      supplier_name as supplierName, origin_rastro as originRastro, hides_count as hidesCount,
      input_weight_kg as inputWeightKg, raw_cost_per_kg as rawCostPerKg, raw_total_cost as rawTotalCost,
      recipe_id as recipeId, recipe_code as recipeCode, recipe_name as recipeName,
      drum_code as drumCode, target_color as targetColor, target_calibre_mm as targetCalibreMm,
      target_finish as targetFinish, current_stage as currentStage, status,
      theoretical_chemicals_cost as theoreticalChemicalsCost, actual_chemicals_cost as actualChemicalsCost,
      labor_cost as laborCost, overhead_cost as overheadCost, total_batch_cost as totalBatchCost,
      expected_yield_dm2_per_kg as expectedYieldDm2PerKg, expected_output_dm2 as expectedOutputDm2,
      actual_output_dm2 as actualOutputDm2, yield_dm2_per_kg as yieldDm2PerKg,
      yield_efficiency_pct as yieldEfficiencyPct, merma_dm2 as mermaDm2, merma_pct as mermaPct,
      unit_cost_per_dm2 as unitCostPerDm2, has_variance_alert as hasVarianceAlert,
      started_at as startedAt, completed_at as completedAt, notes, created_by as createdBy,
      created_at as createdAt, updated_at as updatedAt
    FROM tannery_batches
    WHERE tenant_id = ? ${params.status ? 'AND status = ?' : ''}
    ORDER BY started_at DESC
  `
  const rows = params.status
    ? (db.prepare(sql).all(params.tenantId, params.status) as TanneryBatchRow[])
    : (db.prepare(sql).all(params.tenantId) as TanneryBatchRow[])

  return rows.map((r) => ({
    ...r,
    hasVarianceAlert: Boolean(r.hasVarianceAlert)
  }))
}

export function getTanneryBatch(params: { tenantId: string; id: string }): TanneryBatchRow | null {
  const db = getDb()
  const row = db
    .prepare(
      `SELECT
        id, tenant_id as tenantId, batch_folio as batchFolio, raw_type as rawType,
        supplier_name as supplierName, origin_rastro as originRastro, hides_count as hidesCount,
        input_weight_kg as inputWeightKg, raw_cost_per_kg as rawCostPerKg, raw_total_cost as rawTotalCost,
        recipe_id as recipeId, recipe_code as recipeCode, recipe_name as recipeName,
        drum_code as drumCode, target_color as targetColor, target_calibre_mm as targetCalibreMm,
        target_finish as targetFinish, current_stage as currentStage, status,
        theoretical_chemicals_cost as theoreticalChemicalsCost, actual_chemicals_cost as actualChemicalsCost,
        labor_cost as laborCost, overhead_cost as overheadCost, total_batch_cost as totalBatchCost,
        expected_yield_dm2_per_kg as expectedYieldDm2PerKg, expected_output_dm2 as expectedOutputDm2,
        actual_output_dm2 as actualOutputDm2, yield_dm2_per_kg as yieldDm2PerKg,
        yield_efficiency_pct as yieldEfficiencyPct, merma_dm2 as mermaDm2, merma_pct as mermaPct,
        unit_cost_per_dm2 as unitCostPerDm2, has_variance_alert as hasVarianceAlert,
        started_at as startedAt, completed_at as completedAt, notes, created_by as createdBy,
        created_at as createdAt, updated_at as updatedAt
       FROM tannery_batches
       WHERE tenant_id = ? AND id = ?`
    )
    .get(params.tenantId, params.id) as TanneryBatchRow | undefined

  if (!row) return null

  const consumptions = db
    .prepare(
      `SELECT
        id, tenant_id as tenantId, batch_id as batchId, chemical_id as chemicalId,
        chemical_code as chemicalCode, chemical_name as chemicalName, stage_name as stageName,
        unit, recipe_percentage as recipePercentage, theoretical_qty_kg as theoreticalQtyKg,
        actual_qty_kg as actualQtyKg, variance_kg as varianceKg, variance_pct as variancePct,
        max_allowed_variance_pct as maxAllowedVariancePct, unit_cost as unitCost,
        theoretical_cost as theoreticalCost, actual_cost as actualCost,
        requires_approval as requiresApproval, approval_status as approvalStatus,
        approved_by as approvedBy, approved_at as approvedAt,
        approval_signature as approvalSignature, justification,
        created_at as createdAt, updated_at as updatedAt
       FROM tannery_batch_consumptions
       WHERE batch_id = ?
       ORDER BY chemical_name ASC`
    )
    .all(params.id) as TanneryBatchConsumptionRow[]

  const outputs = db
    .prepare(
      `SELECT
        id, tenant_id as tenantId, batch_id as batchId, batch_folio as batchFolio,
        output_folio as outputFolio, leather_sku as leatherSku, leather_name as leatherName,
        calibre_mm as calibreMm, color, finish_type as finishType, quality_grade as qualityGrade,
        hides_count as hidesCount, output_dm2 as outputDm2, allocated_cost_total as allocatedCostTotal,
        unit_cost_per_dm2 as unitCostPerDm2, production_material_id as productionMaterialId,
        synced_to_footwear_warehouse as syncedToFootwearWarehouse, available_dm2 as availableDm2,
        consumed_by_cutting_dm2 as consumedByCuttingDm2, notes, created_at as createdAt,
        updated_at as updatedAt
       FROM tannery_outputs
       WHERE batch_id = ?
       ORDER BY quality_grade ASC`
    )
    .all(params.id) as TanneryOutputRow[]

  return {
    ...row,
    hasVarianceAlert: Boolean(row.hasVarianceAlert),
    consumptions: consumptions.map((c) => ({
      ...c,
      requiresApproval: Boolean(c.requiresApproval)
    })),
    outputs: outputs.map((o) => ({
      ...o,
      syncedToFootwearWarehouse: Boolean(o.syncedToFootwearWarehouse)
    }))
  }
}

export type CreateTanneryBatchInput = {
  tenantId: string
  batchFolio?: string
  rawType: 'piel_cruda_salada' | 'piel_fresca' | 'wet_blue' | 'crust'
  supplierName: string
  originRastro?: string | null
  hidesCount: number
  inputWeightKg: number
  rawCostPerKg: number
  recipeId: string
  drumCode: string
  targetColor?: string
  targetCalibreMm?: string
  targetFinish?: string
  notes?: string | null
  createdBy?: string | null
}

export function createTanneryBatch(input: CreateTanneryBatchInput): TanneryBatchRow {
  const db = getDb()
  const id = uuidv4()
  const now = new Date().toISOString()
  const folio = input.batchFolio?.trim().toUpperCase() || nextBatchFolio(db, input.tenantId)

  const recipe = getTanneryRecipe({ tenantId: input.tenantId, id: input.recipeId })
  if (!recipe) throw new Error('Receta maestra de tenería no encontrada.')

  const rawTotalCost = round2(input.inputWeightKg * input.rawCostPerKg)
  const laborCost = round2(input.inputWeightKg * (recipe.estimatedLaborCostPerKg || 4.5))
  const overheadCost = round2(input.inputWeightKg * (recipe.estimatedOverheadPerKg || 2.0))
  const expectedOutputDm2 = round2(input.inputWeightKg * recipe.expectedYieldDm2PerKg)

  let theoreticalChemicalsCost = 0

  const tx = db.transaction(() => {
    // 1. Insertar lote principal
    db.prepare(
      `INSERT INTO tannery_batches (
        id, tenant_id, batch_folio, raw_type, supplier_name, origin_rastro,
        hides_count, input_weight_kg, raw_cost_per_kg, raw_total_cost,
        recipe_id, recipe_code, recipe_name, drum_code, target_color,
        target_calibre_mm, target_finish, current_stage, status,
        theoretical_chemicals_cost, actual_chemicals_cost, labor_cost,
        overhead_cost, total_batch_cost, expected_yield_dm2_per_kg,
        expected_output_dm2, actual_output_dm2, yield_dm2_per_kg,
        yield_efficiency_pct, merma_dm2, merma_pct, unit_cost_per_dm2,
        has_variance_alert, started_at, notes, created_by, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'recepcion_crudo', 'in_progress',
        0, 0, ?, ?, ?, ?, ?, 0, 0, 100, 0, 0, 0, 0, ?, ?, ?, ?, ?
      )`
    ).run(
      id,
      input.tenantId,
      folio,
      input.rawType,
      input.supplierName.trim(),
      input.originRastro || null,
      input.hidesCount,
      input.inputWeightKg,
      input.rawCostPerKg,
      rawTotalCost,
      recipe.id,
      recipe.code,
      recipe.name,
      input.drumCode || 'TAMBOR-01',
      input.targetColor || 'Tabaco Crazy',
      input.targetCalibreMm || recipe.targetCalibreMm,
      input.targetFinish || recipe.targetLeatherType,
      laborCost,
      overheadCost,
      rawTotalCost + laborCost + overheadCost,
      recipe.expectedYieldDm2PerKg,
      expectedOutputDm2,
      now,
      input.notes || null,
      input.createdBy || null,
      now,
      now
    )

    // 2. Pre-calcular consumos teóricos basados en la receta maestra (% sobre kg de piel)
    const insCons = db.prepare(
      `INSERT INTO tannery_batch_consumptions (
        id, tenant_id, batch_id, chemical_id, chemical_code, chemical_name,
        stage_name, unit, recipe_percentage, theoretical_qty_kg, actual_qty_kg,
        variance_kg, variance_pct, max_allowed_variance_pct, unit_cost,
        theoretical_cost, actual_cost, requires_approval, approval_status,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, 0, 'auto_approved', ?, ?)`
    )

    for (const item of recipe.items || []) {
      const chem = db
        .prepare('SELECT unit, unit_cost FROM tannery_chemicals WHERE tenant_id = ? AND id = ?')
        .get(input.tenantId, item.chemicalId) as any
      const unitCost = Number(chem?.unitCost || 0)
      const theoreticalQty = round4((input.inputWeightKg * item.percentageOnHideWeight) / 100)
      const theoCost = round2(theoreticalQty * unitCost)
      theoreticalChemicalsCost += theoCost

      insCons.run(
        uuidv4(),
        input.tenantId,
        id,
        item.chemicalId,
        item.chemicalCode,
        item.chemicalName,
        item.stageName,
        chem?.unit || 'kg',
        item.percentageOnHideWeight,
        theoreticalQty,
        theoreticalQty, // Inicialmente igual al teórico hasta que el operario registre el consumo real
        recipe.maxVariancePct ?? 5.0,
        unitCost,
        theoCost,
        theoCost,
        now,
        now
      )
    }

    // Actualizar costos teóricos en el lote
    const totalBatchCost = rawTotalCost + theoreticalChemicalsCost + laborCost + overheadCost
    db.prepare(
      `UPDATE tannery_batches
       SET theoretical_chemicals_cost = ?,
           actual_chemicals_cost = ?,
           total_batch_cost = ?
       WHERE tenant_id = ? AND id = ?`
    ).run(theoreticalChemicalsCost, theoreticalChemicalsCost, totalBatchCost, input.tenantId, id)
  })

  tx()
  const created = getTanneryBatch({ tenantId: input.tenantId, id })
  if (!created) throw new Error('Error al generar lote de tenería.')
  return created
}

// ----------------------------------------------------------------------------
// 4. CONTROL DE CONSUMOS QUÍMICOS TEÓRICO VS REAL Y BLOQUEO POR VARIANZA
// ----------------------------------------------------------------------------

export type RecordTanneryConsumptionsInput = {
  tenantId: string
  batchId: string
  consumptions: Array<{
    consumptionId: string
    actualQtyKg: number
    notes?: string
  }>
}

export function recordTanneryConsumptions(input: RecordTanneryConsumptionsInput): TanneryBatchRow {
  const db = getDb()
  const now = new Date().toISOString()
  let hasBlockAlert = false
  let totalActualChemCost = 0

  const tx = db.transaction(() => {
    for (const c of input.consumptions) {
      const row = db
        .prepare(
          'SELECT * FROM tannery_batch_consumptions WHERE tenant_id = ? AND id = ? AND batch_id = ?'
        )
        .get(input.tenantId, c.consumptionId, input.batchId) as any
      if (!row) continue

      const actualQty = Number(c.actualQtyKg) || 0
      const varianceKg = round4(actualQty - row.theoretical_qty_kg)
      const variancePct =
        row.theoretical_qty_kg > 0
          ? round2(((actualQty - row.theoretical_qty_kg) / row.theoretical_qty_kg) * 100)
          : 0
      const actualCost = round2(actualQty * row.unit_cost)
      totalActualChemCost += actualCost

      // Regla de negocio: Si la variación supera el límite permitido (ej. +5%), requiere autorización administrativa
      const exceeds = variancePct > Number(row.max_allowed_variance_pct || 5.0)
      if (exceeds && row.approval_status !== 'approved_remote') {
        hasBlockAlert = true
      }

      db.prepare(
        `UPDATE tannery_batch_consumptions
         SET actual_qty_kg = ?,
             variance_kg = ?,
             variance_pct = ?,
             actual_cost = ?,
             requires_approval = ?,
             approval_status = CASE
               WHEN ? = 1 AND approval_status <> 'approved_remote' THEN 'pending_supabase_approval'
               ELSE approval_status
             END,
             updated_at = ?,
             version = version + 1
         WHERE tenant_id = ? AND id = ?`
      ).run(
        actualQty,
        varianceKg,
        variancePct,
        actualCost,
        exceeds ? 1 : 0,
        exceeds ? 1 : 0,
        now,
        input.tenantId,
        c.consumptionId
      )

      // Descontar del inventario de químicos de tenería
      const qtyDiff = actualQty - (row.actual_qty_kg || 0)
      if (qtyDiff !== 0) {
        db.prepare(
          `UPDATE tannery_chemicals
           SET stock_on_hand = MAX(0, stock_on_hand - ?),
               updated_at = ?
           WHERE tenant_id = ? AND id = ?`
        ).run(qtyDiff, now, input.tenantId, row.chemical_id)
      }
    }

    // Actualizar estado general del lote
    const batch = db
      .prepare('SELECT * FROM tannery_batches WHERE tenant_id = ? AND id = ?')
      .get(input.tenantId, input.batchId) as any
    if (!batch) throw new Error('Lote de tenería no encontrado.')
    const totalCost = Number(batch.raw_total_cost) + totalActualChemCost + Number(batch.labor_cost) + Number(batch.overhead_cost)

    db.prepare(
      `UPDATE tannery_batches
       SET actual_chemicals_cost = ?,
           total_batch_cost = ?,
           has_variance_alert = ?,
           status = CASE WHEN ? = 1 THEN 'blocked_variance' ELSE status END,
           current_stage = CASE WHEN ? = 1 THEN 'bloqueado_variacion' ELSE current_stage END,
           updated_at = ?,
           version = version + 1
       WHERE tenant_id = ? AND id = ?`
    ).run(
      totalActualChemCost,
      totalCost,
      hasBlockAlert ? 1 : 0,
      hasBlockAlert ? 1 : 0,
      hasBlockAlert ? 1 : 0,
      now,
      input.tenantId,
      input.batchId
    )
  })

  tx()
  const updated = getTanneryBatch({ tenantId: input.tenantId, id: input.batchId })
  if (!updated) throw new Error('Error al registrar consumos químicos de tenería.')
  return updated
}

// ----------------------------------------------------------------------------
// 5. AUTORIZACIÓN ADMINISTRATIVA / REMOTA ANTE SOBRECONSUMO
// ----------------------------------------------------------------------------

export function approveTanneryVariance(params: {
  tenantId: string
  batchId: string
  consumptionId: string
  approvedBy: string
  justification: string
  signature?: string
}): TanneryBatchRow {
  const db = getDb()
  const now = new Date().toISOString()
  const sig = params.signature || `AUTH-APP-${Date.now().toString(36).toUpperCase()}`

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE tannery_batch_consumptions
       SET approval_status = 'approved_remote',
           approved_by = ?,
           approved_at = ?,
           approval_signature = ?,
           justification = ?,
           requires_approval = 0,
           updated_at = ?
       WHERE tenant_id = ? AND id = ? AND batch_id = ?`
    ).run(
      params.approvedBy,
      now,
      sig,
      params.justification,
      now,
      params.tenantId,
      params.consumptionId,
      params.batchId
    )

    // Si ya no quedan más consumos pendientes de aprobación en el lote, desbloquear el lote
    const pendingCount = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM tannery_batch_consumptions
           WHERE tenant_id = ? AND batch_id = ? AND approval_status = 'pending_supabase_approval'`
        )
        .get(params.tenantId, params.batchId) as any
    )?.c || 0

    if (pendingCount === 0) {
      db.prepare(
        `UPDATE tannery_batches
         SET status = 'in_progress',
             current_stage = 'acabado_medicion',
             has_variance_alert = 0,
             updated_at = ?
         WHERE tenant_id = ? AND id = ?`
      ).run(now, params.tenantId, params.batchId)
    }
  })

  tx()
  const updated = getTanneryBatch({ tenantId: params.tenantId, id: params.batchId })
  if (!updated) throw new Error('Error al autorizar variación de químicos.')
  return updated
}

// ----------------------------------------------------------------------------
// 6. MEDICIÓN DE SALIDA EN dm2, RENDIMIENTO (YIELD), MERMA Y SINCRONIZACIÓN
// ----------------------------------------------------------------------------

export type RecordTanneryOutputInput = {
  tenantId: string
  batchId: string
  leatherName: string
  calibreMm: string
  color: string
  finishType: string
  outputs: Array<{
    qualityGrade: 'primera' | 'segunda' | 'tercera' | 'retazo'
    hidesCount: number
    outputDm2: number
    notes?: string
  }>
  notes?: string | null
}

export function recordTanneryOutput(input: RecordTanneryOutputInput): TanneryBatchRow {
  const db = getDb()
  const now = new Date().toISOString()

  const batch = db
    .prepare('SELECT * FROM tannery_batches WHERE tenant_id = ? AND id = ?')
    .get(input.tenantId, input.batchId) as any
  if (!batch) throw new Error('Lote de tenería no encontrado.')

  const totalOutputDm2 = round2(
    input.outputs.reduce((sum, item) => sum + (Number(item.outputDm2) || 0), 0)
  )
  if (totalOutputDm2 <= 0) {
    throw new Error('La medición de decímetros cuadrados (dm2) debe ser mayor a 0.')
  }

  // Fórmulas de Rendimiento y Conversión
  const inputKg = Number(batch.input_weight_kg) || 1
  const expectedYield = Number(batch.expected_yield_dm2_per_kg) || 16.5
  const expectedOutputDm2 = Number(batch.expected_output_dm2) || round2(inputKg * expectedYield)

  const actualYieldDm2PerKg = round2(totalOutputDm2 / inputKg)
  const yieldEfficiencyPct = round2((actualYieldDm2PerKg / expectedYield) * 100)
  const mermaDm2 = Math.max(0, round2(expectedOutputDm2 - totalOutputDm2))
  const mermaPct = round2((mermaDm2 / expectedOutputDm2) * 100)

  // Costo Real Unitario por dm2 absorbido por el lote
  const totalBatchCost = Number(batch.total_batch_cost) || 0
  const realUnitCostPerDm2 = round4(totalBatchCost / totalOutputDm2)

  const tx = db.transaction(() => {
    // 1. Limpiar salidas previas si se está re-midiendo
    db.prepare('DELETE FROM tannery_outputs WHERE tenant_id = ? AND batch_id = ?').run(
      input.tenantId,
      input.batchId
    )

    const insOut = db.prepare(
      `INSERT INTO tannery_outputs (
        id, tenant_id, batch_id, batch_folio, output_folio, leather_sku,
        leather_name, calibre_mm, color, finish_type, quality_grade,
        hides_count, output_dm2, allocated_cost_total, unit_cost_per_dm2,
        production_material_id, synced_to_footwear_warehouse, available_dm2,
        consumed_by_cutting_dm2, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?, ?)`
    )

    let idx = 1
    for (const out of input.outputs) {
      const dm2 = Number(out.outputDm2) || 0
      if (dm2 <= 0) continue

      const outFolio = `${batch.batch_folio}-MED-${String(idx++).padStart(2, '0')}`
      const leatherSku = `PIEL-${input.color.toUpperCase().replace(/\s+/g, '-')}-${out.qualityGrade.toUpperCase()}`
      const allocatedCost = round2(dm2 * realUnitCostPerDm2)

      // 2. Crear o actualizar automáticamente en el Almacén de Insumos de Calzado (production_materials)
      // para que el área de corte de calzado pueda absorber la materia prima en dm2
      let prodMatId: string | null = null
      try {
        const mat = saveProductionMaterial({
          tenantId: input.tenantId,
          code: leatherSku,
          name: `${input.leatherName} (${input.color} · ${out.qualityGrade.toUpperCase()})`,
          category: 'corte',
          unit: 'dm2',
          color: input.color,
          costUnit: realUnitCostPerDm2,
          stockOnHand: dm2,
          notes: `Generado automáticamente por Tenería desde ${batch.batch_folio}. Rendimiento: ${actualYieldDm2PerKg} dm2/kg. Calibre: ${input.calibreMm}.`
        })
        prodMatId = mat.id
      } catch {
        // Fallback si no está disponible la tabla
      }

      insOut.run(
        uuidv4(),
        input.tenantId,
        input.batchId,
        batch.batch_folio,
        outFolio,
        leatherSku,
        input.leatherName,
        input.calibreMm,
        input.color,
        input.finishType,
        out.qualityGrade,
        out.hidesCount || 1,
        dm2,
        allocatedCost,
        realUnitCostPerDm2,
        prodMatId,
        dm2, // available_dm2
        out.notes || null,
        now,
        now
      )
    }

    // 3. Marcar lote de tenería como completado / terminado
    db.prepare(
      `UPDATE tannery_batches
       SET current_stage = 'terminado_liberado',
           status = 'completed',
           actual_output_dm2 = ?,
           yield_dm2_per_kg = ?,
           yield_efficiency_pct = ?,
           merma_dm2 = ?,
           merma_pct = ?,
           unit_cost_per_dm2 = ?,
           notes = COALESCE(?, notes),
           completed_at = ?,
           updated_at = ?,
           version = version + 1
       WHERE tenant_id = ? AND id = ?`
    ).run(
      totalOutputDm2,
      actualYieldDm2PerKg,
      yieldEfficiencyPct,
      mermaDm2,
      mermaPct,
      realUnitCostPerDm2,
      input.notes?.trim() || null,
      now,
      now,
      input.tenantId,
      input.batchId
    )
  })

  tx()
  const updated = getTanneryBatch({ tenantId: input.tenantId, id: input.batchId })
  if (!updated) throw new Error('Error al medir salida de piel.')
  return updated
}

// ----------------------------------------------------------------------------
// 7. KPIs Y RESUMEN GENERAL DE TENERÍA
// ----------------------------------------------------------------------------

export function getTanneryStats(params: { tenantId: string }): TanneryStatsSummary {
  const db = getDb()
  const tId = params.tenantId

  const activeBatches = (
    db.prepare("SELECT COUNT(*) as c FROM tannery_batches WHERE tenant_id = ? AND status = 'in_progress'").get(tId) as any
  )?.c || 0

  const blockedBatches = (
    db.prepare("SELECT COUNT(*) as c FROM tannery_batches WHERE tenant_id = ? AND status = 'blocked_variance'").get(tId) as any
  )?.c || 0

  const completedBatches = (
    db.prepare("SELECT COUNT(*) as c FROM tannery_batches WHERE tenant_id = ? AND status = 'completed'").get(tId) as any
  )?.c || 0

  const totals = db
    .prepare(
      `SELECT
        COALESCE(SUM(hides_count), 0) as totalHides,
        COALESCE(SUM(input_weight_kg), 0) as totalKg,
        COALESCE(SUM(actual_output_dm2), 0) as totalDm2,
        COALESCE(AVG(NULLIF(yield_dm2_per_kg, 0)), 0) as avgYield,
        COALESCE(AVG(NULLIF(yield_efficiency_pct, 0)), 100) as avgEff,
        COALESCE(AVG(merma_pct), 0) as avgMerma
       FROM tannery_batches
       WHERE tenant_id = ?`
    )
    .get(tId) as any

  const lowStockChem = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM tannery_chemicals
         WHERE tenant_id = ? AND is_active = 1 AND stock_on_hand <= min_stock`
      )
      .get(tId) as any
  )?.c || 0

  const pendingApprovals = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM tannery_batch_consumptions
         WHERE tenant_id = ? AND approval_status = 'pending_supabase_approval'`
      )
      .get(tId) as any
  )?.c || 0

  return {
    activeBatchesCount: activeBatches,
    blockedBatchesCount: blockedBatches,
    completedBatchesCount: completedBatches,
    totalHidesProcessed: Number(totals?.totalHides || 0),
    totalRawKgProcessed: round2(Number(totals?.totalKg || 0)),
    totalProducedDm2: round2(Number(totals?.totalDm2 || 0)),
    averageYieldDm2PerKg: round2(Number(totals?.avgYield || 0)),
    averageEfficiencyPct: round2(Number(totals?.avgEff || 100)),
    averageMermaPct: round2(Number(totals?.avgMerma || 0)),
    lowStockChemicalsCount: lowStockChem,
    pendingApprovalsCount: pendingApprovals
  }
}
