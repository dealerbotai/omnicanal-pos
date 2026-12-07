import type {
  ExplodedMaterialItem,
  MaterialExplosionReport,
  TechnicalSheetBomItem,
  TechnicalSheetIndirectCostItem,
  TechnicalSheetLaborItem
} from '../../types/contracts/technical-sheets.contract'

/**
 * Motor puro de costeo de Ficha Técnica y Explosión de Materiales BOM (SRP / DIP).
 * Garantiza paridad matemática exacta entre la vista de captura React y el backend.
 */

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100
const round4 = (n: number): number => Math.round((Number(n) || 0) * 10000) / 10000

export function calculateBomItemCostPerPair(params: {
  consumptionPerPair?: number | null
  unitCost?: number | null
  wastePercentage?: number | null
}): number {
  const qty = Number(params.consumptionPerPair) || 0
  const cost = Number(params.unitCost) || 0
  const waste = Number(params.wastePercentage) || 0
  return round2(qty * cost * (1 + waste / 100))
}

export interface NormalizedTechnicalSheetCosting {
  bomItems: TechnicalSheetBomItem[]
  laborItems: TechnicalSheetLaborItem[]
  indirectCostItems: TechnicalSheetIndirectCostItem[]
  totalMaterialsCostPerPair: number
  totalLaborCostPerPair: number
  totalIndirectCostPerPair: number
  totalCombinedCostPerPair: number
}

export function calculateTechnicalSheetCosting(
  rawBomItems?: ReadonlyArray<TechnicalSheetBomItem> | null,
  rawLaborItems?: ReadonlyArray<TechnicalSheetLaborItem> | null,
  rawIndirectCostItems?: ReadonlyArray<TechnicalSheetIndirectCostItem> | null
): NormalizedTechnicalSheetCosting {
  let totalMaterialsCostPerPair = 0
  const bomItems: TechnicalSheetBomItem[] = (rawBomItems || []).map((item) => {
    const totalCostPerPair = calculateBomItemCostPerPair(item)
    totalMaterialsCostPerPair = round2(totalMaterialsCostPerPair + totalCostPerPair)
    return {
      ...item,
      consumptionPerPair: Number(item.consumptionPerPair) || 0,
      unitCost: Number(item.unitCost) || 0,
      wastePercentage: Number(item.wastePercentage) || 0,
      totalCostPerPair
    }
  })

  let totalLaborCostPerPair = 0
  const laborItems: TechnicalSheetLaborItem[] = (rawLaborItems || []).map((item) => {
    const costPerPair = round2(Number(item.costPerPair) || 0)
    totalLaborCostPerPair = round2(totalLaborCostPerPair + costPerPair)
    return {
      ...item,
      costPerPair
    }
  })

  let totalIndirectCostPerPair = 0
  const indirectCostItems: TechnicalSheetIndirectCostItem[] = (rawIndirectCostItems || []).map(
    (item) => {
      const costPerPair = round2(Number(item.costPerPair) || 0)
      totalIndirectCostPerPair = round2(totalIndirectCostPerPair + costPerPair)
      return {
        ...item,
        costPerPair
      }
    }
  )

  return {
    bomItems,
    laborItems,
    indirectCostItems,
    totalMaterialsCostPerPair,
    totalLaborCostPerPair,
    totalIndirectCostPerPair,
    totalCombinedCostPerPair: round2(
      totalMaterialsCostPerPair + totalLaborCostPerPair + totalIndirectCostPerPair
    )
  }
}

export function calculateMaterialExplosion(params: {
  modelName: string
  folio: string
  pairsCount: number
  bomItems: ReadonlyArray<TechnicalSheetBomItem>
  resolveStockOnHand: (item: TechnicalSheetBomItem) => number
}): MaterialExplosionReport {
  const pairs = Math.max(1, Number(params.pairsCount) || 1)
  const materials: ExplodedMaterialItem[] = []
  let totalProjectedCost = 0
  let shortageCount = 0

  for (const item of params.bomItems || []) {
    const qtyPerPair = Number(item.consumptionPerPair) || 0
    const waste = Number(item.wastePercentage) || 0
    const requiredQuantity = round4(qtyPerPair * pairs * (1 + waste / 100))
    const unitCost = Number(item.unitCost) || 0
    const lineCost = round2(requiredQuantity * unitCost)
    const stockOnHand = Number(params.resolveStockOnHand(item)) || 0
    const deficit = round4(Math.max(0, requiredQuantity - stockOnHand))
    const status: 'available' | 'deficit' = deficit > 0 ? 'deficit' : 'available'

    if (deficit > 0) shortageCount++
    totalProjectedCost = round2(totalProjectedCost + lineCost)

    materials.push({
      materialId: item.materialId || null,
      materialCode: item.materialCode,
      description: item.description,
      category: item.category || 'General',
      unit: item.unit,
      consumptionPerPair: qtyPerPair,
      requiredQuantity,
      stockOnHand,
      deficit,
      status,
      unitCost,
      totalProjectedCost: lineCost
    })
  }

  return {
    modelName: params.modelName,
    folio: params.folio,
    pairsCount: pairs,
    totalItemsCount: materials.length,
    shortageItemsCount: shortageCount,
    totalProjectedCost: round2(totalProjectedCost),
    materials
  }
}
