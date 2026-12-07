import { BrowserWindow, dialog } from 'electron'
import fs from 'fs'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'

type SaveCsvPayload = { filename: string; csv: string; title?: string }

function safeFileName(name: string): string {
  const base = (name || 'export').replace(/[\\/:*?"<>|]+/g, '-').trim()
  return base.toLowerCase().endsWith('.csv') ? base : `${base}.csv`
}

export function registerExportHandlers(): void {
  registerModularIpcHandler<SaveCsvPayload>(
    {
      channel: IPC_CHANNELS.exportData.saveCsv,
      permission: 'reports.export',
      tenantScoped: false
    },
    async (payload, event) => {
      if (!payload || typeof payload.csv !== 'string') {
        throw new Error('No hay datos para exportar')
      }

      const owner = BrowserWindow.fromWebContents(event.sender) ?? undefined
      const suggested = safeFileName(payload.filename)
      const result = await dialog.showSaveDialog(owner as BrowserWindow, {
        title: payload.title || 'Exportar CSV',
        defaultPath: suggested,
        filters: [{ name: 'CSV', extensions: ['csv'] }]
      })

      if (result.canceled || !result.filePath) return { ok: false, canceled: true }

      fs.writeFileSync(result.filePath, '\uFEFF' + payload.csv, 'utf8')
      return { ok: true, path: result.filePath }
    }
  )
}
