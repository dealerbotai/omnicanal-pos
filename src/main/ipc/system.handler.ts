import { BrowserWindow, dialog } from 'electron'
import fs from 'fs'
import path from 'path'
import * as XLSX from 'xlsx'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import type {
  ExcelWorkbookInfo,
  PredefinedExcelFile
} from '../../shared/types/contracts/platform.contract'
import { openExcelViewerWindow } from '../app/window'
import { registerModularIpcHandler } from '../core/ipc/create-ipc-handler'
import { resolvePlatformService } from '../modules/platform/platform.service'
import { resolveTenantId, resolveWarehouseId } from '../security/auth'
import { syncQueueToSupabase } from '../services/cloud-sync.service'

function readExcelWorkbookSheet(params: { filePath: string; sheetName?: string }): ExcelWorkbookInfo {
  const filePath = params?.filePath
  if (!filePath || !fs.existsSync(filePath)) {
    return {
      ok: false,
      filePath: filePath || '',
      fileName: '',
      fileSize: 0,
      sheetNames: [],
      error: 'El archivo especificado no existe o la ruta no es accesible.'
    }
  }

  const stat = fs.statSync(filePath)
  const fileName = path.basename(filePath)

  if (!params.sheetName) {
    const wbMeta = XLSX.readFile(filePath, { bookSheets: true })
    const sheetNames = wbMeta.SheetNames
    const firstSheet = sheetNames[0] || 'Hoja1'
    const wb = XLSX.readFile(filePath, { sheets: [firstSheet] })
    const sheet = wb.Sheets[firstSheet]
    const rawRows = sheet
      ? (XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) as any[][])
      : []
    const headers = (rawRows[0] || []).map((h, i) => String(h || `Columna ${i + 1}`).trim())
    const rows = rawRows.slice(1)

    return {
      ok: true,
      filePath,
      fileName,
      fileSize: stat.size,
      sheetNames,
      activeSheetData: {
        sheetName: firstSheet,
        headers,
        rows,
        totalRows: rows.length,
        totalCols: headers.length
      }
    }
  }

  const sheetName = params.sheetName
  const wb = XLSX.readFile(filePath, { sheets: [sheetName] })
  const sheet = wb.Sheets[sheetName]
  const rawRows = sheet
    ? (XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) as any[][])
    : []
  const headers = (rawRows[0] || []).map((h, i) => String(h || `Columna ${i + 1}`).trim())
  const rows = rawRows.slice(1)

  return {
    ok: true,
    filePath,
    fileName,
    fileSize: stat.size,
    sheetNames: [],
    activeSheetData: {
      sheetName,
      headers,
      rows,
      totalRows: rows.length,
      totalCols: headers.length
    }
  }
}

export function registerSystemHandlers(): void {
  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.system.getTenantContext,
      tenantScoped: false
    },
    async () => {
      const tenantId = resolveTenantId()
      const warehouseId = resolveWarehouseId(tenantId, 'main')
      const companyConfig = await resolvePlatformService().system.getCompanyConfig(tenantId)
      return {
        tenantId,
        warehouseId,
        roleType: 'mixed' as const,
        companyName: companyConfig.companyName,
        logoDataUrl: companyConfig.logoDataUrl
      }
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.system.health,
      tenantScoped: false
    },
    async () => ({ ok: true, version: '0.2.4' })
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.system.stats,
      permission: 'home.view'
    },
    (params) => resolvePlatformService().system.getStats(params.tenantId)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.system.getCompanyConfig,
      requireSession: true
    },
    (params) => resolvePlatformService().system.getCompanyConfig(params.tenantId)
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.system.saveCompanyConfig,
      permission: 'config.view',
      mutation: {
        module: 'system',
        action: 'COMPANYCONFIG_SAVE',
        operation: 'UPDATE',
        resolveEntityId: (p) => p?.tenantId
      }
    },
    async (params) => {
      const saved = await resolvePlatformService().system.saveCompanyConfig(params)
      if (params.tenantId && params.tenantId !== 'system') {
        syncQueueToSupabase({ tenantId: params.tenantId, forceFull: true }).catch(() => {})
      }
      return saved
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.system.pickImageDataUrl,
      permission: 'config.view',
      tenantScoped: false
    },
    async (_params, event) => {
      const owner = BrowserWindow.fromWebContents(event.sender) ?? undefined
      const res = await dialog.showOpenDialog(owner as BrowserWindow, {
        title: 'Seleccionar Logotipo de la Empresa',
        properties: ['openFile'],
        filters: [
          {
            name: 'Imágenes (PNG, JPG, WEBP, SVG)',
            extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg']
          }
        ]
      })
      if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
        return { ok: false, canceled: true }
      }
      const filePath = res.filePaths[0]
      const ext = path.extname(filePath).toLowerCase().replace('.', '')
      const mime =
        ext === 'svg'
          ? 'image/svg+xml'
          : ext === 'png'
            ? 'image/png'
            : ext === 'webp'
              ? 'image/webp'
              : 'image/jpeg'
      const buf = fs.readFileSync(filePath)
      const dataUrl = `data:${mime};base64,${buf.toString('base64')}`
      return {
        ok: true,
        dataUrl,
        filename: path.basename(filePath)
      }
    }
  )

  registerModularIpcHandler<{ filePath?: string }>(
    {
      channel: IPC_CHANNELS.system.openExcelViewerWindow,
      tenantScoped: false
    },
    async (params) => {
      openExcelViewerWindow(params?.filePath)
      return { ok: true }
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.system.selectExcelFileDialog,
      tenantScoped: false
    },
    async (_params, event) => {
      const owner = BrowserWindow.fromWebContents(event.sender) ?? undefined
      const res = await dialog.showOpenDialog(owner as BrowserWindow, {
        title: 'Seleccionar Archivo de Hoja de Cálculo (Excel / CSV)',
        properties: ['openFile'],
        filters: [
          {
            name: 'Libros de Excel (*.xlsx, *.xls, *.csv)',
            extensions: ['xlsx', 'xls', 'csv']
          },
          { name: 'Todos los Archivos', extensions: ['*'] }
        ]
      })
      if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
        return { ok: false, canceled: true }
      }
      return { ok: true, canceled: false, filePath: res.filePaths[0] }
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.system.selectQdfFileDialog,
      tenantScoped: false
    },
    async (_params, event) => {
      const owner = BrowserWindow.fromWebContents(event.sender) ?? undefined
      const res = await dialog.showOpenDialog(owner as BrowserWindow, {
        title: 'Importar diseño de Label Matrix (.qdf)',
        properties: ['openFile'],
        filters: [
          { name: 'Diseños Label Matrix (*.qdf)', extensions: ['qdf'] },
          { name: 'Todos los Archivos', extensions: ['*'] }
        ]
      })
      if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
        return { ok: false, canceled: true }
      }
      return { ok: true, canceled: false, filePath: res.filePaths[0] }
    }
  )

  registerModularIpcHandler(
    {
      channel: IPC_CHANNELS.system.getPredefinedExcelFiles,
      tenantScoped: false
    },
    async (): Promise<PredefinedExcelFile[]> => {
      const candidates = [
        {
          name: 'Barranca Boots Consolidado (166 Hojas)',
          path: 'C:\\Users\\gela6\\Downloads\\Barranca_Boots_Consolidado.xlsx',
          description:
            'Pedidos de clientes, 3,196 facturas/remisiones COREM, tabulador de destajos LFT, avances de planta y piochas.'
        },
        {
          name: 'Inventario Materiales Octubre 2026',
          path: 'C:\\Users\\gela6\\Downloads\\INVENTARIO  MATERIALES 2026 OCT.xlsx',
          description:
            'Catálogo de materias primas e insumos industriales de calzado con precios y clasificaciones.'
        }
      ]

      const found: PredefinedExcelFile[] = []
      for (const c of candidates) {
        if (fs.existsSync(c.path)) {
          const stat = fs.statSync(c.path)
          found.push({
            name: c.name,
            path: c.path,
            size: stat.size,
            description: c.description
          })
        }
      }
      return found
    }
  )

  registerModularIpcHandler<{ filePath: string; sheetName?: string }, ExcelWorkbookInfo>(
    {
      channel: IPC_CHANNELS.system.parseExcelFile,
      tenantScoped: false
    },
    async (params) => {
      try {
        return readExcelWorkbookSheet(params)
      } catch (err: any) {
        return {
          ok: false,
          filePath: params?.filePath || '',
          fileName: '',
          fileSize: 0,
          sheetNames: [],
          error: `Error al leer archivo Excel: ${err?.message || String(err)}`
        }
      }
    }
  )
}
