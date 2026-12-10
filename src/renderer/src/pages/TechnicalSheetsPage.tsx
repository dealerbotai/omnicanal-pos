import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Plus,
  Save,
  Printer,
  Camera,
  ClipboardPaste,
  Layers,
  Trash2,
  DollarSign,
  PackageCheck,
  Image as ImageIcon,
  RefreshCw,
  RotateCcw,
  ChevronFirst,
  ChevronLeft,
  ChevronRight,
  ChevronLast,
  Search,
  Scissors,
  Receipt,
  Copy,
  FileSpreadsheet,
  X
} from 'lucide-react'
import { TENANT_ID, errMessage, money } from '../lib/helpers'
import { optimizeDataUrlToWebP, optimizeImageToWebP } from '../lib/image-optimizer'
import { useAuth } from '../app/AuthProvider'
import { TechnicalSheetPrintSheet } from '../components/production/TechnicalSheetPrintSheet'
import { TechnicalSheetMuestrasPrintSheet } from '../components/production/TechnicalSheetMuestrasPrintSheet'
import {
  Alert,
  Button,
  Input,
  Label,
  Modal,
  TableGroupRow,
  TableToolbar,
  useTableColumnManager,
  useTableGrouping,
  type TableGroupOption
} from '../components/ui'
import {
  DEFAULT_TECHNICAL_SHEET_SPECS,
  TECHNICAL_SHEET_STAGES,
  calculateBomItemCostPerPair,
  calculateMaterialExplosion,
  calculateTechnicalSheetCosting,
  createEmptyTechnicalSheetSpecs,
  mergeTechnicalSheetSpecs,
  parseTechnicalSheetClipboard,
  buildTemplateClipboardText,
  getTemplateValue,
  mergeSpecsPatch,
  templateDetailKey,
  TEMPLATE_HEADER_ROWS,
  TEMPLATE_CORTE_ROWS,
  TEMPLATE_PESPUNTE_ROWS,
  TEMPLATE_BORDADO_ROWS,
  TEMPLATE_MONTADO_ROWS,
  TEMPLATE_ADORNO_ROWS,
  TEMPLATE_NOTES_ROWS,
  TEMPLATE_EXTRA_ROWS,
  type TemplateRow,
  type TemplateSheetData,
  type ParsedTechnicalSheetClipboard
} from '@shared/domain/technical-sheets'
import type {
  ExplodedMaterialItem,
  MaterialExplosionReport,
  SaveTechnicalSheetInput,
  TechnicalSheetBomItem,
  TechnicalSheetIndirectCostItem,
  TechnicalSheetLaborItem,
  TechnicalSheetPartPhotos,
  TechnicalSheetRow,
  TechnicalSheetSpecifications
} from '@shared/types/contracts/technical-sheets.contract'
import type {
  ProductionMaterialRow,
  ProductionPieceworkRateRow
} from '@shared/types/contracts/production.contract'

const STAGES: readonly string[] = TECHNICAL_SHEET_STAGES
const defaultSpecs: TechnicalSheetSpecifications = DEFAULT_TECHNICAL_SHEET_SPECS

type PhotoSlotKey = 'finished' | 'tubo' | 'chinela' | 'talon' | 'suela'

const PHOTO_SLOTS: {
  key: PhotoSlotKey
  label: string
  primary?: boolean
  emptyText: string
  uploadLabel: string
}[] = [
  {
    key: 'finished',
    label: '★ Producto Terminado',
    primary: true,
    emptyText: 'Sin imagen',
    uploadLabel: 'Cargar Foto'
  },
  { key: 'tubo', label: 'Tubo', emptyText: 'Sin foto', uploadLabel: 'Subir' },
  { key: 'chinela', label: 'Chinela', emptyText: 'Sin foto', uploadLabel: 'Subir' },
  { key: 'talon', label: 'Talón', emptyText: 'Sin foto', uploadLabel: 'Subir' },
  { key: 'suela', label: 'Suela', emptyText: 'Sin foto', uploadLabel: 'Subir' }
]

type SpecsSegmentTab =
  | 'muestra'
  | 'corte'
  | 'pespunte_bordado'
  | 'montado'
  | 'adorno'
  | 'notas_otros'

type BomSegmentTab = 'materiales' | 'mano_obra' | 'indirectos'

function TemplateBlockTable({
  title,
  rows,
  withDetail,
  columns = 1,
  specs,
  getValue,
  setValue,
  onDetailChange
}: {
  title: string
  rows: TemplateRow[]
  withDetail?: boolean
  columns?: 1 | 2
  specs?: TechnicalSheetSpecifications
  getValue: (ref: string) => string
  setValue: (ref: string, value: string) => void
  onDetailChange?: (detailKey: string, prop: 'proveedor' | 'comentarios', value: string) => void
}) {
  const inputClass =
    'w-full h-6 text-[11px] px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-slate-400'
  const useTwoCols = columns === 2 && !withDetail && rows.length > 1
  const chunks = useTwoCols
    ? [rows.slice(0, Math.ceil(rows.length / 2)), rows.slice(Math.ceil(rows.length / 2))]
    : [rows]

  const renderTable = (chunk: TemplateRow[], chunkIdx: number) => (
    <table key={`tbl-${chunkIdx}`} className="w-full border-collapse text-[11px]">
      <thead>
        <tr className="bg-orange-50/70 dark:bg-orange-950/20 text-[10px] uppercase text-slate-500 dark:text-slate-400">
          <th className="text-left font-semibold px-2 py-1 w-[38%]">Componente</th>
          <th className="text-left font-semibold px-2 py-1">Descripción</th>
          {withDetail ? (
            <>
              <th className="text-left font-semibold px-2 py-1 w-[20%]">Proveedor</th>
              <th className="text-left font-semibold px-2 py-1 w-[20%]">Comentarios</th>
            </>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {chunk.map((row) => {
          const detail =
            withDetail && row.detail ? specs?.corte_detalle?.[templateDetailKey(row.ref)] : undefined
          return (
            <tr key={row.ref} className="border-t border-slate-200/70 dark:border-slate-800">
              <td className="px-2 py-0.5 font-semibold italic text-slate-700 dark:text-slate-300 align-middle">
                {row.label}
              </td>
              <td className="px-1.5 py-0.5">
                <input
                  type="text"
                  value={getValue(row.ref)}
                  onChange={(e) => setValue(row.ref, e.target.value)}
                  className={inputClass}
                />
              </td>
              {withDetail ? (
                <>
                  <td className="px-1.5 py-0.5">
                    {row.detail ? (
                      <input
                        type="text"
                        value={detail?.proveedor || ''}
                        onChange={(e) =>
                          onDetailChange?.(templateDetailKey(row.ref), 'proveedor', e.target.value)
                        }
                        className={inputClass}
                      />
                    ) : null}
                  </td>
                  <td className="px-1.5 py-0.5">
                    {row.detail ? (
                      <input
                        type="text"
                        value={detail?.comentarios || ''}
                        onChange={(e) =>
                          onDetailChange?.(templateDetailKey(row.ref), 'comentarios', e.target.value)
                        }
                        className={inputClass}
                      />
                    ) : null}
                  </td>
                </>
              ) : null}
            </tr>
          )
        })}
      </tbody>
    </table>
  )

  return (
    <div className="rounded-lg border border-orange-200 dark:border-orange-900/50 overflow-hidden">
      <div className="px-3 py-1 bg-orange-100 dark:bg-orange-950/40 text-[11px] font-black italic text-orange-900 dark:text-orange-200 tracking-wide text-center">
        {title}
      </div>
      {useTwoCols ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 xl:divide-x divide-slate-200 dark:divide-slate-800 items-start">
          {chunks.map((chunk, idx) => renderTable(chunk, idx))}
        </div>
      ) : (
        renderTable(chunks[0], 0)
      )}
    </div>
  )
}

export function TechnicalSheetsPage() {
  const [searchParams] = useSearchParams()
  const { session } = useAuth()
  const tenantId = session?.tenantId || TENANT_ID

  const [activeTab, setActiveTab] = useState<'specs' | 'bom' | 'explosion'>('specs')
  const [activeSpecsSegment, setActiveSpecsSegment] = useState<SpecsSegmentTab>('muestra')
  const [activeBomSegment, setActiveBomSegment] = useState<BomSegmentTab>('materiales')
  const [saving, setSaving] = useState(false)
  const [importing, setImporting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Sheets and catalog list
  const [sheetsList, setSheetsList] = useState<TechnicalSheetRow[]>([])
  const [registeredProducts, setRegisteredProducts] = useState<any[]>([])
  const latestSelectedSheetRef = useRef<string | null>(null)
  const registeredProductsRef = useRef<any[]>([])
  registeredProductsRef.current = registeredProducts
  const [materialsCatalog, setMaterialsCatalog] = useState<ProductionMaterialRow[]>([])
  const [pieceworkCatalog, setPieceworkCatalog] = useState<ProductionPieceworkRateRow[]>([])
  const [companyConfig, setCompanyConfig] = useState<any>(null)

  // Current sheet being viewed / edited
  const [currentSheetId, setCurrentSheetId] = useState<string | null>(null)
  const [modelName, setModelName] = useState('')
  const [folio, setFolio] = useState('')
  const [projectName, setProjectName] = useState('')
  const [stage, setStage] = useState('Producción Activa')
  const [designId, setDesignId] = useState('')
  const [customerRef, setCustomerRef] = useState('')
  const [colorName, setColorName] = useState('')
  const [line, setLine] = useState('')
  const [lastCode, setLastCode] = useState('')
  const [gender, setGender] = useState('')
  const [realizoName, setRealizoName] = useState('')
  const [recibioName, setRecibioName] = useState('')
  const [notes, setNotes] = useState('')

  // Photos
  const [photos, setPhotos] = useState<TechnicalSheetPartPhotos>({})
  const [activePhotoSlot, setActivePhotoSlot] = useState<PhotoSlotKey>('finished')

  // Specs
  const [specs, setSpecs] = useState<TechnicalSheetSpecifications>(defaultSpecs)

  // BOM items
  const [bomItems, setBomItems] = useState<TechnicalSheetBomItem[]>([])

  // Labor items (Mano de obra por concepto)
  const [laborItems, setLaborItems] = useState<TechnicalSheetLaborItem[]>([])

  // Indirect cost items (Gastos indirectos con concepto manual)
  const [indirectCostItems, setIndirectCostItems] = useState<TechnicalSheetIndirectCostItem[]>([])

  // Modal for adding a BOM material
  const [addBomModalOpen, setAddBomModalOpen] = useState(false)
  const [selectedMaterialId, setSelectedMaterialId] = useState('')
  const [newBomCode, setNewBomCode] = useState('')
  const [newBomDesc, setNewBomDesc] = useState('')
  const [newBomCategory, setNewBomCategory] = useState('')
  const [newBomUnit, setNewBomUnit] = useState('dm')
  const [newBomConsumption, setNewBomConsumption] = useState('1')
  const [newBomUnitCost, setNewBomUnitCost] = useState('0')
  const [newBomWaste, setNewBomWaste] = useState('0')
  const [newBomNotes, setNewBomNotes] = useState('')

  // Modal for adding a Labor concept
  const [addLaborModalOpen, setAddLaborModalOpen] = useState(false)
  const [selectedPieceworkRateId, setSelectedPieceworkRateId] = useState('')
  const [newLaborCode, setNewLaborCode] = useState('')
  const [newLaborConcept, setNewLaborConcept] = useState('')
  const [newLaborDepartment, setNewLaborDepartment] = useState('Corte')
  const [newLaborCost, setNewLaborCost] = useState('0')
  const [newLaborNotes, setNewLaborNotes] = useState('')

  // Modal for adding an Indirect cost concept
  const [addIndirectModalOpen, setAddIndirectModalOpen] = useState(false)
  const [newIndirectConcept, setNewIndirectConcept] = useState('')
  const [newIndirectCost, setNewIndirectCost] = useState('0')
  const [newIndirectNotes, setNewIndirectNotes] = useState('')

  // Explosion simulation state
  const [explosionPairs, setExplosionPairs] = useState(100)
  const [explosionReport, setExplosionReport] = useState<MaterialExplosionReport | null>(null)
  const [simulatingExplosion, setSimulatingExplosion] = useState(false)

  // Print sheet modal
  const [muestrasPrintModalOpen, setMuestrasPrintModalOpen] = useState(false)
  const [costsPrintModalOpen, setCostsPrintModalOpen] = useState(false)

  const BOM_GROUP_OPTIONS: TableGroupOption<TechnicalSheetBomItem>[] = useMemo(
    () => [
      { value: 'category', label: 'Categoría', key: (r) => r.category || 'General' },
      { value: 'unit', label: 'Unidad', key: (r) => r.unit || 'Sin unidad' }
    ],
    []
  )
  const LABOR_GROUP_OPTIONS: TableGroupOption<TechnicalSheetLaborItem>[] = useMemo(
    () => [
      { value: 'department', label: 'Departamento / Etapa', key: (r) => r.department || 'General' },
      { value: 'stage', label: 'Etapa', key: (r) => r.department || 'General' }
    ],
    []
  )
  const EXPLOSION_GROUP_OPTIONS: TableGroupOption<ExplodedMaterialItem>[] = useMemo(
    () => [
      { value: 'category', label: 'Categoría', key: (r) => r.category || 'General' },
      { value: 'status', label: 'Estatus', key: (r) => (r.status === 'deficit' ? 'Faltante' : 'Cubierto') },
      { value: 'unit', label: 'Unidad', key: (r) => r.unit || 'Sin unidad' }
    ],
    []
  )
  const bomGrouping = useTableGrouping(bomItems, BOM_GROUP_OPTIONS, (r) => r.totalCostPerPair || 0)
  const laborGrouping = useTableGrouping(laborItems, LABOR_GROUP_OPTIONS, (r) => r.costPerPair || 0)
  const explosionGrouping = useTableGrouping(
    explosionReport?.materials || [],
    EXPLOSION_GROUP_OPTIONS,
    (r) => r.totalProjectedCost || 0
  )

  // Gestores de columnas personalizables para tablas de Ficha Técnica
  const bomColMgr = useTableColumnManager({
    tableId: 'tech_sheet_bom',
    tableName: 'Estructura de Materiales (BOM)',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'code', label: 'Código', category: 'base', defaultVisible: true },
      { id: 'desc', label: 'Material / Descripción', category: 'base', defaultVisible: true },
      { id: 'category', label: 'Categoría', category: 'base', defaultVisible: true },
      { id: 'consumption', label: 'Consumo / Par', category: 'base', defaultVisible: true },
      { id: 'unit', label: 'Unidad', category: 'base', defaultVisible: true },
      { id: 'unitCost', label: 'Costo Unitario', category: 'base', defaultVisible: true },
      { id: 'waste', label: 'Merma %', category: 'base', defaultVisible: true },
      { id: 'totalCost', label: 'Importe / Par', category: 'base', defaultVisible: true },
      {
        id: 'rel_notes',
        label: 'Notas / Instrucción',
        category: 'relation',
        relationTable: 'Ficha Técnica',
        description: 'Instrucción especial del material en ficha',
        defaultVisible: false
      },
      { id: 'actions', label: 'Acciones', category: 'base', locked: true, defaultVisible: true }
    ]
  })

  const explosionColMgr = useTableColumnManager({
    tableId: 'tech_sheet_explosion',
    tableName: 'Simulador de Explosión BOM',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'code', label: 'Código', category: 'base', defaultVisible: true },
      { id: 'desc', label: 'Material', category: 'base', defaultVisible: true },
      { id: 'category', label: 'Categoría', category: 'base', defaultVisible: true },
      { id: 'consumption', label: 'Consumo / Par', category: 'base', defaultVisible: true },
      { id: 'required', label: 'Total Requerido', category: 'base', defaultVisible: true },
      { id: 'unit', label: 'Unidad', category: 'base', defaultVisible: true },
      { id: 'stock', label: 'Stock en Almacén', category: 'base', defaultVisible: true },
      { id: 'deficit', label: 'Déficit / Faltante', category: 'base', defaultVisible: true },
      { id: 'status', label: 'Estatus', category: 'base', defaultVisible: true },
      { id: 'totalCost', label: 'Costo Proyectado', category: 'base', defaultVisible: true },
      {
        id: 'rel_unit_cost',
        label: 'Costo Unitario',
        category: 'relation',
        relationTable: 'Catálogo Insumos',
        description: 'Costo unitario considerado para la explosión',
        defaultVisible: false
      }
    ]
  })

  const laborColMgr = useTableColumnManager({
    tableId: 'tech_sheet_labor',
    tableName: 'Mano de Obra por Concepto',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'code', label: 'Clave / Fracción', category: 'base', defaultVisible: true },
      { id: 'concept', label: 'Concepto / Operación', category: 'base', defaultVisible: true },
      { id: 'department', label: 'Departamento / Etapa', category: 'base', defaultVisible: true },
      { id: 'costPerPair', label: 'Costo / Par ($)', category: 'base', defaultVisible: true },
      {
        id: 'rel_notes',
        label: 'Notas / Especificación',
        category: 'relation',
        relationTable: 'Mano de Obra',
        description: 'Detalles o instrucciones de la operación',
        defaultVisible: true
      },
      { id: 'actions', label: 'Acciones', category: 'base', locked: true, defaultVisible: true }
    ]
  })

  const indirectColMgr = useTableColumnManager({
    tableId: 'tech_sheet_indirect',
    tableName: 'Costos Indirectos por Concepto',
    columns: [
      { id: 'num', label: '#', category: 'base', locked: true, defaultVisible: true },
      { id: 'concept', label: 'Concepto / Gasto', category: 'base', defaultVisible: true },
      { id: 'costPerPair', label: 'Costo / Par ($)', category: 'base', defaultVisible: true },
      {
        id: 'rel_notes',
        label: 'Notas / Justificación',
        category: 'relation',
        relationTable: 'Costos Indirectos',
        description: 'Detalle o base de cálculo del gasto indirecto',
        defaultVisible: true
      },
      { id: 'actions', label: 'Acciones', category: 'base', locked: true, defaultVisible: true }
    ]
  })

  // Load initial catalog, products, and company config
  useEffect(() => {
    loadAllCatalogs()
  }, [tenantId])

  // Check URL param ?model=... on load or change
  useEffect(() => {
    const urlModel = searchParams.get('model')
    if (urlModel && (sheetsList.length > 0 || registeredProducts.length > 0)) {
      const found = sheetsList.find(
        (s) => s.modelName.toLowerCase().trim() === urlModel.toLowerCase().trim()
      )
      if (found) {
        selectSheet(found)
      } else {
        // Create draft for this model
        initDraftForModel(urlModel)
      }
    }
  }, [searchParams, sheetsList, registeredProducts])

  const loadAllCatalogs = async () => {
    try {
      const [sheets, prods, mats, rates, config] = await Promise.all([
        window.posApi.technicalSheets.list({ tenantId }),
        window.posApi.products.list({ tenantId, limit: 1000 }).catch(() => []),
        window.posApi.production.materialsList({ tenantId }).catch(() => []),
        window.posApi.production.pieceworkRatesList({ tenantId }).catch(() => []),
        window.posApi.system.getCompanyConfig({ tenantId }).catch(() => null)
      ])

      const nextProds = Array.isArray(prods) ? prods : []
      registeredProductsRef.current = nextProds
      setSheetsList(sheets || [])
      setRegisteredProducts(nextProds)
      setMaterialsCatalog(mats || [])
      setPieceworkCatalog(rates || [])
      setCompanyConfig(config)

      // If no model in URL and sheets exist, pick first one
      const urlModel = searchParams.get('model')
      if (!urlModel && sheets && sheets.length > 0) {
        selectSheet(sheets[0])
      } else if (!urlModel && (!sheets || sheets.length === 0)) {
        initNewDraft()
      }
    } catch (err) {
      setError(errMessage(err))
    }
  }

  function findRegisteredProduct(model: string) {
    const term = (model || '').trim().toLowerCase()
    return registeredProductsRef.current.find(
      (p) =>
        (p.modelCode && String(p.modelCode).trim().toLowerCase() === term) ||
        (p.name && String(p.name).trim().toLowerCase() === term) ||
        (p.productName && String(p.productName).trim().toLowerCase() === term)
    )
  }

  const selectSheet = (sheet: TechnicalSheetRow) => {
    latestSelectedSheetRef.current = sheet.id
    setCurrentSheetId(sheet.id)
    setModelName(sheet.modelName)
    setFolio(sheet.folio)
    setProjectName(sheet.projectName || '')
    setStage(sheet.stage || 'Producción Activa')
    setDesignId(sheet.designId || '')
    setCustomerRef(sheet.customerRef || '')
    setColorName(sheet.colorName || '')
    setLine(sheet.line || '')
    setLastCode(sheet.lastCode || '')
    setGender(sheet.gender || '')
    setRealizoName(sheet.realizoName || '')
    setRecibioName(sheet.recibioName || '')
    setNotes(sheet.notes || '')
    const product = findRegisteredProduct(sheet.modelName)
    setPhotos(
      sheet.photos?.finished
        ? sheet.photos
        : {
            ...(sheet.photos || {}),
            ...(product?.imageUrl ? { finished: product.imageUrl } : {})
          }
    )
    setSpecs(mergeTechnicalSheetSpecs(sheet.specifications))
    setBomItems(sheet.bomItems || [])
    setLaborItems(sheet.laborItems || [])
    setIndirectCostItems(sheet.indirectCostItems || [])
    setExplosionReport(null)
    setNotice(null)
    setError(null)

    if (
      sheet.id &&
      Object.keys(sheet.photos || {}).length === 0 &&
      Object.keys(sheet.specifications || {}).length === 0
    ) {
      void window.posApi.technicalSheets
        .getById({ tenantId, id: sheet.id })
        .then((full) => {
          if (!full || latestSelectedSheetRef.current !== sheet.id) return
          const prod = findRegisteredProduct(full.modelName)
          setPhotos(
            full.photos?.finished
              ? full.photos
              : {
                  ...(full.photos || {}),
                  ...(prod?.imageUrl ? { finished: prod.imageUrl } : {})
                }
          )
          setSpecs(mergeTechnicalSheetSpecs(full.specifications))
        })
        .catch(() => {})
    }
  }

  const initNewDraft = () => {
    latestSelectedSheetRef.current = null
    setCurrentSheetId(null)
    setModelName('')
    setFolio(`FT-MDL-${String(sheetsList.length + 1).padStart(3, '0')}`)
    setProjectName('')
    setStage('Producción Activa')
    setDesignId('')
    setCustomerRef('')
    setColorName('')
    setLine('')
    setLastCode('')
    setGender('')
    setRealizoName('')
    setRecibioName('')
    setNotes('')
    setPhotos({})
    setSpecs(createEmptyTechnicalSheetSpecs())
    setBomItems([])
    setLaborItems([])
    setIndirectCostItems([])
    setExplosionReport(null)
    setNotice(null)
    setError(null)
  }

  const initDraftForModel = (model: string) => {
    latestSelectedSheetRef.current = null
    // Find if registered product exists
    const prod = findRegisteredProduct(model)

    setCurrentSheetId(null)
    setModelName(model)
    setFolio(`FT-MDL-${String(sheetsList.length + 1).padStart(3, '0')}`)
    setProjectName(prod?.labelLine || '')
    setStage('Producción Activa')
    setDesignId(prod?.styleCode || '')
    setCustomerRef('')
    setColorName(prod?.color || '')
    setLine(prod?.labelLine || '')
    setLastCode('')
    setGender('')
    setRealizoName('')
    setRecibioName('')
    setNotes('')
    setPhotos(prod?.imageUrl ? { finished: prod.imageUrl } : {})
    setSpecs(
      mergeTechnicalSheetSpecs({
        corte: {
          piel_corte_1: prod?.materialUpper || '',
          forro: prod?.materialLining || ''
        },
        suela_estructura: {
          suela: prod?.materialSole || ''
        }
      })
    )
    setBomItems([])
    setLaborItems([])
    setIndirectCostItems([])
    setExplosionReport(null)
  }

  const {
    totalMaterialsCostPerPair: totalCostPerPair,
    totalLaborCostPerPair,
    totalIndirectCostPerPair,
    totalCombinedCostPerPair
  } = useMemo(
    () => calculateTechnicalSheetCosting(bomItems, laborItems, indirectCostItems),
    [bomItems, laborItems, indirectCostItems]
  )

  // Save current sheet
  const handleSaveSheet = async () => {
    if (!modelName.trim()) {
      setError('Debes especificar el nombre o código del Modelo para la Ficha Técnica.')
      return
    }

    try {
      setSaving(true)
      setError(null)

      const input: SaveTechnicalSheetInput = {
        tenantId,
        id: currentSheetId || undefined,
        modelName: modelName.trim(),
        folio: folio.trim(),
        projectName: projectName.trim() || null,
        stage: stage.trim() || 'Producción Activa',
        designId: designId.trim() || null,
        customerRef: customerRef.trim() || null,
        colorName: colorName.trim() || null,
        line: line.trim() || null,
        lastCode: lastCode.trim() || null,
        gender: gender.trim() || null,
        realizoName: realizoName.trim() || null,
        recibioName: recibioName.trim() || null,
        notes: notes.trim() || null,
        photos,
        specifications: specs,
        bomItems,
        laborItems,
        indirectCostItems,
        totalMaterialsCostPerPair: totalCostPerPair,
        totalLaborCostPerPair,
        totalIndirectCostPerPair
      }

      const saved = await window.posApi.technicalSheets.save(input)
      setNotice(`Ficha Técnica guardada exitosamente: ${saved.modelName} (${saved.folio}).`)

      // Reload list
      const updatedList = await window.posApi.technicalSheets.list({ tenantId })
      setSheetsList(updatedList)
      selectSheet(saved)
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setSaving(false)
    }
  }

  // Handle Photo upload (Optimize to WebP with FileReader fallback)
  const handlePhotoUpload = async (slot: keyof TechnicalSheetPartPhotos, file: File | Blob) => {
    try {
      const res = await optimizeImageToWebP(file, 800, 0.82)
      if (res.dataUrl) {
        setPhotos((prev) => ({ ...prev, [slot]: res.dataUrl }))
        return
      }
    } catch {
      // Fallback to raw FileReader below
    }

    await new Promise<void>((resolve) => {
      const reader = new FileReader()
      reader.onload = (e) => {
        const dataUrl = e.target?.result as string
        if (dataUrl) {
          setPhotos((prev) => ({ ...prev, [slot]: dataUrl }))
        }
        resolve()
      }
      reader.onerror = () => resolve()
      reader.readAsDataURL(file)
    })
  }

  const handlePhotoDataUrl = async (slot: keyof TechnicalSheetPartPhotos, sourceDataUrl: string) => {
    try {
      const res = await optimizeDataUrlToWebP(sourceDataUrl, 800, 0.82)
      if (res.dataUrl) {
        setPhotos((prev) => ({ ...prev, [slot]: res.dataUrl }))
        return
      }
    } catch {
      // Fallback to original dataUrl
    }
    setPhotos((prev) => ({ ...prev, [slot]: sourceDataUrl }))
  }

  const extractClipboardImageFile = (clipboardData?: DataTransfer | null): File | Blob | null => {
    if (!clipboardData) return null
    const items = clipboardData.items
    if (items) {
      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile()
          if (blob) return blob
        }
      }
    }
    const files = clipboardData.files
    if (files) {
      for (let i = 0; i < files.length; i++) {
        if (files[i].type.startsWith('image/')) {
          return files[i]
        }
      }
    }
    return null
  }

  const getPhotoSlotLabel = (slot: PhotoSlotKey): string =>
    PHOTO_SLOTS.find((s) => s.key === slot)?.label.replace(/^★\s*/, '') || slot

  const handlePastePhotoFromClipboard = async (slot: PhotoSlotKey) => {
    setActivePhotoSlot(slot)
    try {
      const nativeClip = await window.posApi?.system
        ?.readClipboard?.({ includeImage: true, includeText: false })
        .catch(() => null)
      if (nativeClip?.imageDataUrl) {
        await handlePhotoDataUrl(slot, nativeClip.imageDataUrl)
        setError(null)
        setNotice(`Imagen pegada desde el portapapeles en "${getPhotoSlotLabel(slot)}".`)
        return
      }

      if (navigator.clipboard?.read) {
        const clipItems = await navigator.clipboard.read()
        for (const item of clipItems) {
          const imgType = item.types.find((t) => t.startsWith('image/'))
          if (imgType) {
            const blob = await item.getType(imgType)
            await handlePhotoUpload(slot, blob)
            setError(null)
            setNotice(`Imagen pegada desde el portapapeles en "${getPhotoSlotLabel(slot)}".`)
            return
          }
        }
      }

      setError(
        'No se encontró ninguna imagen en el portapapeles. Copia una imagen (Ctrl+C) e intenta de nuevo.'
      )
    } catch (err) {
      setError(`No se pudo leer la imagen del portapapeles: ${errMessage(err)}`)
    }
  }

  const handlePhotoCardPaste = async (slot: PhotoSlotKey, e: ClipboardEvent<HTMLDivElement>) => {
    setActivePhotoSlot(slot)
    const imgFile = extractClipboardImageFile(e.clipboardData)
    if (imgFile) {
      e.preventDefault()
      e.stopPropagation()
      await handlePhotoUpload(slot, imgFile)
      setError(null)
      setNotice(`Imagen pegada desde el portapapeles en "${getPhotoSlotLabel(slot)}".`)
      return
    }

    const pastedText = e.clipboardData?.getData('text/plain') || ''
    if (!pastedText.trim()) {
      e.preventDefault()
      e.stopPropagation()
      await handlePastePhotoFromClipboard(slot)
    }
  }

  const applyParsedClipboardToSheet = (parsed: ParsedTechnicalSheetClipboard) => {
    const patch = parsed.specsPatch
    if (patch && Object.keys(patch).length > 0) {
      setSpecs((prev) => {
        const mergedCorteDetalle: NonNullable<TechnicalSheetSpecifications['corte_detalle']> = {
          ...(prev.corte_detalle || {})
        }
        if (patch.corte_detalle) {
          for (const [k, v] of Object.entries(patch.corte_detalle)) {
            mergedCorteDetalle[k] = {
              ...(mergedCorteDetalle[k] || {}),
              ...v
            }
          }
        }
        return {
          ...prev,
          muestras: patch.muestras
            ? { ...(prev.muestras || {}), ...patch.muestras }
            : prev.muestras,
          corte_detalle: patch.corte_detalle ? mergedCorteDetalle : prev.corte_detalle,
          corte: patch.corte ? { ...(prev.corte || {}), ...patch.corte } : prev.corte,
          bordados: patch.bordados ? { ...(prev.bordados || {}), ...patch.bordados } : prev.bordados,
          accesorios: patch.accesorios
            ? { ...(prev.accesorios || {}), ...patch.accesorios }
            : prev.accesorios,
          suela_estructura: patch.suela_estructura
            ? { ...(prev.suela_estructura || {}), ...patch.suela_estructura }
            : prev.suela_estructura,
          empaque: patch.empaque ? { ...(prev.empaque || {}), ...patch.empaque } : prev.empaque,
          otros: patch.otros ? { ...(prev.otros || {}), ...patch.otros } : prev.otros
        }
      })
    }

    const hp = parsed.headerPatch
    if (hp.modelName !== undefined) {
      setModelName(hp.modelName)
    } else if (!modelName.trim() && hp.designId) {
      setModelName(hp.designId)
    }
    if (hp.folio !== undefined) setFolio(hp.folio)
    if (hp.projectName !== undefined) setProjectName(hp.projectName)
    if (hp.designId !== undefined) setDesignId(hp.designId)
    if (hp.customerRef !== undefined) setCustomerRef(hp.customerRef)
    if (hp.colorName !== undefined) setColorName(hp.colorName)
    if (hp.line !== undefined) setLine(hp.line)
    if (hp.lastCode !== undefined) setLastCode(hp.lastCode)
    if (hp.gender !== undefined) setGender(hp.gender)
    if (hp.realizoName !== undefined) setRealizoName(hp.realizoName)
    if (hp.recibioName !== undefined) setRecibioName(hp.recibioName)
    if (hp.notes !== undefined) setNotes(hp.notes)

    setActiveTab('specs')
    setError(null)
    setNotice(
      `Se colocaron ${parsed.matchedCount} campo(s) desde el portapapeles en su caja correspondiente.`
    )
  }

  const handlePasteSpecsFromClipboard = async () => {
    try {
      let text = ''
      const nativeClip = await window.posApi?.system
        ?.readClipboard?.({ includeImage: false, includeText: true })
        .catch(() => null)
      if (nativeClip?.text) {
        text = nativeClip.text
      } else if (navigator.clipboard?.readText) {
        text = await navigator.clipboard.readText()
      }

      if (!text.trim()) {
        setError('El portapapeles no contiene texto de especificaciones.')
        return
      }

      const parsed = parseTechnicalSheetClipboard(text)
      if (parsed.matchedCount > 0) {
        applyParsedClipboardToSheet(parsed)
      } else {
        setError('No se reconocieron campos de ficha técnica en el texto del portapapeles.')
      }
    } catch (err) {
      setError(`No se pudo leer el texto del portapapeles: ${errMessage(err)}`)
    }
  }

  const handleWorkspacePaste = async (e: ClipboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented) return

    const pastedText = e.clipboardData?.getData('text/plain') || ''
    if (pastedText.trim()) {
      const parsed = parseTechnicalSheetClipboard(pastedText)
      if (parsed.matchedCount >= 1) {
        e.preventDefault()
        applyParsedClipboardToSheet(parsed)
      }
      return
    }

    const activeTag = (document.activeElement as HTMLElement | null)?.tagName
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
      return
    }

    const imgFile = extractClipboardImageFile(e.clipboardData)
    if (imgFile) {
      e.preventDefault()
      setActiveSpecsSegment('muestra')
      await handlePhotoUpload(activePhotoSlot, imgFile)
      setError(null)
      setNotice(`Imagen pegada desde el portapapeles en "${getPhotoSlotLabel(activePhotoSlot)}".`)
      return
    }

    if (activeTab === 'specs') {
      e.preventDefault()
      setActiveSpecsSegment('muestra')
      await handlePastePhotoFromClipboard(activePhotoSlot)
    }
  }

  // Update a specification field
  const updateSpecField = (
    category: keyof TechnicalSheetSpecifications,
    field: string,
    value: string
  ) => {
    setSpecs((prev) => ({
      ...prev,
      [category]: {
        ...(prev[category] || {}),
        [field]: value
      }
    }))
  }

  const updateCorteDetailField = (
    detailKey: string,
    prop: 'proveedor' | 'comentarios',
    value: string
  ) => {
    setSpecs((prev) => ({
      ...prev,
      corte_detalle: {
        ...(prev.corte_detalle || {}),
        [detailKey]: {
          ...(prev.corte_detalle?.[detailKey] || {}),
          [prop]: value
        }
      }
    }))
  }

  // Datos de la ficha en el formato por bloques de la plantilla (captura, copiado e importación)
  const templateData: TemplateSheetData = {
    modelName,
    designId,
    gender,
    lastCode,
    colorName,
    notes: notes || specs.otros?.notas || '',
    specs
  }

  const getTemplateRefValue = (ref: string): string => getTemplateValue(templateData, ref)

  const setTemplateRefValue = (ref: string, value: string): void => {
    if (ref.startsWith('sheet:')) {
      switch (ref.slice(6)) {
        case 'modelName':
          setModelName(value)
          break
        case 'designId':
          setDesignId(value)
          break
        case 'gender':
          setGender(value)
          break
        case 'lastCode':
          setLastCode(value)
          break
        case 'colorName':
          setColorName(value)
          break
        case 'notes':
          setNotes(value)
          updateSpecField('otros', 'notas', value)
          break
      }
      return
    }
    const [group, key] = ref.slice(5).split('.')
    updateSpecField(group as keyof TechnicalSheetSpecifications, key, value)
  }

  const countFilledTemplateRows = (rows: TemplateRow[], withDetail = false): number =>
    rows.reduce((acc, row) => {
      if (getTemplateRefValue(row.ref).trim() !== '') return acc + 1
      if (withDetail && row.detail) {
        const det = specs.corte_detalle?.[templateDetailKey(row.ref)]
        if (det?.proveedor?.trim() || det?.comentarios?.trim()) return acc + 1
      }
      return acc
    }, 0)

  const loadedPhotosCount =
    PHOTO_SLOTS.filter((slot) => Boolean(photos[slot.key])).length + (photos.other?.length || 0)

  const specsSegments: { id: SpecsSegmentTab; label: string; filled: number; total: number }[] = [
    {
      id: 'muestra',
      label: '1. Fotos y Muestra',
      filled: countFilledTemplateRows(TEMPLATE_HEADER_ROWS) + loadedPhotosCount,
      total: TEMPLATE_HEADER_ROWS.length + PHOTO_SLOTS.length
    },
    {
      id: 'corte',
      label: '2. Corte',
      filled: countFilledTemplateRows(TEMPLATE_CORTE_ROWS, true),
      total: TEMPLATE_CORTE_ROWS.length
    },
    {
      id: 'pespunte_bordado',
      label: '3. Pespunte y Bordado',
      filled:
        countFilledTemplateRows(TEMPLATE_PESPUNTE_ROWS) +
        countFilledTemplateRows(TEMPLATE_BORDADO_ROWS),
      total: TEMPLATE_PESPUNTE_ROWS.length + TEMPLATE_BORDADO_ROWS.length
    },
    {
      id: 'montado',
      label: '4. Montado y Acabado',
      filled: countFilledTemplateRows(TEMPLATE_MONTADO_ROWS),
      total: TEMPLATE_MONTADO_ROWS.length
    },
    {
      id: 'adorno',
      label: '5. Adorno y Empaque',
      filled: countFilledTemplateRows(TEMPLATE_ADORNO_ROWS),
      total: TEMPLATE_ADORNO_ROWS.length
    },
    {
      id: 'notas_otros',
      label: '6. Notas y Otros',
      filled:
        countFilledTemplateRows(TEMPLATE_NOTES_ROWS) + countFilledTemplateRows(TEMPLATE_EXTRA_ROWS),
      total: TEMPLATE_NOTES_ROWS.length + TEMPLATE_EXTRA_ROWS.length
    }
  ]

  const activeSpecsIndex = Math.max(
    0,
    specsSegments.findIndex((seg) => seg.id === activeSpecsSegment)
  )

  const handleCopySheetToClipboard = async (): Promise<void> => {
    const text = buildTemplateClipboardText(templateData)
    try {
      let copied = false
      try {
        await navigator.clipboard.writeText(text)
        copied = true
      } catch {
        const area = document.createElement('textarea')
        area.value = text
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        copied = document.execCommand('copy')
        document.body.removeChild(area)
      }
      if (!copied) throw new Error('El sistema no permitió copiar al portapapeles.')
      setError(null)
      setNotice('Ficha copiada al portapapeles con el formato por bloques de la plantilla.')
    } catch (err) {
      setError(`No se pudo copiar la ficha: ${errMessage(err)}`)
    }
  }

  const handleImportWorkbook = async (): Promise<void> => {
    try {
      const picked = await window.posApi.system.selectExcelFileDialog()
      if (!picked?.ok || !picked.filePath) return

      setImporting(true)
      setError(null)
      setNotice(null)

      const book = await window.posApi.technicalSheets.parseWorkbook({
        tenantId,
        filePath: picked.filePath
      })
      if (!book.ok) {
        setError(book.error || 'No se pudo leer el archivo seleccionado.')
        return
      }

      const optimize = async (url: string): Promise<string> => {
        try {
          return (await optimizeDataUrlToWebP(url, 800, 0.82)).dataUrl
        } catch {
          return url
        }
      }

      const parsedSheets = book.sheets.map((sheet) => ({
        sheet,
        parsed: parseTechnicalSheetClipboard(sheet.text)
      }))
      const modelCounts = new Map<string, number>()
      for (const { parsed } of parsedSheets) {
        const raw = (parsed.headerPatch.modelName || '').trim().toLowerCase()
        if (raw) modelCounts.set(raw, (modelCounts.get(raw) || 0) + 1)
      }

      const knownSheets: TechnicalSheetRow[] = [...sheetsList]
      const usedNamesInImport = new Set<string>()
      let created = 0
      let updated = 0
      const skipped: string[] = []
      const failed: string[] = []
      let lastSaved: TechnicalSheetRow | null = null

      for (let sheetIdx = 0; sheetIdx < parsedSheets.length; sheetIdx++) {
        const { sheet, parsed } = parsedSheets[sheetIdx]
        if (parsed.matchedCount === 0) {
          skipped.push(sheet.sheetName)
          continue
        }
        try {
          const hp = parsed.headerPatch
          const rawModel = (hp.modelName || '').trim()
          const rawDesign = (hp.designId || '').trim()
          const tabName = sheet.sheetName.trim()
          const isGenericTab = /^(?:hoja|sheet)\s*\d+$/i.test(tabName)

          let existingRow: TechnicalSheetRow | undefined
          if (rawDesign) {
            existingRow = knownSheets.find((s) => {
              const sDesign = (s.designId || '').trim().toLowerCase()
              if (sDesign !== rawDesign.toLowerCase()) return false
              if (!rawModel) return true
              const sModel = s.modelName.trim().toLowerCase()
              const rModel = rawModel.toLowerCase()
              return sModel === rModel || sModel.startsWith(`${rModel} (`)
            })
          }

          const baseModel = rawModel || (!isGenericTab ? tabName : '') || rawDesign || tabName
          const hasCollision =
            (rawModel !== '' && (modelCounts.get(rawModel.toLowerCase()) || 0) > 1) ||
            knownSheets.some((s) => {
              const sDesign = (s.designId || '').trim().toLowerCase()
              return (
                s.modelName.trim().toLowerCase() === baseModel.toLowerCase() &&
                rawDesign !== '' &&
                sDesign !== '' &&
                sDesign !== rawDesign.toLowerCase()
              )
            }) ||
            usedNamesInImport.has(baseModel.toLowerCase())

          let sheetModel = baseModel
          if (existingRow && !usedNamesInImport.has(existingRow.modelName.trim().toLowerCase())) {
            sheetModel = existingRow.modelName.trim()
          } else if (hasCollision) {
            if (rawDesign && !baseModel.toLowerCase().includes(rawDesign.toLowerCase())) {
              sheetModel = `${baseModel} (${rawDesign})`
            } else if (!isGenericTab && tabName.toLowerCase() !== baseModel.toLowerCase()) {
              sheetModel = `${baseModel} (${tabName})`
            } else {
              sheetModel = `${baseModel} (${sheetIdx + 1})`
            }
          }

          if (!existingRow) {
            existingRow = knownSheets.find(
              (s) => s.modelName.trim().toLowerCase() === sheetModel.toLowerCase()
            )
          }

          const existing = existingRow
            ? await window.posApi.technicalSheets.getById({ tenantId, id: existingRow.id })
            : null

          const importedPhotos: TechnicalSheetPartPhotos = { ...(existing?.photos || {}) }
          if (sheet.images.finished) importedPhotos.finished = await optimize(sheet.images.finished)
          if (sheet.images.other.length > 0) {
            importedPhotos.other = await Promise.all(sheet.images.other.map(optimize))
          }

          const input: SaveTechnicalSheetInput = {
            tenantId,
            id: existing?.id,
            productId: existing?.productId ?? null,
            modelName: sheetModel,
            folio: existing?.folio || '',
            projectName: hp.projectName ?? existing?.projectName ?? null,
            stage: existing?.stage || 'Muestra',
            designId: hp.designId ?? existing?.designId ?? null,
            customerRef: hp.customerRef ?? existing?.customerRef ?? null,
            colorName: hp.colorName ?? existing?.colorName ?? null,
            line: hp.line ?? existing?.line ?? null,
            lastCode: hp.lastCode ?? existing?.lastCode ?? null,
            gender: hp.gender ?? existing?.gender ?? null,
            photos: importedPhotos,
            specifications: mergeSpecsPatch(
              mergeTechnicalSheetSpecs(existing?.specifications),
              parsed.specsPatch
            ),
            bomItems: existing?.bomItems || [],
            laborItems: existing?.laborItems || [],
            indirectCostItems: existing?.indirectCostItems || [],
            realizoName: hp.realizoName ?? existing?.realizoName ?? null,
            recibioName: hp.recibioName ?? existing?.recibioName ?? null,
            notes: hp.notes ?? existing?.notes ?? null
          }
          lastSaved = await window.posApi.technicalSheets.save(input)
          const savedIdx = knownSheets.findIndex((s) => s.id === lastSaved!.id)
          if (savedIdx >= 0) knownSheets[savedIdx] = lastSaved
          else knownSheets.push(lastSaved)
          usedNamesInImport.add(sheetModel.toLowerCase())

          if (existing) updated += 1
          else created += 1
        } catch (err) {
          failed.push(`${sheet.sheetName} (${errMessage(err)})`)
        }
      }

      const updatedList = await window.posApi.technicalSheets.list({ tenantId })
      setSheetsList(updatedList)
      if (lastSaved) selectSheet(lastSaved)

      const parts = [
        `Importación de "${book.fileName}": ${created} ficha(s) nueva(s), ${updated} actualizada(s).`
      ]
      if (skipped.length > 0) parts.push(`Hojas sin datos reconocibles: ${skipped.join(', ')}.`)
      if (failed.length > 0) {
        setError(`No se pudieron importar: ${failed.join('; ')}`)
      }
      setNotice(parts.join(' '))
    } catch (err) {
      setError(`No se pudo importar el archivo: ${errMessage(err)}`)
    } finally {
      setImporting(false)
    }
  }

  // Add BOM item
  const handleAddBomItem = () => {
    const desc = newBomDesc.trim() || newBomCode.trim()
    if (!desc) {
      alert('Especifica el código o descripción del material.')
      return
    }

    const consumption = Math.max(0.0001, parseFloat(newBomConsumption) || 1)
    const unitCost = Math.max(0, parseFloat(newBomUnitCost) || 0)
    const waste = Math.max(0, parseFloat(newBomWaste) || 0)
    const totalCostPerPair = calculateBomItemCostPerPair({
      consumptionPerPair: consumption,
      unitCost,
      wastePercentage: waste
    })

    const newItem: TechnicalSheetBomItem = {
      id: 'bom-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      materialId: selectedMaterialId || null,
      materialCode: newBomCode.trim() || desc.substring(0, 10).toUpperCase(),
      description: desc,
      category: newBomCategory.trim() || 'Corte',
      unit: newBomUnit.trim() || 'dm',
      consumptionPerPair: consumption,
      unitCost,
      wastePercentage: waste,
      totalCostPerPair,
      notes: newBomNotes.trim()
    }

    setBomItems((prev) => [...prev, newItem])
    setAddBomModalOpen(false)

    // Reset modal fields
    setSelectedMaterialId('')
    setNewBomCode('')
    setNewBomDesc('')
    setNewBomCategory('')
    setNewBomUnit('dm')
    setNewBomConsumption('1')
    setNewBomUnitCost('0')
    setNewBomWaste('0')
    setNewBomNotes('')
  }

  // Pick material from catalog in modal
  const handleSelectMaterialFromCatalog = (matId: string) => {
    setSelectedMaterialId(matId)
    const mat = materialsCatalog.find((m) => m.id === matId)
    if (mat) {
      setNewBomCode(mat.code)
      setNewBomDesc(mat.name)
      setNewBomCategory(mat.category)
      setNewBomUnit(mat.unit)
      setNewBomUnitCost(String((mat as any).costUnit || (mat as any).unitCost || 0 || 0))
    }
  }

  // Remove BOM item
  const handleRemoveBomItem = (id: string) => {
    setBomItems((prev) => prev.filter((it) => it.id !== id))
  }

  // Add Labor concept item
  const handleAddLaborItem = () => {
    const concept = newLaborConcept.trim()
    if (!concept) {
      alert('Especifica el concepto o actividad de mano de obra.')
      return
    }

    const costPerPair = Math.max(0, Math.round((parseFloat(newLaborCost) || 0) * 100) / 100)
    const newItem: TechnicalSheetLaborItem = {
      id: 'lab-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      code: newLaborCode.trim() || `MO-${String(laborItems.length + 1).padStart(2, '0')}`,
      concept,
      department: newLaborDepartment.trim() || 'General',
      costPerPair,
      notes: newLaborNotes.trim()
    }

    setLaborItems((prev) => [...prev, newItem])
    setAddLaborModalOpen(false)
    setSelectedPieceworkRateId('')
    setNewLaborCode('')
    setNewLaborConcept('')
    setNewLaborDepartment('Corte')
    setNewLaborCost('0')
    setNewLaborNotes('')
  }

  // Pick piecework rate from catalog in Labor modal
  const handleSelectPieceworkFromCatalog = (rateId: string) => {
    setSelectedPieceworkRateId(rateId)
    const rate = pieceworkCatalog.find((r) => r.id === rateId)
    if (rate) {
      setNewLaborCode(`F${rate.fractionNumber}`)
      setNewLaborConcept(rate.fractionName)
      setNewLaborDepartment(rate.department || 'General')
      setNewLaborCost(String(rate.pricePerPair || 0))
      setNewLaborNotes(rate.notes || '')
    }
  }

  // Remove Labor item
  const handleRemoveLaborItem = (id: string) => {
    setLaborItems((prev) => prev.filter((it) => it.id !== id))
  }

  // Inline update cost for a Labor item
  const handleUpdateLaborItemCost = (id: string, rawValue: string) => {
    const parsed = Math.max(0, parseFloat(rawValue) || 0)
    setLaborItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, costPerPair: Math.round(parsed * 100) / 100 } : it))
    )
  }

  // Add Indirect cost concept item
  const handleAddIndirectItem = () => {
    const concept = newIndirectConcept.trim()
    if (!concept) {
      alert('Especifica el concepto o gasto indirecto.')
      return
    }

    const costPerPair = Math.max(0, Math.round((parseFloat(newIndirectCost) || 0) * 100) / 100)
    const newItem: TechnicalSheetIndirectCostItem = {
      id: 'ind-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4),
      concept,
      costPerPair,
      notes: newIndirectNotes.trim()
    }

    setIndirectCostItems((prev) => [...prev, newItem])
    setAddIndirectModalOpen(false)
    setNewIndirectConcept('')
    setNewIndirectCost('0')
    setNewIndirectNotes('')
  }

  // Remove Indirect cost item
  const handleRemoveIndirectItem = (id: string) => {
    setIndirectCostItems((prev) => prev.filter((it) => it.id !== id))
  }

  // Inline update cost for an Indirect cost item
  const handleUpdateIndirectItemCost = (id: string, rawValue: string) => {
    const parsed = Math.max(0, parseFloat(rawValue) || 0)
    setIndirectCostItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, costPerPair: Math.round(parsed * 100) / 100 } : it))
    )
  }

  // Run live explosion
  const handleRunExplosion = async () => {
    if (!currentSheetId && bomItems.length === 0) {
      setError('Debes guardar la Ficha Técnica con al menos un material en el BOM antes de explosionar.')
      return
    }

    try {
      setSimulatingExplosion(true)
      setError(null)

      // If sheet is already saved in DB, invoke IPC explode
      if (currentSheetId) {
        const report = await window.posApi.technicalSheets.explode({
          tenantId,
          sheetId: currentSheetId,
          pairsCount: explosionPairs
        })
        setExplosionReport(report)
      } else {
        setExplosionReport(
          calculateMaterialExplosion({
            modelName: modelName || 'Borrador',
            folio: folio || 'FT-DRAFT',
            pairsCount: explosionPairs,
            bomItems,
            resolveStockOnHand: (item) => {
              const mat = materialsCatalog.find(
                (m) =>
                  (item.materialId && m.id === item.materialId) ||
                  (item.materialCode && m.code.toLowerCase() === item.materialCode.toLowerCase())
              )
              return mat ? mat.stockOnHand : 0
            }
          })
        )
      }
    } catch (err) {
      setError(errMessage(err))
    } finally {
      setSimulatingExplosion(false)
    }
  }

  // Navigation across sheets catalog (Acumatica Master Record Navigation)
  const currentSheetIndex = useMemo(() => {
    if (!currentSheetId) return -1
    return sheetsList.findIndex((s) => s.id === currentSheetId)
  }, [currentSheetId, sheetsList])

  const canGoPrev = currentSheetIndex > 0
  const canGoNext = currentSheetIndex >= 0 && currentSheetIndex < sheetsList.length - 1

  const handleFirstRecord = () => {
    if (sheetsList.length > 0) selectSheet(sheetsList[0])
  }
  const handlePrevRecord = () => {
    if (canGoPrev) selectSheet(sheetsList[currentSheetIndex - 1])
  }
  const handleNextRecord = () => {
    if (canGoNext) selectSheet(sheetsList[currentSheetIndex + 1])
  }
  const handleLastRecord = () => {
    if (sheetsList.length > 0) selectSheet(sheetsList[sheetsList.length - 1])
  }

  return (
    <div onPaste={handleWorkspacePaste} className="erp-workspace space-y-2 p-2 max-w-7xl mx-auto">
      {notice ? <Alert variant="success">{notice}</Alert> : null}
      {error ? <Alert variant="error">{error}</Alert> : null}

      {/* =====================================================================
          1. ENCABEZADO MAESTRO DE REGISTRO ESTILO ACUMATICA ERP (CATÁLOGO BOM)
         ===================================================================== */}
      <div className="erp-doc-header space-y-2">
        {/* Título de Documento y Barra de Comandos Superior */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
          {/* Título de Ficha / Documento */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Ficha Técnica / BOM:</span>
            <span className="text-sm font-black font-mono text-slate-900 dark:text-slate-100">
              {folio ? `${folio} · ${modelName || 'Sin Modelo'}` : (modelName ? `${modelName} (Borrador)` : 'NUEVA FICHA TÉCNICA')}
            </span>
            {stage && (
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                stage === 'Producción Activa'
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-950/80 dark:text-emerald-300'
                  : stage === 'Descontinuado'
                  ? 'bg-rose-100 text-rose-800 border border-rose-300 dark:bg-rose-950/80 dark:text-rose-300'
                  : 'bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-950/80 dark:text-amber-300'
              }`}>
                {stage}
              </span>
            )}
          </div>

          {/* Botonera de Registro Maestro estilo ERP */}
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={initNewDraft}
              className="erp-icon-btn"
              title="Deshacer cambios / Limpiar formulario"
            >
              <RotateCcw size={14} />
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={handleSaveSheet}
              className="erp-icon-btn !text-sky-600 hover:!bg-sky-50"
              title="Guardar Registro (Ctrl+S)"
            >
              <Save size={14} />
            </button>

            <button
              type="button"
              onClick={loadAllCatalogs}
              className="erp-icon-btn"
              title="Refrescar catálogo desde SQLite"
            >
              <RefreshCw size={14} />
            </button>

            <button
              type="button"
              onClick={initNewDraft}
              className="erp-icon-btn !text-emerald-700 hover:!bg-emerald-50"
              title="Nueva Ficha Técnica (+)"
            >
              <Plus size={15} />
            </button>

            <div className="erp-toolbar-sep" />

            {/* Navegación de Registros: |<  <  [X / Y]  >  >| */}
            <button
              type="button"
              disabled={sheetsList.length === 0 || currentSheetIndex === 0}
              onClick={handleFirstRecord}
              className="erp-icon-btn disabled:opacity-30 disabled:cursor-not-allowed"
              title="Primer Registro (|◀)"
            >
              <ChevronFirst size={15} />
            </button>

            <button
              type="button"
              disabled={!canGoPrev}
              onClick={handlePrevRecord}
              className="erp-icon-btn disabled:opacity-30 disabled:cursor-not-allowed"
              title="Registro Anterior (◀)"
            >
              <ChevronLeft size={15} />
            </button>

            <span className="text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300 px-1.5 select-none">
              {sheetsList.length > 0 ? `${currentSheetIndex >= 0 ? currentSheetIndex + 1 : 1} / ${sheetsList.length}` : '0 / 0'}
            </span>

            <button
              type="button"
              disabled={!canGoNext}
              onClick={handleNextRecord}
              className="erp-icon-btn disabled:opacity-30 disabled:cursor-not-allowed"
              title="Siguiente Registro (▶)"
            >
              <ChevronRight size={15} />
            </button>

            <button
              type="button"
              disabled={sheetsList.length === 0 || currentSheetIndex === sheetsList.length - 1}
              onClick={handleLastRecord}
              className="erp-icon-btn disabled:opacity-30 disabled:cursor-not-allowed"
              title="Último Registro (▶|)"
            >
              <ChevronLast size={15} />
            </button>

            <div className="erp-toolbar-sep" />

            {/* Acciones del Documento */}
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleImportWorkbook()}
              className="erp-btn bg-violet-50 text-violet-800 border-violet-300 hover:bg-violet-100 disabled:opacity-50"
              title="Importar un Excel con fichas técnicas (cada hoja es un modelo)"
            >
              <FileSpreadsheet size={12} />
              <span>{importing ? 'Importando...' : 'Importar Excel'}</span>
            </button>
            <button
              type="button"
              onClick={handlePasteSpecsFromClipboard}
              className="erp-btn bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100"
              title="Pegar campos desde el portapapeles (Excel / texto) en sus cajas"
            >
              <ClipboardPaste size={12} />
              <span>Pegar Portapapeles</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopySheetToClipboard()}
              className="erp-btn bg-sky-50 text-sky-800 border-sky-300 hover:bg-sky-100"
              title="Copiar la ficha completa con el mismo formato por bloques de la plantilla"
            >
              <Copy size={12} />
              <span>Copiar Ficha</span>
            </button>

            <button
              type="button"
              data-tour="ts-print"
              onClick={() => setMuestrasPrintModalOpen(true)}
              className="erp-btn bg-brand-50 text-brand-800 border-brand-300 hover:bg-brand-100"
              title="Imprimir Ficha Técnica Muestras (Diseño & Desarrollo, 3 páginas)"
            >
              <Printer size={12} />
              <span>Imprimir Ficha</span>
            </button>

            <button
              type="button"
              data-tour="ts-costs"
              onClick={() => setCostsPrintModalOpen(true)}
              className="erp-btn bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100"
              title="Imprimir Hoja de Costos por Par y por Lote"
            >
              <Receipt size={12} />
              <span>Hoja de Costos</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('explosion')
                if (!explosionReport) handleRunExplosion()
              }}
              className="erp-btn erp-btn-primary"
              title="Ejecutar explosión y cálculo de insumos"
            >
              <PackageCheck size={12} />
              <span>Explosión BOM</span>
            </button>
          </div>
        </div>

        {/* =====================================================================
            2. FORMULARIO MAESTRO DE 2 COLUMNAS (ESTILO ACUMATICA ERP)
           ===================================================================== */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-1">
          {/* Columna Izquierda (Campos de Entrada y Lookups): 65% ancho */}
          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-12 gap-x-3 gap-y-1.5 text-xs items-center">
            {/* Modelo con Lookup */}
            <div className="sm:col-span-3 text-right font-medium text-slate-600 dark:text-slate-400">
              <span className="text-red-500 font-bold mr-0.5">*</span>Modelo / ID:
            </div>
            <div className="sm:col-span-5">
              <div className="erp-lookup-box">
                <input
                  type="text"
                  data-tour="ts-model"
                  list="registered-models-list"
                  value={modelName}
                  onChange={(e) => {
                    const val = e.target.value
                    setModelName(val)
                    const found = sheetsList.find(
                      (s) => s.modelName.toLowerCase() === val.toLowerCase()
                    )
                    if (found) {
                      selectSheet(found)
                    } else if (findRegisteredProduct(val)) {
                      initDraftForModel(val)
                    }
                  }}
                  placeholder="Modelo registrado..."
                  className="erp-input font-bold"
                />
                <Search size={12} className="erp-lookup-icon" />
              </div>
              <datalist id="registered-models-list">
                {sheetsList.map((s) => (
                  <option key={s.id} value={s.modelName}>
                    {s.modelName}{s.designId ? ` (${s.designId})` : ''} — Folio: {s.folio}
                  </option>
                ))}
                {registeredProducts
                  .filter((p) => p.modelCode && !sheetsList.some((s) => s.modelName === p.modelCode))
                  .map((p) => (
                    <option key={p.productId} value={p.modelCode}>
                      {p.modelCode} (Catálogo Inventario)
                    </option>
                  ))}
              </datalist>
            </div>
            <div className="sm:col-span-4 flex items-center gap-1.5">
              <span className="text-slate-500 font-medium">Folio:</span>
              <input
                type="text"
                value={folio}
                onChange={(e) => setFolio(e.target.value)}
                placeholder="FT-001"
                className="erp-input font-mono font-bold text-center !w-28 bg-slate-50 dark:bg-slate-900"
              />
            </div>

            {/* Proyecto / Colección */}
            <div className="sm:col-span-3 text-right font-medium text-slate-600 dark:text-slate-400">
              Proyecto / Colección:
            </div>
            <div className="sm:col-span-9">
              <input
                type="text"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Ej. Colección Vaquera Invierno 2026"
                className="erp-input"
              />
            </div>

            {/* Línea y Horma */}
            <div className="sm:col-span-3 text-right font-medium text-slate-600 dark:text-slate-400">
              Línea / Horma:
            </div>
            <div className="sm:col-span-5">
              <input
                type="text"
                value={line}
                onChange={(e) => setLine(e.target.value)}
                placeholder="Ej. Rodeo / Bota Vaquera"
                className="erp-input"
              />
            </div>
            <div className="sm:col-span-4 flex items-center gap-1.5">
              <span className="text-slate-500 font-medium">Horma:</span>
              <input
                type="text"
                value={lastCode}
                onChange={(e) => setLastCode(e.target.value)}
                placeholder="Cuadrada #4"
                className="erp-input"
              />
            </div>

            {/* Ref Cliente y Color */}
            <div className="sm:col-span-3 text-right font-medium text-slate-600 dark:text-slate-400">
              Ref. Cliente / Color:
            </div>
            <div className="sm:col-span-5">
              <input
                type="text"
                value={customerRef}
                onChange={(e) => setCustomerRef(e.target.value)}
                placeholder="Ej. REF-ESKIN-01"
                className="erp-input"
              />
            </div>
            <div className="sm:col-span-4 flex items-center gap-1.5">
              <span className="text-slate-500 font-medium">Color:</span>
              <input
                type="text"
                value={colorName}
                onChange={(e) => setColorName(e.target.value)}
                placeholder="Crazy Café / Miel"
                className="erp-input"
              />
            </div>

            {/* Estilo Sistema y Género */}
            <div className="sm:col-span-3 text-right font-medium text-slate-600 dark:text-slate-400">
              Estilo Sist. / Género:
            </div>
            <div className="sm:col-span-5">
              <input
                type="text"
                value={designId}
                onChange={(e) => setDesignId(e.target.value)}
                placeholder="Ej. EST-001"
                className="erp-input"
              />
            </div>
            <div className="sm:col-span-4 flex items-center gap-1.5">
              <span className="text-slate-500 font-medium">Género:</span>
              <input
                type="text"
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                placeholder="Caballero / Dama"
                className="erp-input"
              />
            </div>

            {/* Elaboró y Recibió */}
            <div className="sm:col-span-3 text-right font-medium text-slate-600 dark:text-slate-400">
              Elaboró / Recibió:
            </div>
            <div className="sm:col-span-5">
              <input
                type="text"
                value={realizoName}
                onChange={(e) => setRealizoName(e.target.value)}
                placeholder="Nombre quien elaboró"
                className="erp-input"
              />
            </div>
            <div className="sm:col-span-4 flex items-center gap-1.5">
              <span className="text-slate-500 font-medium">Recibió:</span>
              <input
                type="text"
                value={recibioName}
                onChange={(e) => setRecibioName(e.target.value)}
                placeholder="Nombre quien recibió"
                className="erp-input"
              />
            </div>
          </div>

          {/* Columna Derecha (Resumen de Métricas Financieras y Estado): 35% ancho */}
          <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 lg:pl-3 flex flex-col justify-between text-xs space-y-1.5">
            <div className="grid grid-cols-2 gap-x-2 gap-y-1 font-mono text-[11px]">
              <div className="text-slate-500 font-sans">Etapa / Estatus:</div>
              <div className="text-right">
                <select
                  value={stage}
                  onChange={(e) => setStage(e.target.value)}
                  className="erp-select !h-6 !text-[11px] font-bold font-sans text-right"
                >
                  {STAGES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div className="text-slate-500 font-sans">Costo Materiales/Par:</div>
              <div className="text-right font-bold text-emerald-700 dark:text-emerald-400 text-xs">
                {money(totalCostPerPair)}
              </div>

              <div className="text-slate-500 font-sans">Mano de Obra/Par:</div>
              <div className="text-right font-bold text-amber-700 dark:text-amber-400 text-xs">
                {money(totalLaborCostPerPair)}
              </div>

              <div className="text-slate-500 font-sans">Costos Indirectos/Par:</div>
              <div className="text-right font-bold text-violet-700 dark:text-violet-400 text-xs">
                {money(totalIndirectCostPerPair)}
              </div>

              <div className="text-slate-500 font-sans">Costo Total/Par:</div>
              <div className="text-right font-bold text-slate-900 dark:text-slate-100 text-xs">
                {money(totalCombinedCostPerPair)}
              </div>

              <div className="text-slate-500 font-sans">Costo Lote (60p):</div>
              <div className="text-right font-bold text-sky-700 dark:text-sky-400">
                {money(totalCombinedCostPerPair * 60)}
              </div>
            </div>

            <div className="p-1.5 rounded bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[10px] text-slate-500 flex items-center justify-between">
              <span>Tenant: <strong>{tenantId}</strong></span>
              <span>{sheetsList.length} modelos en catálogo</span>
            </div>
          </div>
        </div>

        {/* =====================================================================
            3. PESTAÑAS HORIZONTALES ESTILO ACUMATICA (CON GLIFOS E INDICADORES)
           ===================================================================== */}
        <div data-tour="ts-tabs" className="erp-tabbar !border-t border-slate-200 dark:border-slate-800 !mt-2 !pt-1">
          <button
            type="button"
            onClick={() => setActiveTab('specs')}
            className={`erp-tab ${activeTab === 'specs' ? 'active' : ''}`}
            title="1. Especificaciones de Piezas, Piel, Forros, Bordados y Herrajes"
          >
            <Layers size={14} className="text-sky-600 dark:text-sky-400 shrink-0" />
            <span>1. Especificaciones y Piezas</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('bom')}
            className={`erp-tab ${activeTab === 'bom' ? 'active' : ''}`}
            title="2. Estructura de Materiales (BOM), Mano de Obra y Costeo por Par"
          >
            <DollarSign size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>2. Estructura BOM &amp; Costos</span>
            <span className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-950 dark:bg-emerald-900/80 dark:text-emerald-200 text-[10px] font-mono font-bold">
              {bomItems.length} + {laborItems.length} + {indirectCostItems.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('explosion')
              if (!explosionReport) handleRunExplosion()
            }}
            className={`erp-tab ${activeTab === 'explosion' ? 'active' : ''}`}
            title="3. Simulador de Explosión de Insumos y Requerimientos de Producción"
          >
            <PackageCheck size={14} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>3. Simulación de Explosión</span>
          </button>
        </div>
      </div>

      {/* TAB 1: ESPECIFICACIONES Y PIEZAS (SEPARADAS POR SEGMENTOS SIN SCROLL) */}
      {activeTab === 'specs' && (
        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 flex flex-wrap items-center justify-between gap-2">
            <div role="tablist" className="flex flex-wrap items-center gap-1">
              {specsSegments.map((seg) => {
                const isActive = activeSpecsSegment === seg.id
                return (
                  <button
                    key={seg.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveSpecsSegment(seg.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer border ${
                      isActive
                        ? 'bg-orange-500 text-white border-orange-600 shadow-xs'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{seg.label}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : seg.filled > 0
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {seg.filled}/{seg.total}
                    </span>
                  </button>
                )
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled={activeSpecsIndex <= 0}
                onClick={() => setActiveSpecsSegment(specsSegments[activeSpecsIndex - 1].id)}
                className="erp-icon-btn disabled:opacity-30 disabled:cursor-not-allowed"
                title="Segmento anterior"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                disabled={activeSpecsIndex >= specsSegments.length - 1}
                onClick={() => setActiveSpecsSegment(specsSegments[activeSpecsIndex + 1].id)}
                className="erp-icon-btn disabled:opacity-30 disabled:cursor-not-allowed"
                title="Siguiente segmento"
              >
                <ChevronRight size={14} />
              </button>
              <div className="erp-toolbar-sep" />
              <button
                type="button"
                onClick={handlePasteSpecsFromClipboard}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200 text-[11px] font-semibold cursor-pointer transition-colors"
                title="Leer el portapapeles (Ctrl+V) y colocar automáticamente los campos detectados"
              >
                <ClipboardPaste size={12} />
                <span>Pegar Portapapeles</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopySheetToClipboard()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-800 dark:border-sky-700 dark:bg-sky-950/50 dark:text-sky-200 text-[11px] font-semibold cursor-pointer transition-colors"
                title="Copiar la ficha completa con el mismo formato por bloques de la plantilla"
              >
                <Copy size={12} />
                <span>Copiar Ficha</span>
              </button>
            </div>
          </div>

          <div className="p-3 text-xs">
            {activeSpecsSegment === 'muestra' && (
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-start">
                <div className="xl:col-span-5">
                  <TemplateBlockTable
                    title="DATOS DE LA MUESTRA"
                    rows={TEMPLATE_HEADER_ROWS}
                    getValue={getTemplateRefValue}
                    setValue={setTemplateRefValue}
                  />
                </div>

                <div className="xl:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/20 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        Fotos de las Piezas y Producto Terminado
                      </h3>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        Carga o pega imágenes desde el portapapeles (Ctrl+V o botón Pegar) en cada recuadro
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {PHOTO_SLOTS.map((slot) => {
                      const isSelected = activePhotoSlot === slot.key
                      const photoSrc = photos[slot.key]
                      return (
                        <div
                          key={slot.key}
                          tabIndex={0}
                          onClick={() => setActivePhotoSlot(slot.key)}
                          onFocus={() => setActivePhotoSlot(slot.key)}
                          onPaste={(e) => handlePhotoCardPaste(slot.key, e)}
                          className={`flex flex-col items-center justify-between p-2 rounded-xl border text-center outline-none transition-shadow ${
                            slot.primary
                              ? 'border-brand-300 bg-brand-50/20'
                              : 'border-line bg-surface-muted'
                          } ${
                            isSelected
                              ? 'ring-2 ring-sky-500/70 border-sky-400'
                              : 'hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                          title="Haz clic para seleccionar y presiona Ctrl+V para pegar una imagen del portapapeles"
                        >
                          <span
                            className={`text-[10px] font-bold uppercase mb-1.5 ${
                              slot.primary ? 'text-brand-900' : 'text-ink'
                            }`}
                          >
                            {slot.label}
                          </span>
                          <div className="w-full aspect-square rounded-lg border border-line bg-surface flex items-center justify-center overflow-hidden relative group">
                            {photoSrc ? (
                              <>
                                <img
                                  src={photoSrc}
                                  alt={slot.label}
                                  loading="lazy"
                                  decoding="async"
                                  className="w-full h-full object-contain"
                                />
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setPhotos((prev) => ({ ...prev, [slot.key]: undefined }))
                                  }}
                                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/75 text-white hover:bg-rose-600 flex items-center justify-center opacity-80 group-hover:opacity-100 transition-opacity cursor-pointer"
                                  title="Quitar imagen"
                                >
                                  <X size={11} />
                                </button>
                              </>
                            ) : (
                              <div className="text-center p-2 text-ink-muted">
                                <ImageIcon
                                  size={slot.primary ? 24 : 20}
                                  className={`mx-auto mb-0.5 ${slot.primary ? 'text-ink-muted/50' : 'text-ink-muted/40'}`}
                                />
                                <span className="text-[10px] block">{slot.emptyText}</span>
                                <span className="text-[9px] text-slate-400 block">Ctrl+V</span>
                              </div>
                            )}
                          </div>
                          <div className="mt-1.5 w-full grid grid-cols-2 gap-1">
                            <label
                              className={`inline-flex items-center justify-center gap-0.5 px-1.5 py-0.5 text-[10px] rounded border cursor-pointer ${
                                slot.primary
                                  ? 'font-semibold border-brand-300 bg-white hover:bg-brand-50 text-brand-700 shadow-xs'
                                  : 'font-medium border-line bg-white hover:bg-surface-muted text-ink'
                              }`}
                            >
                              <Camera size={11} />
                              <span>{slot.uploadLabel}</span>
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0]
                                  if (file) handlePhotoUpload(slot.key, file)
                                }}
                              />
                            </label>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                handlePastePhotoFromClipboard(slot.key)
                              }}
                              className="inline-flex items-center justify-center gap-0.5 px-1.5 py-0.5 text-[10px] font-medium rounded border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-800 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200 dark:hover:bg-sky-900/70 cursor-pointer"
                              title="Pegar imagen desde el portapapeles (Ctrl+V)"
                            >
                              <ClipboardPaste size={11} />
                              <span>Pegar</span>
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  {(photos.other?.length ?? 0) > 0 && (
                    <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800">
                      <div className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                        Referencias adicionales importadas ({photos.other!.length})
                      </div>
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                        {photos.other!.map((src, idx) => (
                          <div
                            key={`other-photo-${idx}`}
                            className="relative group aspect-square rounded-lg border border-line bg-surface flex items-center justify-center overflow-hidden p-1"
                          >
                            <img
                              src={src}
                              alt={`Referencia adicional ${idx + 1}`}
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-contain"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setPhotos((prev) => ({
                                  ...prev,
                                  other: (prev.other || []).filter((_, i) => i !== idx)
                                }))
                              }
                              className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/75 text-white hover:bg-rose-600 flex items-center justify-center opacity-80 group-hover:opacity-100 transition-opacity cursor-pointer"
                              title="Quitar imagen adicional"
                            >
                              <X size={11} />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeSpecsSegment === 'corte' && (
              <TemplateBlockTable
                title="CORTE"
                rows={TEMPLATE_CORTE_ROWS}
                withDetail
                specs={specs}
                getValue={getTemplateRefValue}
                setValue={setTemplateRefValue}
                onDetailChange={updateCorteDetailField}
              />
            )}

            {activeSpecsSegment === 'pespunte_bordado' && (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 items-start">
                <TemplateBlockTable
                  title="PESPUNTE & PRELIMINARES"
                  rows={TEMPLATE_PESPUNTE_ROWS}
                  getValue={getTemplateRefValue}
                  setValue={setTemplateRefValue}
                />
                <TemplateBlockTable
                  title="BORDADO"
                  rows={TEMPLATE_BORDADO_ROWS}
                  getValue={getTemplateRefValue}
                  setValue={setTemplateRefValue}
                />
              </div>
            )}

            {activeSpecsSegment === 'montado' && (
              <TemplateBlockTable
                title="MONTADO, AVÍOS & ACABADO"
                rows={TEMPLATE_MONTADO_ROWS}
                columns={2}
                getValue={getTemplateRefValue}
                setValue={setTemplateRefValue}
              />
            )}

            {activeSpecsSegment === 'adorno' && (
              <TemplateBlockTable
                title="ADORNO"
                rows={TEMPLATE_ADORNO_ROWS}
                columns={2}
                getValue={getTemplateRefValue}
                setValue={setTemplateRefValue}
              />
            )}

            {activeSpecsSegment === 'notas_otros' && (
              <div className="space-y-3">
                <div className="rounded-lg border border-orange-200 dark:border-orange-900/50 overflow-hidden">
                  <div className="px-3 py-1 bg-orange-100 dark:bg-orange-950/40 text-[11px] font-black italic text-orange-900 dark:text-orange-200 tracking-wide text-center">
                    NOTAS Y REFERENCIAS DE BORDADO
                  </div>
                  <div className="p-2.5 grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {TEMPLATE_NOTES_ROWS.map((row) => (
                      <div
                        key={row.ref}
                        className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/30 p-2 space-y-1"
                      >
                        <div className="text-[10px] font-bold italic text-slate-600 dark:text-slate-300">
                          {row.label}
                        </div>
                        <textarea
                          rows={2}
                          value={getTemplateRefValue(row.ref)}
                          onChange={(e) => setTemplateRefValue(row.ref, e.target.value)}
                          className="w-full text-[11px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-slate-400 resize-y"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <TemplateBlockTable
                  title="OTROS CAMPOS DE LA FICHA"
                  rows={TEMPLATE_EXTRA_ROWS}
                  columns={2}
                  getValue={getTemplateRefValue}
                  setValue={setTemplateRefValue}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: BOM - EXPLOSIÓN DE INSUMOS & MANO DE OBRA (SEPARADO EN SUB-PESTAÑAS SIN SCROLL) */}
      {activeTab === 'bom' && (
        <div className="space-y-3">
          {/* RESUMEN CONSOLIDADO DE COSTOS POR PAR */}
          <div data-tour="ts-summary" className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs p-2.5 grid grid-cols-2 sm:grid-cols-5 gap-2">
            <div className="px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
              <span className="text-[10px] text-slate-400 uppercase block leading-tight font-semibold">
                Materiales / Par (BOM)
              </span>
              <span className="text-sm font-bold font-mono text-emerald-700 dark:text-emerald-400">
                {money(totalCostPerPair)}
              </span>
            </div>
            <div className="px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
              <span className="text-[10px] text-slate-400 uppercase block leading-tight font-semibold">
                Mano de Obra / Par
              </span>
              <span className="text-sm font-bold font-mono text-amber-700 dark:text-amber-400">
                {money(totalLaborCostPerPair)}
              </span>
            </div>
            <div className="px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
              <span className="text-[10px] text-slate-400 uppercase block leading-tight font-semibold">
                Costos Indirectos / Par
              </span>
              <span className="text-sm font-bold font-mono text-violet-700 dark:text-violet-400">
                {money(totalIndirectCostPerPair)}
              </span>
            </div>
            <div className="px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 dark:border-emerald-800">
              <span className="text-[10px] text-emerald-700 dark:text-emerald-300 uppercase block leading-tight font-semibold">
                Costo Total Unitario / Par
              </span>
              <span className="text-base font-bold font-mono text-emerald-800 dark:text-emerald-200">
                {money(totalCombinedCostPerPair)}
              </span>
            </div>
            <div className="px-3 py-2 rounded-xl border border-sky-200 bg-sky-50 dark:bg-sky-950/40 dark:border-sky-800">
              <span className="text-[10px] text-sky-700 dark:text-sky-300 uppercase block leading-tight font-semibold">
                Costo Lote Estándar (60p)
              </span>
              <span className="text-base font-bold font-mono text-sky-800 dark:text-sky-200">
                {money(totalCombinedCostPerPair * 60)}
              </span>
            </div>
          </div>

          {/* Barra de sub-pestañas de BOM y Costos */}
          <div role="tablist" className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              role="tab"
              aria-selected={activeBomSegment === 'materiales'}
              data-tour={activeBomSegment !== 'materiales' ? 'ts-bom' : undefined}
              onClick={() => setActiveBomSegment('materiales')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                activeBomSegment === 'materiales'
                  ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <DollarSign size={13} />
              <span>1. Materiales (BOM)</span>
              <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${activeBomSegment === 'materiales' ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>
                {bomItems.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeBomSegment === 'mano_obra'}
              onClick={() => setActiveBomSegment('mano_obra')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                activeBomSegment === 'mano_obra'
                  ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Scissors size={13} />
              <span>2. Mano de Obra</span>
              <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${activeBomSegment === 'mano_obra' ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>
                {laborItems.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeBomSegment === 'indirectos'}
              data-tour={activeBomSegment !== 'indirectos' ? 'ts-indirect' : undefined}
              onClick={() => setActiveBomSegment('indirectos')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                activeBomSegment === 'indirectos'
                  ? 'bg-violet-600 text-white border-violet-700 shadow-xs'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Receipt size={13} />
              <span>3. Costos Indirectos</span>
              <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${activeBomSegment === 'indirectos' ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>
                {indirectCostItems.length}
              </span>
            </button>
          </div>

          {activeBomSegment === 'materiales' && (
          <div data-tour="ts-bom" className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
          <TableToolbar
            title="Estructura de Materiales (BOM) — Consumos y Costos por Par"
            count={bomItems.length}
            countLabel="materiales"
            icon={<DollarSign size={15} />}
            primaryAction={
              <button
                type="button"
                onClick={() => setAddBomModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <Plus size={13} />
                <span>+ Agregar Insumo a BOM</span>
              </button>
            }
            groupBy={bomGrouping.groupBy}
            onGroupByChange={bomGrouping.changeGroupBy}
            groupOptions={BOM_GROUP_OPTIONS}
            gear={bomColMgr.renderGearButton()}
          />

          <div className="w-full overflow-x-auto max-h-[calc(100vh-260px)]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800">
                  {bomColMgr.isColVisible('num') && (
                    <th className="w-8 text-center uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3 select-none whitespace-nowrap data-cell-num">
                      #
                    </th>
                  )}
                  {bomColMgr.isColVisible('code') && (
                    <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap">
                      Código
                    </th>
                  )}
                  {bomColMgr.isColVisible('desc') && (
                      <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-primary">
                        Material / Descripción
                      </th>
                  )}
                  {bomColMgr.isColVisible('category') && (
                    <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap">
                      Categoría
                    </th>
                  )}
                  {bomColMgr.isColVisible('consumption') && (
                    <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-num">
                      Consumo / Par
                    </th>
                  )}
                  {bomColMgr.isColVisible('unit') && (
                    <th className="text-center uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap">
                      Unidad
                    </th>
                  )}
                  {bomColMgr.isColVisible('unitCost') && (
                    <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-num">
                      Costo Unitario
                    </th>
                  )}
                  {bomColMgr.isColVisible('waste') && (
                    <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-num">
                      Merma %
                    </th>
                  )}
                  {bomColMgr.isColVisible('totalCost') && (
                    <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-num">
                      Importe / Par
                    </th>
                  )}
                  {bomColMgr.isColVisible('rel_notes') && (
                    <th className="uppercase text-[11px] tracking-wider font-semibold text-indigo-700 dark:text-indigo-300 py-2.5 px-3.5 bg-indigo-50/40 dark:bg-indigo-950/20 select-none whitespace-nowrap">
                      Notas (+ Ficha Técnica)
                    </th>
                  )}
                  {bomColMgr.isColVisible('actions') && (
                    <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-actions">
                      <div className="inline-flex items-center gap-1.5 justify-end">
                        <span>Acciones</span>
                        {bomColMgr.renderGearButton()}
                      </div>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {bomItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={bomColMgr.visibleColumns.length}
                      className="text-center py-8 text-slate-400 border-b border-slate-200/70 dark:border-slate-800"
                    >
                      No hay materiales agregados a esta ficha técnica. Haz clic en &quot;+ Agregar Insumo a BOM&quot;.
                    </td>
                  </tr>
                ) : (
                  bomItems.map((item, idx) => (
                    <tr
                      key={item.id}
                      className="border-b border-slate-200/70 dark:border-slate-800 transition-colors bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/60"
                    >
                      {bomColMgr.isColVisible('num') && (
                        <td className="py-3 px-3 text-center text-slate-400 font-mono text-[11px] data-cell-num">
                          {idx + 1}
                        </td>
                      )}
                      {bomColMgr.isColVisible('code') && (
                        <td className="py-3 px-3.5 align-middle font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {item.materialCode}
                        </td>
                      )}
                      {bomColMgr.isColVisible('desc') && (
                        <td className="py-3 px-3.5 align-middle font-medium text-slate-900 dark:text-slate-100 data-cell-primary">
                          {item.description}
                        </td>
                      )}
                      {bomColMgr.isColVisible('category') && (
                        <td className="py-3 px-3.5 align-middle whitespace-nowrap">
                          <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200 border border-slate-200/60 dark:border-slate-700">
                            {item.category || 'General'}
                          </span>
                        </td>
                      )}
                      {bomColMgr.isColVisible('consumption') && (
                        <td className="py-3 px-3.5 text-right font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap data-cell-num">
                          {item.consumptionPerPair.toFixed(2)}
                        </td>
                      )}
                      {bomColMgr.isColVisible('unit') && (
                        <td className="py-3 px-3.5 text-center font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {item.unit}
                        </td>
                      )}
                      {bomColMgr.isColVisible('unitCost') && (
                        <td className="py-3 px-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap data-cell-num">
                          {money((item as any).costUnit || (item as any).unitCost || 0)}
                        </td>
                      )}
                      {bomColMgr.isColVisible('waste') && (
                        <td className="py-3 px-3.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap data-cell-num">
                          {item.wastePercentage ? `${item.wastePercentage}%` : '0%'}
                        </td>
                      )}
                      {bomColMgr.isColVisible('totalCost') && (
                        <td className="py-3 px-3.5 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap data-cell-num">
                          {money(item.totalCostPerPair)}
                        </td>
                      )}
                      {bomColMgr.isColVisible('rel_notes') && (
                        <td className="py-3 px-3.5 align-middle text-slate-600 dark:text-slate-300 bg-indigo-50/20 text-xs">
                          {item.notes || '—'}
                        </td>
                      )}
                      {bomColMgr.isColVisible('actions') && (
                        <td className="py-3 px-3.5 text-right whitespace-nowrap data-cell-actions">
                          <button
                            type="button"
                            onClick={() => handleRemoveBomItem(item.id)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
                            title="Eliminar insumo"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot className="bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800">
                <tr className="font-semibold text-slate-700 dark:text-slate-300">
                  <td
                    colSpan={Math.max(
                      1,
                      bomColMgr.visibleColumns.length -
                        (bomColMgr.isColVisible('totalCost') ? 1 : 0) -
                        (bomColMgr.isColVisible('rel_notes') ? 1 : 0) -
                        (bomColMgr.isColVisible('actions') ? 1 : 0)
                    )}
                    className="py-3 px-3.5 text-right uppercase text-[11px] tracking-wider text-slate-500 dark:text-slate-400"
                  >
                    Totales en BOM ({bomItems.length} insumos):
                  </td>
                  {bomColMgr.isColVisible('totalCost') && (
                    <td className="py-3 px-3.5 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 text-sm whitespace-nowrap data-cell-num">
                      {money(totalCostPerPair)}
                    </td>
                  )}
                  {bomColMgr.isColVisible('rel_notes') && <td />}
                  {bomColMgr.isColVisible('actions') && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
          )}

          {/* ÁREA DE MANO DE OBRA · CONCEPTOS Y COSTOS POR PAR */}
          {activeBomSegment === 'mano_obra' && (
          <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
            <TableToolbar
              title="Mano de Obra · Conceptos y Costos por Par"
              count={laborItems.length}
              countLabel="conceptos"
              icon={<Scissors size={15} />}
              primaryAction={
                <button
                  type="button"
                  onClick={() => setAddLaborModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                >
                  <Plus size={13} />
                  <span>+ Agregar Concepto de Mano de Obra</span>
                </button>
              }
              groupBy={laborGrouping.groupBy}
              onGroupByChange={laborGrouping.changeGroupBy}
              groupOptions={LABOR_GROUP_OPTIONS}
              gear={laborColMgr.renderGearButton()}
            />

            <div className="w-full overflow-x-auto max-h-[calc(100vh-260px)]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800">
                    {laborColMgr.isColVisible('num') && (
                      <th className="w-8 text-center uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3 select-none whitespace-nowrap data-cell-num">
                        #
                      </th>
                    )}
                    {laborColMgr.isColVisible('code') && (
                      <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap">
                        Clave / Fracción
                      </th>
                    )}
                    {laborColMgr.isColVisible('concept') && (
                      <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-primary">
                        Concepto / Operación
                      </th>
                    )}
                    {laborColMgr.isColVisible('department') && (
                      <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap">
                        Departamento / Etapa
                      </th>
                    )}
                    {laborColMgr.isColVisible('costPerPair') && (
                      <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-num">
                        Costo / Par ($)
                      </th>
                    )}
                    {laborColMgr.isColVisible('rel_notes') && (
                      <th className="uppercase text-[11px] tracking-wider font-semibold text-indigo-700 dark:text-indigo-300 py-2.5 px-3.5 bg-indigo-50/40 dark:bg-indigo-950/20 select-none whitespace-nowrap">
                        Notas (+ Mano de Obra)
                      </th>
                    )}
                    {laborColMgr.isColVisible('actions') && (
                      <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-actions">
                        Acciones
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {laborItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={laborColMgr.visibleColumns.length}
                        className="text-center py-8 text-slate-400 border-b border-slate-200/70 dark:border-slate-800"
                      >
                        No hay conceptos de mano de obra agregados a esta ficha técnica. Haz clic en &quot;+ Agregar Concepto de Mano de Obra&quot;.
                      </td>
                    </tr>
                  ) : (
                    laborGrouping.groupedRows.map((displayRow) => {
                      if (displayRow.kind === 'group') {
                        return (
                          <TableGroupRow
                            key={`labor-group-${displayRow.key}`}
                            group={displayRow}
                            colSpan={laborColMgr.visibleColumns.length}
                            onToggle={() => laborGrouping.toggleGroup(displayRow.key)}
                            sumLabel="Costo/Par"
                          />
                        )
                      }
                      const item = displayRow.row
                      const idx = displayRow.index
                      return (
                      <tr
                        key={item.id}
                        className="border-b border-slate-200/70 dark:border-slate-800 transition-colors bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/60"
                      >
                        {laborColMgr.isColVisible('num') && (
                          <td className="py-3 px-3 text-center text-slate-400 font-mono text-[11px] data-cell-num">
                            {idx + 1}
                          </td>
                        )}
                        {laborColMgr.isColVisible('code') && (
                          <td className="py-3 px-3.5 align-middle font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {item.code || `MO-${String(idx + 1).padStart(2, '0')}`}
                          </td>
                        )}
                        {laborColMgr.isColVisible('concept') && (
                          <td className="py-3 px-3.5 align-middle font-medium text-slate-900 dark:text-slate-100 data-cell-primary">
                            {item.concept}
                          </td>
                        )}
                        {laborColMgr.isColVisible('department') && (
                          <td className="py-3 px-3.5 align-middle whitespace-nowrap">
                            <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200 border border-slate-200/60 dark:border-slate-700">
                              {item.department || 'General'}
                            </span>
                          </td>
                        )}
                        {laborColMgr.isColVisible('costPerPair') && (
                          <td className="py-2 px-3.5 text-right whitespace-nowrap data-cell-num">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={item.costPerPair}
                              onChange={(e) => handleUpdateLaborItemCost(item.id, e.target.value)}
                              className="w-28 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400"
                            />
                          </td>
                        )}
                        {laborColMgr.isColVisible('rel_notes') && (
                          <td className="py-3 px-3.5 align-middle text-slate-600 dark:text-slate-300 bg-indigo-50/20 text-xs">
                            {item.notes || '—'}
                          </td>
                        )}
                        {laborColMgr.isColVisible('actions') && (
                          <td className="py-3 px-3.5 text-right whitespace-nowrap data-cell-actions">
                            <button
                              type="button"
                              onClick={() => handleRemoveLaborItem(item.id)}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
                              title="Eliminar concepto de mano de obra"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        )}
                      </tr>
                      )
                    })
                  )}
                </tbody>
                <tfoot className="bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800">
                  <tr className="font-semibold text-slate-700 dark:text-slate-300">
                    <td
                      colSpan={Math.max(
                        1,
                        laborColMgr.visibleColumns.length -
                          (laborColMgr.isColVisible('costPerPair') ? 1 : 0) -
                          (laborColMgr.isColVisible('rel_notes') ? 1 : 0) -
                          (laborColMgr.isColVisible('actions') ? 1 : 0)
                      )}
                      className="py-3 px-3.5 text-right uppercase text-[11px] tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      Totales en Mano de Obra ({laborItems.length} conceptos):
                    </td>
                    {laborColMgr.isColVisible('costPerPair') && (
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 text-sm whitespace-nowrap data-cell-num">
                        {money(totalLaborCostPerPair)}
                      </td>
                    )}
                    {laborColMgr.isColVisible('rel_notes') && <td />}
                    {laborColMgr.isColVisible('actions') && <td />}
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
          )}

          {/* ÁREA DE COSTOS INDIRECTOS · CONCEPTO MANUAL Y COSTOS POR PAR */}
          {activeBomSegment === 'indirectos' && (
          <div data-tour="ts-indirect" className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
            <TableToolbar
              title="Costos Indirectos · Concepto Manual y Costos por Par"
              count={indirectCostItems.length}
              countLabel="conceptos"
              icon={<Receipt size={15} />}
              primaryAction={
                <button
                  type="button"
                  onClick={() => setAddIndirectModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                >
                  <Plus size={13} />
                  <span>+ Agregar Costo Indirecto</span>
                </button>
              }
              gear={indirectColMgr.renderGearButton()}
            />

            <div className="w-full overflow-x-auto max-h-[calc(100vh-260px)]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800">
                    {indirectColMgr.isColVisible('num') && (
                      <th className="w-8 text-center uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3 select-none whitespace-nowrap data-cell-num">
                        #
                      </th>
                    )}
                    {indirectColMgr.isColVisible('concept') && (
                      <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-primary">
                        Concepto / Gasto
                      </th>
                    )}
                    {indirectColMgr.isColVisible('costPerPair') && (
                      <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-num">
                        Costo / Par ($)
                      </th>
                    )}
                    {indirectColMgr.isColVisible('rel_notes') && (
                      <th className="uppercase text-[11px] tracking-wider font-semibold text-indigo-700 dark:text-indigo-300 py-2.5 px-3.5 bg-indigo-50/40 dark:bg-indigo-950/20 select-none whitespace-nowrap">
                        Notas / Justificación
                      </th>
                    )}
                    {indirectColMgr.isColVisible('actions') && (
                      <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-actions">
                        Acciones
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {indirectCostItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={indirectColMgr.visibleColumns.length}
                        className="text-center py-8 text-slate-400 border-b border-slate-200/70 dark:border-slate-800"
                      >
                        No hay costos indirectos agregados a esta ficha técnica. Haz clic en &quot;+ Agregar Costo Indirecto&quot;.
                      </td>
                    </tr>
                  ) : (
                    indirectCostItems.map((item, idx) => (
                      <tr
                        key={item.id}
                        className="border-b border-slate-200/70 dark:border-slate-800 transition-colors bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/60"
                      >
                        {indirectColMgr.isColVisible('num') && (
                          <td className="py-3 px-3 text-center text-slate-400 font-mono text-[11px] data-cell-num">
                            {idx + 1}
                          </td>
                        )}
                        {indirectColMgr.isColVisible('concept') && (
                          <td className="py-3 px-3.5 align-middle font-medium text-slate-900 dark:text-slate-100 data-cell-primary">
                            {item.concept}
                          </td>
                        )}
                        {indirectColMgr.isColVisible('costPerPair') && (
                          <td className="py-2 px-3.5 text-right whitespace-nowrap data-cell-num">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={item.costPerPair}
                              onChange={(e) => handleUpdateIndirectItemCost(item.id, e.target.value)}
                              className="w-28 text-right font-mono tabular-nums font-bold text-violet-700 dark:text-violet-400 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400"
                            />
                          </td>
                        )}
                        {indirectColMgr.isColVisible('rel_notes') && (
                          <td className="py-3 px-3.5 align-middle text-slate-600 dark:text-slate-300 bg-indigo-50/20 text-xs">
                            {item.notes || '—'}
                          </td>
                        )}
                        {indirectColMgr.isColVisible('actions') && (
                          <td className="py-3 px-3.5 text-right whitespace-nowrap data-cell-actions">
                            <button
                              type="button"
                              onClick={() => handleRemoveIndirectItem(item.id)}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
                              title="Eliminar costo indirecto"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800">
                  <tr className="font-semibold text-slate-700 dark:text-slate-300">
                    <td
                      colSpan={Math.max(
                        1,
                        indirectColMgr.visibleColumns.length -
                          (indirectColMgr.isColVisible('costPerPair') ? 1 : 0) -
                          (indirectColMgr.isColVisible('rel_notes') ? 1 : 0) -
                          (indirectColMgr.isColVisible('actions') ? 1 : 0)
                      )}
                      className="py-3 px-3.5 text-right uppercase text-[11px] tracking-wider text-slate-500 dark:text-slate-400"
                    >
                      Totales en Costos Indirectos ({indirectCostItems.length} conceptos):
                    </td>
                    {indirectColMgr.isColVisible('costPerPair') && (
                      <td className="py-3 px-3.5 text-right font-mono tabular-nums font-bold text-violet-700 dark:text-violet-400 text-sm whitespace-nowrap data-cell-num">
                        {money(totalIndirectCostPerPair)}
                      </td>
                    )}
                    {indirectColMgr.isColVisible('rel_notes') && <td />}
                    {indirectColMgr.isColVisible('actions') && <td />}
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
          )}
        </div>
      )}

      {/* TAB 3: SIMULADOR DE PRODUCCIÓN EN LOTE */}
      {activeTab === 'explosion' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
            <TableToolbar
              title="Simulador de Explosión de Producción y Requerimientos"
              count={explosionReport?.materials.length ?? 0}
              countLabel="insumos"
              icon={<PackageCheck size={15} />}
              filters={
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Pares a Producir:</span>
                  <input
                    type="number"
                    min="1"
                    max="100000"
                    value={explosionPairs}
                    onChange={(e) => setExplosionPairs(parseInt(e.target.value, 10) || 1)}
                    className="w-24 py-1.5 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono font-bold text-right text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-slate-400"
                  />
                </div>
              }
              primaryAction={
                <button
                  type="button"
                  disabled={simulatingExplosion}
                  onClick={handleRunExplosion}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={13} className={simulatingExplosion ? 'animate-spin' : ''} />
                  <span>{simulatingExplosion ? 'Calculando...' : 'Calcular Explosión'}</span>
                </button>
              }
              groupBy={explosionGrouping.groupBy}
              onGroupByChange={explosionGrouping.changeGroupBy}
              groupOptions={EXPLOSION_GROUP_OPTIONS}
              gear={explosionColMgr.renderGearButton()}
            />

            {explosionReport ? (
              <div>
                {/* Summary cards */}
                <div className="p-4 border-b border-slate-200/70 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-3 bg-slate-50/30 dark:bg-slate-900">
                  <div className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 text-center">
                    <span className="text-[10px] text-slate-400 uppercase block leading-tight font-semibold">
                      Pares Proyectados
                    </span>
                    <span className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100">
                      {explosionReport.pairsCount} pares
                    </span>
                  </div>

                  <div className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 text-center">
                    <span className="text-[10px] text-slate-400 uppercase block leading-tight font-semibold">
                      Materiales Requeridos
                    </span>
                    <span className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100">
                      {explosionReport.totalItemsCount} insumos
                    </span>
                  </div>

                  <div
                    className={`p-3 rounded-xl border text-center ${
                      explosionReport.shortageItemsCount > 0
                        ? 'border-rose-200 bg-rose-50 text-rose-900 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-200'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
                    }`}
                  >
                    <span className="text-[10px] uppercase block leading-tight font-semibold">
                      Insumos con Déficit
                    </span>
                    <span className="text-lg font-bold font-mono">
                      {explosionReport.shortageItemsCount > 0
                        ? `⚠ ${explosionReport.shortageItemsCount} FALTANTES`
                        : '✓ 0 FALTANTES'}
                    </span>
                  </div>

                  <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200 text-center">
                    <span className="text-[10px] uppercase block leading-tight font-semibold">
                      Costo Total Proyectado
                    </span>
                    <span className="text-lg font-bold font-mono">
                      {money(explosionReport.totalProjectedCost)}
                    </span>
                  </div>
                </div>

                {/* Explosion Table */}
                <div className="w-full overflow-x-auto max-h-[calc(100vh-300px)]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800">
                        {explosionColMgr.isColVisible('num') && (
                          <th className="w-8 text-center uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3 select-none whitespace-nowrap data-cell-num">
                            #
                          </th>
                        )}
                        {explosionColMgr.isColVisible('code') && (
                          <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap">
                            Código
                          </th>
                        )}
                        {explosionColMgr.isColVisible('desc') && (
                          <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-primary">
                            Material
                          </th>
                        )}
                        {explosionColMgr.isColVisible('category') && (
                          <th className="uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap">
                            Categoría
                          </th>
                        )}
                        {explosionColMgr.isColVisible('consumption') && (
                          <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-num">
                            Consumo / Par
                          </th>
                        )}
                        {explosionColMgr.isColVisible('required') && (
                          <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-num">
                            Total Requerido
                          </th>
                        )}
                        {explosionColMgr.isColVisible('unit') && (
                          <th className="text-center uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap">
                            Unidad
                          </th>
                        )}
                        {explosionColMgr.isColVisible('stock') && (
                          <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-num">
                            Stock en Almacén
                          </th>
                        )}
                        {explosionColMgr.isColVisible('deficit') && (
                          <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-num">
                            Déficit / Faltante
                          </th>
                        )}
                        {explosionColMgr.isColVisible('status') && (
                          <th className="text-center uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap">
                            Estatus
                          </th>
                        )}
                        {explosionColMgr.isColVisible('rel_unit_cost') && (
                          <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-indigo-700 dark:text-indigo-300 py-2.5 px-3.5 bg-indigo-50/40 dark:bg-indigo-950/20 select-none whitespace-nowrap data-cell-num">
                            Costo Unit. (+ Insumos)
                          </th>
                        )}
                        {explosionColMgr.isColVisible('totalCost') && (
                          <th className="text-right uppercase text-[11px] tracking-wider font-semibold text-slate-500 dark:text-slate-400 py-2.5 px-3.5 select-none whitespace-nowrap data-cell-num">
                            Costo Proyectado
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {explosionReport.materials.map((mat, idx) => (
                        <tr
                          key={idx}
                          className="border-b border-slate-200/70 dark:border-slate-800 transition-colors bg-white dark:bg-slate-900 hover:bg-slate-50/80 dark:hover:bg-slate-800/60"
                        >
                          {explosionColMgr.isColVisible('num') && (
                            <td className="py-3 px-3 text-center text-slate-400 font-mono text-[11px] data-cell-num">
                              {idx + 1}
                            </td>
                          )}
                          {explosionColMgr.isColVisible('code') && (
                            <td className="py-3 px-3.5 align-middle font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {mat.materialCode}
                            </td>
                          )}
                          {explosionColMgr.isColVisible('desc') && (
                            <td className="py-3 px-3.5 align-middle font-medium text-slate-900 dark:text-slate-100 data-cell-primary">
                              {mat.description}
                            </td>
                          )}
                          {explosionColMgr.isColVisible('category') && (
                            <td className="py-3 px-3.5 align-middle whitespace-nowrap">
                              <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200 border border-slate-200/60 dark:border-slate-700">
                                {mat.category || 'General'}
                              </span>
                            </td>
                          )}
                          {explosionColMgr.isColVisible('consumption') && (
                            <td className="py-3 px-3.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap data-cell-num">
                              {mat.consumptionPerPair.toFixed(2)}
                            </td>
                          )}
                          {explosionColMgr.isColVisible('required') && (
                            <td className="py-3 px-3.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap data-cell-num">
                              {mat.requiredQuantity.toFixed(2)}
                            </td>
                          )}
                          {explosionColMgr.isColVisible('unit') && (
                            <td className="py-3 px-3.5 text-center font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {mat.unit}
                            </td>
                          )}
                          {explosionColMgr.isColVisible('stock') && (
                            <td className="py-3 px-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap data-cell-num">
                              {mat.stockOnHand.toFixed(2)}
                            </td>
                          )}
                          {explosionColMgr.isColVisible('deficit') && (
                            <td className="py-3 px-3.5 text-right font-mono tabular-nums font-bold whitespace-nowrap data-cell-num">
                              {mat.deficit > 0 ? (
                                <span className="text-rose-600 dark:text-rose-400">-{mat.deficit.toFixed(2)}</span>
                              ) : (
                                <span className="text-emerald-700 dark:text-emerald-400">0.00</span>
                              )}
                            </td>
                          )}
                          {explosionColMgr.isColVisible('status') && (
                            <td className="py-3 px-3.5 text-center whitespace-nowrap">
                              {mat.status === 'deficit' ? (
                                <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-rose-50 text-rose-700 border border-rose-200/70 dark:bg-rose-950/60 dark:border-rose-800 dark:text-rose-300">
                                  ⚠ COMPRAR
                                </span>
                              ) : (
                                <span className="inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-300">
                                  ✓ CUBIERTO
                                </span>
                              )}
                            </td>
                          )}
                          {explosionColMgr.isColVisible('rel_unit_cost') && (
                            <td className="py-3 px-3.5 text-right font-mono tabular-nums text-indigo-700 dark:text-indigo-300 bg-indigo-50/20 whitespace-nowrap data-cell-num">
                              {money(mat.unitCost)}
                            </td>
                          )}
                          {explosionColMgr.isColVisible('totalCost') && (
                            <td className="py-3 px-3.5 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap data-cell-num">
                              {money(mat.totalProjectedCost)}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800">
                      <tr className="font-semibold text-slate-700 dark:text-slate-300">
                        <td
                          colSpan={Math.max(1, explosionColMgr.visibleColumns.length - (explosionColMgr.isColVisible('totalCost') ? 1 : 0))}
                          className="py-3 px-3.5 text-right uppercase text-[11px] tracking-wider text-slate-500 dark:text-slate-400"
                        >
                          Costo Total Proyectado ({explosionReport.pairsCount} pares):
                        </td>
                        {explosionColMgr.isColVisible('totalCost') && (
                          <td className="py-3 px-3.5 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 text-sm whitespace-nowrap data-cell-num">
                            {money(explosionReport.totalProjectedCost)}
                          </td>
                        )}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            ) : (
              <div className="p-8 text-center text-slate-400 text-xs">
                Haz clic en &quot;Calcular Explosión&quot; para simular los requerimientos de almacén.
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: AGREGAR INSUMO AL BOM */}
      <Modal
        open={addBomModalOpen}
        onClose={() => setAddBomModalOpen(false)}
        title="Agregar Insumo a la Estructura de Materiales (BOM)"
      >
        <div className="space-y-3 p-4 text-xs">
          {/* Autocomplete from materials catalog */}
          <div>
            <Label>Seleccionar desde Catálogo de Insumos (Opcional):</Label>
            <select
              value={selectedMaterialId}
              onChange={(e) => handleSelectMaterialFromCatalog(e.target.value)}
              className="w-full text-xs p-2 rounded border border-line bg-surface text-ink cursor-pointer"
            >
              <option value="">-- Buscar insumo en catálogo de almacén --</option>
              {materialsCatalog.map((m) => (
                <option key={m.id} value={m.id}>
                  [{m.code}] {m.name} ({m.unit}) — Costo: {money((m as any).costUnit || (m as any).unitCost || 0)} — Stock: {m.stockOnHand}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Código del Insumo</Label>
              <Input
                value={newBomCode}
                onChange={(e) => setNewBomCode(e.target.value)}
                placeholder="Ej. PIEL-01"
              />
            </div>
            <div>
              <Label>Categoría</Label>
              <Input
                value={newBomCategory}
                onChange={(e) => setNewBomCategory(e.target.value)}
                placeholder="Corte / Suela / Herraje"
              />
            </div>
          </div>

          <div>
            <Label>Descripción del Material</Label>
            <Input
              value={newBomDesc}
              onChange={(e) => setNewBomDesc(e.target.value)}
              placeholder="Ej. Piel Vacuno Flor Entera Café"
            />
          </div>

          <div className="grid grid-cols-4 gap-2">
            <div>
              <Label>Consumo / Par</Label>
              <Input
                type="number"
                step="0.01"
                value={newBomConsumption}
                onChange={(e) => setNewBomConsumption(e.target.value)}
              />
            </div>
            <div>
              <Label>Unidad</Label>
              <Input
                value={newBomUnit}
                onChange={(e) => setNewBomUnit(e.target.value)}
                placeholder="dm, pza, m, kg"
              />
            </div>
            <div>
              <Label>Costo Unitario ($)</Label>
              <Input
                type="number"
                step="0.01"
                value={newBomUnitCost}
                onChange={(e) => setNewBomUnitCost(e.target.value)}
              />
            </div>
            <div>
              <Label>Merma %</Label>
              <Input
                type="number"
                step="0.5"
                value={newBomWaste}
                onChange={(e) => setNewBomWaste(e.target.value)}
              />
            </div>
          </div>

          <div>
            <Label>Notas o Instrucción Especial</Label>
            <Input
              value={newBomNotes}
              onChange={(e) => setNewBomNotes(e.target.value)}
              placeholder="Ej. Cortar al hilo, revisar calibre"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-line">
            <Button variant="secondary" size="sm" onClick={() => setAddBomModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" size="sm" onClick={handleAddBomItem}>
              Agregar a Ficha
            </Button>
          </div>
        </div>
      </Modal>

      {/* MODAL: AGREGAR CONCEPTO DE MANO DE OBRA */}
      <Modal
        open={addLaborModalOpen}
        onClose={() => setAddLaborModalOpen(false)}
        title="Agregar Concepto de Mano de Obra por Par"
      >
        <div className="space-y-3 p-4 text-xs">
          {pieceworkCatalog.length > 0 && (
            <div>
              <Label>Seleccionar desde Tabulador de Destajos (Opcional):</Label>
              <select
                value={selectedPieceworkRateId}
                onChange={(e) => handleSelectPieceworkFromCatalog(e.target.value)}
                className="w-full text-xs p-2 rounded border border-line bg-surface text-ink cursor-pointer"
              >
                <option value="">-- Capturar concepto manual o elegir del tabulador --</option>
                {pieceworkCatalog.map((r) => (
                  <option key={r.id} value={r.id}>
                    [F{r.fractionNumber}] {r.fractionName} ({r.department}) — {money(r.pricePerPair)}/par
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Clave / Fracción</Label>
              <Input
                value={newLaborCode}
                onChange={(e) => setNewLaborCode(e.target.value)}
                placeholder="Ej. MO-01 o F1"
              />
            </div>
            <div>
              <Label>Departamento / Etapa</Label>
              <select
                value={newLaborDepartment}
                onChange={(e) => setNewLaborDepartment(e.target.value)}
                className="w-full text-xs p-2 rounded border border-line bg-surface text-ink cursor-pointer"
              >
                <option value="Corte">Corte</option>
                <option value="Pespunte">Pespunte</option>
                <option value="Montado">Montado</option>
                <option value="Ensuelado">Ensuelado</option>
                <option value="Adorno">Adorno y Empaque</option>
                <option value="General">General</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <Label>Concepto / Operación *</Label>
              <Input
                value={newLaborConcept}
                onChange={(e) => setNewLaborConcept(e.target.value)}
                placeholder="Ej. Pespunte completo de tubo y pala"
              />
            </div>
            <div>
              <Label>Costo / Par ($) *</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={newLaborCost}
                onChange={(e) => setNewLaborCost(e.target.value)}
              />
            </div>
          </div>

          <div>
            <Label>Notas o Especificación</Label>
            <Input
              value={newLaborNotes}
              onChange={(e) => setNewLaborNotes(e.target.value)}
              placeholder="Ej. Incluye rebajado y doblado de vista"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-line">
            <Button variant="secondary" size="sm" onClick={() => setAddLaborModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" size="sm" onClick={handleAddLaborItem}>
              Agregar Concepto
            </Button>
          </div>
        </div>
      </Modal>

      {/* MODAL: AGREGAR COSTO INDIRECTO */}
      <Modal
        open={addIndirectModalOpen}
        onClose={() => setAddIndirectModalOpen(false)}
        title="Agregar Costo Indirecto por Concepto Manual"
      >
        <div className="space-y-3 p-4 text-xs">
          <div>
            <Label>Concepto / Gasto Indirecto * (captura manual)</Label>
            <Input
              value={newIndirectConcept}
              onChange={(e) => setNewIndirectConcept(e.target.value)}
              placeholder="Ej. Renta de nave, energía eléctrica, mantenimiento, fletes"
            />
          </div>

          <div>
            <Label>Costo / Par ($) *</Label>
            <Input
              type="number"
              step="0.01"
              min="0"
              value={newIndirectCost}
              onChange={(e) => setNewIndirectCost(e.target.value)}
            />
          </div>

          <div>
            <Label>Notas o Justificación</Label>
            <Input
              value={newIndirectNotes}
              onChange={(e) => setNewIndirectNotes(e.target.value)}
              placeholder="Ej. Prorrateo mensual entre pares producidos"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-line">
            <Button variant="secondary" size="sm" onClick={() => setAddIndirectModalOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" size="sm" onClick={handleAddIndirectItem}>
              Agregar Concepto
            </Button>
          </div>
        </div>
      </Modal>

      {muestrasPrintModalOpen ? (
        <TechnicalSheetMuestrasPrintSheet
          company={companyConfig}
          folio={folio}
          modelName={modelName}
          projectName={projectName}
          stage={stage}
          designId={designId}
          customerRef={customerRef}
          colorName={colorName}
          line={line}
          lastCode={lastCode}
          gender={gender}
          realizoName={realizoName}
          recibioName={recibioName}
          notes={notes}
          photos={photos}
          specs={specs}
          onClose={() => setMuestrasPrintModalOpen(false)}
        />
      ) : null}

      {costsPrintModalOpen ? (
        <TechnicalSheetPrintSheet
          mode="costs"
          company={companyConfig}
          folio={folio}
          modelName={modelName}
          projectName={projectName}
          stage={stage}
          designId={designId}
          customerRef={customerRef}
          colorName={colorName}
          line={line}
          lastCode={lastCode}
          gender={gender}
          realizoName={realizoName}
          recibioName={recibioName}
          notes={notes}
          photos={photos}
          specs={specs}
          bomItems={bomItems}
          laborItems={laborItems}
          indirectCostItems={indirectCostItems}
          totalCostPerPair={totalCostPerPair}
          totalLaborCostPerPair={totalLaborCostPerPair}
          totalIndirectCostPerPair={totalIndirectCostPerPair}
          totalCombinedCostPerPair={totalCombinedCostPerPair}
          explosionReport={explosionReport}
          onClose={() => setCostsPrintModalOpen(false)}
        />
      ) : null}

      {/* Modales de Personalización de Columnas y Relaciones (+) */}
      {bomColMgr.renderModal()}
      {laborColMgr.renderModal()}
      {indirectColMgr.renderModal()}
      {explosionColMgr.renderModal()}
    </div>
  )
}
