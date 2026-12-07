/**
 * Fachada de compatibilidad retroactiva para `technical-sheets.repo.ts`.
 * La lógica de dominio reside en `src/shared/domain/technical-sheets`, el caso de uso en
 * `src/main/modules/technical-sheets/technical-sheets.service.ts` y el adaptador SQLite en
 * `src/main/db/providers/sqlite/sqlite-technical-sheets.repository.ts`.
 */
import { resolveTechnicalSheetsService } from '../../modules/technical-sheets/technical-sheets.service'
import type {
  ExplodeTechnicalSheetParams,
  SaveTechnicalSheetInput
} from '../../../shared/types/contracts/technical-sheets.contract'

export function listTechnicalSheets(params: { tenantId: string; search?: string }) {
  return resolveTechnicalSheetsService().list(params)
}

export function getTechnicalSheetById(params: { tenantId: string; id: string }) {
  return resolveTechnicalSheetsService().getById(params)
}

export function getTechnicalSheetByModel(params: { tenantId: string; modelName: string }) {
  return resolveTechnicalSheetsService().getByModel(params)
}

export function saveTechnicalSheet(input: SaveTechnicalSheetInput) {
  return resolveTechnicalSheetsService().save(input)
}

export function deleteTechnicalSheet(params: { tenantId: string; id: string }) {
  return resolveTechnicalSheetsService().delete(params)
}

export function explodeMaterials(params: ExplodeTechnicalSheetParams) {
  return resolveTechnicalSheetsService().explodeMaterials(params)
}
