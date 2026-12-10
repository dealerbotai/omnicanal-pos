import { app, BrowserWindow, clipboard, dialog, nativeImage } from 'electron'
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
      let buf: Buffer = fs.readFileSync(filePath)
      // Comprimir/redimensionar imágenes raster > 256 KB para no inflar tenants.settings
      if (ext !== 'svg' && buf.length > 256 * 1024) {
        try {
          const img = nativeImage.createFromBuffer(buf)
          if (!img.isEmpty()) {
            const size = img.getSize()
            const maxDim = 600
            const resized =
              size.width > maxDim || size.height > maxDim
                ? img.resize(
                    size.width >= size.height ? { width: maxDim } : { height: maxDim }
                  )
                : img
            const compressed = ext === 'png' ? resized.toPNG() : resized.toJPEG(82)
            if (compressed.length > 0 && compressed.length < buf.length) {
              buf = compressed
            }
          }
        } catch {
          // Conservar buffer original si nativeImage no soporta el formato (ej. webp en ciertos entornos)
        }
      }
      const dataUrl = `data:${mime};base64,${buf.toString('base64')}`
      return {
        ok: true,
        dataUrl,
        filename: path.basename(filePath)
      }
    }
  )

  registerModularIpcHandler<{ includeImage?: boolean; includeText?: boolean }>(
    {
      channel: IPC_CHANNELS.system.readClipboard,
      requireSession: true,
      tenantScoped: false
    },
    async (params) => {
      const includeText = params?.includeText !== false
      const includeImage = params?.includeImage !== false
      const text = includeText ? clipboard.readText() || '' : ''
      let imageDataUrl: string | null = null

      if (includeImage) {
        try {
          const img = clipboard.readImage()
          if (!img.isEmpty()) {
            const size = img.getSize()
            const maxDim = 1000
            const resized =
              size.width > maxDim || size.height > maxDim
                ? img.resize(
                    size.width >= size.height ? { width: maxDim } : { height: maxDim }
                  )
                : img
            const pngBuf = resized.toPNG()
            if (pngBuf.length > 0) {
              imageDataUrl = `data:image/png;base64,${pngBuf.toString('base64')}`
            }
          }
        } catch {
          imageDataUrl = null
        }
      }

      return {
        ok: true,
        text,
        imageDataUrl
      }
    }
  )

  registerModularIpcHandler<{ filePath?: string }>(
    {
      channel: IPC_CHANNELS.system.openExcelViewerWindow,
      requireSession: true,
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
      requireSession: true,
      tenantScoped: false
    },
    async (_params, event) => {
      const owner = BrowserWindow.fromWebContents(event.sender) ?? undefined
      const res = await dialog.showOpenDialog(owner as BrowserWindow, {
        title: 'Seleccionar Archivo de Hoja de Cálculo (Excel / CSV)',
        properties: ['openFile'],
        filters: [
          {
            name: 'Libros de Excel (*.xlsx, *.xlsm, *.xls, *.csv)',
            extensions: ['xlsx', 'xlsm', 'xls', 'csv']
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
      requireSession: true,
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
      requireSession: true,
      tenantScoped: false
    },
    async (): Promise<PredefinedExcelFile[]> => {
      const downloadsDir = app.getPath('downloads')
      const cwd = process.cwd()
      const candidates = [
        {
          name: 'Barranca Boots Consolidado (166 Hojas)',
          paths: [
            path.join(cwd, 'Consolidado_Barranca_Boots.xlsx'),
            path.join(downloadsDir, 'Barranca_Boots_Consolidado.xlsx')
          ],
          description:
            'Pedidos de clientes, 3,196 facturas/remisiones COREM, tabulador de destajos LFT, avances de planta y piochas.'
        },
        {
          name: 'Inventario Materiales Octubre 2026',
          paths: [
            path.join(cwd, 'INVENTARIO  MATERIALES 2026 OCT.xlsx'),
            path.join(downloadsDir, 'INVENTARIO  MATERIALES 2026 OCT.xlsx')
          ],
          description:
            'Catálogo de materias primas e insumos industriales de calzado con precios y clasificaciones.'
        }
      ]

      const found: PredefinedExcelFile[] = []
      for (const c of candidates) {
        const hitPath = c.paths.find((p) => fs.existsSync(p))
        if (hitPath) {
          const stat = fs.statSync(hitPath)
          found.push({
            name: c.name,
            path: hitPath,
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
      requireSession: true,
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
