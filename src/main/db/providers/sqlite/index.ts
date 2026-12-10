import { getDb } from '../../client'
import {
  hasDataProvider,
  registerDataProvider,
  type DataProviderContainer
} from '../../../core/persistence/provider-registry'
import { SqliteChannelsAndReportsRepository } from './sqlite-channels-and-reports.repository'
import { SqliteCommercialRepository } from './sqlite-commercial.repository'
import { SqliteOperationsRepository } from './sqlite-operations.repository'
import { SqlitePlatformRepository } from './sqlite-platform.repository'
import { SqliteProductionRepository } from './sqlite-production.repository'
import { SqliteSalesRepository } from './sqlite-sales.repository'
import { SqliteTechnicalSheetsRepository } from './sqlite-technical-sheets.repository'
import { SqliteSyncOutboxAdapter, SqliteUnitOfWork } from './sqlite-unit-of-work'

export function createSqliteDataProvider(): DataProviderContainer {
  return {
    kind: 'sqlite',
    unitOfWork: new SqliteUnitOfWork(getDb),
    syncOutbox: new SqliteSyncOutboxAdapter(getDb),
    sales: new SqliteSalesRepository(getDb),
    technicalSheets: new SqliteTechnicalSheetsRepository(getDb),
    production: new SqliteProductionRepository(),
    domainRepositories: {
      commercial: new SqliteCommercialRepository(),
      channelsAndReports: new SqliteChannelsAndReportsRepository(),
      operations: new SqliteOperationsRepository(),
      platform: new SqlitePlatformRepository(getDb)
    }
  }
}

export function ensureDefaultSqliteProviderRegistered(): void {
  if (!hasDataProvider('sqlite')) {
    registerDataProvider('sqlite', createSqliteDataProvider)
  }
}
