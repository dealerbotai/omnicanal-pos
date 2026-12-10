import { useEffect, useState, useMemo, useRef } from 'react'
import {
  FileSpreadsheet,
  FolderOpen,
  Search,
  Copy,
  Download,
  RefreshCw,
  Layers,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  FileCheck,
  AlertCircle,
  TableProperties
} from 'lucide-react'
import type { ExcelSheetData, PredefinedExcelFile } from '@shared/types/pos-api'
import { TrafficLights } from '../components/ui/TrafficLights'

export function ExcelViewerStandalonePage() {
  const [currentFilePath, setCurrentFilePath] = useState<string>('')
  const [fileName, setFileName] = useState<string>('')
  const [fileSize, setFileSize] = useState<number>(0)
  const [sheetNames, setSheetNames] = useState<string[]>([])
  const [activeSheetName, setActiveSheetName] = useState<string>('')
  const [activeSheetData, setActiveSheetData] = useState<ExcelSheetData | null>(null)

  const [loading, setLoading] = useState<boolean>(false)
  const [loadingSheet, setLoadingSheet] = useState<boolean>(false)
  const [error, setError] = useState<string>('')
  const [copiedNotice, setCopiedNotice] = useState<string>('')

  const [predefinedFiles, setPredefinedFiles] = useState<PredefinedExcelFile[]>([])
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [currentPage, setCurrentPage] = useState<number>(1)
  const [pageSize, setPageSize] = useState<number>(250)

  const searchInputRef = useRef<HTMLInputElement>(null)
  const sheetTabsRef = useRef<HTMLDivElement>(null)

  // Cargar lista de archivos predefinidos al montar
  useEffect(() => {
    window.posApi?.system?.getPredefinedExcelFiles?.().then((files) => {
      setPredefinedFiles(files || [])
      // Cargar automáticamente el primer archivo disponible (Consolidado de Barranca Boots)
      if (files && files.length > 0 && !currentFilePath) {
        void loadWorkbook(files[0].path)
      }
    }).catch(() => {})

    // Escucha de carga de archivo enviada desde Electron Main
    let cleanup: (() => void) | undefined
    try {
      cleanup = window.posApi?.on?.('pos:excel:load-file', (_e, path: string) => {
        if (path) void loadWorkbook(path)
      })
    } catch (err) {
      console.warn('pos:excel:load-file listener registration ignored:', err)
    }
    return () => cleanup?.()
  }, [])

  // Atajos de teclado Ctrl+O y Ctrl+F
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        void handlePickFile()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  async function loadWorkbook(filePath: string) {
    if (!filePath) return
    setLoading(true)
    setError('')
    try {
      const res = await window.posApi.system.parseExcelFile({ filePath })
      if (!res.ok) {
        setError(res.error || 'No se pudo leer el archivo.')
        return
      }
      setCurrentFilePath(res.filePath)
      setFileName(res.fileName)
      setFileSize(res.fileSize)
      setSheetNames(res.sheetNames || [])

      if (res.activeSheetData) {
        setActiveSheetName(res.activeSheetData.sheetName)
        setActiveSheetData(res.activeSheetData)
      } else if (res.sheetNames && res.sheetNames.length > 0) {
        void switchSheet(filePath, res.sheetNames[0])
      }
      setCurrentPage(1)
      setSearchQuery('')
    } catch (err: any) {
      setError(err?.message || 'Error al procesar el libro de Excel.')
    } finally {
      setLoading(false)
    }
  }

  async function switchSheet(filePath: string, sheetName: string) {
    if (!filePath || !sheetName) return
    setLoadingSheet(true)
    setActiveSheetName(sheetName)
    try {
      const res = await window.posApi.system.parseExcelFile({ filePath, sheetName })
      if (res.ok && res.activeSheetData) {
        setActiveSheetData(res.activeSheetData)
      }
      setCurrentPage(1)
      setSearchQuery('')
    } catch (err: any) {
      setError(err?.message || `Error al cargar la hoja ${sheetName}`)
    } finally {
      setLoadingSheet(false)
    }
  }

  async function handlePickFile() {
    try {
      const res = await window.posApi.system.selectExcelFileDialog()
      if (res.ok && res.filePath) {
        void loadWorkbook(res.filePath)
      }
    } catch (err: any) {
      setError(err?.message || 'Error al abrir diálogo de selección')
    }
  }

  // Filtrado reactivo en memoria de filas de la hoja actual
  const filteredRows = useMemo(() => {
    if (!activeSheetData?.rows) return []
    const q = searchQuery.toLowerCase().trim()
    if (!q) return activeSheetData.rows

    return activeSheetData.rows.filter((row) =>
      row.some((cell) => cell !== null && cell !== undefined && String(cell).toLowerCase().includes(q))
    )
  }, [activeSheetData?.rows, searchQuery])

  // Paginación eficiente para hojas con miles de renglones
  const paginatedRows = useMemo(() => {
    if (pageSize === -1) return filteredRows
    const start = (currentPage - 1) * pageSize
    return filteredRows.slice(start, start + pageSize)
  }, [filteredRows, currentPage, pageSize])

  const totalPages = pageSize === -1 ? 1 : Math.ceil(filteredRows.length / pageSize) || 1

  function getExcelColumnLabel(colIndex: number): string {
    let label = ''
    let n = colIndex
    while (n >= 0) {
      label = String.fromCharCode((n % 26) + 65) + label
      n = Math.floor(n / 26) - 1
    }
    return label
  }

  function formatBytes(bytes: number): string {
    if (bytes === 0) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`
  }

  function handleCopyTSV() {
    if (!activeSheetData) return
    const lines: string[] = []
    lines.push(activeSheetData.headers.join('\t'))
    for (const r of filteredRows) {
      lines.push(r.map((c) => (c === null || c === undefined ? '' : String(c).replace(/\t|\n/g, ' '))).join('\t'))
    }
    navigator.clipboard.writeText(lines.join('\n')).then(() => {
      setCopiedNotice('¡Tabla copiada al portapapeles! Puedes pegarla directamente en Excel (Ctrl+V).')
      setTimeout(() => setCopiedNotice(''), 4000)
    })
  }

  function handleDownloadCSV() {
    if (!activeSheetData) return
    const lines: string[] = []
    lines.push(activeSheetData.headers.map((h) => `"${String(h).replace(/"/g, '""')}"`).join(','))
    for (const r of filteredRows) {
      lines.push(
        r
          .map((c) => {
            if (c === null || c === undefined) return '""'
            return `"${String(c).replace(/"/g, '""')}"`
          })
          .join(',')
      )
    }
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${fileName.replace(/\.[^/.]+$/, '')}_${activeSheetName}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex flex-col h-screen bg-slate-950 text-slate-100 font-sans select-text">
      {/* HEADER SUPERIOR MULTITAREA */}
      <header data-window-drag="true" className="bg-slate-900 border-b border-slate-800 px-4 py-2.5 shrink-0 flex flex-wrap items-center justify-between gap-3 shadow-md">
        <div className="flex items-center gap-3 min-w-0">
          <TrafficLights className="mr-1" />
          <div className="flex items-center gap-2 bg-emerald-950/80 border border-emerald-700/80 text-emerald-300 px-2.5 py-1 rounded-md shadow-xs shrink-0">
            <FileSpreadsheet size={16} className="text-emerald-400" />
            <span className="text-xs font-mono font-bold tracking-tight">EXCEL VIEWER</span>
            <span className="text-[10px] bg-emerald-800/80 text-emerald-100 px-1.5 py-0.2 rounded font-mono">
              3x3lmod3
            </span>
          </div>

          <div className="min-w-0 truncate">
            <h1 className="text-xs font-bold text-white truncate flex items-center gap-2">
              <span>{fileName || 'Sin archivo seleccionado'}</span>
              {fileSize > 0 && (
                <span className="text-[10px] font-mono font-normal text-slate-400">
                  ({formatBytes(fileSize)})
                </span>
              )}
            </h1>
            <p className="text-[10px] text-slate-400 truncate font-mono">
              {currentFilePath || 'Ventana independiente para consulta paralela mientras operas el sistema principal.'}
            </p>
          </div>
        </div>

        {/* BOTONES DE ACCIÓN Y APERTURA */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handlePickFile}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition-colors shadow-sm cursor-pointer"
            title="Abrir cualquier archivo Excel (.xlsx, .xls, .csv) de tu equipo (Ctrl+O)"
          >
            <FolderOpen size={14} />
            <span>Abrir Archivo...</span>
          </button>

          <button
            type="button"
            onClick={handleCopyTSV}
            disabled={!activeSheetData || filteredRows.length === 0}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40"
            title="Copiar datos filtrados al portapapeles con formato de tabla para Excel"
          >
            <Copy size={13} />
            <span className="hidden sm:inline">Copiar a Portapapeles</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadCSV}
            disabled={!activeSheetData || filteredRows.length === 0}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40"
            title="Exportar hoja activa en archivo CSV"
          >
            <Download size={13} />
            <span className="hidden sm:inline">Exportar CSV</span>
          </button>
        </div>
      </header>

      {/* ACCESOS DIRECTOS A ARCHIVOS CONSOLIDADOS */}
      {predefinedFiles.length > 0 && (
        <div className="bg-slate-900/60 border-b border-slate-800/80 px-4 py-1.5 flex items-center gap-2 overflow-x-auto text-[11px] shrink-0">
          <span className="text-slate-400 font-semibold uppercase text-[10px] tracking-wider shrink-0 flex items-center gap-1">
            <TableProperties size={12} className="text-emerald-400" /> Archivos Rápidos:
          </span>
          {predefinedFiles.map((pf) => (
            <button
              key={pf.path}
              type="button"
              onClick={() => void loadWorkbook(pf.path)}
              className={`px-2 py-0.5 rounded border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                currentFilePath === pf.path
                  ? 'bg-emerald-950/80 border-emerald-700 text-emerald-200 font-semibold shadow-xs'
                  : 'bg-slate-800/80 hover:bg-slate-700/80 border-slate-700 text-slate-300'
              }`}
              title={`${pf.path}\n${pf.description}`}
            >
              {pf.name}
            </button>
          ))}
        </div>
      )}

      {/* BARRA DE HERRAMIENTAS Y BÚSQUEDA */}
      <div className="bg-slate-900/90 border-b border-slate-800 px-4 py-2 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value)
                setCurrentPage(1)
              }}
              placeholder={`Filtrar en ${activeSheetName || 'esta hoja'} (Ctrl+F)...`}
              className="w-full bg-slate-950 border border-slate-700 rounded-md pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500 font-sans"
            />
          </div>
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('')
                setCurrentPage(1)
              }}
              className="text-xs text-slate-400 hover:text-white px-1.5 py-1 rounded bg-slate-800"
            >
              Limpiar
            </button>
          )}
        </div>

        {/* METADATOS Y PAGINACIÓN */}
        <div className="flex items-center gap-3 text-xs text-slate-300">
          {activeSheetData && (
            <div className="flex items-center gap-2 font-mono text-[11px] bg-slate-800/70 border border-slate-700/80 px-2.5 py-1 rounded">
              <span className="text-emerald-400 font-bold">
                {filteredRows.length.toLocaleString('es-MX')}
              </span>
              <span className="text-slate-400">
                {filteredRows.length === activeSheetData.totalRows
                  ? 'filas'
                  : `de ${activeSheetData.totalRows.toLocaleString('es-MX')} filas`}
              </span>
              <span className="text-slate-600">•</span>
              <span className="text-slate-400">{activeSheetData.totalCols} cols</span>
            </div>
          )}

          {/* Selector de Tamaño de Página */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-slate-400">Mostrar:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value))
                setCurrentPage(1)
              }}
              className="bg-slate-950 border border-slate-700 text-white rounded px-2 py-1 text-xs focus:outline-none focus:border-emerald-500 font-mono"
            >
              <option value={100}>100</option>
              <option value={250}>250</option>
              <option value={500}>500</option>
              <option value={1000}>1000</option>
              <option value={-1}>Todas</option>
            </select>
          </div>

          {/* Controles de Paginación */}
          {pageSize !== -1 && totalPages > 1 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCurrentPage(1)}
                disabled={currentPage === 1}
                className="p-1 rounded hover:bg-slate-800 disabled:opacity-30 text-slate-300 cursor-pointer"
                title="Primera página"
              >
                <ChevronsLeft size={14} />
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="p-1 rounded hover:bg-slate-800 disabled:opacity-30 text-slate-300 cursor-pointer"
                title="Página anterior"
              >
                <ChevronLeft size={14} />
              </button>
              <span className="font-mono text-[11px] px-1.5 text-slate-200">
                {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="p-1 rounded hover:bg-slate-800 disabled:opacity-30 text-slate-300 cursor-pointer"
                title="Página siguiente"
              >
                <ChevronRight size={14} />
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage(totalPages)}
                disabled={currentPage === totalPages}
                className="p-1 rounded hover:bg-slate-800 disabled:opacity-30 text-slate-300 cursor-pointer"
                title="Última página"
              >
                <ChevronsRight size={14} />
              </button>
            </div>
          )}
        </div>
      </div>

      {copiedNotice && (
        <div className="bg-emerald-950 border-b border-emerald-800 text-emerald-200 px-4 py-1.5 text-xs flex items-center gap-2">
          <FileCheck size={14} className="text-emerald-400 shrink-0" />
          <span>{copiedNotice}</span>
        </div>
      )}

      {error && (
        <div className="bg-rose-950 border-b border-rose-800 text-rose-200 px-4 py-2 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle size={15} className="text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError('')}
            className="text-xs text-rose-400 hover:text-white underline cursor-pointer"
          >
            Descartar
          </button>
        </div>
      )}

      {/* ÁREA DE CONTENIDO / TABLA DE EXCEL */}
      <main className="flex-1 overflow-auto bg-slate-950 relative">
        {loading || loadingSheet ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 z-20 gap-3">
            <RefreshCw size={28} className="animate-spin text-emerald-500" />
            <p className="text-xs text-slate-300 font-mono">
              {loading ? 'Cargando libro de cálculo...' : `Procesando hoja "${activeSheetName}"...`}
            </p>
          </div>
        ) : null}

        {activeSheetData && activeSheetData.headers.length > 0 ? (
          <table data-table-exempt className="w-full text-xs border-collapse font-sans">
            <thead className="sticky top-0 bg-slate-900 border-b-2 border-slate-700 z-10 shadow-xs">
              {/* FILA DE LETRAS DE EXCEL (A, B, C...) */}
              <tr className="bg-slate-950 border-b border-slate-800 text-[10px] font-mono text-slate-500 select-none">
                <th className="w-12 text-center py-0.5 px-1 bg-slate-900 border-r border-slate-800">
                  #
                </th>
                {activeSheetData.headers.map((_, colIdx) => (
                  <th
                    key={colIdx}
                    className="py-0.5 px-2 text-center border-r border-slate-800 font-medium font-mono"
                  >
                    {getExcelColumnLabel(colIdx)}
                  </th>
                ))}
              </tr>

              {/* FILA DE ENCABEZADOS DE LA HOJA */}
              <tr className="bg-slate-900 text-slate-200 font-semibold border-b border-slate-700">
                <th className="w-12 py-2 px-2 text-center font-mono text-[11px] text-slate-400 border-r border-slate-800">
                  Lin.
                </th>
                {activeSheetData.headers.map((h, colIdx) => (
                  <th
                    key={colIdx}
                    className="py-2 px-2.5 text-left border-r border-slate-800 whitespace-nowrap"
                  >
                    {h || `Col ${colIdx + 1}`}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-800/80 font-mono text-[11px]">
              {paginatedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={activeSheetData.headers.length + 1}
                    className="text-center py-16 text-slate-500 font-sans"
                  >
                    No se encontraron filas que coincidan con la búsqueda en esta hoja.
                  </td>
                </tr>
              ) : (
                paginatedRows.map((row, rIdx) => {
                  const globalRowIdx =
                    pageSize === -1
                      ? rIdx + 1
                      : (currentPage - 1) * pageSize + rIdx + 1
                  return (
                    <tr
                      key={rIdx}
                      className="hover:bg-slate-800/60 transition-colors group"
                    >
                      <td className="py-1 px-2 text-center text-slate-500 bg-slate-900/50 border-r border-slate-800 font-mono text-[10px] select-none">
                        {globalRowIdx}
                      </td>
                      {activeSheetData.headers.map((_, colIdx) => {
                        const cellVal = row[colIdx]
                        const isNum =
                          typeof cellVal === 'number' ||
                          (typeof cellVal === 'string' &&
                            cellVal.trim() !== '' &&
                            !isNaN(Number(cellVal)) &&
                            !cellVal.includes('-') &&
                            !cellVal.includes('/'))
                        return (
                          <td
                            key={colIdx}
                            className={`py-1 px-2.5 border-r border-slate-800/60 whitespace-nowrap truncate max-w-xs ${
                              isNum ? 'text-right font-mono text-emerald-300' : 'text-slate-200'
                            }`}
                            title={cellVal === null || cellVal === undefined ? '' : String(cellVal)}
                          >
                            {cellVal === null || cellVal === undefined ? (
                              <span className="text-slate-700 font-sans">—</span>
                            ) : (
                              String(cellVal)
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-center p-8 text-slate-400 gap-3">
            <FileSpreadsheet size={48} className="text-slate-600 stroke-[1.5]" />
            <h3 className="text-base font-bold text-slate-200">
              {fileName ? 'Hoja sin datos tabulares' : 'Ningún archivo de Excel cargado'}
            </h3>
            <p className="text-xs text-slate-400 max-w-md">
              Selecciona uno de los archivos consolidados en la barra superior o haz clic en{' '}
              <strong className="text-emerald-400">Abrir Archivo...</strong> para examinar cualquier libro de tu computadora.
            </p>
          </div>
        )}
      </main>

      {/* BARRA INFERIOR DE PESTAÑAS DE HOJAS (ESTILO EXCEL NATIVO) */}
      <footer className="bg-slate-900 border-t border-slate-800 flex items-center justify-between px-2 h-10 shrink-0 text-xs shadow-inner">
        {/* BOTONES DE HOJAS / SHEETS */}
        <div
          ref={sheetTabsRef}
          className="flex items-center gap-1 overflow-x-auto flex-1 h-full py-1 pr-4 no-scrollbar"
        >
          <div className="flex items-center gap-1 shrink-0 px-2 font-mono text-[10px] text-slate-500 uppercase font-semibold">
            <Layers size={13} className="text-emerald-400" />
            <span>Hojas ({sheetNames.length}):</span>
          </div>

          {sheetNames.map((sn) => {
            const isActive = sn === activeSheetName
            return (
              <button
                key={sn}
                type="button"
                onClick={() => void switchSheet(currentFilePath, sn)}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-t-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border-t border-x ${
                  isActive
                    ? 'bg-slate-950 border-emerald-600 text-emerald-300 shadow-sm border-b-2 border-b-slate-950'
                    : 'bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
                title={`Cambiar a hoja: ${sn}`}
              >
                <span>{sn}</span>
              </button>
            )
          })}
        </div>

        {/* INDICADOR LATERAL DE MODO */}
        <div className="flex items-center gap-2 pl-3 border-l border-slate-800 text-[11px] font-mono text-slate-400 shrink-0">
          <span className="hidden md:inline">Ventana Externa</span>
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" title="Ventana activa" />
        </div>
      </footer>
    </div>
  )
}
