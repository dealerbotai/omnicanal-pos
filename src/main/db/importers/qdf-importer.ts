import { saveLabelTemplate } from '../repositories/label-templates.repo'
import { parseQdfFile } from '../../services/qdf-parser'
import type { DynamicQueryConfig, QdfImportResult } from '@shared/types/labels.types'

export { parseQdfFile } from '../../services/qdf-parser'
export type { ParsedQdf } from '../../services/qdf-parser'

export function importQdfAsTemplate(params: { tenantId: string; filePath: string }): QdfImportResult {
  const parsed = parseQdfFile(params.filePath)
  const queryConfig: DynamicQueryConfig = {
    warehouseId: 'all',
    clearanceFilter: 'all',
    stockFilter: 'all',
    sortBy: 'sku_asc',
    limit: 100
  }
  const template = saveLabelTemplate({
    tenantId: params.tenantId,
    name: parsed.title,
    description: `Importado de Label Matrix${parsed.printer ? ` · ${parsed.printer}` : ''} · ${parsed.sourceFields.length} campos`,
    widthMm: parsed.widthMm,
    heightMm: parsed.heightMm,
    orientation: parsed.widthMm >= parsed.heightMm ? 'landscape' : 'portrait',
    elementsJson: JSON.stringify(parsed.elements),
    queryConfigJson: JSON.stringify(queryConfig)
  })
  return { template, ...parsed }
}
