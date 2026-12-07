import type { IChannelsAndReportsRepository } from '../../../core/persistence/ports/channels-and-reports.repository.port'
import { importCsvFb } from '../../importers/csv-fb-importer'
import { importQdfAsTemplate } from '../../importers/qdf-importer'
import { getAdminMultiTenantDashboard } from '../../repositories/admin-dashboard.repo'
import {
  exportMetaCatalog,
  getChannelById,
  listChannels,
  removeChannel,
  saveChannel
} from '../../repositories/channels.repo'
import {
  executeDynamicLabelQuery,
  getLabelTemplateById,
  listLabelTemplates,
  removeLabelTemplate,
  saveLabelTemplate
} from '../../repositories/label-templates.repo'
import { reportsOverview } from '../../repositories/reports.repo'

export class SqliteChannelsAndReportsRepository implements IChannelsAndReportsRepository {
  public readonly channels: IChannelsAndReportsRepository['channels'] = {
    list: async (params) => listChannels(params),
    getById: async (params) => getChannelById(params),
    save: async (params) => saveChannel(params),
    remove: async (params) => removeChannel(params),
    exportMetaCatalogCsv: async (params) => exportMetaCatalog(params)
  }

  public readonly labels: IChannelsAndReportsRepository['labels'] = {
    templatesList: async (params) => listLabelTemplates(params),
    templateGet: async (params) => getLabelTemplateById(params),
    templateSave: async (params) => saveLabelTemplate(params),
    templateRemove: async (params) => removeLabelTemplate(params),
    importQdf: async (params) => importQdfAsTemplate(params),
    executeQuery: async (params) => executeDynamicLabelQuery(params)
  }

  public readonly importer: IChannelsAndReportsRepository['importer'] = {
    runCsvFb: async (params) => importCsvFb(params)
  }

  public readonly reports: IChannelsAndReportsRepository['reports'] = {
    overview: async (params) => reportsOverview(params)
  }

  public readonly adminDashboard: IChannelsAndReportsRepository['adminDashboard'] = {
    getOverview: async () => getAdminMultiTenantDashboard()
  }
}
