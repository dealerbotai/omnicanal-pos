import type Database from 'better-sqlite3'
import type { TransactionContext } from '../../../core/persistence/ports/data-provider.port'
import type {
  ITechnicalSheetsRepository,
  PersistTechnicalSheetRecord
} from '../../../core/persistence/ports/technical-sheets.repository.port'
import type {
  TechnicalSheetBomItem,
  TechnicalSheetIndirectCostItem,
  TechnicalSheetLaborItem,
  TechnicalSheetPartPhotos,
  TechnicalSheetRow,
  TechnicalSheetSpecifications
} from '../../../../shared/types/contracts/technical-sheets.contract'
import { isSqliteTx } from './sqlite-unit-of-work'

interface RawTechnicalSheetDbRow {
  id: string
  tenant_id: string
  product_id: string | null
  model_name: string
  folio: string
  project_name: string | null
  stage: string | null
  design_id: string | null
  customer_ref: string | null
  color_name: string | null
  line: string | null
  last_code: string | null
  gender: string | null
  photos_json: string | null
  specifications_json: string | null
  bom_items_json: string | null
  labor_items_json: string | null
  indirect_cost_items_json: string | null
  total_materials_cost_per_pair: number | null
  total_labor_cost_per_pair: number | null
  total_indirect_cost_per_pair: number | null
  realizo_name: string | null
  recibio_name: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function mapRowToTechnicalSheet(row: RawTechnicalSheetDbRow): TechnicalSheetRow {
  const photos = safeParseJson<TechnicalSheetPartPhotos>(row.photos_json, {})
  const specifications = safeParseJson<TechnicalSheetSpecifications>(row.specifications_json, {})
  const bomItems = safeParseJson<TechnicalSheetBomItem[]>(row.bom_items_json, [])
  const laborItems = safeParseJson<TechnicalSheetLaborItem[]>(row.labor_items_json, [])
  const indirectCostItems = safeParseJson<TechnicalSheetIndirectCostItem[]>(
    row.indirect_cost_items_json,
    []
  )

  return {
    id: row.id,
    tenantId: row.tenant_id,
    productId: row.product_id || null,
    modelName: row.model_name,
    folio: row.folio,
    projectName: row.project_name || null,
    stage: row.stage || null,
    designId: row.design_id || null,
    customerRef: row.customer_ref || null,
    colorName: row.color_name || null,
    line: row.line || null,
    lastCode: row.last_code || null,
    gender: row.gender || null,
    photos,
    specifications,
    bomItems,
    laborItems,
    indirectCostItems,
    totalMaterialsCostPerPair: Number(row.total_materials_cost_per_pair) || 0,
    totalLaborCostPerPair: Number(row.total_labor_cost_per_pair) || 0,
    totalIndirectCostPerPair: Number(row.total_indirect_cost_per_pair) || 0,
    realizoName: row.realizo_name || null,
    recibioName: row.recibio_name || null,
    notes: row.notes || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

/**
 * Adaptador SQLite para `ITechnicalSheetsRepository` (SRP / LSP / DIP).
 * Exclusivamente acceso SQL tipado con aislamiento estricto por `tenant_id`.
 */
export class SqliteTechnicalSheetsRepository implements ITechnicalSheetsRepository {
  constructor(private readonly resolveDb: () => Database.Database) {}

  private db(tx?: TransactionContext): Database.Database {
    return isSqliteTx(tx) ? tx.db : this.resolveDb()
  }

  public async list(params: { tenantId: string; search?: string }): Promise<TechnicalSheetRow[]> {
    const db = this.db()
    const search = params.search?.trim()
    const summaryCols = `id, tenant_id, product_id, model_name, folio, project_name, stage, design_id,
      customer_ref, color_name, line, last_code, gender,
      NULL as photos_json, NULL as specifications_json,
      bom_items_json, labor_items_json, indirect_cost_items_json,
      total_materials_cost_per_pair, total_labor_cost_per_pair, total_indirect_cost_per_pair,
      realizo_name, recibio_name, notes, created_at, updated_at`

    if (search) {
      const term = `%${search}%`
      const rows = db
        .prepare(
          `SELECT ${summaryCols} FROM product_technical_sheets
           WHERE tenant_id = ? AND (
             model_name LIKE ? OR
             folio LIKE ? OR
             project_name LIKE ? OR
             customer_ref LIKE ? OR
             color_name LIKE ?
           )
           ORDER BY model_name ASC`
        )
        .all(params.tenantId, term, term, term, term, term) as RawTechnicalSheetDbRow[]
      return rows.map(mapRowToTechnicalSheet)
    }

    const rows = db
      .prepare(
        `SELECT ${summaryCols} FROM product_technical_sheets
         WHERE tenant_id = ?
         ORDER BY model_name ASC`
      )
      .all(params.tenantId) as RawTechnicalSheetDbRow[]

    return rows.map(mapRowToTechnicalSheet)
  }

  public async getById(
    params: { tenantId: string; id: string },
    tx?: TransactionContext
  ): Promise<TechnicalSheetRow | null> {
    const row = this.db(tx)
      .prepare('SELECT * FROM product_technical_sheets WHERE tenant_id = ? AND id = ? LIMIT 1')
      .get(params.tenantId, params.id) as RawTechnicalSheetDbRow | undefined

    return row ? mapRowToTechnicalSheet(row) : null
  }

  public async getByModel(
    params: { tenantId: string; modelName: string },
    tx?: TransactionContext
  ): Promise<TechnicalSheetRow | null> {
    const trimmed = params.modelName.trim()
    const row = this.db(tx)
      .prepare(
        `SELECT * FROM product_technical_sheets
         WHERE tenant_id = ? AND LOWER(TRIM(model_name)) = LOWER(?)
         LIMIT 1`
      )
      .get(params.tenantId, trimmed) as RawTechnicalSheetDbRow | undefined

    return row ? mapRowToTechnicalSheet(row) : null
  }

  public async findLatestFolio(
    tenantId: string,
    tx?: TransactionContext
  ): Promise<string | null> {
    const row = this.db(tx)
      .prepare(
        `SELECT folio FROM product_technical_sheets
         WHERE tenant_id = ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(tenantId) as { folio: string } | undefined

    return row?.folio ?? null
  }

  public async upsert(
    record: PersistTechnicalSheetRecord,
    tx?: TransactionContext
  ): Promise<TechnicalSheetRow> {
    const db = this.db(tx)
    const photosJson = JSON.stringify(record.photos || {})
    const specsJson = JSON.stringify(record.specifications || {})
    const bomJson = JSON.stringify(record.bomItems || [])
    const laborJson = JSON.stringify(record.laborItems || [])
    const indirectJson = JSON.stringify(record.indirectCostItems || [])

    db.prepare(
      `INSERT INTO product_technical_sheets (
        id, tenant_id, product_id, model_name, folio, project_name, stage,
        design_id, customer_ref, color_name, line, last_code, gender,
        photos_json, specifications_json, bom_items_json, labor_items_json, indirect_cost_items_json,
        total_materials_cost_per_pair, total_labor_cost_per_pair, total_indirect_cost_per_pair,
        realizo_name, recibio_name, notes, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?, ?
      )
      ON CONFLICT(id) DO UPDATE SET
        product_id = excluded.product_id,
        model_name = excluded.model_name,
        folio = excluded.folio,
        project_name = excluded.project_name,
        stage = excluded.stage,
        design_id = excluded.design_id,
        customer_ref = excluded.customer_ref,
        color_name = excluded.color_name,
        line = excluded.line,
        last_code = excluded.last_code,
        gender = excluded.gender,
        photos_json = excluded.photos_json,
        specifications_json = excluded.specifications_json,
        bom_items_json = excluded.bom_items_json,
        labor_items_json = excluded.labor_items_json,
        indirect_cost_items_json = excluded.indirect_cost_items_json,
        total_materials_cost_per_pair = excluded.total_materials_cost_per_pair,
        total_labor_cost_per_pair = excluded.total_labor_cost_per_pair,
        total_indirect_cost_per_pair = excluded.total_indirect_cost_per_pair,
        realizo_name = excluded.realizo_name,
        recibio_name = excluded.recibio_name,
        notes = excluded.notes,
        updated_at = excluded.updated_at
      WHERE product_technical_sheets.tenant_id = excluded.tenant_id`
    ).run(
      record.id,
      record.tenantId,
      record.productId,
      record.modelName,
      record.folio,
      record.projectName,
      record.stage,
      record.designId,
      record.customerRef,
      record.colorName,
      record.line,
      record.lastCode,
      record.gender,
      photosJson,
      specsJson,
      bomJson,
      laborJson,
      indirectJson,
      record.totalMaterialsCostPerPair,
      record.totalLaborCostPerPair,
      record.totalIndirectCostPerPair,
      record.realizoName,
      record.recibioName,
      record.notes,
      record.timestamp,
      record.timestamp
    )

    const saved = await this.getById({ tenantId: record.tenantId, id: record.id }, tx)
    if (!saved) {
      throw new Error('No se pudo recuperar la ficha técnica guardada.')
    }
    return saved
  }

  public async delete(
    params: { tenantId: string; id: string },
    tx?: TransactionContext
  ): Promise<{ success: boolean; id: string }> {
    const res = this.db(tx)
      .prepare('DELETE FROM product_technical_sheets WHERE tenant_id = ? AND id = ?')
      .run(params.tenantId, params.id)
    return { success: res.changes > 0, id: params.id }
  }

  public async findMaterialStockOnHand(
    params: { tenantId: string; materialId?: string | null; materialCode?: string | null },
    tx?: TransactionContext
  ): Promise<number> {
    const db = this.db(tx)
    if (params.materialId) {
      const row = db
        .prepare(
          'SELECT stock_on_hand FROM production_materials WHERE tenant_id = ? AND id = ? LIMIT 1'
        )
        .get(params.tenantId, params.materialId) as { stock_on_hand: number } | undefined
      if (row) return Number(row.stock_on_hand) || 0
    }
    if (params.materialCode && params.materialCode.trim()) {
      const row = db
        .prepare(
          'SELECT stock_on_hand FROM production_materials WHERE tenant_id = ? AND LOWER(code) = LOWER(?) LIMIT 1'
        )
        .get(params.tenantId, params.materialCode.trim()) as { stock_on_hand: number } | undefined
      if (row) return Number(row.stock_on_hand) || 0
    }
    return 0
  }
}
