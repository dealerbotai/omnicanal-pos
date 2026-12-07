import { BrowserWindow, dialog } from 'electron'
import fs from 'fs'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolveChannelsAndReportsService } from '../modules/channels/channels-and-reports.service'

export function registerChannelHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.channels.list,
      permission: 'channels.view'
    },
    (params) => resolveChannelsAndReportsService().channels.list(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.channels.save,
      permission: 'channels.manage',
      warehouseFields: ['warehouseId'],
      mutation: {
        module: 'channels',
        action: 'SAVE',
        operation: 'UPDATE',
        resolveEntityId: (params, result) => result?.id ?? params?.id
      }
    },
    (params) => resolveChannelsAndReportsService().channels.save(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.channels.remove,
      permission: 'channels.manage',
      mutation: {
        module: 'channels',
        action: 'REMOVE',
        operation: 'DELETE',
        tombstoneTable: 'sales_channels',
        resolveEntityId: (params) => params?.id
      }
    },
    (params) => resolveChannelsAndReportsService().channels.remove(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.channels.testConnection,
      permission: 'channels.manage'
    },
    (params) => resolveChannelsAndReportsService().channels.testConnection(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.channels.syncNow,
      permission: 'channels.manage'
    },
    (params) => resolveChannelsAndReportsService().channels.syncNow(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.channels.exportMetaCatalogCsv,
      permission: 'reports.export',
      warehouseFields: ['warehouseId']
    },
    (params) => resolveChannelsAndReportsService().channels.exportMetaCatalogCsv(params)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.channels.saveMetaCatalogFile,
      permission: 'reports.export',
      warehouseFields: ['warehouseId']
    },
    async (params, event) => {
      const catalog =
        await resolveChannelsAndReportsService().channels.exportMetaCatalogCsv(params)

      const owner = BrowserWindow.fromWebContents(event.sender) ?? undefined
      const result = await dialog.showSaveDialog(owner as BrowserWindow, {
        title: 'Guardar Catálogo para Facebook e Instagram (Meta Commerce)',
        defaultPath: catalog.filename,
        filters: [{ name: 'CSV para Catálogo de Meta', extensions: ['csv'] }]
      })

      if (result.canceled || !result.filePath) return { ok: false, canceled: true }

      fs.writeFileSync(result.filePath, '\uFEFF' + catalog.csv, 'utf8')
      return {
        ok: true,
        path: result.filePath,
        rowCount: catalog.rowCount,
        filename: catalog.filename
      }
    }
  )
}
