import { useState, useEffect, useMemo, useCallback } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  ChevronDown,
  ChevronUp,
  ChevronsDown,
  ChevronsUp,
  Copy,
  Database,
  Eye,
  EyeOff,
  FilePlus,
  FileUp,
  Flame,
  FolderOpen,
  HelpCircle,
  Image as ImageIcon,
  Italic,
  Layers,
  Lock,
  Minus,
  Printer,
  QrCode,
  RotateCw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Square,
  Tag,
  Trash2,
  Type,
  Unlock,
  ZoomIn,
  ZoomOut
} from 'lucide-react'
import { TENANT_ID, errMessage } from '../lib/helpers'
import { LabelCanvas, type RulerUnit } from '../components/labels/LabelCanvas'
import { LayerThumbnail } from '../components/labels/LabelRenderer'
import {
  DataCrosserModal,
  type SelectedRowItem
} from '../components/labels/DataCrosserModal'
import { BatchPrintModal } from '../components/labels/BatchPrintModal'
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Spinner
} from '../components/ui'
import type {
  DynamicLabelQueryResultRow,
  DynamicQueryConfig,
  LabelElement,
  LabelTemplateRecord
} from '@shared/types/labels.types'

const DATA_FIELDS = [
  { key: '', label: '— Sin enlace (Texto fijo) —' },
  { key: 'productName', label: '👟 Nombre de Calzado / Producto' },
  { key: 'sku', label: '🏷️ Código SKU' },
  { key: 'size', label: '📏 Talla (ej. 27.5)' },
  { key: 'color', label: '🎨 Color (ej. Canela, Negro)' },
  { key: 'effectivePrice', label: '💰 Precio Efectivo (Considera Remate)' },
  { key: 'salePrice', label: '💲 Precio Regular de Lista' },
  { key: 'clearancePrice', label: '🔥 Precio Castigado de Remate' },
  { key: 'barcode', label: '📊 Código de Barras' },
  { key: 'styleCode', label: '⭐ Código de Estilo Destacado (ej. 3954)' },
  { key: 'labelLine', label: '📋 Línea Técnica (ej. Piel Canela)' },
  { key: 'labelSubline', label: '📌 Sublínea / Colección' },
  { key: 'sizeRange', label: '📐 Corrida de Tallas (ej. 25 - 30)' },
  { key: 'materialUpper', label: '👞 Material Corte (Piel/Sintético)' },
  { key: 'materialLining', label: '🧵 Material Forro' },
  { key: 'materialSole', label: '🛡️ Material Suela' },
  { key: 'modelCode', label: '🔢 Código Modelo-Color (ej. 1C2779-019)' },
  { key: 'internalCode', label: '⬛ Código Interno (ej. 12815)' },
  { key: 'warehouseName', label: '🏬 Sucursal / Almacén' },
  { key: 'quantityAvailable', label: '📦 Existencia Disponible en Stock' }
]

const PRESET_SIZES = [
  { label: '50 × 30 mm (Calzado Eskinboots)', w: 50, h: 30 },
  { label: '70 × 35 mm (Estándar Retail)', w: 70, h: 35 },
  { label: '100 × 50 mm (Góndola / Exhibidor)', w: 100, h: 50 },
  { label: '38 × 25 mm (Joyería / Mini)', w: 38, h: 25 }
]

export function LabelDesignerPage() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Lista de plantillas guardadas en base de datos interna
  const [templates, setTemplates] = useState<LabelTemplateRecord[]>([])
  const [activeTemplateId, setActiveTemplateId] = useState<string>('')

  // Estado del lienzo de la etiqueta activa
  const [templateName, setTemplateName] = useState('Etiqueta Calzado 50x30 mm')
  const [templateDesc, setTemplateDesc] = useState('')
  const [widthMm, setWidthMm] = useState(50)
  const [heightMm, setHeightMm] = useState(30)
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>('landscape')
  const [elements, setElements] = useState<LabelElement[]>([])
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null)

  // Configuración de visualización y lienzo
  const [zoom, setZoom] = useState(1.8)
  const [snapGrid, setSnapGrid] = useState(true)
  const [showGrid, setShowGrid] = useState(true)
  const [rulerUnit, setRulerUnit] = useState<RulerUnit>('mm')

  const unitFactor = rulerUnit === 'cm' ? 10 : 1
  const unitStep = rulerUnit === 'cm' ? 0.05 : 0.5
  const fromMm = (mm: number): number => Number((mm / unitFactor).toFixed(3))
  const toMm = (value: number): number => Number((value * unitFactor).toFixed(3))

  // Cruce de datos dinámico por clics
  const [queryConfig, setQueryConfig] = useState<DynamicQueryConfig>({
    warehouseId: 'all',
    clearanceFilter: 'all',
    stockFilter: 'all',
    sortBy: 'name_asc',
    limit: 100
  })
  const [selectedRowsMap, setSelectedRowsMap] = useState<Map<string, SelectedRowItem>>(new Map())
  const [sampleRows, setSampleRows] = useState<DynamicLabelQueryResultRow[]>([])
  const [sampleIndex, setSampleIndex] = useState(0)
  const [companyLogoDataUrl, setCompanyLogoDataUrl] = useState<string>('')

  // Modales
  const [crosserOpen, setCrosserOpen] = useState(false)
  const [printOpen, setPrintOpen] = useState(false)
  const [samplePrintOpen, setSamplePrintOpen] = useState(false)
  const [saveAsOpen, setSaveAsOpen] = useState(false)
  const [saveAsName, setSaveAsName] = useState('')
  const [saveAsDesc, setSaveAsDesc] = useState('')
  const [savingTemplate, setSavingTemplate] = useState(false)
  const [importingQdf, setImportingQdf] = useState(false)

  // Cargar plantillas desde la base de datos interna
  const loadTemplates = useCallback(async (autoSelect = true) => {
    try {
      const list = await window.posApi.labels.templatesList({ tenantId: TENANT_ID })
      setTemplates(list || [])
      if (autoSelect && list && list.length > 0) {
        const def = list.find((t) => t.isDefault) || list[0]
        loadTemplateIntoDesigner(def)
      }
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }, [])

  // Cargar una plantilla al diseñador
  function loadTemplateIntoDesigner(t: LabelTemplateRecord) {
    setActiveTemplateId(t.id)
    setTemplateName(t.name)
    setTemplateDesc(t.description || '')
    setWidthMm(t.widthMm)
    setHeightMm(t.heightMm)
    setOrientation(t.orientation)
    try {
      const parsed = JSON.parse(t.elementsJson)
      setElements(Array.isArray(parsed) ? parsed : [])
    } catch {
      setElements([])
    }
    try {
      const qCfg = JSON.parse(t.queryConfigJson)
      if (qCfg) setQueryConfig(qCfg)
    } catch {
      // mantener default
    }
    setSelectedElementId(null)
  }

  // Ejecutar el cruce inicial de datos para tener muestras vivas en el lienzo
  const refreshSampleData = useCallback(async () => {
    try {
      const rows = await window.posApi.labels.executeQuery({
        tenantId: TENANT_ID,
        config: queryConfig
      })
      setSampleRows(rows || [])
      if (selectedRowsMap.size === 0 && rows && rows.length > 0) {
        // Inicializar con los primeros artículos si no hay selección
        const map = new Map<string, SelectedRowItem>()
        for (const r of rows.slice(0, 15)) {
          map.set(r.rowKey, { row: r, copies: 1 })
        }
        setSelectedRowsMap(map)
      }
    } catch (e) {
      console.error('Error al obtener datos de muestra:', e)
    }
  }, [queryConfig, selectedRowsMap.size])

  useEffect(() => {
    void loadTemplates(true)
    if (window.posApi.system?.getCompanyConfig) {
      window.posApi.system
        .getCompanyConfig({ tenantId: TENANT_ID })
        .then((cfg) => {
          if (cfg?.logoDataUrl) setCompanyLogoDataUrl(cfg.logoDataUrl)
        })
        .catch(() => {})
    }
  }, [loadTemplates])

  useEffect(() => {
    void refreshSampleData()
  }, [refreshSampleData])

  // El elemento seleccionado actualmente en el inspector
  const activeElement = useMemo(
    () => elements.find((e) => e.id === selectedElementId) || null,
    [elements, selectedElementId]
  )

  // Registro de muestra actual para el render en vivo en el lienzo
  const currentSample = useMemo(() => {
    const base = sampleRows[sampleIndex] || null
    if (!base && !companyLogoDataUrl) return null
    return {
      ...(base || {}),
      companyLogo: companyLogoDataUrl || undefined
    }
  }, [sampleRows, sampleIndex, companyLogoDataUrl])

  // Total de etiquetas listas para imprimir
  const totalLabelsToPrint = useMemo(() => {
    let sum = 0
    for (const it of selectedRowsMap.values()) {
      sum += it.copies
    }
    return sum
  }, [selectedRowsMap])

  // Métodos de manipulación de elementos
  function addElement(type: LabelElement['type'], extraProps: Partial<LabelElement> = {}) {
    const id = `el-${Date.now()}`
    let newEl: LabelElement

    switch (type) {
      case 'text':
        newEl = {
          id,
          type: 'text',
          name: extraProps.field ? `Campo: ${extraProps.field}` : 'Texto Fijo',
          x: 2,
          y: 2,
          width: 30,
          height: 4,
          fontFamily: 'Arial',
          fontSize: 8,
          fontWeight: 'normal',
          textAlign: 'left',
          color: '#000000',
          staticText: extraProps.field ? '' : 'Texto nuevo',
          ...extraProps
        }
        break

      case 'barcode':
        newEl = {
          id,
          type: 'barcode',
          name: 'Código de Barras',
          x: 2,
          y: heightMm - 10,
          width: widthMm - 4,
          height: 8,
          field: 'barcode',
          staticText: '1C2779R8S4',
          barcodeType: 'code128',
          showHumanReadable: true,
          color: '#000000',
          ...extraProps
        }
        break

      case 'qr':
        newEl = {
          id,
          type: 'qr',
          name: 'Código QR',
          x: 2,
          y: 2,
          width: 12,
          height: 12,
          field: 'sku',
          staticText: 'ESKINBOOTS',
          color: '#000000',
          ...extraProps
        }
        break

      case 'inverted_block':
        newEl = {
          id,
          type: 'inverted_block',
          name: 'Bloque Invertido',
          x: widthMm - 8,
          y: 1,
          width: 7,
          height: heightMm - 2,
          field: 'internalCode',
          staticText: '12815',
          fontFamily: 'Impact',
          fontSize: 9,
          fontWeight: 'bold',
          backgroundColor: '#000000',
          invertedTextColor: '#ffffff',
          borderRadius: 0.6,
          rotation: 90,
          ...extraProps
        }
        break

      case 'badge':
        newEl = {
          id,
          type: 'badge',
          name: 'Insignia Remate',
          x: 2,
          y: 1,
          width: 18,
          height: 4.5,
          staticText: '★ REMATE ★',
          badgeTone: 'danger',
          backgroundColor: '#dc2626',
          color: '#ffffff',
          fontSize: 7,
          fontWeight: 'bold',
          borderRadius: 0.8,
          ...extraProps
        }
        break

      case 'rect':
        newEl = {
          id,
          type: 'rect',
          name: 'Rectángulo',
          x: 1,
          y: 1,
          width: widthMm - 2,
          height: heightMm - 2,
          borderColor: '#000000',
          borderWidth: 0.4,
          borderRadius: 1,
          backgroundColor: 'none',
          ...extraProps
        }
        break

      case 'line':
        newEl = {
          id,
          type: 'line',
          name: 'Línea Divisoria',
          x: 1,
          y: 8,
          width: widthMm - 2,
          height: 0.4,
          borderColor: '#000000',
          borderWidth: 0.4,
          ...extraProps
        }
        break

      case 'image':
        newEl = {
          id,
          type: 'image',
          name: 'Imagen / Logotipo',
          x: 2,
          y: 2,
          width: 14,
          height: 10,
          imageUrl: companyLogoDataUrl || '',
          imageFit: 'contain',
          borderRadius: 0,
          ...extraProps
        }
        break

      default:
        return
    }

    setElements((prev) => [...prev, newEl])
    setSelectedElementId(newEl.id)
  }

  function updateActiveElement(partial: Partial<LabelElement>) {
    if (!selectedElementId) return
    setElements((prev) =>
      prev.map((el) => (el.id === selectedElementId ? { ...el, ...partial } : el))
    )
  }

  function rotateActiveElement(deg: number) {
    if (!activeElement) return
    const currentRot = activeElement.rotation || 0
    if (currentRot === deg) return
    const wasQuarter = currentRot === 90 || currentRot === 270
    const isQuarter = deg === 90 || deg === 270

    if (wasQuarter !== isQuarter) {
      // Al girar 90° o 270°, intercambiamos ancho y alto del selector para que el borde del selector
      // coincida 1:1 con el bloque girado y permita pegarlo exactamente a cualquier orilla (0 mm).
      const cx = activeElement.x + activeElement.width / 2
      const cy = activeElement.y + activeElement.height / 2
      const nextW = Math.max(1, Math.min(widthMm, activeElement.height))
      const nextH = Math.max(1, Math.min(heightMm, activeElement.width))
      const nextX = Math.round(Math.max(0, Math.min(widthMm - nextW, cx - nextW / 2)) * 10) / 10
      const nextY = Math.round(Math.max(0, Math.min(heightMm - nextH, cy - nextH / 2)) * 10) / 10
      updateActiveElement({
        rotation: deg,
        width: nextW,
        height: nextH,
        x: nextX,
        y: nextY
      })
    } else {
      updateActiveElement({ rotation: deg })
    }
  }

  function swapActiveElementDimensions() {
    if (!activeElement) return
    const cx = activeElement.x + activeElement.width / 2
    const cy = activeElement.y + activeElement.height / 2
    const nextW = Math.max(1, Math.min(widthMm, activeElement.height))
    const nextH = Math.max(1, Math.min(heightMm, activeElement.width))
    const nextX = Math.round(Math.max(0, Math.min(widthMm - nextW, cx - nextW / 2)) * 10) / 10
    const nextY = Math.round(Math.max(0, Math.min(heightMm - nextH, cy - nextH / 2)) * 10) / 10
    updateActiveElement({
      width: nextW,
      height: nextH,
      x: nextX,
      y: nextY
    })
  }

  async function handlePickImageForElement() {
    if (!activeElement) return
    try {
      const res = await window.posApi.system.pickImageDataUrl()
      if (!res.canceled && res.dataUrl) {
        updateActiveElement({
          imageUrl: res.dataUrl,
          field: undefined,
          name: res.filename ? `Img: ${res.filename}` : activeElement.name
        })
      }
    } catch (e) {
      setError(errMessage(e))
    }
  }

  function deleteActiveElement() {
    if (!selectedElementId) return
    setElements((prev) => prev.filter((el) => el.id !== selectedElementId))
    setSelectedElementId(null)
  }

  function duplicateActiveElement() {
    if (!activeElement) return
    const dup: LabelElement = {
      ...activeElement,
      id: `el-${Date.now()}`,
      name: `${activeElement.name} (Copia)`,
      x: Math.min(widthMm - activeElement.width, activeElement.x + 2),
      y: Math.min(heightMm - activeElement.height, activeElement.y + 2)
    }
    setElements((prev) => [...prev, dup])
    setSelectedElementId(dup.id)
  }

  function moveLayer(id: string, direction: 'front' | 'back' | 'up' | 'down') {
    setElements((prev) => {
      const idx = prev.findIndex((e) => e.id === id)
      if (idx === -1) return prev
      const item = prev[idx]
      const copy = prev.filter((e) => e.id !== id)

      if (direction === 'front') {
        return [...copy, item]
      }
      if (direction === 'back') {
        return [item, ...copy]
      }
      if (direction === 'up') {
        const nextIdx = Math.min(copy.length, idx + 1)
        const res = [...copy]
        res.splice(nextIdx, 0, item)
        return res
      }
      if (direction === 'down') {
        const nextIdx = Math.max(0, idx - 1)
        const res = [...copy]
        res.splice(nextIdx, 0, item)
        return res
      }
      return prev
    })
  }

  function toggleLayerVisibility(id: string, e?: React.MouseEvent) {
    e?.stopPropagation()
    setElements((prev) =>
      prev.map((el) => (el.id === id ? { ...el, hidden: !el.hidden } : el))
    )
  }

  function toggleLayerLock(id: string, e?: React.MouseEvent) {
    e?.stopPropagation()
    setElements((prev) =>
      prev.map((el) => (el.id === id ? { ...el, locked: !el.locked } : el))
    )
  }

  function alignElement(alignment: 'left' | 'center-h' | 'right' | 'top' | 'center-v' | 'bottom') {
    if (!selectedElementId) return
    setElements((prev) =>
      prev.map((el) => {
        if (el.id !== selectedElementId || el.locked) return el
        if (alignment === 'left') return { ...el, x: 0 }
        if (alignment === 'center-h') return { ...el, x: Math.round(((widthMm - el.width) / 2) * 10) / 10 }
        if (alignment === 'right') return { ...el, x: Math.round((widthMm - el.width) * 10) / 10 }
        if (alignment === 'top') return { ...el, y: 0 }
        if (alignment === 'center-v') return { ...el, y: Math.round(((heightMm - el.height) / 2) * 10) / 10 }
        if (alignment === 'bottom') return { ...el, y: Math.round((heightMm - el.height) * 10) / 10 }
        return el
      })
    )
  }

  // Guardar plantilla internamente en SQLite
  async function handleSaveTemplate(customName?: string, customDesc?: string) {
    setSavingTemplate(true)
    setError('')
    try {
      const name = customName || templateName
      const desc = customDesc != null ? customDesc : templateDesc
      const saved = await window.posApi.labels.templateSave({
        tenantId: TENANT_ID,
        id: customName ? null : activeTemplateId || null,
        name,
        description: desc,
        widthMm,
        heightMm,
        orientation,
        elementsJson: JSON.stringify(elements),
        queryConfigJson: JSON.stringify(queryConfig)
      })

      setNotice(`Plantilla “${saved.name}” guardada internamente en el sistema.`)
      setActiveTemplateId(saved.id)
      setTemplateName(saved.name)
      await loadTemplates(false)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setSavingTemplate(false)
      setSaveAsOpen(false)
    }
  }

  // Eliminar plantilla
  async function handleDeleteTemplate() {
    if (!activeTemplateId) return
    if (!window.confirm(`¿Deseas eliminar la plantilla “${templateName}”?`)) return
    try {
      await window.posApi.labels.templateRemove({ tenantId: TENANT_ID, id: activeTemplateId })
      setNotice(`Plantilla eliminada.`)
      setActiveTemplateId('')
      await loadTemplates(false)
    } catch (e) {
      setError(errMessage(e))
    }
  }

  // Crear nueva plantilla en blanco
  function handleNewTemplate() {
    setActiveTemplateId('')
    setTemplateName('Nueva Etiqueta Personalizada')
    setTemplateDesc('')
    setWidthMm(50)
    setHeightMm(30)
    setElements([])
    setSelectedElementId(null)
    setNotice('Lienzo en blanco creado.')
  }

  async function handleImportQdf() {
    setImportingQdf(true)
    setError('')
    try {
      const picked = await window.posApi.system.selectQdfFileDialog()
      if (!picked.ok || picked.canceled || !picked.filePath) return
      const result = await window.posApi.labels.importQdf({
        tenantId: TENANT_ID,
        filePath: picked.filePath
      })
      setActiveTemplateId('')
      loadTemplateIntoDesigner(result.template)
      await loadTemplates(false)
      const warnings = result.warnings.length
        ? ` ${result.warnings.length} aviso(s): ${result.warnings.slice(0, 3).join(' ')}`
        : ''
      setNotice(
        `Plantilla “${result.template.name}” importada desde QDF con ${result.template.elementsJson ? JSON.parse(result.template.elementsJson).length : 0} elementos.${warnings}`
      )
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setImportingQdf(false)
    }
  }

  if (loading) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-3">
        <Spinner label="Cargando Diseñador de Etiquetas..." />
      </div>
    )
  }

  return (
    <div className="p-4 space-y-3">
      {/* Cabecera Principal */}
      <PageHeader
        title="Diseñador de Etiquetas · Tipo Label Matrix"
        subtitle="Diseño interactivo de plantillas milimétricas, cruce dinámico de catálogo por clics e impresión térmica continua."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              icon={<Database size={15} />}
              onClick={() => setCrosserOpen(true)}
              className="relative font-medium"
            >
              Cruce de Datos
              <span className="ml-1.5 px-1.5 py-0.2 rounded-full bg-brand-100 text-brand-800 text-[10px] font-bold">
                {selectedRowsMap.size} art.
              </span>
            </Button>
            <Button
              variant="secondary"
              icon={<Printer size={15} className="text-amber-500" />}
              onClick={() => setSamplePrintOpen(true)}
              className="font-medium text-ink bg-surface border-line hover:border-amber-400"
              title="Imprime una sola etiqueta con los datos del artículo de muestra activo para calibrar márgenes y calidad"
            >
              Imprimir Muestra (1 Etiqueta)
            </Button>
            <Button
              variant="primary"
              icon={<Printer size={15} />}
              disabled={selectedRowsMap.size === 0}
              onClick={() => setPrintOpen(true)}
              className="font-semibold shadow-sm"
            >
              Imprimir Lote ({totalLabelsToPrint})
            </Button>
          </div>
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {/* Barra de Gestión de Plantillas y Dimensiones */}
      <Card className="p-2.5 bg-surface border-line shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          {/* Selector de Plantilla */}
          <div className="flex items-center gap-2">
            <span className="font-semibold text-ink flex items-center gap-1.5">
              <FolderOpen size={14} className="text-brand-600" />
              Plantilla:
            </span>
            <Select
              value={activeTemplateId}
              onChange={(e) => {
                const found = templates.find((t) => t.id === e.target.value)
                if (found) loadTemplateIntoDesigner(found)
              }}
              className="h-8 text-xs min-w-[240px]"
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.widthMm}×{t.heightMm}mm)
                </option>
              ))}
            </Select>

            <Button
              size="sm"
              variant="primary"
              icon={<Save size={13} />}
              loading={savingTemplate}
              onClick={() => void handleSaveTemplate()}
              title="Guardar cambios a esta plantilla"
            >
              Guardar
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setSaveAsName(`${templateName} (Copia)`)
                setSaveAsDesc(templateDesc)
                setSaveAsOpen(true)
              }}
              title="Guardar como una plantilla nueva"
            >
              Guardar Como…
            </Button>
            <Button size="sm" variant="ghost" icon={<FilePlus size={13} />} onClick={handleNewTemplate}>
              Nueva
            </Button>
            <Button
              size="sm"
              variant="ghost"
              icon={<FileUp size={13} />}
              loading={importingQdf}
              onClick={() => void handleImportQdf()}
              title="Importar diseño .qdf de Label Matrix como plantilla"
            >
              Importar QDF
            </Button>
            {activeTemplateId && !templates.find((t) => t.id === activeTemplateId)?.isDefault ? (
              <Button size="sm" variant="ghost" icon={<Trash2 size={13} />} onClick={() => void handleDeleteTemplate()} />
            ) : null}
          </div>

          {/* Dimensiones y Orientación */}
          <div className="flex items-center gap-2">
            <span className="text-ink-muted">Medida:</span>
            <Select
              value={`${widthMm}x${heightMm}`}
              onChange={(e) => {
                const [w, h] = e.target.value.split('x').map(Number)
                if (w && h) {
                  setWidthMm(w)
                  setHeightMm(h)
                }
              }}
              className="h-8 text-xs w-48"
            >
              {PRESET_SIZES.map((p) => (
                <option key={`${p.w}x${p.h}`} value={`${p.w}x${p.h}`}>
                  {p.label}
                </option>
              ))}
            </Select>

            <div className="flex items-center gap-1 border-l border-line pl-2">
              <span className="text-ink-muted">Ancho:</span>
              <Input
                type="number"
                min={10}
                max={200}
                value={widthMm}
                onChange={(e) => setWidthMm(Number(e.target.value) || 50)}
                className="w-14 h-7 text-xs font-mono text-right"
              />
              <span className="text-ink-muted">× Alto:</span>
              <Input
                type="number"
                min={10}
                max={200}
                value={heightMm}
                onChange={(e) => setHeightMm(Number(e.target.value) || 30)}
                className="w-14 h-7 text-xs font-mono text-right"
              />
              <span className="text-ink-muted text-[11px]">mm</span>
            </div>

            <button
              type="button"
              onClick={() => setOrientation((o) => (o === 'landscape' ? 'portrait' : 'landscape'))}
              className="flex items-center gap-1 px-2 py-1 bg-surface-muted border border-line rounded text-[11px] hover:bg-surface-sunken cursor-pointer"
              title="Alternar orientación horizontal / vertical"
            >
              <RotateCw size={12} />
              {orientation === 'landscape' ? 'Horizontal' : 'Vertical'}
            </button>
          </div>

          {/* Controles de Zoom del Lienzo */}
          <div className="flex items-center gap-1 border-l border-line pl-2">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.8, Math.round((z - 0.2) * 10) / 10))}
              className="p-1 text-ink-muted hover:text-ink bg-surface border border-line rounded"
              title="Reducir zoom"
            >
              <ZoomOut size={13} />
            </button>
            <span className="w-12 text-center font-mono font-semibold text-[11px]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3.5, Math.round((z + 0.2) * 10) / 10))}
              className="p-1 text-ink-muted hover:text-ink bg-surface border border-line rounded"
              title="Aumentar zoom"
            >
              <ZoomIn size={13} />
            </button>
            <button
              type="button"
              onClick={() => setSnapGrid((s) => !s)}
              className={`px-2 py-1 text-[11px] rounded border transition-colors cursor-pointer ${
                snapGrid ? 'bg-brand-50 border-brand-300 text-brand-700 font-semibold' : 'border-line text-ink-muted'
              }`}
              title="Imán de ajuste a cuadrícula milimétrica"
            >
              Imán Cuadrícula
            </button>
            <button
              type="button"
              onClick={() => setShowGrid((s) => !s)}
              className={`px-2 py-1 text-[11px] rounded border transition-colors cursor-pointer ${
                showGrid ? 'bg-brand-50 border-brand-300 text-brand-700 font-semibold' : 'border-line text-ink-muted'
              }`}
              title="Mostrar u ocultar la cuadrícula en el lienzo"
            >
              Ver Grid
            </button>
            <Select
              value={rulerUnit}
              onChange={(e) => setRulerUnit(e.target.value as RulerUnit)}
              className="w-16 h-7 text-[11px]"
              title="Unidad de las reglas"
            >
              <option value="mm">mm</option>
              <option value="cm">cm</option>
            </Select>
          </div>
        </div>
      </Card>

      {/* Espacio de Trabajo Principal: Toolbox (Izquierda) + Lienzo (Centro) + Inspector (Derecha) */}
      <div className="grid grid-cols-12 gap-3 items-start">
        {/* CAJA DE HERRAMIENTAS Y PANEL DE CAPAS LATERAL IZQUIERDA */}
        <div className="col-span-12 lg:col-span-3 space-y-2.5">
          <Card className="p-2.5 bg-surface border-line">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted mb-2 flex items-center gap-1">
              <Layers size={13} className="text-brand-600" />
              Herramientas
            </p>

            <div className="grid grid-cols-1 gap-1.5">
              <button
                type="button"
                onClick={() => addElement('text')}
                className="flex items-center gap-2 w-full p-2 rounded text-left text-xs text-ink hover:bg-brand-50 hover:text-brand-700 border border-transparent hover:border-brand-200 transition-colors cursor-pointer"
              >
                <Type size={15} className="text-brand-600 shrink-0" />
                <div>
                  <span className="block font-semibold">Texto Fijo</span>
                  <span className="block text-[10px] text-ink-muted">Rótulos, marcas o leyendas</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => addElement('text', { field: 'productName' })}
                className="flex items-center gap-2 w-full p-2 rounded text-left text-xs text-ink hover:bg-brand-50 hover:text-brand-700 border border-transparent hover:border-brand-200 transition-colors cursor-pointer"
              >
                <Sparkles size={15} className="text-purple-600 shrink-0" />
                <div>
                  <span className="block font-semibold">Campo Dinámico</span>
                  <span className="block text-[10px] text-ink-muted">Talla, precio, modelo o corte</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => addElement('barcode')}
                className="flex items-center gap-2 w-full p-2 rounded text-left text-xs text-ink hover:bg-brand-50 hover:text-brand-700 border border-transparent hover:border-brand-200 transition-colors cursor-pointer"
              >
                <Tag size={15} className="text-emerald-600 shrink-0" />
                <div>
                  <span className="block font-semibold">Código de Barras</span>
                  <span className="block text-[10px] text-ink-muted">Code 128 / EAN-13 nítido</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => addElement('qr')}
                className="flex items-center gap-2 w-full p-2 rounded text-left text-xs text-ink hover:bg-brand-50 hover:text-brand-700 border border-transparent hover:border-brand-200 transition-colors cursor-pointer"
              >
                <QrCode size={15} className="text-slate-700 shrink-0" />
                <div>
                  <span className="block font-semibold">Código QR 2D</span>
                  <span className="block text-[10px] text-ink-muted">Enlace o serialización</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => addElement('inverted_block')}
                className="flex items-center gap-2 w-full p-2 rounded text-left text-xs text-ink hover:bg-brand-50 hover:text-brand-700 border border-transparent hover:border-brand-200 transition-colors cursor-pointer"
              >
                <div className="w-3.5 h-3.5 bg-black rounded-xs shrink-0 flex items-center justify-center text-[7px] text-white font-bold">
                  B
                </div>
                <div>
                  <span className="block font-semibold">Bloque Invertido</span>
                  <span className="block text-[10px] text-ink-muted">Fondo negro con relieve blanco</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => addElement('badge')}
                className="flex items-center gap-2 w-full p-2 rounded text-left text-xs text-ink hover:bg-brand-50 hover:text-brand-700 border border-transparent hover:border-brand-200 transition-colors cursor-pointer"
              >
                <Flame size={15} className="text-rose-600 shrink-0 fill-rose-500" />
                <div>
                  <span className="block font-semibold">Badge de Remate</span>
                  <span className="block text-[10px] text-ink-muted">Liquidación o promociones</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => addElement('rect')}
                className="flex items-center gap-2 w-full p-2 rounded text-left text-xs text-ink hover:bg-brand-50 hover:text-brand-700 border border-transparent hover:border-brand-200 transition-colors cursor-pointer"
              >
                <Square size={15} className="text-amber-600 shrink-0" />
                <div>
                  <span className="block font-semibold">Marco / Rectángulo</span>
                  <span className="block text-[10px] text-ink-muted">Bordes y recuadros</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => addElement('line')}
                className="flex items-center gap-2 w-full p-2 rounded text-left text-xs text-ink hover:bg-brand-50 hover:text-brand-700 border border-transparent hover:border-brand-200 transition-colors cursor-pointer"
              >
                <Minus size={15} className="text-slate-600 shrink-0" />
                <div>
                  <span className="block font-semibold">Línea Divisoria</span>
                  <span className="block text-[10px] text-ink-muted">Separadores visuales</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => addElement('image')}
                className="flex items-center gap-2 w-full p-2 rounded text-left text-xs text-ink hover:bg-brand-50 hover:text-brand-700 border border-transparent hover:border-brand-200 transition-colors cursor-pointer"
              >
                <ImageIcon size={15} className="text-indigo-600 shrink-0" />
                <div>
                  <span className="block font-semibold">Insertar Imagen / Logo</span>
                  <span className="block text-[10px] text-ink-muted">Logotipo de empresa o foto</span>
                </div>
              </button>
            </div>
          </Card>

          {/* Panel de Capas tipo Photoshop con Miniatura, Bloqueo y Visibilidad */}
          <Card className="p-2.5 bg-surface border-line">
            <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-line">
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink flex items-center gap-1.5">
                <Layers size={13} className="text-brand-600" />
                Capas ({elements.length})
              </span>
              {/* Acciones de Orden Z estilo Photoshop para la capa activa */}
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  disabled={!selectedElementId}
                  onClick={() => selectedElementId && moveLayer(selectedElementId, 'front')}
                  title="Traer al frente (Capa superior)"
                  className="p-1 rounded text-ink-muted hover:text-ink hover:bg-surface-sunken disabled:opacity-30 cursor-pointer"
                >
                  <ChevronsUp size={13} />
                </button>
                <button
                  type="button"
                  disabled={!selectedElementId}
                  onClick={() => selectedElementId && moveLayer(selectedElementId, 'up')}
                  title="Subir un nivel"
                  className="p-1 rounded text-ink-muted hover:text-ink hover:bg-surface-sunken disabled:opacity-30 cursor-pointer"
                >
                  <ChevronUp size={13} />
                </button>
                <button
                  type="button"
                  disabled={!selectedElementId}
                  onClick={() => selectedElementId && moveLayer(selectedElementId, 'down')}
                  title="Bajar un nivel"
                  className="p-1 rounded text-ink-muted hover:text-ink hover:bg-surface-sunken disabled:opacity-30 cursor-pointer"
                >
                  <ChevronDown size={13} />
                </button>
                <button
                  type="button"
                  disabled={!selectedElementId}
                  onClick={() => selectedElementId && moveLayer(selectedElementId, 'back')}
                  title="Enviar al fondo (Capa base)"
                  className="p-1 rounded text-ink-muted hover:text-ink hover:bg-surface-sunken disabled:opacity-30 cursor-pointer"
                >
                  <ChevronsDown size={13} />
                </button>
                <span className="w-px h-3.5 bg-line mx-0.5" />
                <button
                  type="button"
                  disabled={!selectedElementId}
                  onClick={duplicateActiveElement}
                  title="Duplicar capa seleccionada"
                  className="p-1 rounded text-ink-muted hover:text-brand-700 hover:bg-brand-50 disabled:opacity-30 cursor-pointer"
                >
                  <Copy size={12} />
                </button>
                <button
                  type="button"
                  disabled={!selectedElementId}
                  onClick={deleteActiveElement}
                  title="Eliminar capa seleccionada"
                  className="p-1 rounded text-ink-muted hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 cursor-pointer"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>

            {/* Lista de Capas ordenadas de arriba (frente) a abajo (fondo) como en Photoshop */}
            <div className="max-h-72 overflow-y-auto space-y-1 pr-0.5">
              {elements.length === 0 ? (
                <p className="text-xs text-ink-muted text-center py-4">Sin elementos en el lienzo.</p>
              ) : (
                [...elements].reverse().map((el) => {
                  const isSelected = selectedElementId === el.id
                  const isLocked = Boolean(el.locked)
                  const isHidden = Boolean(el.hidden)

                  return (
                    <div
                      key={el.id}
                      onClick={() => setSelectedElementId(el.id)}
                      className={`group flex items-center gap-1.5 px-1.5 py-1 rounded border text-xs transition-colors cursor-pointer select-none ${
                        isSelected
                          ? isLocked
                            ? 'bg-amber-50/80 border-amber-300 text-amber-950 font-medium dark:bg-amber-950/20'
                            : 'bg-brand-50/90 border-brand-300 text-brand-950 font-medium dark:bg-brand-950/30'
                          : 'bg-surface hover:bg-surface-muted border-line/60 text-ink'
                      } ${isHidden ? 'opacity-50' : ''}`}
                    >
                      {/* Control de Visibilidad (Ojo tipo Photoshop) */}
                      <button
                        type="button"
                        onClick={(e) => toggleLayerVisibility(el.id, e)}
                        className={`p-1 rounded hover:bg-surface-sunken transition-colors cursor-pointer shrink-0 ${
                          isHidden ? 'text-ink-muted opacity-40 hover:opacity-100' : 'text-ink-soft hover:text-ink'
                        }`}
                        title={isHidden ? 'Capa oculta (clic para mostrar)' : 'Capa visible (clic para ocultar)'}
                      >
                        {isHidden ? <EyeOff size={13} /> : <Eye size={13} />}
                      </button>

                      {/* Control de Bloqueo (Candado tipo Photoshop) */}
                      <button
                        type="button"
                        onClick={(e) => toggleLayerLock(el.id, e)}
                        className={`p-1 rounded hover:bg-surface-sunken transition-colors cursor-pointer shrink-0 ${
                          isLocked
                            ? 'text-amber-600 bg-amber-100/60 dark:bg-amber-900/40'
                            : 'text-ink-muted/40 hover:text-ink-soft opacity-40 group-hover:opacity-100'
                        }`}
                        title={isLocked ? 'Capa bloqueada contra arrastre (clic para desbloquear)' : 'Bloquear capa'}
                      >
                        {isLocked ? <Lock size={12} className="fill-amber-500/20" /> : <Unlock size={12} />}
                      </button>

                      {/* Miniatura visual del elemento en este mismo registro */}
                      <LayerThumbnail element={el} data={currentSample} size={26} />

                      {/* Nombre y datos del elemento */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1">
                          <span
                            className={`truncate text-xs ${
                              isHidden ? 'line-through text-ink-muted' : ''
                            }`}
                          >
                            {el.name}
                          </span>
                          {isLocked ? (
                            <span className="text-[9px] text-amber-600 shrink-0 font-medium">🔒</span>
                          ) : null}
                        </div>
                        <span className="block text-[9px] text-ink-muted truncate font-mono">
                          {el.field ? `Var: ${el.field}` : el.type}
                        </span>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </Card>
        </div>

        {/* LIENZO CENTRAL (WYSIWYG con regla milimétrica y carrusel de muestras) */}
        <div className="col-span-12 lg:col-span-6 space-y-2">
          {/* Barra del Carrusel de Muestras Vivas */}
          <div className="bg-surface border border-line rounded-card px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 shadow-xs text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-ink flex items-center gap-1.5">
                <Eye size={14} className="text-brand-600" />
                Vista Previa con Datos Reales:
              </span>
              {currentSample ? (
                <span className="font-mono text-ink-soft bg-surface-muted px-2 py-0.5 rounded border border-line truncate max-w-[220px]">
                  {currentSample.productName} {currentSample.size ? `· T${currentSample.size}` : ''}
                </span>
              ) : (
                <span className="text-ink-muted italic">Datos de muestra genéricos</span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-ink-muted text-[11px]">
                {sampleRows.length > 0 ? `${sampleIndex + 1} de ${sampleRows.length}` : '0 registros'}
              </span>
              <button
                type="button"
                disabled={sampleIndex <= 0}
                onClick={() => setSampleIndex((i) => Math.max(0, i - 1))}
                className="px-2 py-0.5 bg-surface border border-line rounded hover:bg-surface-sunken disabled:opacity-40 cursor-pointer"
              >
                ◀
              </button>
              <button
                type="button"
                disabled={sampleIndex >= sampleRows.length - 1}
                onClick={() => setSampleIndex((i) => Math.min(sampleRows.length - 1, i + 1))}
                className="px-2 py-0.5 bg-surface border border-line rounded hover:bg-surface-sunken disabled:opacity-40 cursor-pointer"
              >
                ▶
              </button>
            </div>
          </div>

          {/* Barra de Alineación Rápida de Precisión (actúa sobre el elemento seleccionado) */}
          {activeElement && !activeElement.locked ? (
            <div className="bg-surface border border-line rounded px-2.5 py-1 flex items-center justify-between text-xs text-ink-muted shadow-2xs">
              <span className="text-[11px] font-medium text-ink flex items-center gap-1">
                Alineación rápida ({activeElement.name}):
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => alignElement('left')}
                  className="px-1.5 py-0.5 rounded hover:bg-surface-sunken hover:text-ink text-[10px] font-medium border border-line cursor-pointer"
                  title="Alinear al borde izquierdo (X=0)"
                >
                  Izq (0)
                </button>
                <button
                  type="button"
                  onClick={() => alignElement('center-h')}
                  className="px-1.5 py-0.5 rounded hover:bg-brand-50 hover:text-brand-700 text-[10px] font-medium border border-brand-200 text-brand-700 cursor-pointer"
                  title="Centrar horizontalmente en la etiqueta"
                >
                  Centrar H
                </button>
                <button
                  type="button"
                  onClick={() => alignElement('right')}
                  className="px-1.5 py-0.5 rounded hover:bg-surface-sunken hover:text-ink text-[10px] font-medium border border-line cursor-pointer"
                  title="Alinear al borde derecho"
                >
                  Der
                </button>
                <span className="w-px h-3 bg-line mx-0.5" />
                <button
                  type="button"
                  onClick={() => alignElement('top')}
                  className="px-1.5 py-0.5 rounded hover:bg-surface-sunken hover:text-ink text-[10px] font-medium border border-line cursor-pointer"
                  title="Alinear al borde superior (Y=0)"
                >
                  Arr (0)
                </button>
                <button
                  type="button"
                  onClick={() => alignElement('center-v')}
                  className="px-1.5 py-0.5 rounded hover:bg-brand-50 hover:text-brand-700 text-[10px] font-medium border border-brand-200 text-brand-700 cursor-pointer"
                  title="Centrar verticalmente en la etiqueta"
                >
                  Centrar V
                </button>
                <button
                  type="button"
                  onClick={() => alignElement('bottom')}
                  className="px-1.5 py-0.5 rounded hover:bg-surface-sunken hover:text-ink text-[10px] font-medium border border-line cursor-pointer"
                  title="Alinear al borde inferior"
                >
                  Aba
                </button>
              </div>
            </div>
          ) : null}

          {/* Lienzo Interactivo con Regla Milimétrica */}
          <LabelCanvas
            widthMm={widthMm}
            heightMm={heightMm}
            elements={elements}
            onChangeElements={setElements}
            selectedId={selectedElementId}
            onSelectId={setSelectedElementId}
            sampleData={currentSample}
            zoom={zoom}
            snapGrid={snapGrid}
            showGrid={showGrid}
            rulerUnit={rulerUnit}
          />
        </div>

        {/* INSPECTOR DE PROPIEDADES LATERAL DERECHO */}
        <div className="col-span-12 lg:col-span-3 space-y-2.5">
          <Card className="p-3 bg-surface border-line">
            <div className="flex items-center justify-between border-b border-line pb-2 mb-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-ink flex items-center gap-1.5">
                <SlidersHorizontal size={14} className="text-brand-600" />
                Inspector de Propiedades
              </p>
              {activeElement ? (
                <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 bg-brand-50 text-brand-700 rounded border border-brand-200">
                  {activeElement.type}
                </span>
              ) : null}
            </div>

            {!activeElement ? (
              <div className="py-12 text-center text-ink-muted space-y-1">
                <HelpCircle size={28} className="mx-auto text-ink-muted opacity-40 mb-2" />
                <p className="text-xs font-semibold text-ink">Ningún elemento seleccionado</p>
                <p className="text-[11px]">
                  Haz clic sobre cualquier texto, código de barras o marco del lienzo para ajustar sus coordenadas y variables.
                </p>
              </div>
            ) : (
              <div className="space-y-3 text-xs max-h-[70vh] overflow-y-auto pr-1">
                {/* Nombre de la Capa y Estado de Bloqueo/Visibilidad */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-medium text-ink-soft">Nombre de la Capa</label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => toggleLayerVisibility(activeElement.id, e)}
                        className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border transition-colors cursor-pointer ${
                          activeElement.hidden
                            ? 'bg-slate-100 text-slate-500 border-slate-300'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-300 font-semibold'
                        }`}
                        title="Alternar visibilidad"
                      >
                        {activeElement.hidden ? <EyeOff size={11} /> : <Eye size={11} />}
                        {activeElement.hidden ? 'Oculta' : 'Visible'}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => toggleLayerLock(activeElement.id, e)}
                        className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] border transition-colors cursor-pointer ${
                          activeElement.locked
                            ? 'bg-amber-100 text-amber-800 border-amber-300 font-semibold'
                            : 'bg-surface text-ink-muted border-line hover:text-ink'
                        }`}
                        title="Alternar bloqueo contra arrastre"
                      >
                        {activeElement.locked ? <Lock size={11} /> : <Unlock size={11} />}
                        {activeElement.locked ? 'Bloqueada' : 'Libre'}
                      </button>
                    </div>
                  </div>
                  <Input
                    value={activeElement.name}
                    onChange={(e) => updateActiveElement({ name: e.target.value })}
                    className="text-xs h-8"
                  />
                </div>

                {/* Coordenadas X, Y y Tamaño Ancho, Alto */}
                <div className="grid grid-cols-2 gap-2 bg-surface-muted/60 p-2 rounded border border-line">
                  <div>
                    <label className="block text-[10px] font-mono text-ink-muted">X ({rulerUnit})</label>
                    <Input
                      type="number"
                      step={unitStep}
                      value={fromMm(activeElement.x)}
                      onChange={(e) =>
                        updateActiveElement({
                          x: Math.max(0, Math.min(widthMm - activeElement.width, toMm(Number(e.target.value) || 0)))
                        })
                      }
                      className="text-xs h-7 font-mono text-right"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono text-ink-muted">Y ({rulerUnit})</label>
                    <Input
                      type="number"
                      step={unitStep}
                      value={fromMm(activeElement.y)}
                      onChange={(e) =>
                        updateActiveElement({
                          y: Math.max(0, Math.min(heightMm - activeElement.height, toMm(Number(e.target.value) || 0)))
                        })
                      }
                      className="text-xs h-7 font-mono text-right"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono text-ink-muted">Ancho ({rulerUnit})</label>
                    <Input
                      type="number"
                      step={unitStep}
                      value={fromMm(activeElement.width)}
                      onChange={(e) =>
                        updateActiveElement({
                          width: Math.max(1, Math.min(widthMm - activeElement.x, toMm(Number(e.target.value) || 1)))
                        })
                      }
                      className="text-xs h-7 font-mono text-right"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono text-ink-muted">Alto ({rulerUnit})</label>
                    <Input
                      type="number"
                      step={unitStep}
                      value={fromMm(activeElement.height)}
                      onChange={(e) =>
                        updateActiveElement({
                          height: Math.max(1, Math.min(heightMm - activeElement.y, toMm(Number(e.target.value) || 1)))
                        })
                      }
                      className="text-xs h-7 font-mono text-right"
                    />
                  </div>
                </div>

                {/* Rotación */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-medium text-ink-soft">Rotación (Gira Control + Selector)</label>
                    <button
                      type="button"
                      onClick={swapActiveElementDimensions}
                      className="text-[10px] font-mono text-brand-700 hover:underline cursor-pointer"
                      title="Intercambiar Ancho y Alto del selector"
                    >
                      ⇄ Invertir Ancho×Alto
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {[0, 90, 180, 270].map((deg) => (
                      <button
                        key={deg}
                        type="button"
                        onClick={() => rotateActiveElement(deg)}
                        className={`py-1 text-[11px] font-mono rounded border transition-colors cursor-pointer ${
                          (activeElement.rotation || 0) === deg
                            ? 'bg-brand-600 text-white font-bold border-brand-600'
                            : 'bg-surface text-ink-muted hover:text-ink border-line'
                        }`}
                      >
                        {deg}°
                      </button>
                    ))}
                  </div>
                </div>

                {/* OPCIONES DE IMAGEN / LOGOTIPO */}
                {activeElement.type === 'image' ? (
                  <div className="space-y-2.5 pt-2 border-t border-line">
                    <p className="text-[11px] font-semibold text-ink">Origen de la Imagen</p>
                    <div className="grid grid-cols-1 gap-1.5">
                      <Button
                        size="sm"
                        variant="primary"
                        icon={<FolderOpen size={13} />}
                        onClick={() => void handlePickImageForElement()}
                      >
                        Subir Imagen desde Archivo...
                      </Button>
                      {companyLogoDataUrl ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            updateActiveElement({
                              imageUrl: companyLogoDataUrl,
                              field: 'companyLogo',
                              name: 'Logo Empresa'
                            })
                          }
                        >
                          Usar Logotipo de la Empresa
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant={activeElement.field === 'imageUrl' ? 'primary' : 'secondary'}
                        onClick={() =>
                          updateActiveElement({
                            field: activeElement.field === 'imageUrl' ? undefined : 'imageUrl',
                            name: 'Foto del Producto'
                          })
                        }
                      >
                        {activeElement.field === 'imageUrl'
                          ? '✓ Vinculado a Foto del Producto'
                          : 'Vincular a Foto del Producto'}
                      </Button>
                    </div>

                    <Field label="Ajuste de Imagen (Fit)">
                      <Select
                        value={activeElement.imageFit || 'contain'}
                        onChange={(e) => updateActiveElement({ imageFit: e.target.value as any })}
                        className="text-xs h-7"
                      >
                        <option value="contain">Contener proporción (Contain)</option>
                        <option value="cover">Cubrir área (Cover)</option>
                        <option value="fill">Estirar al marco (Fill)</option>
                      </Select>
                    </Field>

                    {activeElement.imageUrl ? (
                      <div className="p-2 rounded border border-line bg-surface-muted flex items-center justify-between gap-2">
                        <img
                          src={activeElement.imageUrl}
                          alt="Vista previa"
                          className="h-10 w-16 object-contain bg-white rounded border border-line p-0.5"
                        />
                        <button
                          type="button"
                          onClick={() => updateActiveElement({ imageUrl: '' })}
                          className="text-[10px] text-rose-600 hover:underline cursor-pointer"
                        >
                          Quitar imagen fija
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* VINCULACIÓN DINÁMICA DE DATOS */}
                {activeElement.type === 'text' ||
                activeElement.type === 'barcode' ||
                activeElement.type === 'qr' ||
                activeElement.type === 'inverted_block' ||
                activeElement.type === 'badge' ? (
                  <div className="space-y-2 pt-2 border-t border-line">
                    <Field
                      label="Variable Vinculada de Catálogo"
                      hint="Selecciona qué dato del zapato o producto llenará este campo automáticamente."
                    >
                      <Select
                        value={activeElement.field || ''}
                        onChange={(e) => updateActiveElement({ field: e.target.value || undefined })}
                        className="text-xs h-8"
                      >
                        {DATA_FIELDS.map((df) => (
                          <option key={df.key} value={df.key}>
                            {df.label}
                          </option>
                        ))}
                      </Select>
                    </Field>

                    {!activeElement.field ? (
                      <Field label="Texto Fijo Personalizado">
                        <Input
                          value={activeElement.staticText || ''}
                          onChange={(e) => updateActiveElement({ staticText: e.target.value })}
                          className="text-xs h-8"
                        />
                      </Field>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <Field label="Prefijo (antes)">
                          <Input
                            value={activeElement.prefix || ''}
                            onChange={(e) => updateActiveElement({ prefix: e.target.value })}
                            placeholder="Ej. $ o T: "
                            className="text-xs h-7 font-mono"
                          />
                        </Field>
                        <Field label="Sufijo (después)">
                          <Input
                            value={activeElement.suffix || ''}
                            onChange={(e) => updateActiveElement({ suffix: e.target.value })}
                            placeholder="Ej. MXN o u."
                            className="text-xs h-7 font-mono"
                          />
                        </Field>
                      </div>
                    )}
                  </div>
                ) : null}

                {/* TIPOGRAFÍA Y FORMATO */}
                {activeElement.type === 'text' ||
                activeElement.type === 'inverted_block' ||
                activeElement.type === 'badge' ? (
                  <div className="space-y-2 pt-2 border-t border-line">
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Fuente">
                        <Select
                          value={activeElement.fontFamily || 'Arial'}
                          onChange={(e) => updateActiveElement({ fontFamily: e.target.value })}
                          className="text-xs h-7"
                        >
                          <option value="Arial">Arial (Sans)</option>
                          <option value='"Courier New", monospace'>Courier (Mono)</option>
                          <option value="Impact">Impact (Bold)</option>
                          <option value='"Times New Roman", serif'>Times (Serif)</option>
                        </Select>
                      </Field>
                      <Field label="Tamaño (pt)">
                        <Input
                          type="number"
                          min={4}
                          max={60}
                          value={activeElement.fontSize || 8}
                          onChange={(e) => updateActiveElement({ fontSize: Number(e.target.value) || 8 })}
                          className="text-xs h-7 font-mono text-right"
                        />
                      </Field>
                    </div>

                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            updateActiveElement({
                              fontWeight: activeElement.fontWeight === 'bold' ? 'normal' : 'bold'
                            })
                          }
                          className={`p-1.5 rounded border transition-colors ${
                            activeElement.fontWeight === 'bold'
                              ? 'bg-slate-800 text-white border-slate-800'
                              : 'bg-surface text-ink-muted border-line'
                          }`}
                          title="Negrita"
                        >
                          <Bold size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateActiveElement({
                              fontStyle: activeElement.fontStyle === 'italic' ? 'normal' : 'italic'
                            })
                          }
                          className={`p-1.5 rounded border transition-colors ${
                            activeElement.fontStyle === 'italic'
                              ? 'bg-slate-800 text-white border-slate-800'
                              : 'bg-surface text-ink-muted border-line'
                          }`}
                          title="Cursiva"
                        >
                          <Italic size={13} />
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateActiveElement({ textAlign: 'left' })}
                          className={`p-1.5 rounded border transition-colors ${
                            activeElement.textAlign === 'left' || !activeElement.textAlign
                              ? 'bg-slate-800 text-white border-slate-800'
                              : 'bg-surface text-ink-muted border-line'
                          }`}
                          title="Alinear izquierda"
                        >
                          <AlignLeft size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateActiveElement({ textAlign: 'center' })}
                          className={`p-1.5 rounded border transition-colors ${
                            activeElement.textAlign === 'center'
                              ? 'bg-slate-800 text-white border-slate-800'
                              : 'bg-surface text-ink-muted border-line'
                          }`}
                          title="Centrar"
                        >
                          <AlignCenter size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => updateActiveElement({ textAlign: 'right' })}
                          className={`p-1.5 rounded border transition-colors ${
                            activeElement.textAlign === 'right'
                              ? 'bg-slate-800 text-white border-slate-800'
                              : 'bg-surface text-ink-muted border-line'
                          }`}
                          title="Alinear derecha"
                        >
                          <AlignRight size={13} />
                        </button>
                      </div>

                      {/* Selector de Color */}
                      <input
                        type="color"
                        value={activeElement.color || '#000000'}
                        onChange={(e) => updateActiveElement({ color: e.target.value })}
                        className="w-7 h-7 p-0.5 rounded border border-line cursor-pointer"
                        title="Color de texto"
                      />
                    </div>
                  </div>
                ) : null}

                {/* OPCIONES DE CÓDIGO DE BARRAS */}
                {activeElement.type === 'barcode' ? (
                  <div className="space-y-2 pt-2 border-t border-line">
                    <Field label="Tipo de Código">
                      <Select
                        value={activeElement.barcodeType || 'code128'}
                        onChange={(e) => updateActiveElement({ barcodeType: e.target.value as any })}
                        className="text-xs h-7"
                      >
                        <option value="code128">Code 128 (Alfanumérico recomendado)</option>
                        <option value="ean13">EAN-13 (Numérico 13 dígitos)</option>
                      </Select>
                    </Field>
                    <label className="flex items-center gap-2 text-xs text-ink cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={activeElement.showHumanReadable !== false}
                        onChange={(e) => updateActiveElement({ showHumanReadable: e.target.checked })}
                        className="h-4 w-4 rounded border-line-strong accent-brand-600 cursor-pointer"
                      />
                      Mostrar número legible abajo
                    </label>
                  </div>
                ) : null}

                {/* BOTONES DE CAPAS Y ACCIONES RÁPIDAS */}
                <div className="pt-3 border-t border-line space-y-2">
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => moveLayer(activeElement.id, 'front')}>
                      Al Frente
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => moveLayer(activeElement.id, 'back')}>
                      Al Fondo
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button size="sm" variant="secondary" icon={<Copy size={13} />} onClick={duplicateActiveElement}>
                      Duplicar
                    </Button>
                    <Button size="sm" variant="danger" icon={<Trash2 size={13} />} onClick={deleteActiveElement}>
                      Eliminar
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* MODAL: Cruce Dinámico de Datos y Selección */}
      <DataCrosserModal
        open={crosserOpen}
        onClose={() => setCrosserOpen(false)}
        config={queryConfig}
        onChangeConfig={(next) => {
          setQueryConfig(next)
          void refreshSampleData()
        }}
        onApplySelection={(selection) => {
          setSelectedRowsMap(selection)
          setNotice(`Cruce de datos actualizado: ${selection.size} artículos seleccionados.`)
        }}
        selectedRowsMap={selectedRowsMap}
      />

      {/* MODAL: Impresión Térmica en Lote */}
      <BatchPrintModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        widthMm={widthMm}
        heightMm={heightMm}
        elements={elements}
        items={Array.from(selectedRowsMap.values())}
      />

      {/* MODAL: Impresión de Muestra (1 Sola Etiqueta de Prueba) */}
      <BatchPrintModal
        open={samplePrintOpen}
        onClose={() => setSamplePrintOpen(false)}
        widthMm={widthMm}
        heightMm={heightMm}
        elements={elements}
        items={[
          {
            row: (currentSample as any) || {
              rowKey: 'preview-sample',
              productName: 'Muestra de Calzado',
              sku: 'CALZ-001',
              size: '26',
              color: 'Negro'
            },
            copies: 1
          }
        ]}
      />

      {/* MODAL: Guardar Plantilla Como */}
      <Modal
        open={saveAsOpen}
        onClose={() => setSaveAsOpen(false)}
        title="Guardar Plantilla de Etiqueta Como"
        description="Asigna un nombre descriptivo para conservar esta plantilla en la biblioteca del sistema."
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSaveAsOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={!saveAsName.trim()}
              loading={savingTemplate}
              onClick={() => void handleSaveTemplate(saveAsName.trim(), saveAsDesc.trim())}
            >
              Guardar en Sistema
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label="Nombre de la Plantilla" hint="Ej. Etiqueta Botas 50x30 mm, Liquidación Góndola, etc.">
            <Input
              value={saveAsName}
              onChange={(e) => setSaveAsName(e.target.value)}
              placeholder="Nombre de la plantilla"
            />
          </Field>
          <Field label="Descripción de Uso (Opcional)">
            <Input
              value={saveAsDesc}
              onChange={(e) => setSaveAsDesc(e.target.value)}
              placeholder="Para calzado fino de piel y etiquetas de caja"
            />
          </Field>
          <p className="text-xs text-ink-muted">
            Medidas actuales de la plantilla: <strong>{widthMm} × {heightMm} mm</strong> ({orientation}).
          </p>
        </div>
      </Modal>
    </div>
  )
}
