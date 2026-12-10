import { useEffect, useState } from 'react'
import {
  Building2,
  FolderOpen,
  Image as ImageIcon,
  Palette,
  Plus,
  Ruler,
  Save,
  Sliders,
  Sparkles,
  Trash2
} from 'lucide-react'
import { TENANT_ID, errMessage, getActiveWarehouse, setActiveWarehouse } from '../lib/helpers'
import { useWarehouses } from '../hooks/useWarehouses'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select
} from '../components/ui'
import type {
  AssistantConfigInfo,
  CodiConfigInfo,
  CodiConnectionTestResult,
  CompanyColorItem,
  CompanyDynamicConfig,
  CompanyDynamicParam,
  CompanySizeRangePreset
} from '@shared/types/pos-api'

type ConfigTab = 'branding' | 'sizes' | 'colors' | 'params' | 'system'

export function ConfigPage() {
  const { warehouses } = useWarehouses()
  const [activeTab, setActiveTab] = useState<ConfigTab>('branding')
  const [context, setContext] = useState<any>(null)
  const [health, setHealth] = useState<any>(null)
  const [warehouse, setWarehouse] = useState(getActiveWarehouse)
  const [saving, setSaving] = useState(false)
  const [savingCompany, setSavingCompany] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  // Configuración Dinámica de Empresa (Logo, Membretes, Tallas, Colores, Parámetros)
  const [companyCfg, setCompanyCfg] = useState<CompanyDynamicConfig | null>(null)

  // Nuevo Preset de Corrida de Tallas
  const [newPresetLabel, setNewPresetLabel] = useState('')
  const [newPresetMin, setNewPresetMin] = useState(22)
  const [newPresetMax, setNewPresetMax] = useState(26)

  // Nuevo Color en Catálogo
  const [newColorCode, setNewColorCode] = useState('')
  const [newColorName, setNewColorName] = useState('')
  const [newColorHex, setNewColorHex] = useState('#1e293b')
  const [newColorCategory, setNewColorCategory] = useState('Piel / General')

  // Nuevo Parámetro Dinámico
  const [newParamKey, setNewParamKey] = useState('')
  const [newParamLabel, setNewParamLabel] = useState('')
  const [newParamValue, setNewParamValue] = useState('')
  const [newParamUnit, setNewParamUnit] = useState('')
  const [newParamCategory, setNewParamCategory] = useState<CompanyDynamicParam['category']>('operacion')
  const [newParamDesc, setNewParamDesc] = useState('')

  // OmniAsistente IA
  const [aiConfig, setAiConfig] = useState<AssistantConfigInfo | null>(null)
  const [aiProvider, setAiProvider] = useState<'gemini' | 'groq'>('gemini')
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [groqKeyInput, setGroqKeyInput] = useState('')
  const [aiModel, setAiModel] = useState('gemini-2.5-flash')
  const [savingAi, setSavingAi] = useState(false)

  // CobroDirecto (CoDi vía API de pey — Hackatón México 2026)
  const [codiConfig, setCodiConfig] = useState<CodiConfigInfo | null>(null)
  const [peyKeyInput, setPeyKeyInput] = useState('')
  const [peyBankInput, setPeyBankInput] = useState('')
  const [savingCodi, setSavingCodi] = useState(false)
  const [testingCodi, setTestingCodi] = useState(false)
  const [codiTest, setCodiTest] = useState<CodiConnectionTestResult | null>(null)

  useEffect(() => {
    Promise.all([
      window.posApi.system.getTenantContext(),
      window.posApi.system.health(),
      window.posApi.assistant.getConfig({ tenantId: TENANT_ID }),
      window.posApi.codi.getConfig({ tenantId: TENANT_ID }),
      window.posApi.system.getCompanyConfig ? window.posApi.system.getCompanyConfig({ tenantId: TENANT_ID }) : Promise.resolve(null)
    ])
      .then(([ctx, h, ai, codi, comp]) => {
        setContext(ctx)
        setHealth(h)
        setAiConfig(ai)
        if (ai?.provider) setAiProvider(ai.provider)
        if (ai?.model) setAiModel(ai.model)
        setCodiConfig(codi)
        if (codi?.bankAccountId) setPeyBankInput(codi.bankAccountId)
        if (comp) setCompanyCfg(comp)
      })
      .catch((e) => setError(errMessage(e)))
  }, [])

  function updateCompanyField<K extends keyof CompanyDynamicConfig>(key: K, value: CompanyDynamicConfig[K]) {
    setCompanyCfg((prev) => (prev ? { ...prev, [key]: value } : prev))
  }

  async function handlePickLogo() {
    setError('')
    try {
      const res = await window.posApi.system.pickImageDataUrl()
      if (!res.canceled && res.dataUrl) {
        updateCompanyField('logoDataUrl', res.dataUrl)
      }
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function handleSaveCompanyConfig() {
    if (!companyCfg) return
    setSavingCompany(true)
    setNotice('')
    setError('')
    try {
      const saved = await window.posApi.system.saveCompanyConfig({
        ...companyCfg,
        tenantId: TENANT_ID
      })
      setCompanyCfg(saved)
      setNotice('Configuración corporativa, membretes, tallas, colores y parámetros guardados y sincronizados.')
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setSavingCompany(false)
    }
  }

  function addSizePreset() {
    if (!companyCfg || !newPresetLabel.trim()) return
    const min = Math.min(newPresetMin, newPresetMax)
    const max = Math.max(newPresetMin, newPresetMax)
    const dist: Record<string, number> = {}
    for (let s = min; s <= max; s++) {
      dist[String(s)] = 2
    }
    const preset: CompanySizeRangePreset = {
      id: `corrida-${Date.now()}`,
      label: newPresetLabel.trim(),
      minSize: min,
      maxSize: max,
      allowHalfSizes: companyCfg.allowHalfSizes,
      defaultDistribution: dist
    }
    updateCompanyField('sizePresets', [...companyCfg.sizePresets, preset])
    setNewPresetLabel('')
  }

  function removeSizePreset(id: string) {
    if (!companyCfg) return
    updateCompanyField(
      'sizePresets',
      companyCfg.sizePresets.filter((p) => p.id !== id)
    )
  }

  function addColorItem() {
    if (!companyCfg || !newColorName.trim()) return
    const code = (newColorCode.trim() || newColorName.trim().slice(0, 3)).toUpperCase()
    const item: CompanyColorItem = {
      id: `col-${Date.now()}`,
      code,
      name: newColorName.trim(),
      hex: newColorHex || '#000000',
      category: newColorCategory.trim() || 'General',
      isActive: true
    }
    updateCompanyField('colorsCatalog', [...companyCfg.colorsCatalog, item])
    setNewColorCode('')
    setNewColorName('')
  }

  function toggleColorItem(id: string) {
    if (!companyCfg) return
    updateCompanyField(
      'colorsCatalog',
      companyCfg.colorsCatalog.map((c) => (c.id === id ? { ...c, isActive: !c.isActive } : c))
    )
  }

  function removeColorItem(id: string) {
    if (!companyCfg) return
    updateCompanyField(
      'colorsCatalog',
      companyCfg.colorsCatalog.filter((c) => c.id !== id)
    )
  }

  function updateDynamicParamValue(key: string, value: string) {
    if (!companyCfg) return
    updateCompanyField(
      'dynamicParams',
      companyCfg.dynamicParams.map((p) => (p.key === key ? { ...p, value } : p))
    )
  }

  function addDynamicParam() {
    if (!companyCfg || !newParamLabel.trim() || !newParamValue.trim()) return
    const key =
      (newParamKey.trim() || newParamLabel.trim())
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || `param_${Date.now()}`
    const item: CompanyDynamicParam = {
      key,
      label: newParamLabel.trim(),
      value: newParamValue.trim(),
      unit: newParamUnit.trim() || undefined,
      category: newParamCategory,
      description: newParamDesc.trim() || undefined
    }
    updateCompanyField('dynamicParams', [...companyCfg.dynamicParams, item])
    setNewParamKey('')
    setNewParamLabel('')
    setNewParamValue('')
    setNewParamUnit('')
    setNewParamDesc('')
  }

  function removeDynamicParam(key: string) {
    if (!companyCfg) return
    updateCompanyField(
      'dynamicParams',
      companyCfg.dynamicParams.filter((p) => p.key !== key)
    )
  }

  function handleProviderChange(nextProvider: 'gemini' | 'groq') {
    setAiProvider(nextProvider)
    if (nextProvider === 'groq' && aiModel.startsWith('gemini')) {
      setAiModel('llama-3.3-70b-versatile')
    } else if (nextProvider === 'gemini' && !aiModel.startsWith('gemini')) {
      setAiModel('gemini-2.5-flash')
    }
  }

  function save() {
    setSaving(true)
    setNotice('')
    setError('')
    try {
      const value = warehouse.trim() || 'main'
      setActiveWarehouse(value)
      setWarehouse(value)
      setNotice('Almacén activo guardado')
    } finally {
      setSaving(false)
    }
  }

  async function saveAiSettings() {
    setSavingAi(true)
    setNotice('')
    setError('')
    try {
      const payload: {
        tenantId: string
        provider?: 'gemini' | 'groq'
        apiKey?: string | null
        groqApiKey?: string | null
        model?: string | null
      } = {
        tenantId: TENANT_ID,
        provider: aiProvider,
        model: aiModel
      }
      if (apiKeyInput.trim()) {
        payload.apiKey = apiKeyInput.trim()
      }
      if (groqKeyInput.trim()) {
        payload.groqApiKey = groqKeyInput.trim()
      }
      const updated = await window.posApi.assistant.saveConfig(payload)
      setAiConfig(updated)
      setApiKeyInput('')
      setGroqKeyInput('')
      setNotice(
        `Configuración de OmniAsistente (${aiProvider === 'groq' ? 'Groq LPU' : 'Google Gemini'}) guardada en SQLite local`
      )
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setSavingAi(false)
    }
  }

  async function clearAiKey() {
    setSavingAi(true)
    setNotice('')
    setError('')
    try {
      const updated = await window.posApi.assistant.saveConfig({
        tenantId: TENANT_ID,
        provider: aiProvider,
        apiKey: aiProvider === 'gemini' ? '' : undefined,
        groqApiKey: aiProvider === 'groq' ? '' : undefined,
        model: aiModel
      })
      setAiConfig(updated)
      setApiKeyInput('')
      setGroqKeyInput('')
      setNotice('API Key eliminada (OmniAsistente operará en modo Offline-First local o con el proveedor alterno)')
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setSavingAi(false)
    }
  }

  // CobroDirecto (CoDi vía API de pey). Sin llave, el cobro opera en modo demo.
  async function saveCodiSettings() {
    setSavingCodi(true)
    setNotice('')
    setError('')
    setCodiTest(null)
    try {
      const payload: { tenantId: string; apiKey?: string; bankAccountId?: string } = {
        tenantId: TENANT_ID
      }
      if (peyKeyInput.trim()) payload.apiKey = peyKeyInput.trim()
      if (peyBankInput.trim()) payload.bankAccountId = peyBankInput.trim()
      const updated = await window.posApi.codi.saveConfig(payload)
      setCodiConfig(updated)
      setPeyKeyInput('')
      setNotice(
        updated.mode === 'real'
          ? 'Configuración de CoDi guardada: modo real (API de pey).'
          : 'Configuración de CoDi guardada: sigue en modo demo (sin API key).'
      )
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setSavingCodi(false)
    }
  }

  async function clearPeyKey() {
    setSavingCodi(true)
    setNotice('')
    setError('')
    setCodiTest(null)
    try {
      const updated = await window.posApi.codi.saveConfig({ tenantId: TENANT_ID, apiKey: '' })
      setCodiConfig(updated)
      setPeyKeyInput('')
      setNotice('API key de pey eliminada: el cobro CoDi vuelve a modo demo.')
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setSavingCodi(false)
    }
  }

  async function testCodiConnection() {
    setTestingCodi(true)
    setError('')
    setCodiTest(null)
    try {
      const result = await window.posApi.codi.testConnection({ tenantId: TENANT_ID })
      setCodiTest(result)
    } catch (e) {
      setCodiTest({ ok: false, mode: codiConfig?.mode || 'demo', message: errMessage(e) })
    } finally {
      setTestingCodi(false)
    }
  }

  // Generar vista previa de tallas según el rango configurado
  const generatedSizesPreview: string[] = []
  if (companyCfg) {
    const step = companyCfg.allowHalfSizes ? 0.5 : 1
    for (let s = companyCfg.minSize; s <= companyCfg.maxSize; s += step) {
      generatedSizesPreview.push(Number.isInteger(s) ? String(s) : s.toFixed(1))
      if (generatedSizesPreview.length > 60) break
    }
  }

  return (
    <div className="p-6 space-y-4 max-w-6xl">
      <PageHeader
        title="Configuración de Empresa y Parámetros"
        subtitle="Personaliza logotipo, nombre comercial, membretes de impresión, rangos de tallas, catálogo de colores y parámetros cambiantes."
        actions={
          companyCfg && activeTab !== 'system' ? (
            <Button
              variant="primary"
              icon={<Save size={16} />}
              loading={savingCompany}
              onClick={() => void handleSaveCompanyConfig()}
            >
              Guardar Configuración de Empresa
            </Button>
          ) : null
        }
      />

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {/* PESTAÑAS DE NAVEGACIÓN DE CONFIGURACIÓN */}
      <div className="flex flex-wrap gap-1.5 border-b border-line pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('branding')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'branding'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'bg-surface text-ink-soft hover:bg-surface-sunken border border-line'
          }`}
        >
          <Building2 size={15} />
          1. Logotipo, Nombre y Membretes
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('sizes')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'sizes'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'bg-surface text-ink-soft hover:bg-surface-sunken border border-line'
          }`}
        >
          <Ruler size={15} />
          2. Rangos de Tallas ({companyCfg ? `${companyCfg.minSize} a ${companyCfg.maxSize}` : '12 a 30'})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('colors')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'colors'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'bg-surface text-ink-soft hover:bg-surface-sunken border border-line'
          }`}
        >
          <Palette size={15} />
          3. Catálogo de Colores ({companyCfg?.colorsCatalog.length || 0})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('params')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'params'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'bg-surface text-ink-soft hover:bg-surface-sunken border border-line'
          }`}
        >
          <Sliders size={15} />
          4. Parámetros Cambiantes ({companyCfg?.dynamicParams.length || 0})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('system')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
            activeTab === 'system'
              ? 'bg-brand-600 text-white shadow-xs'
              : 'bg-surface text-ink-soft hover:bg-surface-sunken border border-line'
          }`}
        >
          <Sparkles size={15} />
          5. Almacén Activo & Copiloto IA
        </button>
      </div>

      {/* TAB 1: LOGOTIPO, IDENTIDAD Y MEMBRETES */}
      {activeTab === 'branding' && companyCfg ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 space-y-4">
            <Card>
              <CardHeader
                title="Logotipo e Identidad de la Empresa"
                description="Se refleja en órdenes de compra, tarjetas de producción, tickets térmicos, etiquetas y recibos de nómina."
              />
              <div className="p-4 space-y-4">
                <div className="flex flex-wrap items-center gap-4 p-3 rounded-lg bg-surface-muted border border-line">
                  <div className="w-28 h-20 rounded-lg bg-white border border-line flex items-center justify-center overflow-hidden shrink-0 p-1">
                    {companyCfg.logoDataUrl ? (
                      <img
                        src={companyCfg.logoDataUrl}
                        alt="Logo empresa"
                        className="max-w-full max-h-full object-contain"
                      />
                    ) : (
                      <div className="text-center text-ink-muted text-[10px]">
                        <ImageIcon size={22} className="mx-auto mb-1 opacity-40" />
                        Sin logotipo
                      </div>
                    )}
                  </div>
                  <div className="space-y-1.5 flex-1 min-w-[200px]">
                    <p className="text-xs font-semibold text-ink">Logotipo Oficial (PNG, JPG, SVG o WEBP)</p>
                    <p className="text-[11px] text-ink-muted">
                      Se almacena en la base de datos de la empresa y se sincroniza automáticamente entre terminales.
                    </p>
                    <div className="flex items-center gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<FolderOpen size={14} />}
                        onClick={() => void handlePickLogo()}
                      >
                        Seleccionar Imagen de Logotipo...
                      </Button>
                      {companyCfg.logoDataUrl ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => updateCompanyField('logoDataUrl', null)}
                        >
                          Quitar Logo
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Nombre Comercial de la Empresa" required>
                    <Input
                      value={companyCfg.companyName}
                      onChange={(e) => updateCompanyField('companyName', e.target.value)}
                      placeholder="Ej. Eskinboots Calzado"
                    />
                  </Field>
                  <Field label="Razón Social / Nombre Fiscal">
                    <Input
                      value={companyCfg.legalName}
                      onChange={(e) => updateCompanyField('legalName', e.target.value)}
                      placeholder="Ej. Eskinboots Calzado y Manufactura S.A. de C.V."
                    />
                  </Field>
                  <Field label="RFC / Identificación Fiscal">
                    <Input
                      value={companyCfg.taxId}
                      onChange={(e) => updateCompanyField('taxId', e.target.value.toUpperCase())}
                      placeholder="ESK260101AAA"
                      className="font-mono uppercase"
                    />
                  </Field>
                  <Field label="Eslogan / Giro Comercial">
                    <Input
                      value={companyCfg.slogan}
                      onChange={(e) => updateCompanyField('slogan', e.target.value)}
                      placeholder="Calidad y Tradición en Calzado"
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Field label="Calle y Número">
                    <Input
                      value={companyCfg.addressLine1}
                      onChange={(e) => updateCompanyField('addressLine1', e.target.value)}
                    />
                  </Field>
                  <Field label="Colonia y C.P.">
                    <Input
                      value={companyCfg.addressLine2}
                      onChange={(e) => updateCompanyField('addressLine2', e.target.value)}
                    />
                  </Field>
                  <Field label="Ciudad y Estado">
                    <Input
                      value={companyCfg.cityState}
                      onChange={(e) => updateCompanyField('cityState', e.target.value)}
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Field label="Teléfono Principal">
                    <Input
                      value={companyCfg.phonePrimary}
                      onChange={(e) => updateCompanyField('phonePrimary', e.target.value)}
                    />
                  </Field>
                  <Field label="Teléfono Secundario / WhatsApp">
                    <Input
                      value={companyCfg.phoneSecondary}
                      onChange={(e) => updateCompanyField('phoneSecondary', e.target.value)}
                    />
                  </Field>
                  <Field label="Correo Electrónico">
                    <Input
                      value={companyCfg.email}
                      onChange={(e) => updateCompanyField('email', e.target.value)}
                    />
                  </Field>
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Membretes de Documentos e Impresión Térmica"
                description="Textos de encabezado y pie de página para hojas tamaño carta (Órdenes de Compra, Nómina, Reportes) y tickets POS."
              />
              <div className="p-4 space-y-3">
                <Field label="Encabezado Principal de Membrete (Hojas Impresas)">
                  <Input
                    value={companyCfg.letterheadHeader}
                    onChange={(e) => updateCompanyField('letterheadHeader', e.target.value)}
                  />
                </Field>
                <Field label="Sub-encabezado de Membrete (Departamento / Giro)">
                  <Input
                    value={companyCfg.letterheadSubheader}
                    onChange={(e) => updateCompanyField('letterheadSubheader', e.target.value)}
                  />
                </Field>
                <Field label="Pie de Página de Membrete (Leyenda Legal / Certificación)">
                  <Input
                    value={companyCfg.letterheadFooter}
                    onChange={(e) => updateCompanyField('letterheadFooter', e.target.value)}
                  />
                </Field>
                <Field
                  label="Líneas de Encabezado en Ticket Térmico (separadas por coma)"
                  hint="Aparecen debajo del nombre de la empresa al imprimir un ticket de venta."
                >
                  <Input
                    value={(companyCfg.ticketHeaderLines || []).join(' | ')}
                    onChange={(e) =>
                      updateCompanyField(
                        'ticketHeaderLines',
                        e.target.value
                          .split('|')
                          .map((s) => s.trim())
                          .filter(Boolean)
                      )
                    }
                  />
                </Field>
                <Field label="Aviso / Políticas al Pie del Ticket de Venta">
                  <Input
                    value={companyCfg.ticketFooterNotice}
                    onChange={(e) => updateCompanyField('ticketFooterNotice', e.target.value)}
                  />
                </Field>
              </div>
            </Card>
          </div>

          {/* VISTA PREVIA EN VIVO DEL MEMBRETE CORPORATIVO */}
          <div className="lg:col-span-5 space-y-4">
            <Card className="p-4 bg-white text-slate-900 border-2 border-slate-300 shadow-sm">
              <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-2">
                Vista Previa de Membrete en Documentos Oficiales
              </p>
              <div className="border-b-2 border-slate-900 pb-3 flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  {companyCfg.logoDataUrl ? (
                    <img
                      src={companyCfg.logoDataUrl}
                      alt="Logo"
                      className="h-12 w-16 object-contain"
                    />
                  ) : (
                    <div className="h-12 w-12 rounded bg-slate-900 text-white flex items-center justify-center font-bold text-xs">
                      LOGO
                    </div>
                  )}
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-tight text-slate-900">
                      {companyCfg.companyName || 'NOMBRE DE EMPRESA'}
                    </h3>
                    <p className="text-[10px] font-semibold text-slate-700">
                      {companyCfg.letterheadHeader}
                    </p>
                    <p className="text-[10px] text-slate-500">{companyCfg.letterheadSubheader}</p>
                  </div>
                </div>
                <div className="text-right text-[9px] text-slate-600 font-mono">
                  <p className="font-bold text-slate-900">RFC: {companyCfg.taxId}</p>
                  <p>{companyCfg.addressLine1}</p>
                  <p>{companyCfg.cityState}</p>
                  <p>Tel: {companyCfg.phonePrimary}</p>
                </div>
              </div>
              <div className="py-6 text-center text-xs text-slate-400 italic">
                [ Cuerpo del Documento: Orden de Compra / Recibo de Nómina / Ficha de Producción ]
              </div>
              <div className="border-t border-slate-300 pt-2 text-center text-[9px] text-slate-500">
                {companyCfg.letterheadFooter}
              </div>
            </Card>

            <Card className="p-4 bg-white text-slate-900 border border-slate-300 max-w-xs mx-auto font-mono text-[11px]">
              <p className="text-[9px] uppercase text-center text-slate-400 mb-2">
                Vista Previa Ticket Térmico 80mm
              </p>
              <div className="text-center space-y-0.5 border-b border-dashed border-slate-400 pb-2">
                {companyCfg.logoDataUrl ? (
                  <img
                    src={companyCfg.logoDataUrl}
                    alt="Logo Ticket"
                    className="h-10 mx-auto object-contain mb-1"
                  />
                ) : null}
                <p className="font-bold text-xs uppercase">{companyCfg.companyName}</p>
                <p className="text-[10px]">RFC: {companyCfg.taxId}</p>
                {(companyCfg.ticketHeaderLines || []).map((line, idx) => (
                  <p key={idx} className="text-[10px] text-slate-600">
                    {line}
                  </p>
                ))}
              </div>
              <div className="py-3 text-center text-[10px] text-slate-500">
                1x BOTA PIEL T27.0 ...... $1,299.00
              </div>
              <div className="border-t border-dashed border-slate-400 pt-2 text-center text-[10px] text-slate-600">
                {companyCfg.ticketFooterNotice}
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      {/* TAB 2: RANGOS DE TALLAS Y CORRIDAS */}
      {activeTab === 'sizes' && companyCfg ? (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Rango Maestro de Tallas Permitidas"
              description="Define de qué talla a qué talla puede operar la empresa en Catálogo, POS, Producción y Etiquetas."
            />
            <div className="p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                <Field label="Desde Talla Mínima (Punto Inicial)" hint="Ej. 10 o 12 (Infantil)">
                  <Input
                    type="number"
                    min={1}
                    max={50}
                    step={0.5}
                    value={companyCfg.minSize}
                    onChange={(e) => updateCompanyField('minSize', Number(e.target.value) || 10)}
                    className="font-mono font-bold"
                  />
                </Field>
                <Field label="Hasta Talla Máxima (Punto Final)" hint="Ej. 30 o 32 (Adulto Extra)">
                  <Input
                    type="number"
                    min={1}
                    max={60}
                    step={0.5}
                    value={companyCfg.maxSize}
                    onChange={(e) => updateCompanyField('maxSize', Number(e.target.value) || 30)}
                    className="font-mono font-bold"
                  />
                </Field>
                <div className="pb-1.5">
                  <label className="flex items-center gap-2 text-xs font-semibold text-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={companyCfg.allowHalfSizes}
                      onChange={(e) => updateCompanyField('allowHalfSizes', e.target.checked)}
                      className="h-4 w-4 rounded accent-brand-600"
                    />
                    Habilitar Medios Puntos (.5)
                  </label>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-surface-muted border border-line">
                <p className="text-xs font-semibold text-ink mb-2">
                  Puntos Habilitados en el Sistema ({generatedSizesPreview.length} tallas activas):
                </p>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                  {generatedSizesPreview.map((sz) => (
                    <span
                      key={sz}
                      className="px-2 py-0.5 rounded bg-surface border border-line text-[11px] font-mono font-semibold text-ink"
                    >
                      {sz}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Corridas Predefinidas (Presets para Pedidos y Producción)"
              description="Configura las corridas estándar para capturar lotes rápidamente."
            />
            <div className="p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end bg-surface-muted p-3 rounded-lg border border-line">
                <div className="sm:col-span-2">
                  <Field label="Nombre de la Corrida">
                    <Input
                      value={newPresetLabel}
                      onChange={(e) => setNewPresetLabel(e.target.value)}
                      placeholder="Ej. Juvenil Especial (18 - 21)"
                    />
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Talla Inicial">
                    <Input
                      type="number"
                      step={0.5}
                      value={newPresetMin}
                      onChange={(e) => setNewPresetMin(Number(e.target.value) || 12)}
                      className="font-mono"
                    />
                  </Field>
                  <Field label="Talla Final">
                    <Input
                      type="number"
                      step={0.5}
                      value={newPresetMax}
                      onChange={(e) => setNewPresetMax(Number(e.target.value) || 17)}
                      className="font-mono"
                    />
                  </Field>
                </div>
                <Button variant="secondary" icon={<Plus size={15} />} onClick={addSizePreset}>
                  Agregar Corrida
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {companyCfg.sizePresets.map((preset) => (
                  <div
                    key={preset.id}
                    className="p-3 rounded-lg border border-line bg-surface flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-xs font-bold text-ink">{preset.label}</p>
                      <p className="text-[11px] font-mono text-brand-700 mt-0.5">
                        Del punto <strong>{preset.minSize}</strong> al <strong>{preset.maxSize}</strong>
                        {preset.allowHalfSizes ? ' (con medios)' : ' (enteros)'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeSizePreset(preset.id)}
                      className="p-1.5 rounded text-ink-muted hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="Eliminar corrida"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {/* TAB 3: CATÁLOGO DE COLORES */}
      {activeTab === 'colors' && companyCfg ? (
        <Card>
          <CardHeader
            title="Catálogo Oficial de Colores y Acabados"
            description="Colores estandarizados para variantes de producto, órdenes de producción, pieles y etiquetas."
          />
          <div className="p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end bg-surface-muted p-3 rounded-lg border border-line">
              <Field label="Código Corto">
                <Input
                  value={newColorCode}
                  onChange={(e) => setNewColorCode(e.target.value.toUpperCase())}
                  placeholder="Ej. CAN"
                  className="font-mono uppercase"
                />
              </Field>
              <Field label="Nombre del Color">
                <Input
                  value={newColorName}
                  onChange={(e) => setNewColorName(e.target.value)}
                  placeholder="Ej. Piel Canela"
                />
              </Field>
              <Field label="Categoría / Material">
                <Input
                  value={newColorCategory}
                  onChange={(e) => setNewColorCategory(e.target.value)}
                  placeholder="Piel / Sintético / Charol"
                />
              </Field>
              <Field label="Tono Visual (Hex)">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={newColorHex}
                    onChange={(e) => setNewColorHex(e.target.value)}
                    className="h-9 w-12 rounded border border-line cursor-pointer p-0.5"
                  />
                  <Input
                    value={newColorHex}
                    onChange={(e) => setNewColorHex(e.target.value)}
                    className="font-mono text-xs"
                  />
                </div>
              </Field>
              <Button variant="secondary" icon={<Plus size={15} />} onClick={addColorItem}>
                Agregar Color
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
              {companyCfg.colorsCatalog.map((col) => (
                <div
                  key={col.id}
                  className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                    col.isActive ? 'bg-surface border-line' : 'bg-surface-muted border-line opacity-60'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-6 h-6 rounded-full border border-slate-300 shrink-0 shadow-2xs"
                      style={{ backgroundColor: col.hex }}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ink truncate">
                        {col.name}{' '}
                        <span className="font-mono text-[10px] text-ink-muted">({col.code})</span>
                      </p>
                      <p className="text-[10px] text-ink-muted truncate">{col.category || 'General'}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      type="checkbox"
                      checked={col.isActive}
                      onChange={() => toggleColorItem(col.id)}
                      title="Habilitar / Deshabilitar color"
                      className="h-3.5 w-3.5 rounded accent-brand-600 cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => removeColorItem(col.id)}
                      className="p-1 text-ink-muted hover:text-rose-600 cursor-pointer"
                      title="Eliminar color"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>
      ) : null}

      {/* TAB 4: PARÁMETROS CAMBIANTES DEL SISTEMA */}
      {activeTab === 'params' && companyCfg ? (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Parámetros Cambiantes de Operación, Fiscal, Producción y RRHH"
              description="Variables dinámicas que pueden ajustarse en cualquier momento sin modificar código."
            />
            <div className="p-4 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {companyCfg.dynamicParams.map((param) => (
                  <div
                    key={param.key}
                    className="p-3 rounded-lg border border-line bg-surface flex flex-col justify-between gap-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-ink">{param.label}</span>
                          <Badge tone="neutral">{param.category.toUpperCase()}</Badge>
                        </div>
                        {param.description ? (
                          <p className="text-[11px] text-ink-muted mt-0.5">{param.description}</p>
                        ) : null}
                        <p className="text-[10px] font-mono text-ink-muted mt-0.5">Clave: {param.key}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeDynamicParam(param.key)}
                        className="p-1 text-ink-muted hover:text-rose-600 cursor-pointer"
                        title="Eliminar parámetro"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <Input
                        value={param.value}
                        onChange={(e) => updateDynamicParamValue(param.key, e.target.value)}
                        className="font-mono text-xs h-8"
                      />
                      {param.unit ? (
                        <span className="text-xs font-mono font-semibold text-ink-soft px-2 py-1 rounded bg-surface-muted border border-line shrink-0">
                          {param.unit}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>

              {/* Agregar nuevo parámetro dinámico */}
              <div className="border-t border-line pt-4">
                <p className="text-xs font-bold uppercase tracking-wider text-ink-muted mb-2">
                  Agregar Nuevo Parámetro Cambiante
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end bg-surface-muted p-3 rounded-lg border border-line">
                  <div className="sm:col-span-2">
                    <Field label="Nombre del Parámetro">
                      <Input
                        value={newParamLabel}
                        onChange={(e) => setNewParamLabel(e.target.value)}
                        placeholder="Ej. Bono Asistencia Semanal"
                      />
                    </Field>
                  </div>
                  <div>
                    <Field label="Valor">
                      <Input
                        value={newParamValue}
                        onChange={(e) => setNewParamValue(e.target.value)}
                        placeholder="Ej. 250"
                        className="font-mono"
                      />
                    </Field>
                  </div>
                  <div>
                    <Field label="Unidad">
                      <Input
                        value={newParamUnit}
                        onChange={(e) => setNewParamUnit(e.target.value)}
                        placeholder="MXN / % / días"
                      />
                    </Field>
                  </div>
                  <div>
                    <Field label="Categoría">
                      <Select
                        value={newParamCategory}
                        onChange={(e) => setNewParamCategory(e.target.value as any)}
                      >
                        <option value="operacion">Operación</option>
                        <option value="fiscal">Fiscal</option>
                        <option value="comercial">Comercial</option>
                        <option value="produccion">Producción</option>
                        <option value="rrhh">RRHH</option>
                      </Select>
                    </Field>
                  </div>
                  <Button variant="secondary" icon={<Plus size={15} />} onClick={addDynamicParam}>
                    Añadir
                  </Button>
                </div>
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {/* TAB 5: ALMACÉN ACTIVO Y COPILOTO IA */}
      {activeTab === 'system' ? (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Almacén activo en esta terminal"
              description="Se usa como valor predeterminado en POS, Inventario, Cajas e Importación."
            />
            <div className="p-4 flex flex-wrap gap-3 items-end">
              <div className="flex-1 min-w-[240px]">
                <Field label="Almacén / punto de venta activo">
                  <Select value={warehouse} onChange={(e) => setWarehouse(e.target.value)}>
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                    {!warehouses.some((w) => w.id === warehouse) && warehouse ? (
                      <option value={warehouse}>{warehouse}</option>
                    ) : null}
                  </Select>
                </Field>
              </div>
              <Button variant="primary" loading={saving} onClick={save}>
                Guardar Almacén
              </Button>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="OmniAsistente IA (Voz Push-to-Talk + Texto · Cero consumo local de RAM)"
              description="Elige entre Groq Cloud LPU (Whisper v3 Turbo + Llama 3.3 70B) o Google Gemini. Sin claves o sin internet, opera automáticamente en modo determinístico SQLite local."
              actions={
                <Badge tone={aiConfig?.configured ? 'success' : 'neutral'}>
                  {aiConfig?.configured
                    ? `${aiConfig.provider === 'groq' ? 'Groq LPU' : 'Gemini'} (${aiConfig.maskedKey})`
                    : 'Modo Offline-First'}
                </Badge>
              }
            />
            <div className="p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field
                  label="Proveedor Cloud IA (0% carga en CPU/RAM del POS)"
                  hint="Ambos soportan notas de voz Push-to-Talk y Function Calling sobre SQLite"
                >
                  <Select
                    value={aiProvider}
                    onChange={(e) => handleProviderChange(e.target.value as 'gemini' | 'groq')}
                  >
                    <option value="groq">Groq Cloud LPU (Whisper v3 Turbo + Llama 3.3 70B)</option>
                    <option value="gemini">Google Gemini (Audio Nativo 2.5 Flash)</option>
                  </Select>
                </Field>

                <Field label="Modelo de Razonamiento y Herramientas">
                  {aiProvider === 'groq' ? (
                    <Select value={aiModel} onChange={(e) => setAiModel(e.target.value)}>
                      <option value="llama-3.3-70b-versatile">
                        llama-3.3-70b-versatile (Recomendado: Tool Calling + Whisper Turbo)
                      </option>
                      <option value="llama-3.1-8b-instant">
                        llama-3.1-8b-instant (Ultra rápido / Económico)
                      </option>
                    </Select>
                  ) : (
                    <Select value={aiModel} onChange={(e) => setAiModel(e.target.value)}>
                      <option value="gemini-2.5-flash">gemini-2.5-flash (Recomendado: Voz + Baja latencia)</option>
                      <option value="gemini-2.5-pro">gemini-2.5-pro (Razonamiento complejo)</option>
                    </Select>
                  )}
                </Field>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field
                  label="GROQ_API_KEY (gsk_...)"
                  hint={
                    aiConfig?.hasGroqKey
                      ? `Clave Groq activa: ${aiConfig.groqMaskedKey}`
                      : 'Obtén una clave gratuita en console.groq.com'
                  }
                >
                  <Input
                    type="password"
                    value={groqKeyInput}
                    onChange={(e) => setGroqKeyInput(e.target.value)}
                    placeholder={aiConfig?.hasGroqKey ? 'Nueva clave Groq para reemplazar…' : 'gsk_...'}
                  />
                </Field>

                <Field
                  label="GEMINI_API_KEY (AIza...)"
                  hint={
                    aiConfig?.hasGeminiKey
                      ? `Clave Gemini activa: ${aiConfig.provider === 'gemini' ? aiConfig.maskedKey : 'Configurada'}`
                      : 'Opcional si usas Groq o Modo Offline-First'
                  }
                >
                  <Input
                    type="password"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder={aiConfig?.hasGeminiKey ? 'Nueva clave Gemini para reemplazar…' : 'AIzaSy...'}
                  />
                </Field>
              </div>

              <div className="flex items-center justify-end gap-2">
                {aiConfig?.configured && aiConfig.source === 'tenant_db' ? (
                  <Button variant="ghost" size="sm" loading={savingAi} onClick={clearAiKey}>
                    Borrar clave de {aiProvider === 'groq' ? 'Groq' : 'Gemini'}
                  </Button>
                ) : null}
                <Button variant="primary" loading={savingAi} onClick={saveAiSettings}>
                  Guardar configuración IA
                </Button>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Cobro CoDi · CobroDirecto (API de pey)"
              description="Cobra en mostrador con un QR CoDi: el cliente paga con su app bancaria y la venta se registra solo cuando el pago queda confirmado. Sin API key, el cobro opera en modo demo (QR y pago simulados). La llave también se puede pasar con la variable de entorno PEY_API_KEY."
              actions={
                <Badge tone={codiConfig?.mode === 'real' ? 'success' : 'warning'}>
                  {codiConfig?.mode === 'real'
                    ? `Modo real · pey (${codiConfig.apiKeySource === 'env' ? 'variable de entorno' : 'ajustes'})`
                    : 'Modo demo (sin API key)'}
                </Badge>
              }
            />
            <div className="p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field
                  label="PEY_API_KEY"
                  hint={
                    codiConfig?.hasApiKey
                      ? `Llave activa (${codiConfig.apiKeySource === 'env' ? 'variable de entorno' : 'guardada en ajustes'})`
                      : 'Se crea en portal.pey.mx → Desarrollador → Crear API Key'
                  }
                >
                  <Input
                    type="password"
                    value={peyKeyInput}
                    onChange={(e) => setPeyKeyInput(e.target.value)}
                    placeholder={codiConfig?.hasApiKey ? 'Nueva llave para reemplazar…' : 'Pegar la API key de pey…'}
                  />
                </Field>

                <Field
                  label="PEY_BANK_ACCOUNT_ID (opcional)"
                  hint="ULID de la cuenta CoDi que recibe el pago. Si se omite, cobra a la cuenta ligada a la API key."
                >
                  <Input
                    value={peyBankInput}
                    onChange={(e) => setPeyBankInput(e.target.value)}
                    placeholder="01JBAVWE4NS5TGXHWGMX3KH23Q"
                  />
                </Field>
              </div>

              {codiTest ? (
                <Alert variant={codiTest.ok ? 'success' : 'warning'}>
                  <span className="font-semibold">
                    {codiTest.ok ? 'Conexión CoDi correcta' : 'No se pudo validar CoDi'}
                  </span>
                  <span className="mt-1 block text-xs">{codiTest.message}</span>
                </Alert>
              ) : null}

              <div className="flex items-center justify-end gap-2">
                <Button variant="secondary" loading={testingCodi} onClick={() => void testCodiConnection()}>
                  Probar conexión
                </Button>
                {codiConfig?.hasApiKey && codiConfig.apiKeySource === 'settings' ? (
                  <Button variant="ghost" size="sm" loading={savingCodi} onClick={clearPeyKey}>
                    Borrar llave de pey
                  </Button>
                ) : null}
                <Button variant="primary" loading={savingCodi} onClick={saveCodiSettings}>
                  Guardar configuración CoDi
                </Button>
              </div>
            </div>
          </Card>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Card>
              <CardHeader title="Contexto del tenant" />
              <dl className="divide-y divide-line text-sm">
                <Row label="Tenant" value={context?.tenantId || '…'} />
                <Row label="Almacén por defecto" value={context?.warehouseId || '…'} />
                <Row label="Rol" value={context?.roleType || '…'} />
                <Row label="Moneda" value="MXN" />
              </dl>
            </Card>

            <Card>
              <CardHeader title="Aplicación" />
              <dl className="divide-y divide-line text-sm">
                <Row label="Versión" value={health?.version || '…'} />
                <Row
                  label="Estado"
                  value={health?.ok ? 'Operativa (offline-first)' : 'Verificando…'}
                  tone={health?.ok ? 'text-success-ink' : undefined}
                />
                <Row label="Base de datos" value={`SQLite local • tenant ${TENANT_ID}`} />
              </dl>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function Row({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex justify-between gap-4 px-4 py-2.5">
      <dt className="text-ink-muted">{label}</dt>
      <dd className={`font-medium nums text-ink ${tone || ''}`}>{value}</dd>
    </div>
  )
}
