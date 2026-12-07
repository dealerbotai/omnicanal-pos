import { useEffect, useState } from 'react'
import {
  Eye,
  EyeOff,
  Plus,
  Store,
  RefreshCw,
  Download,
  FileSpreadsheet,
  HelpCircle
} from 'lucide-react'
import { TENANT_ID, errMessage, fmtDateTime } from '../lib/helpers'
import { useWarehouses } from '../hooks/useWarehouses'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  SkeletonRows,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  TableGroupRow,
  TableToolbar,
  useTableGrouping,
  type BadgeTone,
  type TableGroupOption
} from '../components/ui'

type PlatformKey = 'shopify' | 'woocommerce' | 'facebook' | 'mercadolibre' | 'tiktok_shop' | 'amazon' | 'custom'

const PLATFORMS: { value: PlatformKey; label: string; desc: string; icon: string }[] = [
  { value: 'woocommerce', label: 'WooCommerce / WordPress', desc: 'Sincronización bidireccional vía REST API v3', icon: '🛍️' },
  { value: 'mercadolibre', label: 'Mercado Libre México', desc: 'Publicaciones y stock con Mercado Libre API', icon: '📦' },
  { value: 'facebook', label: 'Meta Commerce (FB & IG)', desc: 'Catálogo de calzado en formato CSV oficial', icon: '📱' },
  { value: 'shopify', label: 'Shopify Store', desc: 'Admin API GraphQL / REST', icon: '🏬' },
  { value: 'tiktok_shop', label: 'TikTok Shop', desc: 'Canal de video-commerce (próximamente)', icon: '🎵' },
  { value: 'amazon', label: 'Amazon México', desc: 'Selling Partner API (próximamente)', icon: '📦' }
]

const PLATFORM_TONE: Record<string, BadgeTone> = {
  shopify: 'success',
  woocommerce: 'brand',
  facebook: 'info',
  mercadolibre: 'warning',
  tiktok_shop: 'neutral',
  amazon: 'brand',
  custom: 'neutral'
}

const platformLabel = (value: string): string => PLATFORMS.find((p) => p.value === value)?.label || value

type FormState = {
  id?: string
  platform: PlatformKey
  name: string
  storeUrl: string
  accessToken: string
  apiKey: string
  apiSecret: string
  sellerId: string
  warehouseId: string
  isActive: boolean
}

const emptyForm: FormState = {
  platform: 'woocommerce',
  name: '',
  storeUrl: '',
  accessToken: '',
  apiKey: '',
  apiSecret: '',
  sellerId: '',
  warehouseId: '',
  isActive: true
}

export function ChannelsPage() {
  const { warehouses } = useWarehouses()
  const [channels, setChannels] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [editing, setEditing] = useState(false)
  const [showToken, setShowToken] = useState(false)
  const [showSecret, setShowSecret] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [activeTab, setActiveTab] = useState<'channels' | 'meta_catalog' | 'guide'>('channels')

  // Live actions state
  const [testingId, setTestingId] = useState<string | null>(null)
  const [syncingId, setSyncingId] = useState<string | null>(null)
  const [actionResult, setActionResult] = useState<{ title: string; message: string; ok: boolean } | null>(null)

  // Meta Catalog state
  const [metaWarehouseId, setMetaWarehouseId] = useState<string>('')
  const [metaStoreUrl, setMetaStoreUrl] = useState('https://mitienda.com')
  const [metaBrandName, setMetaBrandName] = useState('M2S Shoes')
  const [metaExporting, setMetaExporting] = useState(false)
  const [metaPreview, setMetaPreview] = useState<{ rowCount: number; previewRows: any[] } | null>(null)

  const CHANNEL_GROUP_OPTIONS: TableGroupOption<any>[] = [
    { value: 'platform', label: 'Plataforma', key: (c) => platformLabel(c.platform) || c.platform || 'Sin plataforma' },
    { value: 'status', label: 'Estado', key: (c) => (c.isActive ? 'Activo' : 'Pausado') },
    { value: 'warehouse', label: 'Almacén origen', key: (c) => c.warehouseCode ? `${c.warehouseCode} - ${c.warehouseName}` : 'Todos los almacenes' }
  ]
  const META_GROUP_OPTIONS: TableGroupOption<any>[] = [
    { value: 'item_group_id', label: 'Grupo', key: (r) => r.item_group_id || 'Sin grupo' },
    { value: 'availability', label: 'Disponibilidad', key: (r) => r.availability === 'in stock' ? 'En stock' : 'Agotado' },
    { value: 'size', label: 'Talla', key: (r) => r.size || 'Sin talla' },
    { value: 'color', label: 'Color', key: (r) => r.color || 'Sin color' }
  ]
  const {
    groupBy: channelGroupBy,
    changeGroupBy: changeChannelGroupBy,
    groupedRows: channelGroupedRows,
    toggleGroup: toggleChannelGroup
  } = useTableGrouping(channels, CHANNEL_GROUP_OPTIONS)
  const metaRows = metaPreview?.previewRows || []
  const {
    groupBy: metaGroupBy,
    changeGroupBy: changeMetaGroupBy,
    groupedRows: metaGroupedRows,
    toggleGroup: toggleMetaGroup
  } = useTableGrouping(metaRows, META_GROUP_OPTIONS)

  async function load() {
    setLoading(true)
    setError('')
    try {
      setChannels((await window.posApi.channels.list({ tenantId: TENANT_ID })) || [])
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  function startCreate(platform?: PlatformKey) {
    setForm({
      ...emptyForm,
      platform: platform || 'woocommerce',
      warehouseId: warehouses[0]?.id || ''
    })
    setShowToken(false)
    setShowSecret(false)
    setEditing(true)
    setNotice('')
  }

  function startEdit(c: any) {
    setShowToken(false)
    setShowSecret(false)
    setForm({
      id: c.id,
      platform: c.platform,
      name: c.name,
      storeUrl: c.storeUrl || '',
      accessToken: '',
      apiKey: c.apiKey || '',
      apiSecret: '',
      sellerId: c.sellerId || '',
      warehouseId: c.warehouseId || '',
      isActive: !!c.isActive
    })
    setEditing(true)
    setNotice('')
  }

  async function save() {
    if (saving) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await window.posApi.channels.save({
        tenantId: TENANT_ID,
        id: form.id,
        platform: form.platform,
        name: form.name,
        storeUrl: form.storeUrl || null,
        accessToken: form.accessToken || null,
        apiKey: form.apiKey || null,
        apiSecret: form.apiSecret || null,
        sellerId: form.sellerId || null,
        warehouseId: form.warehouseId || null,
        isActive: form.isActive
      })
      setNotice(form.id ? 'Canal omnicanal actualizado correctamente' : 'Canal omnicanal vinculado con éxito')
      setEditing(false)
      setForm(emptyForm)
      await load()
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function remove(c: any) {
    if (!window.confirm(`¿Estás seguro de desvincular el canal "${c.name}"?`)) return
    setError('')
    setNotice('')
    try {
      await window.posApi.channels.remove({ tenantId: TENANT_ID, id: c.id })
      setNotice('Canal desvinculado')
      await load()
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function toggle(c: any) {
    setError('')
    try {
      await window.posApi.channels.save({
        tenantId: TENANT_ID,
        id: c.id,
        platform: c.platform,
        name: c.name,
        storeUrl: c.storeUrl,
        warehouseId: c.warehouseId,
        isActive: !c.isActive
      })
      await load()
    } catch (e) {
      setError(errMessage(e))
    }
  }

  async function testConnection(c: any) {
    setTestingId(c.id)
    setActionResult(null)
    try {
      const res = await window.posApi.channels.testConnection({
        tenantId: TENANT_ID,
        channelId: c.id,
        platform: c.platform,
        storeUrl: c.storeUrl,
        apiKey: c.apiKey,
        sellerId: c.sellerId
      })
      setActionResult({
        title: res.ok ? 'Prueba de Conexión Exitosa' : 'Fallo de Conexión',
        message: res.message,
        ok: res.ok
      })
    } catch (e) {
      setActionResult({
        title: 'Error de comunicación',
        message: errMessage(e),
        ok: false
      })
    } finally {
      setTestingId(null)
    }
  }

  async function syncChannel(c: any) {
    setSyncingId(c.id)
    setActionResult(null)
    try {
      const res = await window.posApi.channels.syncNow({
        tenantId: TENANT_ID,
        channelId: c.id
      })
      setActionResult({
        title: res.ok ? 'Sincronización Completada' : 'Atención en Sincronización',
        message: res.message,
        ok: res.ok
      })
      await load()
    } catch (e) {
      setActionResult({
        title: 'Error de sincronización',
        message: errMessage(e),
        ok: false
      })
    } finally {
      setSyncingId(null)
    }
  }

  async function handlePreviewMetaCatalog() {
    setMetaExporting(true)
    setError('')
    try {
      const res = await window.posApi.channels.exportMetaCatalogCsv({
        tenantId: TENANT_ID,
        warehouseId: metaWarehouseId || null,
        storeBaseUrl: metaStoreUrl || null,
        brandName: metaBrandName || null
      })
      setMetaPreview({
        rowCount: res.rowCount,
        previewRows: res.previewRows
      })
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setMetaExporting(false)
    }
  }

  async function handleDownloadMetaCatalog() {
    setMetaExporting(true)
    setError('')
    try {
      const res = await window.posApi.channels.saveMetaCatalogFile({
        tenantId: TENANT_ID,
        warehouseId: metaWarehouseId || null,
        storeBaseUrl: metaStoreUrl || null,
        brandName: metaBrandName || null
      })
      if (res.ok && !res.canceled) {
        setNotice(`Catálogo de Meta guardado exitosamente en: ${res.path} (${res.rowCount} variantes de calzado)`)
      }
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setMetaExporting(false)
    }
  }

  return (
    <div className="p-6 space-y-5">
      <PageHeader
        title="Centro Omnicanal"
        subtitle="Conecta tu ERP con WooCommerce (WordPress), Mercado Libre, Facebook / Meta Commerce y Shopify para mantener inventarios y ventas sincronizados."
        actions={
          <div className="flex gap-2">
            <Button
              variant={activeTab === 'meta_catalog' ? 'secondary' : 'ghost'}
              icon={<FileSpreadsheet size={16} />}
              onClick={() => setActiveTab('meta_catalog')}
            >
              Catálogo Meta (CSV)
            </Button>
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => startCreate()}>
              Vincular canal
            </Button>
          </div>
        }
      />

      {/* Tabs navigation */}
      <div className="flex border-b border-line-subtle gap-1">
        <button
          type="button"
          onClick={() => setActiveTab('channels')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'channels'
              ? 'border-brand-600 text-brand-600 font-semibold'
              : 'border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          <Store size={16} />
          Canales Conectados ({channels.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('meta_catalog')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'meta_catalog'
              ? 'border-brand-600 text-brand-600 font-semibold'
              : 'border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          <FileSpreadsheet size={16} />
          Meta Commerce / FB Shop (CSV)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('guide')}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
            activeTab === 'guide'
              ? 'border-brand-600 text-brand-600 font-semibold'
              : 'border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          <HelpCircle size={16} />
          Guía de Configuración
        </button>
      </div>

      {error ? <Alert variant="error">{error}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {actionResult ? (
        <Alert variant={actionResult.ok ? 'success' : 'error'}>
          <div className="space-y-1">
            <p className="font-semibold">{actionResult.title}</p>
            <p className="text-sm whitespace-pre-wrap">{actionResult.message}</p>
          </div>
        </Alert>
      ) : null}

      {/* TAB 1: CANALES CONECTADOS */}
      {activeTab === 'channels' && (
        <div className="space-y-4">
          <Card>
            <TableToolbar
              title="Canales de Venta Activos"
              count={channels.length}
              countLabel="canales"
              icon={<Store size={15} />}
              primaryAction={
                <Button size="sm" variant="ghost" loading={loading} onClick={() => void load()}>
                  Actualizar lista
                </Button>
              }
              groupBy={channelGroupBy}
              onGroupByChange={changeChannelGroupBy}
              groupOptions={CHANNEL_GROUP_OPTIONS}
            />
            {loading && channels.length === 0 ? (
              <SkeletonRows rows={4} cols={6} />
            ) : channels.length === 0 ? (
              <EmptyState
                icon={Store}
                title="Sin canales omnicanal vinculados"
                description="Conecta WooCommerce (WordPress), Mercado Libre, Meta Commerce o Shopify para automatizar inventarios."
                action={
                  <div className="flex gap-2 justify-center">
                    <Button variant="primary" size="sm" onClick={() => startCreate('woocommerce')}>
                      Conectar WooCommerce
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => startCreate('mercadolibre')}>
                      Conectar Mercado Libre
                    </Button>
                  </div>
                }
              />
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>Plataforma</TH>
                    <TH className="data-cell-primary">Nombre / URL</TH>
                    <TH>Almacén Origen</TH>
                    <TH>Credenciales</TH>
                    <TH className="data-cell-date">Última Sincronización</TH>
                    <TH>Estado</TH>
                    <TH align="right" className="data-cell-actions">Acciones en Vivo</TH>
                  </TR>
                </THead>
                <TBody>
                  {channelGroupedRows.map((row) => {
                    if (row.kind === 'group') {
                      return (
                        <TableGroupRow
                          key={`group-${row.key}`}
                          group={row}
                          colSpan={7}
                          onToggle={() => toggleChannelGroup(row.key)}
                        />
                      )
                    }
                    const c = row.row
                    return (
                    <TR key={c.id}>
                      <TD>
                        <Badge tone={PLATFORM_TONE[c.platform] || 'neutral'}>{platformLabel(c.platform)}</Badge>
                      </TD>
                      <TD className="data-cell-primary text-ink">
                        <div className="font-medium">{c.name}</div>
                        {c.storeUrl ? (
                          <span className="block text-xs text-ink-muted truncate max-w-[240px]">{c.storeUrl}</span>
                        ) : null}
                      </TD>
                      <TD>
                        {c.warehouseCode ? (
                          <span className="text-xs font-mono bg-surface-sunken px-2 py-0.5 rounded border border-line-subtle">
                            {c.warehouseCode} - {c.warehouseName}
                          </span>
                        ) : (
                          <span className="text-xs text-ink-muted">Todos los almacenes</span>
                        )}
                      </TD>
                      <TD>
                        <div className="flex items-center gap-1.5">
                          <Badge tone={c.hasToken || c.hasSecret ? 'success' : 'neutral'}>
                            {c.hasToken || c.hasSecret ? 'Configuradas' : 'Incompletas'}
                          </Badge>
                        </div>
                      </TD>
                      <TD className="data-cell-date nums text-xs">
                        {c.lastSyncAt ? (
                          <div>
                            <div>{fmtDateTime(c.lastSyncAt)}</div>
                            {c.lastSyncStats?.variantsUpdated !== undefined ? (
                              <span className="text-[11px] text-ink-muted">
                                {c.lastSyncStats.variantsUpdated} existencias actualizadas
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-ink-muted">Sin sincronizar</span>
                        )}
                      </TD>
                      <TD>
                        <Badge tone={c.isActive ? 'success' : 'neutral'}>{c.isActive ? 'Activo' : 'Pausado'}</Badge>
                      </TD>
                      <TD align="right" className="data-cell-actions">
                        <div className="flex justify-end items-center gap-1.5">
                          {c.platform === 'woocommerce' || c.platform === 'mercadolibre' ? (
                            <>
                              <Button
                                size="sm"
                                variant="secondary"
                                loading={testingId === c.id}
                                disabled={!!testingId || !!syncingId}
                                onClick={() => void testConnection(c)}
                                title="Probar conexión con la API en vivo"
                              >
                                Probar
                              </Button>
                              <Button
                                size="sm"
                                variant="primary"
                                loading={syncingId === c.id}
                                disabled={!c.isActive || !!syncingId || !!testingId}
                                onClick={() => void syncChannel(c)}
                                icon={<RefreshCw size={13} className={syncingId === c.id ? 'animate-spin' : ''} />}
                                title="Sincronizar existencias de calzado ahora"
                              >
                                Sincronizar
                              </Button>
                            </>
                          ) : null}

                          <Button size="sm" variant="ghost" onClick={() => startEdit(c)}>
                            Editar
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => void toggle(c)}>
                            {c.isActive ? 'Pausar' : 'Reactivar'}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => void remove(c)}>
                            Eliminar
                          </Button>
                        </div>
                      </TD>
                    </TR>
                    )
                  })}
                </TBody>
              </Table>
            )}
          </Card>
        </div>
      )}


      {/* TAB 2: META COMMERCE CATALOG EXPORT */}
      {activeTab === 'meta_catalog' && (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Exportador Oficial de Catálogo para Facebook & Instagram Shopping"
              description="Genera el archivo CSV con la especificación requerida por Meta Commerce Manager para calzado (tallas agrupadas por item_group_id, colores, precios regulares y precios de remate)."
            />
            <div className="p-4 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Field label="Almacén de Stock para el Catálogo">
                  <Select value={metaWarehouseId} onChange={(e) => setMetaWarehouseId(e.target.value)}>
                    <option value="">Consolidado (Todos los almacenes)</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="URL Base de tu Tienda Online" hint="Se usará para generar el link de compra de cada producto.">
                  <Input
                    value={metaStoreUrl}
                    onChange={(e) => setMetaStoreUrl(e.target.value)}
                    placeholder="https://mitienda.com"
                  />
                </Field>
                <Field label="Nombre de Marca por Defecto" hint="Se incluirá en la columna brand del catálogo.">
                  <Input
                    value={metaBrandName}
                    onChange={(e) => setMetaBrandName(e.target.value)}
                    placeholder="M2S Shoes"
                  />
                </Field>
              </div>

              <div className="flex gap-2 pt-2">
                <Button
                  variant="secondary"
                  loading={metaExporting}
                  onClick={() => void handlePreviewMetaCatalog()}
                  icon={<FileSpreadsheet size={16} />}
                >
                  Previsualizar Catálogo
                </Button>
                <Button
                  variant="primary"
                  loading={metaExporting}
                  onClick={() => void handleDownloadMetaCatalog()}
                  icon={<Download size={16} />}
                >
                  Guardar Archivo CSV para Meta Commerce Manager
                </Button>
              </div>
            </div>
          </Card>

          {/* Previsualización del CSV de Meta */}
          {metaPreview && (
            <Card>
              <TableToolbar
                title={`Previsualización del Catálogo (${metaPreview.rowCount} variantes en total)`}
                count={metaPreview.rowCount}
                countLabel="variantes"
                icon={<FileSpreadsheet size={15} />}
                groupBy={metaGroupBy}
                onGroupByChange={changeMetaGroupBy}
                groupOptions={META_GROUP_OPTIONS}
              />
              <div className="overflow-x-auto">
                <Table>
                  <THead>
                    <TR>
                      <TH className="data-cell-primary">ID / SKU</TH>
                      <TH>Grupo (Item Group ID)</TH>
                      <TH>Título</TH>
                      <TH>Talla</TH>
                      <TH>Color</TH>
                      <TH>Disponibilidad</TH>
                      <TH className="data-cell-num">Precio Regular</TH>
                      <TH className="data-cell-num">Precio Remate</TH>
                      <TH>Material</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {metaGroupedRows.map((row) => {
                      if (row.kind === 'group') {
                        return (
                          <TableGroupRow
                            key={`group-${row.key}`}
                            group={row}
                            colSpan={9}
                            onToggle={() => toggleMetaGroup(row.key)}
                          />
                        )
                      }
                      const r = row.row
                      return (
                      <TR key={`${r.id}-${row.index}`}>
                        <TD className="data-cell-primary font-mono text-xs font-semibold">{r.id}</TD>
                        <TD className="font-mono text-xs text-ink-muted">{r.item_group_id}</TD>
                        <TD className="text-xs max-w-[220px] truncate">{r.title}</TD>
                        <TD className="font-semibold text-xs">{r.size || '-'}</TD>
                        <TD className="text-xs">{r.color || '-'}</TD>
                        <TD>
                          <Badge tone={r.availability === 'in stock' ? 'success' : 'danger'}>
                            {r.availability === 'in stock' ? 'En stock' : 'Agotado'}
                          </Badge>
                        </TD>
                        <TD className="data-cell-num nums text-xs font-medium">{r.price}</TD>
                        <TD className="data-cell-num nums text-xs">
                          {r.sale_price ? (
                            <span className="text-rose-600 font-bold bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200">
                              {r.sale_price}
                            </span>
                          ) : (
                            <span className="text-ink-muted">-</span>
                          )}
                        </TD>
                        <TD className="text-xs text-ink-muted">{r.material || 'Piel / Sintético'}</TD>
                      </TR>
                      )
                    })}
                  </TBody>
                </Table>
              </div>
            </Card>
          )}
        </div>
      )}


      {/* TAB 3: GUÍA DE CONFIGURACIÓN */}
      {activeTab === 'guide' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card>
            <CardHeader
              title="WooCommerce en WordPress"
              description="Cómo conectar tu tienda de calzado en WordPress."
            />
            <div className="p-4 space-y-3 text-sm text-ink-soft">
              <ol className="list-decimal pl-5 space-y-2">
                <li>Entra al panel de administración de tu WordPress (`/wp-admin`).</li>
                <li>Ve a <strong>WooCommerce &gt; Ajustes &gt; Avanzado &gt; API REST</strong>.</li>
                <li>Haz clic en <strong>"Añadir clave"</strong>.</li>
                <li>En descripción coloca <strong>"ERP Omnicanal M2S"</strong> y en Permisos selecciona <strong>"Lectura / Escritura"</strong>.</li>
                <li>Copia la <strong>Clave de cliente (Consumer Key)</strong> que empieza por `ck_...` y el <strong>Secreto de cliente (Consumer Secret)</strong> que empieza por `cs_...`.</li>
                <li>Pégalos en el formulario de vincular canal de este sistema. ¡Y listo! Al hacer clic en <em>"Probar"</em> verificará la conexión al instante.</li>
              </ol>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Mercado Libre México"
              description="Sincronización directa con Mercado Libre Developers API."
            />
            <div className="p-4 space-y-3 text-sm text-ink-soft">
              <ol className="list-decimal pl-5 space-y-2">
                <li>Ingresa a tu cuenta de vendedor en <strong>developers.mercadolibre.com.mx</strong>.</li>
                <li>Crea una aplicación o genera un <strong>Access Token (Bearer token)</strong> para tu cuenta de vendedor.</li>
                <li>Copia tu Token de Acceso que empieza con `APP_USR-...`.</li>
                <li>Pégalo en el canal de Mercado Libre.</li>
                <li>El sistema probará la autenticación directamente contra los servidores de Mercado Libre verificando tu usuario y reputación.</li>
              </ol>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Meta Commerce Manager (Facebook & Instagram Shopping)"
              description="Importación automática de catálogo de calzado con variantes y remates."
            />
            <div className="p-4 space-y-3 text-sm text-ink-soft">
              <ol className="list-decimal pl-5 space-y-2">
                <li>Ingresa a <strong>business.facebook.com/commerce</strong>.</li>
                <li>Selecciona tu catálogo de productos y ve a <strong>Orígenes de datos &gt; Data Feeds</strong>.</li>
                <li>Selecciona <strong>"Subir archivo o lista de productos"</strong>.</li>
                <li>Usa la pestaña <em>"Meta Commerce / FB Shop (CSV)"</em> de este sistema y haz clic en <strong>"Guardar Archivo CSV para Meta Commerce"</strong>.</li>
                <li>Sube el archivo CSV generado. Meta reconocerá de forma inmediata las tallas, colores, precios normales y precios de remate (`sale_price`).</li>
              </ol>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Reglas Especiales de Calzado y Remate"
              description="Cómo maneja el sistema los precios especiales y las tallas."
            />
            <div className="p-4 space-y-2 text-sm text-ink-soft">
              <p>
                <strong>Agrupación por estilo:</strong> En Meta Commerce, cada talla se genera como una fila individual pero con el mismo <code className="font-mono text-xs bg-surface-sunken px-1 rounded">item_group_id</code>. Esto hace que en Facebook e Instagram el cliente vea un solo producto con un menú desplegable de tallas.
              </p>
              <p>
                <strong>Precios de Remate:</strong> Si un producto está marcado como liquidación o remate, el precio castigado se envía automáticamente como <code className="font-mono text-xs bg-surface-sunken px-1 rounded">sale_price</code>, mostrándose como descuento en las tiendas online.
              </p>
            </div>
          </Card>
        </div>
      )}

      {/* MODAL CREAR / EDITAR CANAL */}
      <Modal
        open={editing}
        onClose={() => setEditing(false)}
        title={form.id ? `Editar canal: ${form.name}` : 'Vincular nuevo canal omnicanal'}
        description="Configura los parámetros de acceso API para sincronizar inventarios y productos."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(false)}>
              Cancelar
            </Button>
            <Button variant="primary" loading={saving} disabled={!form.name.trim()} onClick={() => void save()}>
              Guardar Canal
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <Field label="Plataforma de Venta" hint={form.id ? 'La plataforma no se puede cambiar en un canal existente.' : undefined}>
            <Select
              value={form.platform}
              disabled={!!form.id}
              onChange={(e) => {
                const p = e.target.value as PlatformKey
                setForm({
                  ...form,
                  platform: p,
                  name: form.name || (p === 'woocommerce' ? 'Tienda WordPress' : p === 'mercadolibre' ? 'Mercado Libre Oficial' : p === 'facebook' ? 'Meta Commerce FB/IG' : 'Tienda Online')
                })
              }}
            >
              {PLATFORMS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.icon} {p.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Nombre descriptivo del canal" required hint="Ejemplo: Tienda Principal, Outlet Online, etc.">
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Mi Tienda Online"
            />
          </Field>

          {/* Campos específicos para WooCommerce */}
          {form.platform === 'woocommerce' && (
            <>
              <Field label="URL del sitio WordPress" required hint="La URL pública donde está instalado WooCommerce.">
                <Input
                  value={form.storeUrl}
                  onChange={(e) => setForm({ ...form, storeUrl: e.target.value })}
                  placeholder="https://mitienda.com"
                />
              </Field>

              <Field label="Consumer Key (API Key)" required hint="Empieza con ck_...">
                <Input
                  value={form.apiKey}
                  onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                  placeholder="ck_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                />
              </Field>

              <Field
                label="Consumer Secret (API Secret)"
                hint={form.id ? 'Dejar en blanco para conservar el actual.' : 'Empieza con cs_...'}
              >
                <div className="relative">
                  <Input
                    type={showSecret ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={form.apiSecret}
                    onChange={(e) => setForm({ ...form, apiSecret: e.target.value })}
                    className="pr-11"
                    placeholder={form.id ? '••••••••••••••••••••' : 'cs_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'}
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret((v) => !v)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-ink-muted hover:bg-surface-sunken hover:text-ink cursor-pointer"
                  >
                    {showSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </Field>
            </>
          )}

          {/* Campos específicos para Mercado Libre */}
          {form.platform === 'mercadolibre' && (
            <>
              <Field
                label="Access Token (Bearer token de ML)"
                hint={form.id ? 'Dejar en blanco para conservar el actual.' : 'Generado en developers.mercadolibre.com.mx'}
              >
                <div className="relative">
                  <Input
                    type={showToken ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={form.accessToken}
                    onChange={(e) => setForm({ ...form, accessToken: e.target.value })}
                    className="pr-11"
                    placeholder={form.id ? '••••••••••••••••••••' : 'APP_USR-xxxxxx-xxxxxx...'}
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((v) => !v)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-ink-muted hover:bg-surface-sunken hover:text-ink cursor-pointer"
                  >
                    {showToken ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </Field>

              <Field label="Seller ID / ID de Usuario (Opcional)" hint="El identificador numérico de tu cuenta en Mercado Libre.">
                <Input
                  value={form.sellerId}
                  onChange={(e) => setForm({ ...form, sellerId: e.target.value })}
                  placeholder="123456789"
                />
              </Field>
            </>
          )}

          {/* Campos específicos para Shopify */}
          {form.platform === 'shopify' && (
            <>
              <Field label="URL de la tienda Shopify" required>
                <Input
                  value={form.storeUrl}
                  onChange={(e) => setForm({ ...form, storeUrl: e.target.value })}
                  placeholder="https://mitienda.myshopify.com"
                />
              </Field>
              <Field
                label="Admin Access Token"
                hint={form.id ? 'Dejar en blanco para conservar el actual.' : 'shpat_...'}
              >
                <div className="relative">
                  <Input
                    type={showToken ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={form.accessToken}
                    onChange={(e) => setForm({ ...form, accessToken: e.target.value })}
                    className="pr-11"
                    placeholder={form.id ? '••••••••' : 'shpat_…'}
                  />
                  <button
                    type="button"
                    onClick={() => setShowToken((v) => !v)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-ink-muted hover:bg-surface-sunken hover:text-ink cursor-pointer"
                  >
                    {showToken ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </Field>
            </>
          )}

          {/* Campos específicos para Facebook / Meta */}
          {form.platform === 'facebook' && (
            <Field label="URL Base de la Tienda Online" hint="URL donde el comprador verá el calzado.">
              <Input
                value={form.storeUrl}
                onChange={(e) => setForm({ ...form, storeUrl: e.target.value })}
                placeholder="https://mitienda.com"
              />
            </Field>
          )}

          <Field label="Almacén de inventario asignado" hint="Almacén físico que descuenta stock para este canal.">
            <Select value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}>
              <option value="">Consolidado (Todos los almacenes)</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} — {w.name}
                </option>
              ))}
            </Select>
          </Field>

          <label className="flex items-center gap-2 self-end pb-3 text-sm text-ink-soft cursor-pointer">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="h-4 w-4 rounded border-line-strong accent-brand-600"
            />
            Canal activo para sincronización
          </label>
        </div>
      </Modal>
    </div>
  )
}
