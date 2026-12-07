import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Database,
  ExternalLink,
  Factory,
  FileSpreadsheet,
  FlaskConical,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Unlock
} from 'lucide-react'
import { useAuth } from '../app/AuthProvider'
import { TENANT_ID, errMessage, fmtDate, money, round2 } from '../lib/helpers'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Modal,
  Select,
  Table,
  TableGroupRow,
  TableToolbar,
  TBody,
  TD,
  TH,
  THead,
  TR,
  Textarea,
  useTableGrouping,
  type TableGroupOption
} from '../components/ui'
import type {
  TanneryBatchConsumptionRow,
  TanneryBatchRow,
  TanneryChemicalRow,
  TanneryRecipeRow,
  TanneryStatsSummary,
  TanneryChemicalCategory
} from '@shared/types/pos-api'

type TanneryTab = 'batches' | 'chemicals_consumption' | 'outputs_yield' | 'recipes'

const BATCH_STATUS_LABEL: Record<string, string> = {
  in_progress: 'En Proceso / Tambor',
  blocked_variance: 'Bloqueado por Variación > 5%',
  completed: 'Finalizado / Medido dm²',
  cancelled: 'Cancelado'
}

const APPROVAL_STATUS_LABEL: Record<string, string> = {
  auto_approved: 'Auto aprobado',
  pending_supabase_approval: 'Pendiente de autorización',
  approved_remote: 'Autorizado',
  rejected: 'Rechazado'
}

const BATCH_GROUP_OPTIONS: TableGroupOption<TanneryBatchRow>[] = [
  {
    value: 'rawType',
    label: 'Materia Prima',
    key: (b) => String(b.rawType || '').replace(/_/g, ' ') || 'Sin dato'
  },
  {
    value: 'status',
    label: 'Estado',
    key: (b) => BATCH_STATUS_LABEL[b.status] || b.status || 'Sin estado'
  }
]

const CONSUMPTION_GROUP_OPTIONS: TableGroupOption<TanneryBatchConsumptionRow>[] = [
  {
    value: 'approvalStatus',
    label: 'Estado de Aprobación',
    key: (c) => APPROVAL_STATUS_LABEL[c.approvalStatus] || c.approvalStatus || 'Sin estado'
  },
  {
    value: 'chemical',
    label: 'Químico',
    key: (c) => c.chemicalName || c.chemicalCode || 'Sin químico'
  }
]

const OUTPUT_GROUP_OPTIONS: TableGroupOption<TanneryBatchRow>[] = [
  {
    value: 'caliber',
    label: 'Calibre',
    key: (b) => b.outputs?.[0]?.calibreMm || b.targetCalibreMm || 'Sin calibre'
  },
  {
    value: 'colorFinish',
    label: 'Color / Acabado',
    key: (b) =>
      `${b.outputs?.[0]?.color || b.targetColor || 'Tabaco'} - ${
        b.outputs?.[0]?.finishType || b.targetFinish || 'Graso'
      }`
  }
]

const CHEMICAL_GROUP_OPTIONS: TableGroupOption<TanneryChemicalRow>[] = [
  {
    value: 'category',
    label: 'Categoría',
    key: (c) => String(c.category || '').replace(/_/g, ' ') || 'Sin categoría'
  },
  {
    value: 'supplier',
    label: 'Proveedor',
    key: (c) => c.supplierName || 'Sin proveedor'
  }
]

export function TanneryPage() {
  const { session, can } = useAuth()
  const tenantId = session?.tenantId || TENANT_ID

  const [activeTab, setActiveTab] = useState<TanneryTab>('batches')
  const [loading, setLoading] = useState(false)
  const [stats, setStats] = useState<TanneryStatsSummary | null>(null)
  const [batches, setBatches] = useState<TanneryBatchRow[]>([])
  const [chemicals, setChemicals] = useState<TanneryChemicalRow[]>([])
  const [recipes, setRecipes] = useState<TanneryRecipeRow[]>([])
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null)

  // Modals
  const [showCreateBatchModal, setShowCreateBatchModal] = useState(false)
  const [showConsumptionsModal, setShowConsumptionsModal] = useState(false)
  const [showApproveVarianceModal, setShowApproveVarianceModal] = useState(false)
  const [showOutputModal, setShowOutputModal] = useState(false)
  const [showChemicalModal, setShowChemicalModal] = useState(false)

  // Selected item for modals
  const [activeBatch, setActiveBatch] = useState<TanneryBatchRow | null>(null)
  const [selectedConsumptionId, setSelectedConsumptionId] = useState<string | null>(null)

  // New batch form
  const [newBatch, setNewBatch] = useState({
    batchFolio: '',
    rawType: 'wet_blue' as 'piel_cruda_salada' | 'piel_fresca' | 'wet_blue' | 'crust',
    supplierName: 'Curtidos y Saladeros del Bajío',
    hidesCount: 60,
    inputWeightKg: 1200,
    rawCostPerKg: 35.0,
    recipeId: '',
    drumCode: 'TAMBOR-01',
    targetColor: 'Tabaco Crazy',
    targetCalibreMm: '1.8 - 2.0 mm',
    targetFinish: 'Crazy Horse',
    notes: 'Lote de piel vacuna para bota de trabajo y vaquera.'
  })

  // Consumptions recording form
  const [consumptionInputs, setConsumptionInputs] = useState<
    { consumptionId: string; chemicalId: string; chemicalName: string; theoreticalQtyKg: number; actualQtyKg: number; unitCost: number; unit: string }[]
  >([])

  // Variance approval form
  const [approvalForm, setApprovalForm] = useState({
    justification: 'Ajuste de humedad y peso inicial verificado en tambor.',
    signature: ''
  })

  // Output measurement form
  const [outputForm, setOutputForm] = useState({
    leatherName: 'Piel Vacuna Flor Entera Crazy Horse',
    calibreMm: '1.8 - 2.0 mm',
    color: 'Tabaco Crazy',
    finishType: 'Crazy Horse Graso',
    grade1Dm2: 14500,
    grade1Hides: 45,
    grade2Dm2: 3800,
    grade2Hides: 12,
    grade3Dm2: 1200,
    grade3Hides: 3,
    scrapDm2: 300,
    scrapHides: 0,
    notes: 'Salida de mesa de medición con inyección directa a almacén de corte'
  })

  // New Chemical form
  const [chemicalForm, setChemicalForm] = useState({
    code: '',
    name: '',
    category: 'curtiente_cromo' as TanneryChemicalCategory,
    unit: 'kg' as 'kg' | 'litro',
    stockOnHand: 500,
    minStock: 100,
    unitCost: 48.5,
    supplierName: 'Química Industrial de León'
  })

  // Feedback message
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const loadData = async () => {
    try {
      setLoading(true)
      const [statsRes, batchesRes, chemicalsRes, recipesRes] = await Promise.all([
        window.posApi?.tannery?.stats?.({ tenantId }),
        window.posApi?.tannery?.batchesList?.({ tenantId }),
        window.posApi?.tannery?.chemicalsList?.({ tenantId }),
        window.posApi?.tannery?.recipesList?.({ tenantId })
      ])

      if (statsRes) setStats(statsRes)
      if (batchesRes) {
        setBatches(batchesRes)
        if (!selectedBatchId && batchesRes.length > 0) {
          setSelectedBatchId(batchesRes[0].id)
          setActiveBatch(batchesRes[0])
        } else if (selectedBatchId) {
          const found = batchesRes.find((b) => b.id === selectedBatchId)
          if (found) setActiveBatch(found)
        }
      }
      if (chemicalsRes) setChemicals(chemicalsRes)
      if (recipesRes) {
        setRecipes(recipesRes)
        if (!newBatch.recipeId && recipesRes.length > 0) {
          setNewBatch((prev) => ({ ...prev, recipeId: recipesRes[0].id }))
        }
      }
    } catch (e) {
      setNotice({ type: 'err', text: errMessage(e) })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [tenantId])

  // Select batch
  const handleSelectBatch = async (batchId: string) => {
    setSelectedBatchId(batchId)
    try {
      const full = await window.posApi?.tannery?.batchGet?.({ tenantId, id: batchId })
      if (full) setActiveBatch(full)
    } catch (e) {
      setNotice({ type: 'err', text: errMessage(e) })
    }
  }

  // Create Batch
  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      setLoading(true)
      const res = await window.posApi?.tannery?.batchCreate?.({
        tenantId,
        batchFolio: newBatch.batchFolio.trim() || undefined,
        rawType: newBatch.rawType,
        supplierName: newBatch.supplierName,
        hidesCount: Number(newBatch.hidesCount),
        inputWeightKg: Number(newBatch.inputWeightKg),
        rawCostPerKg: Number(newBatch.rawCostPerKg),
        recipeId: newBatch.recipeId,
        drumCode: newBatch.drumCode,
        targetColor: newBatch.targetColor,
        targetCalibreMm: newBatch.targetCalibreMm,
        targetFinish: newBatch.targetFinish,
        notes: newBatch.notes,
        createdBy: session?.user?.name || 'Operador'
      })
      setNotice({ type: 'ok', text: `Lote ${res?.batchFolio || 'creado'} registrado exitosamente.` })
      setShowCreateBatchModal(false)
      await loadData()
      if (res?.id) handleSelectBatch(res.id)
    } catch (e) {
      setNotice({ type: 'err', text: errMessage(e) })
    } finally {
      setLoading(false)
    }
  }

  // Open Consumptions Modal
  const openConsumptionsModal = () => {
    if (!activeBatch) return
    const items = (activeBatch.consumptions || []).map((c) => ({
      consumptionId: c.id,
      chemicalId: c.chemicalId,
      chemicalName: c.chemicalName || 'Químico',
      theoreticalQtyKg: Number(c.theoreticalQtyKg || 0),
      actualQtyKg: Number(c.actualQtyKg || c.theoreticalQtyKg || 0),
      unitCost: Number(c.unitCost || 0),
      unit: c.unit || 'kg'
    }))
    setConsumptionInputs(items)
    setShowConsumptionsModal(true)
  }

  // Submit Consumptions
  const handleSaveConsumptions = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeBatch) return
    try {
      setLoading(true)
      const res = await window.posApi?.tannery?.batchRecordConsumptions?.({
        tenantId,
        batchId: activeBatch.id,
        consumptions: consumptionInputs.map((ci) => ({
          consumptionId: ci.consumptionId,
          actualQtyKg: Number(ci.actualQtyKg)
        }))
      })
      if (res) {
        setActiveBatch(res)
        const hasBlocked = res.status === 'blocked_variance'
        setNotice({
          type: hasBlocked ? 'err' : 'ok',
          text: hasBlocked
            ? `Consumos guardados. El lote ${res.batchFolio} fue BLOQUEADO por variación mayor a ±5%. Requiere autorización administrativa.`
            : `Consumos guardados y costos de químicos recalculados para ${res.batchFolio}.`
        })
      }
      setShowConsumptionsModal(false)
      await loadData()
    } catch (e) {
      setNotice({ type: 'err', text: errMessage(e) })
    } finally {
      setLoading(false)
    }
  }

  // Open Approve Variance Modal
  const openApproveVarianceModal = (consumptionId: string) => {
    setSelectedConsumptionId(consumptionId)
    setApprovalForm({
      justification: 'Ajuste de humedad y peso inicial verificado en tambor.',
      signature: session?.user?.name || 'Administrador'
    })
    setShowApproveVarianceModal(true)
  }

  // Submit Variance Approval
  const handleApproveVariance = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeBatch || !selectedConsumptionId) return
    try {
      setLoading(true)
      const res = await window.posApi?.tannery?.batchApproveVariance?.({
        tenantId,
        batchId: activeBatch.id,
        consumptionId: selectedConsumptionId,
        approvedBy: approvalForm.signature || session?.user?.name || 'Admin',
        justification: approvalForm.justification,
        signature: approvalForm.signature
      })
      if (res) setActiveBatch(res)
      setNotice({ type: 'ok', text: 'Variación química autorizada y registrada en bitácora de auditoría.' })
      setShowApproveVarianceModal(false)
      await loadData()
    } catch (e) {
      setNotice({ type: 'err', text: errMessage(e) })
    } finally {
      setLoading(false)
    }
  }

  // Submit Output Measurement
  const handleSaveOutput = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeBatch) return
    try {
      setLoading(true)
      const outputs = [
        {
          qualityGrade: 'primera' as const,
          hidesCount: Number(outputForm.grade1Hides || 0),
          outputDm2: Number(outputForm.grade1Dm2 || 0)
        },
        {
          qualityGrade: 'segunda' as const,
          hidesCount: Number(outputForm.grade2Hides || 0),
          outputDm2: Number(outputForm.grade2Dm2 || 0)
        },
        {
          qualityGrade: 'tercera' as const,
          hidesCount: Number(outputForm.grade3Hides || 0),
          outputDm2: Number(outputForm.grade3Dm2 || 0)
        },
        {
          qualityGrade: 'retazo' as const,
          hidesCount: Number(outputForm.scrapHides || 0),
          outputDm2: Number(outputForm.scrapDm2 || 0)
        }
      ].filter((o) => o.outputDm2 > 0)

      const res = await window.posApi?.tannery?.batchRecordOutput?.({
        tenantId,
        batchId: activeBatch.id,
        leatherName: outputForm.leatherName,
        calibreMm: outputForm.calibreMm,
        color: outputForm.color,
        finishType: outputForm.finishType,
        outputs,
        notes: outputForm.notes
      })
      if (res) setActiveBatch(res)
      setNotice({
        type: 'ok',
        text: `Salida de lote finalizada. Rendimiento: ${res?.yieldDm2PerKg || 0} dm²/kg. Costo unitario: ${money(res?.unitCostPerDm2 || 0)}/dm². Se inyectó al almacén de insumos de corte.`
      })
      setShowOutputModal(false)
      await loadData()
    } catch (e) {
      setNotice({ type: 'err', text: errMessage(e) })
    } finally {
      setLoading(false)
    }
  }

  // Save Chemical
  const handleSaveChemical = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      setLoading(true)
      await window.posApi?.tannery?.chemicalSave?.({
        tenantId,
        code: chemicalForm.code,
        name: chemicalForm.name,
        category: chemicalForm.category,
        unit: chemicalForm.unit,
        stockOnHand: Number(chemicalForm.stockOnHand),
        minStock: Number(chemicalForm.minStock),
        unitCost: Number(chemicalForm.unitCost),
        supplierName: chemicalForm.supplierName
      })
      setNotice({ type: 'ok', text: `Químico ${chemicalForm.name} guardado correctamente.` })
      setShowChemicalModal(false)
      await loadData()
    } catch (e) {
      setNotice({ type: 'err', text: errMessage(e) })
    } finally {
      setLoading(false)
    }
  }

  const consumptionRows = activeBatch?.consumptions || []
  const outputBatches = batches.filter((b) => b.actualOutputDm2 && b.actualOutputDm2 > 0)

  const batchTable = useTableGrouping(batches, BATCH_GROUP_OPTIONS, (b) => b.totalBatchCost || 0)
  const consumptionTable = useTableGrouping(consumptionRows, CONSUMPTION_GROUP_OPTIONS)
  const outputTable = useTableGrouping(outputBatches, OUTPUT_GROUP_OPTIONS, (b) => b.actualOutputDm2 || 0)
  const chemicalTable = useTableGrouping(chemicals, CHEMICAL_GROUP_OPTIONS)

  const statusBadge = (status: string) => {
    switch (status) {
      case 'in_progress':
        return <Badge tone="warning">En Proceso / Tambor</Badge>
      case 'blocked_variance':
        return <Badge tone="danger">Bloqueado por Variación &gt; 5%</Badge>
      case 'completed':
        return <Badge tone="success">Finalizado / Medido dm²</Badge>
      case 'cancelled':
        return <Badge tone="neutral">Cancelado</Badge>
      default:
        return <Badge tone="neutral">{status || 'Iniciado'}</Badge>
    }
  }

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-line pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-lg bg-orange-100 dark:bg-orange-950/50 text-orange-600 border border-orange-200 dark:border-orange-900">
              <FlaskConical size={22} />
            </span>
            <div>
              <h1 className="text-2xl font-bold text-ink">Módulo de Tenería y Curtido de Pieles</h1>
              <p className="text-xs text-ink-muted">
                Control de lotes en kg, fórmulas químicas teóricas vs reales, costo unitario por dm² y traspaso automático al almacén de corte.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={loadData}
            disabled={loading}
            className="flex items-center gap-1.5"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Actualizar
          </Button>

          {can('tannery.manage') && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setNewBatch({
                  batchFolio: `LOTE-TAN-${String(batches.length + 1).padStart(4, '0')}`,
                  rawType: 'wet_blue',
                  supplierName: 'Curtidos y Saladeros del Bajío',
                  hidesCount: 60,
                  inputWeightKg: 1200,
                  rawCostPerKg: 35.0,
                  recipeId: recipes[0]?.id || '',
                  drumCode: 'TAMBOR-01',
                  targetColor: 'Tabaco Crazy',
                  targetCalibreMm: '1.8 - 2.0 mm',
                  targetFinish: 'Crazy Horse',
                  notes: 'Lote de piel vacuna para bota de trabajo y vaquera.'
                })
                setShowCreateBatchModal(true)
              }}
              className="flex items-center gap-1.5 bg-orange-600 hover:bg-orange-700 text-white"
            >
              <Plus size={16} />
              Nuevo Lote de Curtido
            </Button>
          )}
        </div>
      </div>

      {notice && (
        <Alert
          tone={notice.type === 'ok' ? 'success' : 'critical'}
          onDismiss={() => setNotice(null)}
          title={notice.type === 'ok' ? 'Operación exitosa' : 'Atención requerida'}
        >
          {notice.text}
        </Alert>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Lotes en Proceso</div>
            <div className="text-xl font-bold text-orange-600 mt-1">{stats?.activeBatchesCount || 0}</div>
            <div className="text-[10px] text-ink-soft mt-0.5">En tambores activos</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Variación Bloqueada</div>
            <div className="text-xl font-bold text-rose-600 mt-1">{stats?.blockedBatchesCount || 0}</div>
            <div className="text-[10px] text-rose-500 mt-0.5">Requieren visto bueno</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Piel Cruda Ingresada</div>
            <div className="text-xl font-bold text-ink mt-1">{(stats?.totalRawKgProcessed || 0).toLocaleString()} kg</div>
            <div className="text-[10px] text-ink-soft mt-0.5">Volumen procesado</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Piel Terminada dm²</div>
            <div className="text-xl font-bold text-emerald-600 mt-1">
              {(stats?.totalProducedDm2 || 0).toLocaleString()} dm²
            </div>
            <div className="text-[10px] text-ink-soft mt-0.5">Disponible para calzado</div>
          </CardBody>
        </Card>

        <Card className="bg-surface border-line">
          <CardBody className="p-3 text-center">
            <div className="text-[10px] uppercase font-bold text-ink-muted">Rendimiento Promedio</div>
            <div className="text-xl font-bold text-sky-600 mt-1">{stats?.averageYieldDm2PerKg || 0} dm²/kg</div>
            <div className="text-[10px] text-ink-soft mt-0.5">Eficiencia industrial</div>
          </CardBody>
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-line">
        <button
          type="button"
          onClick={() => setActiveTab('batches')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'batches'
              ? 'border-orange-500 text-orange-600 dark:text-orange-400'
              : 'border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          <Factory size={14} />
          Lotes y Tambores ({batches.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('chemicals_consumption')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'chemicals_consumption'
              ? 'border-orange-500 text-orange-600 dark:text-orange-400'
              : 'border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          <Scale size={14} />
          Consumo Químico y Variaciones
          {batches.some((b) => b.status === 'blocked_variance') && (
            <span className="w-2 h-2 rounded-full bg-rose-500" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('outputs_yield')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'outputs_yield'
              ? 'border-orange-500 text-orange-600 dark:text-orange-400'
              : 'border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          <Layers size={14} />
          Medición dm², Rendimiento y Costo Real
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('recipes')}
          className={`px-4 py-2 text-xs font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'recipes'
              ? 'border-orange-500 text-orange-600 dark:text-orange-400'
              : 'border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          <FlaskConical size={14} />
          Catálogo de Químicos y Recetas Maestras
        </button>
      </div>

      {/* TAB 1: LOTES Y TAMBORES */}
      {activeTab === 'batches' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            <Card>
              <TableToolbar
                title="Lotes Registrados en Tenería"
                count={batches.length}
                countLabel="lotes en sistema"
                icon={<Factory size={15} />}
                groupBy={batchTable.groupBy}
                onGroupByChange={batchTable.changeGroupBy}
                groupOptions={BATCH_GROUP_OPTIONS}
              />
              <div className="overflow-x-auto">
                <Table>
                  <THead>
                    <TR>
                      <TH className="data-cell-primary">Folio Lote</TH>
                      <TH>Tambor</TH>
                      <TH>Materia Prima</TH>
                      <TH className="data-cell-num">Peso Ingreso</TH>
                      <TH className="data-cell-num">Costo Total</TH>
                      <TH className="data-cell-num">Salida dm²</TH>
                      <TH className="data-cell-num">Costo/dm²</TH>
                      <TH>Estado</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {batchTable.groupedRows.map((row) => {
                      if (row.kind === 'group') {
                        return (
                          <TableGroupRow
                            key={`group-${row.key}`}
                            group={row}
                            colSpan={8}
                            onToggle={() => batchTable.toggleGroup(row.key)}
                            sumLabel="Costo Total"
                          />
                        )
                      }
                      const b = row.row
                      const isSelected = selectedBatchId === b.id
                      const rawLabel = String(b.rawType || '').replace(/_/g, ' ')
                      return (
                        <TR
                          key={b.id}
                          onClick={() => handleSelectBatch(b.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-orange-50 dark:bg-orange-950/30' : 'hover:bg-surface-muted'
                          }`}
                        >
                          <TD className="font-mono font-bold text-ink data-cell-primary">{b.batchFolio}</TD>
                          <TD>{b.drumCode || '-'}</TD>
                          <TD className="capitalize">{rawLabel || 'Wet Blue'}</TD>
                          <TD className="font-semibold data-cell-num">{b.inputWeightKg} kg</TD>
                          <TD className="font-mono text-ink-soft data-cell-num">{money(b.totalBatchCost)}</TD>
                          <TD className="font-mono text-emerald-600 font-semibold data-cell-num">
                            {b.actualOutputDm2 ? `${b.actualOutputDm2.toLocaleString()} dm²` : '-'}
                          </TD>
                          <TD className="font-mono font-bold text-ink data-cell-num">
                            {b.unitCostPerDm2 ? money(b.unitCostPerDm2) : '-'}
                          </TD>
                          <TD>{statusBadge(b.status)}</TD>
                        </TR>
                      )
                    })}
                    {batches.length === 0 && (
                      <TR>
                        <TD colSpan={8} className="text-center py-8 text-ink-muted">
                          No hay lotes de tenería registrados. Haz clic en "Nuevo Lote de Curtido" para comenzar.
                        </TD>
                      </TR>
                    )}
                  </TBody>
                </Table>
              </div>
            </Card>
          </div>

          {/* Panel Lateral: Detalle del Lote Seleccionado */}
          <div className="space-y-4">
            {activeBatch ? (
              <Card className="border-orange-200 dark:border-orange-900 shadow-sm">
                <CardHeader className="py-3 bg-surface-muted border-b border-line flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-sm text-ink">{activeBatch.batchFolio}</span>
                    {statusBadge(activeBatch.status)}
                  </div>
                  <span className="text-xs text-ink-muted">Tambor: {activeBatch.drumCode}</span>
                </CardHeader>
                <CardBody className="p-4 space-y-4 text-xs">
                  <div className="grid grid-cols-2 gap-2 bg-surface-sunken p-3 rounded-lg border border-line">
                    <div>
                      <span className="text-ink-muted block text-[10px]">PESO ENTRADA:</span>
                      <span className="font-bold text-ink text-sm">{activeBatch.inputWeightKg} kg</span>
                    </div>
                    <div>
                      <span className="text-ink-muted block text-[10px]">TIPO DE PIEL:</span>
                      <span className="font-semibold text-ink capitalize">
                        {String(activeBatch.rawType || '').replace(/_/g, ' ') || 'Wet Blue'}
                      </span>
                    </div>
                    <div>
                      <span className="text-ink-muted block text-[10px]">RECETA ASIGNADA:</span>
                      <span className="font-semibold text-ink">
                        {activeBatch.recipeName || 'Fórmula Estándar'}
                      </span>
                    </div>
                    <div>
                      <span className="text-ink-muted block text-[10px]">FECHA REGISTRO:</span>
                      <span className="font-semibold text-ink">{fmtDate(activeBatch.createdAt)}</span>
                    </div>
                  </div>

                  {/* Resumen de Costos */}
                  <div className="space-y-1.5 border border-line p-3 rounded-lg">
                    <div className="font-bold text-ink uppercase tracking-wider text-[10px]">Desglose de Costos</div>
                    <div className="flex justify-between text-ink-muted">
                      <span>Piel Cruda / Wet-Blue:</span>
                      <span className="font-mono text-ink font-semibold">{money(activeBatch.rawTotalCost)}</span>
                    </div>
                    <div className="flex justify-between text-ink-muted">
                      <span>Químicos Consumidos:</span>
                      <span className="font-mono text-ink font-semibold">{money(activeBatch.actualChemicalsCost)}</span>
                    </div>
                    <div className="flex justify-between text-ink-muted">
                      <span>Mano de Obra Directa:</span>
                      <span className="font-mono text-ink font-semibold">{money(activeBatch.laborCost)}</span>
                    </div>
                    <div className="flex justify-between text-ink-muted">
                      <span>Gastos Indirectos (CIF):</span>
                      <span className="font-mono text-ink font-semibold">{money(activeBatch.overheadCost)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-line font-bold text-ink text-sm">
                      <span>Costo Total Lote:</span>
                      <span className="font-mono text-orange-600">{money(activeBatch.totalBatchCost)}</span>
                    </div>
                  </div>

                  {/* Salida y Rendimiento */}
                  <div className="space-y-1.5 border border-line p-3 rounded-lg bg-surface-muted">
                    <div className="font-bold text-ink uppercase tracking-wider text-[10px]">Rendimiento dm²</div>
                    <div className="flex justify-between">
                      <span className="text-ink-muted">Decímetros Totales:</span>
                      <span className="font-mono font-bold text-emerald-600 text-sm">
                        {activeBatch.actualOutputDm2 ? `${activeBatch.actualOutputDm2.toLocaleString()} dm²` : 'Pendiente'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-muted">Rendimiento (dm²/kg):</span>
                      <span className="font-mono font-bold text-sky-600">
                        {activeBatch.yieldDm2PerKg ? `${activeBatch.yieldDm2PerKg} dm²/kg` : '-'}
                      </span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-line">
                      <span className="text-ink-muted font-bold">Costo Unitario Real:</span>
                      <span className="font-mono font-bold text-ink text-sm">
                        {activeBatch.unitCostPerDm2 ? `${money(activeBatch.unitCostPerDm2)} / dm²` : '-'}
                      </span>
                    </div>
                  </div>

                  {/* Acciones */}
                  <div className="flex flex-col gap-2 pt-2">
                    {can('tannery.manage') && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={openConsumptionsModal}
                          className="w-full flex items-center justify-center gap-2 border-orange-300 text-orange-700 dark:text-orange-300 hover:bg-orange-50"
                        >
                          <Scale size={14} />
                          Registrar Consumos Químicos
                        </Button>

                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => setShowOutputModal(true)}
                          className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          <Layers size={14} />
                          Finalizar y Medir Salida (dm²)
                        </Button>
                      </>
                    )}
                  </div>
                </CardBody>
              </Card>
            ) : (
              <div className="border border-line rounded-xl p-8 text-center text-ink-muted text-xs">
                Selecciona un lote de la lista para ver su desglose químico, costos y rendimientos.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CONSUMO QUÍMICO Y VARIACIONES */}
      {activeTab === 'chemicals_consumption' && (
        <div className="space-y-4">
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 p-4 rounded-xl flex items-start gap-3">
            <AlertCircle className="text-amber-600 shrink-0 mt-0.5" size={20} />
            <div className="text-xs">
              <span className="font-bold text-amber-900 dark:text-amber-200 block text-sm">
                Control de Variaciones Químicas (Regla de Bloqueo ±5%)
              </span>
              <p className="text-amber-800 dark:text-amber-300 mt-0.5">
                La fórmula teórica se calcula con base en el peso en Kg de piel según la receta maestra. Si el consumo real de cualquier químico difiere en más de ±5%, el lote queda automáticamente <strong>BLOQUEADO</strong> hasta que un usuario administrativo autorice la justificación técnica.
              </p>
            </div>
          </div>

          <Card>
            <TableToolbar
              title={
                <span className="flex flex-wrap items-center gap-2">
                  <span>Lote Seleccionado:</span>
                  <span className="font-mono text-orange-600">{activeBatch?.batchFolio || 'Ninguno'}</span>
                  {activeBatch && (
                    <span className="text-xs font-normal text-ink-muted">({activeBatch.inputWeightKg} kg de piel)</span>
                  )}
                </span>
              }
              icon={<Scale size={15} />}
              filters={
                <Select
                  value={selectedBatchId || ''}
                  onChange={(e) => handleSelectBatch(e.target.value)}
                  className="text-xs w-60"
                >
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.batchFolio} - {b.status} ({b.inputWeightKg} kg)
                    </option>
                  ))}
                </Select>
              }
              primaryAction={
                can('tannery.manage') && activeBatch ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={openConsumptionsModal}
                    className="flex items-center gap-1.5"
                  >
                    <Scale size={14} />
                    Capturar Consumos Reales
                  </Button>
                ) : undefined
              }
              groupBy={consumptionTable.groupBy}
              onGroupByChange={consumptionTable.changeGroupBy}
              groupOptions={CONSUMPTION_GROUP_OPTIONS}
            />
            <Table>
              <THead>
                <TR>
                  <TH className="data-cell-primary">Químico / Aditivo</TH>
                  <TH className="data-cell-num">Consumo Teórico (Receta)</TH>
                  <TH className="data-cell-num">Consumo Real</TH>
                  <TH className="data-cell-num">Variación (%)</TH>
                  <TH className="data-cell-num">Costo Químico</TH>
                  <TH>Estado Variación</TH>
                  <TH className="data-cell-actions">Acción Gerencial</TH>
                </TR>
              </THead>
              <TBody>
                {consumptionTable.groupedRows.map((row) => {
                  if (row.kind === 'group') {
                    return (
                      <TableGroupRow
                        key={`group-${row.key}`}
                        group={row}
                        colSpan={7}
                        onToggle={() => consumptionTable.toggleGroup(row.key)}
                      />
                    )
                  }
                  const c = row.row
                  const isBlocked = c.approvalStatus === 'pending_supabase_approval' || (c.variancePct > (c.maxAllowedVariancePct || 5) && c.approvalStatus !== 'approved_remote')
                  const isApproved = c.approvalStatus === 'approved_remote'
                  const isNormal = !isBlocked && !isApproved

                  return (
                    <TR key={c.id}>
                      <TD className="font-semibold text-ink data-cell-primary">{c.chemicalName || c.chemicalCode}</TD>
                      <TD className="font-mono data-cell-num">{c.theoreticalQtyKg} {c.unit}</TD>
                      <TD className="font-mono font-bold data-cell-num">{c.actualQtyKg} {c.unit}</TD>
                      <TD className="font-mono data-cell-num">
                        <span
                          className={`px-1.5 py-0.5 rounded text-xs font-bold ${
                            isBlocked
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200'
                              : isApproved
                              ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                          }`}
                        >
                          {c.variancePct > 0 ? `+${c.variancePct}%` : `${c.variancePct}%`}
                        </span>
                      </TD>
                      <TD className="font-mono data-cell-num">{money(c.actualCost)}</TD>
                      <TD>
                        {isBlocked ? (
                          <span className="flex items-center gap-1 text-rose-600 text-xs font-semibold">
                            <Lock size={12} /> Bloqueado (&gt;5%)
                          </span>
                        ) : isApproved ? (
                          <span className="flex items-center gap-1 text-sky-600 text-xs font-semibold">
                            <ShieldCheck size={12} /> Autorizado ({c.approvedBy})
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-emerald-600 text-xs font-semibold">
                            <CheckCircle2 size={12} /> Dentro de Rango
                          </span>
                        )}
                        {c.justification && (
                          <div className="text-[10px] text-ink-muted mt-0.5">
                            Motivo: {c.justification}
                          </div>
                        )}
                      </TD>
                      <TD className="data-cell-actions">
                        {isBlocked && can('tannery.manage') ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openApproveVarianceModal(c.id)}
                            className="text-xs border-rose-300 text-rose-700 hover:bg-rose-50 flex items-center gap-1"
                          >
                            <Unlock size={12} />
                            Aprobar Variación
                          </Button>
                        ) : (
                          <span className="text-xs text-ink-muted">Sin bloqueo</span>
                        )}
                      </TD>
                    </TR>
                  )
                })}
                {(!activeBatch?.consumptions || activeBatch.consumptions.length === 0) && (
                  <TR>
                    <TD colSpan={7} className="text-center py-8 text-ink-muted">
                      No se han capturado consumos químicos para este lote. Presiona "Capturar Consumos Reales" para alimentar la receta.
                    </TD>
                  </TR>
                )}
              </TBody>
            </Table>
          </Card>
        </div>
      )}

      {/* TAB 3: MEDICIÓN SALIDAS DM², RENDIMIENTO Y COSTO REAL */}
      {activeTab === 'outputs_yield' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="bg-surface border-line">
              <CardBody className="p-4 space-y-2">
                <div className="text-xs font-bold text-ink-muted uppercase">Lote en Inspección</div>
                <div className="text-xl font-bold font-mono text-ink">{activeBatch?.batchFolio || 'Seleccione lote'}</div>
                <div className="text-xs text-ink-soft">
                  Peso Inicial de Piel:{' '}
                  <span className="font-bold text-ink">{activeBatch?.inputWeightKg || 0} kg</span>
                </div>
              </CardBody>
            </Card>

            <Card className="bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900">
              <CardBody className="p-4 space-y-2">
                <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300 uppercase">
                  Rendimiento Obtenido
                </div>
                <div className="text-2xl font-bold font-mono text-emerald-800 dark:text-emerald-200">
                  {activeBatch?.yieldDm2PerKg ? `${activeBatch.yieldDm2PerKg} dm²/kg` : 'Pendiente'}
                </div>
                <div className="text-xs text-emerald-700 dark:text-emerald-400">
                  Total medido: {activeBatch?.actualOutputDm2?.toLocaleString() || 0} dm²
                </div>
              </CardBody>
            </Card>

            <Card className="bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900">
              <CardBody className="p-4 space-y-2">
                <div className="text-xs font-bold text-blue-700 dark:text-blue-300 uppercase">
                  Costo Unitario Real de Piel
                </div>
                <div className="text-2xl font-bold font-mono text-blue-800 dark:text-blue-200">
                  {activeBatch?.unitCostPerDm2 ? `${money(activeBatch.unitCostPerDm2)} / dm²` : 'Pendiente'}
                </div>
                <div className="text-xs text-blue-700 dark:text-blue-400">
                  Absorbido en corte de calzado
                </div>
              </CardBody>
            </Card>
          </div>

          <Card>
            <TableToolbar
              title="Historial de Salidas y Medición de Calidad"
              count={outputBatches.length}
              countLabel="salidas"
              icon={<Layers size={15} />}
              primaryAction={
                can('tannery.manage') && activeBatch ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => setShowOutputModal(true)}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5"
                  >
                    <Plus size={14} />
                    Registrar Medición de Lote
                  </Button>
                ) : undefined
              }
              groupBy={outputTable.groupBy}
              onGroupByChange={outputTable.changeGroupBy}
              groupOptions={OUTPUT_GROUP_OPTIONS}
            />
            <Table>
              <THead>
                <TR>
                  <TH className="data-cell-primary">Lote</TH>
                  <TH>Calibre</TH>
                  <TH>Color / Acabado</TH>
                  <TH className="data-cell-num">1ra Calidad</TH>
                  <TH className="data-cell-num">2da Calidad</TH>
                  <TH className="data-cell-num">3ra Calidad</TH>
                  <TH className="data-cell-num">Retazo</TH>
                  <TH className="data-cell-num">Total dm²</TH>
                  <TH className="data-cell-num">Rendimiento</TH>
                  <TH className="data-cell-num">Costo / dm²</TH>
                  <TH>Sincronizado a Almacén</TH>
                </TR>
              </THead>
              <TBody>
                {outputTable.groupedRows.map((row) => {
                  if (row.kind === 'group') {
                    return (
                      <TableGroupRow
                        key={`group-${row.key}`}
                        group={row}
                        colSpan={11}
                        onToggle={() => outputTable.toggleGroup(row.key)}
                        sumLabel="Total dm²"
                      />
                    )
                  }
                  const b = row.row
                  const grade1 = (b.outputs || []).find((o) => o.qualityGrade === 'primera')
                    const grade2 = (b.outputs || []).find((o) => o.qualityGrade === 'segunda')
                    const grade3 = (b.outputs || []).find((o) => o.qualityGrade === 'tercera')
                    const scrap = (b.outputs || []).find((o) => o.qualityGrade === 'retazo')

                    return (
                      <TR key={b.id}>
                        <TD className="font-mono font-bold text-ink data-cell-primary">{b.batchFolio}</TD>
                        <TD>{b.outputs?.[0]?.calibreMm || b.targetCalibreMm || '1.8 - 2.0 mm'}</TD>
                        <TD>
                          {b.outputs?.[0]?.color || b.targetColor || 'Tabaco'} - {b.outputs?.[0]?.finishType || b.targetFinish || 'Graso'}
                        </TD>
                        <TD className="font-mono text-emerald-600 font-semibold data-cell-num">
                          {grade1 ? `${grade1.outputDm2.toLocaleString()} dm²` : '-'}
                        </TD>
                        <TD className="font-mono data-cell-num">{grade2 ? `${grade2.outputDm2.toLocaleString()} dm²` : '-'}</TD>
                        <TD className="font-mono data-cell-num">{grade3 ? `${grade3.outputDm2.toLocaleString()} dm²` : '-'}</TD>
                        <TD className="font-mono text-ink-muted data-cell-num">
                          {scrap ? `${scrap.outputDm2.toLocaleString()} dm²` : '-'}
                        </TD>
                        <TD className="font-mono font-bold text-emerald-700 data-cell-num">
                          {b.actualOutputDm2?.toLocaleString()} dm²
                        </TD>
                        <TD className="font-mono font-bold text-sky-600 data-cell-num">{b.yieldDm2PerKg} dm²/kg</TD>
                        <TD className="font-mono font-bold text-ink data-cell-num">{money(b.unitCostPerDm2 || 0)}</TD>
                        <TD>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                            <CheckCircle2 size={12} /> Almacén Corte
                          </span>
                        </TD>
                      </TR>
                    )
                  })}
                {batches.filter((b) => b.actualOutputDm2 && b.actualOutputDm2 > 0).length === 0 && (
                  <TR>
                    <TD colSpan={11} className="text-center py-8 text-ink-muted">
                      No hay salidas medidas todavía. Selecciona un lote y presiona "Registrar Medición de Lote".
                    </TD>
                  </TR>
                )}
              </TBody>
            </Table>
          </Card>
        </div>
      )}

      {/* TAB 4: RECETAS Y QUÍMICOS */}
      {activeTab === 'recipes' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Catálogo de Químicos */}
          <Card>
            <TableToolbar
              title="Catálogo de Químicos y Sales"
              count={chemicals.length}
              countLabel="químicos"
              icon={<FlaskConical size={15} />}
              primaryAction={
                can('tannery.manage') ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowChemicalModal(true)}
                    className="flex items-center gap-1 text-xs"
                  >
                    <Plus size={14} />
                    Nuevo Químico
                  </Button>
                ) : undefined
              }
              groupBy={chemicalTable.groupBy}
              onGroupByChange={chemicalTable.changeGroupBy}
              groupOptions={CHEMICAL_GROUP_OPTIONS}
            />
            <Table>
              <THead>
                <TR>
                  <TH>Código</TH>
                  <TH className="data-cell-primary">Nombre Químico</TH>
                  <TH>Etapa / Categoría</TH>
                  <TH className="data-cell-num">Costo / Unidad</TH>
                  <TH>Proveedor</TH>
                </TR>
              </THead>
              <TBody>
                {chemicalTable.groupedRows.map((row) => {
                  if (row.kind === 'group') {
                    return (
                      <TableGroupRow
                        key={`group-${row.key}`}
                        group={row}
                        colSpan={5}
                        onToggle={() => chemicalTable.toggleGroup(row.key)}
                      />
                    )
                  }
                  const c = row.row
                  const catLabel = String(c.category || '').replace(/_/g, ' ')
                  return (
                    <TR key={c.id}>
                      <TD className="font-mono text-ink-soft text-xs">{c.code}</TD>
                      <TD className="font-semibold text-ink data-cell-primary">{c.name}</TD>
                      <TD className="capitalize text-xs text-ink-muted">{catLabel}</TD>
                      <TD className="font-mono font-bold text-ink data-cell-num">
                        {money(c.unitCost)} / {c.unit}
                      </TD>
                      <TD className="text-xs text-ink-muted">{c.supplierName || '-'}</TD>
                    </TR>
                  )
                })}
              </TBody>
            </Table>
          </Card>

          {/* Recetas Maestras */}
          <Card>
            <CardHeader className="flex justify-between items-center py-3">
              <span className="font-semibold text-sm">Recetas Maestras (% sobre peso piel)</span>
              <span className="text-xs text-ink-muted">{recipes.length} fórmulas maestras</span>
            </CardHeader>
            <div className="p-4 space-y-4">
              {recipes.map((r) => (
                <div key={r.id} className="border border-line rounded-lg p-3 space-y-2 bg-surface-muted">
                  <div className="flex justify-between items-center">
                    <div>
                      <span className="font-bold text-sm text-ink">{r.name}</span>
                      <span className="block text-[11px] text-ink-muted">
                        Código: {r.code} · Base: {String(r.rawType || '').replace(/_/g, ' ') || 'Wet Blue'}
                      </span>
                    </div>
                    <Badge tone="primary">Fórmula Maestra</Badge>
                  </div>
                  <Table>
                    <THead>
                      <TR>
                        <TH className="text-[10px] data-cell-primary">Químico</TH>
                        <TH className="text-[10px] data-cell-num">Porcentaje (%)</TH>
                        <TH className="text-[10px]">Etapa</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {(r.items || []).map((it) => (
                        <TR key={it.id}>
                          <TD className="text-xs font-semibold data-cell-primary">{it.chemicalName || it.chemicalCode}</TD>
                          <TD className="text-xs font-mono font-bold text-orange-600 data-cell-num">
                            {it.percentageOnHideWeight}%
                          </TD>
                          <TD className="text-xs text-ink-muted">{it.stageName || '-'}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* MODAL: NUEVO LOTE */}
      <Modal
        open={showCreateBatchModal}
        onClose={() => setShowCreateBatchModal(false)}
        title="Registrar Nuevo Lote de Tenería"
      >
        <form onSubmit={handleCreateBatch} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Folio de Lote (Opcional)">
              <Input
                value={newBatch.batchFolio}
                onChange={(e) => setNewBatch({ ...newBatch, batchFolio: e.target.value })}
                placeholder="LOTE-TAN-0001"
              />
            </Field>

            <Field label="Tambor de Curtido">
              <Input
                value={newBatch.drumCode}
                onChange={(e) => setNewBatch({ ...newBatch, drumCode: e.target.value })}
                placeholder="TAMBOR-01"
                required
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo de Materia Prima">
              <Select
                value={newBatch.rawType}
                onChange={(e) => setNewBatch({ ...newBatch, rawType: e.target.value as any })}
              >
                <option value="piel_cruda_salada">Piel Cruda Salada</option>
                <option value="piel_fresca">Piel Fresca de Rastro</option>
                <option value="wet_blue">Wet-Blue (Curtido al Cromo)</option>
                <option value="crust">Piel en Crust</option>
              </Select>
            </Field>

            <Field label="Receta Maestra">
              <Select
                value={newBatch.recipeId}
                onChange={(e) => setNewBatch({ ...newBatch, recipeId: e.target.value })}
                required
              >
                {recipes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.code})
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <Field label="Número de Cueros">
              <Input
                type="number"
                value={newBatch.hidesCount}
                onChange={(e) => setNewBatch({ ...newBatch, hidesCount: Number(e.target.value) })}
                required
              />
            </Field>

            <Field label="Peso Entrada (Kg)">
              <Input
                type="number"
                step="0.01"
                value={newBatch.inputWeightKg}
                onChange={(e) => setNewBatch({ ...newBatch, inputWeightKg: Number(e.target.value) })}
                required
              />
            </Field>

            <Field label="Costo por Kg ($ MXN)">
              <Input
                type="number"
                step="0.01"
                value={newBatch.rawCostPerKg}
                onChange={(e) => setNewBatch({ ...newBatch, rawCostPerKg: Number(e.target.value) })}
                required
              />
            </Field>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <Field label="Color Objetivo">
              <Input
                value={newBatch.targetColor}
                onChange={(e) => setNewBatch({ ...newBatch, targetColor: e.target.value })}
                placeholder="Tabaco Crazy"
              />
            </Field>

            <Field label="Calibre (mm)">
              <Input
                value={newBatch.targetCalibreMm}
                onChange={(e) => setNewBatch({ ...newBatch, targetCalibreMm: e.target.value })}
                placeholder="1.8 - 2.0 mm"
              />
            </Field>

            <Field label="Acabado">
              <Input
                value={newBatch.targetFinish}
                onChange={(e) => setNewBatch({ ...newBatch, targetFinish: e.target.value })}
                placeholder="Crazy Horse"
              />
            </Field>
          </div>

          <Field label="Proveedor de Piel">
            <Input
              value={newBatch.supplierName}
              onChange={(e) => setNewBatch({ ...newBatch, supplierName: e.target.value })}
              placeholder="Curtidos y Saladeros del Bajío"
              required
            />
          </Field>

          <Field label="Notas del Técnico">
            <Textarea
              value={newBatch.notes}
              onChange={(e) => setNewBatch({ ...newBatch, notes: e.target.value })}
              rows={2}
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2 border-t border-line">
            <Button variant="outline" type="button" onClick={() => setShowCreateBatchModal(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={loading} className="bg-orange-600 hover:bg-orange-700 text-white">
              Crear Lote e Iniciar
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: REGISTRAR CONSUMOS QUÍMICOS */}
      <Modal
        open={showConsumptionsModal}
        onClose={() => setShowConsumptionsModal(false)}
        title={`Capturar Consumo Químico Real - Lote ${activeBatch?.batchFolio}`}
      >
        <form onSubmit={handleSaveConsumptions} className="space-y-4">
          <p className="text-xs text-ink-muted">
            Ingresa los kilogramos o litros reales dosificados en el tambor para cada químico. El sistema comparará contra la fórmula teórica ({activeBatch?.inputWeightKg} kg de piel base) y validará la variación.
          </p>

          <div className="max-h-72 overflow-y-auto space-y-3 pr-1">
            {consumptionInputs.map((item, idx) => {
              const diff = item.theoreticalQtyKg > 0 ? ((item.actualQtyKg - item.theoreticalQtyKg) / item.theoreticalQtyKg) * 100 : 0
              const isOver = Math.abs(diff) > 5

              return (
                <div key={item.consumptionId} className="border border-line rounded-lg p-2.5 bg-surface-muted">
                  <div className="flex justify-between items-center mb-1.5">
                    <span className="font-bold text-xs text-ink">{item.chemicalName}</span>
                    <span className="text-[11px] text-ink-muted">
                      Teórico: <strong className="text-ink">{item.theoreticalQtyKg} {item.unit}</strong>
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 items-center">
                    <Field label={`Consumo Real (${item.unit})`}>
                      <Input
                        type="number"
                        step="0.01"
                        value={item.actualQtyKg}
                        onChange={(e) => {
                          const val = Number(e.target.value)
                          setConsumptionInputs((prev) =>
                            prev.map((p, i) => (i === idx ? { ...p, actualQtyKg: val } : p))
                          )
                        }}
                        required
                      />
                    </Field>
                    <div className="pt-5 text-right">
                      <span
                        className={`text-xs font-mono font-bold px-2 py-1 rounded ${
                          isOver ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {diff > 0 ? `+${round2(diff)}%` : `${round2(diff)}%`}
                        {isOver ? ' (Alerta > 5%)' : ' (OK)'}
                      </span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-line">
            <Button variant="outline" type="button" onClick={() => setShowConsumptionsModal(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={loading} className="bg-orange-600 hover:bg-orange-700 text-white">
              Guardar y Recalcular Costos
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: AUTORIZAR VARIACIÓN QUÍMICA */}
      <Modal
        open={showApproveVarianceModal}
        onClose={() => setShowApproveVarianceModal(false)}
        title="Autorización Gerencial de Variación Química"
      >
        <form onSubmit={handleApproveVariance} className="space-y-4">
          <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-900 p-3 rounded-lg text-xs text-rose-800 dark:text-rose-200">
            Esta acción desbloqueará el lote en tenería y registrará una entrada formal en la <strong>Bitácora de Auditoría del Sistema</strong> vinculada a tu usuario.
          </div>

          <Field label="Justificación Técnica / Administrativa">
            <Textarea
              value={approvalForm.justification}
              onChange={(e) => setApprovalForm({ ...approvalForm, justification: e.target.value })}
              placeholder="Explica el motivo del sobreconsumo o ajuste químico..."
              rows={3}
              required
            />
          </Field>

          <Field label="Firma o Nombre del Autorizador">
            <Input
              value={approvalForm.signature}
              onChange={(e) => setApprovalForm({ ...approvalForm, signature: e.target.value })}
              placeholder="Nombre del Gerente / Químico en Jefe"
              required
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2 border-t border-line">
            <Button variant="outline" type="button" onClick={() => setShowApproveVarianceModal(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={loading} className="bg-rose-600 hover:bg-rose-700 text-white">
              Firmar y Desbloquear Lote
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: MEDICIÓN DE SALIDA DM² Y RENDIMIENTO */}
      <Modal
        open={showOutputModal}
        onClose={() => setShowOutputModal(false)}
        title={`Registro de Salida y Medición dm² - Lote ${activeBatch?.batchFolio}`}
      >
        <form onSubmit={handleSaveOutput} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nombre Comercial de la Piel">
              <Input
                value={outputForm.leatherName}
                onChange={(e) => setOutputForm({ ...outputForm, leatherName: e.target.value })}
                required
              />
            </Field>

            <Field label="Calibre">
              <Input
                value={outputForm.calibreMm}
                onChange={(e) => setOutputForm({ ...outputForm, calibreMm: e.target.value })}
                placeholder="1.8 - 2.0 mm"
                required
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Color">
              <Input
                value={outputForm.color}
                onChange={(e) => setOutputForm({ ...outputForm, color: e.target.value })}
                placeholder="Tabaco Crazy"
                required
              />
            </Field>

            <Field label="Acabado">
              <Input
                value={outputForm.finishType}
                onChange={(e) => setOutputForm({ ...outputForm, finishType: e.target.value })}
                placeholder="Crazy Horse Graso"
                required
              />
            </Field>
          </div>

          <div className="p-3 bg-surface-muted rounded-lg border border-line space-y-3">
            <div className="text-xs font-bold text-ink">Decímetros Medidos por Calidad</div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <Field label="1ra Calidad (dm²)">
                <Input
                  type="number"
                  step="0.01"
                  value={outputForm.grade1Dm2}
                  onChange={(e) => setOutputForm({ ...outputForm, grade1Dm2: Number(e.target.value) })}
                  required
                />
              </Field>
              <Field label="2da Calidad (dm²)">
                <Input
                  type="number"
                  step="0.01"
                  value={outputForm.grade2Dm2}
                  onChange={(e) => setOutputForm({ ...outputForm, grade2Dm2: Number(e.target.value) })}
                />
              </Field>
              <Field label="3ra Calidad (dm²)">
                <Input
                  type="number"
                  step="0.01"
                  value={outputForm.grade3Dm2}
                  onChange={(e) => setOutputForm({ ...outputForm, grade3Dm2: Number(e.target.value) })}
                />
              </Field>
              <Field label="Retazo (dm²)">
                <Input
                  type="number"
                  step="0.01"
                  value={outputForm.scrapDm2}
                  onChange={(e) => setOutputForm({ ...outputForm, scrapDm2: Number(e.target.value) })}
                />
              </Field>
            </div>
            <div className="text-right text-xs font-mono font-bold text-emerald-700">
              Total Calculado:{' '}
              {(
                Number(outputForm.grade1Dm2 || 0) +
                Number(outputForm.grade2Dm2 || 0) +
                Number(outputForm.grade3Dm2 || 0) +
                Number(outputForm.scrapDm2 || 0)
              ).toLocaleString()}{' '}
              dm²
            </div>
          </div>

          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 rounded-lg border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200">
            <strong>Inyección Automática Activa:</strong> La piel medida se dará de alta directamente en el almacén de insumos de corte de calzado con su Costo Unitario Real calculado automáticamente.
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-line">
            <Button variant="outline" type="button" onClick={() => setShowOutputModal(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={loading} className="bg-emerald-600 hover:bg-emerald-700 text-white">
              Registrar Salida y Calcular Costo dm²
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: NUEVO QUÍMICO */}
      <Modal
        open={showChemicalModal}
        onClose={() => setShowChemicalModal(false)}
        title="Registrar Químico en Catálogo"
      >
        <form onSubmit={handleSaveChemical} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Código">
              <Input
                value={chemicalForm.code}
                onChange={(e) => setChemicalForm({ ...chemicalForm, code: e.target.value })}
                placeholder="Q-CROMO-01"
                required
              />
            </Field>
            <Field label="Nombre Comercial / Químico">
              <Input
                value={chemicalForm.name}
                onChange={(e) => setChemicalForm({ ...chemicalForm, name: e.target.value })}
                placeholder="Sulfato Básico de Cromo"
                required
              />
            </Field>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <Field label="Etapa / Categoría">
              <Select
                value={chemicalForm.category}
                onChange={(e) => setChemicalForm({ ...chemicalForm, category: e.target.value as any })}
              >
                <option value="curtiente_cromo">Curtido al Cromo</option>
                <option value="cal_pelambre">Pelambre y Calero</option>
                <option value="desencalante_rendido">Desencalado y Purga</option>
                <option value="acido_piquel">Piquelado</option>
                <option value="recurtiente_vegetal">Recurtido Vegetal / Sintético</option>
                <option value="engrasante">Engrase</option>
                <option value="anilina_colorante">Anilinas y Tintes</option>
                <option value="acabado_laca">Acabados y Lacas</option>
                <option value="sal_conservacion">Sal de Conservación</option>
                <option value="otro">Otro</option>
              </Select>
            </Field>
            <Field label="Unidad">
              <Select
                value={chemicalForm.unit}
                onChange={(e) => setChemicalForm({ ...chemicalForm, unit: e.target.value as any })}
              >
                <option value="kg">kg</option>
                <option value="litro">litro</option>
              </Select>
            </Field>
            <Field label="Costo por Unidad ($)">
              <Input
                type="number"
                step="0.01"
                value={chemicalForm.unitCost}
                onChange={(e) => setChemicalForm({ ...chemicalForm, unitCost: Number(e.target.value) })}
                required
              />
            </Field>
          </div>

          <Field label="Proveedor Habitual">
            <Input
              value={chemicalForm.supplierName}
              onChange={(e) => setChemicalForm({ ...chemicalForm, supplierName: e.target.value })}
              placeholder="Química Industrial de León"
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2 border-t border-line">
            <Button variant="outline" type="button" onClick={() => setShowChemicalModal(false)}>
              Cancelar
            </Button>
            <Button variant="primary" type="submit" disabled={loading}>
              Guardar Químico
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
