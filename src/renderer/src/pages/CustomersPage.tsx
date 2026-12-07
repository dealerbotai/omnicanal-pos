import { useEffect, useMemo, useState } from 'react'
import {
  Banknote,
  CalendarClock,
  Percent,
  Plus,
  Settings2,
  Trash2,
  UserCheck,
  Users as UsersIcon
} from 'lucide-react'
import { TENANT_ID, errMessage, fmtDate, money } from '../lib/helpers'
import { useAuth } from '../app/AuthProvider'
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
  StatusBadge,
  Table,
  TBody,
  TD,
  TDMoney,
  TableGroupRow,
  TableToolbar,
  Textarea,
  TH,
  THead,
  TR,
  useTableGrouping,
  type TableGroupOption
} from '../components/ui'

type Customer = {
  id: string
  code: string | null
  name: string
  type: 'individual' | 'business'
  customerTier: 'general' | 'wholesale'
  discountPercent: number
  taxId: string | null
  email: string | null
  phone: string | null
  address: string | null
  city: string | null
  creditLimit: number
  creditDays: number
  creditBalance: number
  availableCredit: number
  openCreditSales: number
  notes: string | null
  isActive: number
}

type FormState = {
  id?: string
  code: string
  name: string
  type: 'individual' | 'business'
  customerTier: 'general' | 'wholesale'
  discountPercent: string
  taxId: string
  email: string
  phone: string
  address: string
  city: string
  creditLimit: string
  creditDays: string
  notes: string
  isActive: boolean
}

const emptyForm: FormState = {
  code: '',
  name: '',
  type: 'individual',
  customerTier: 'wholesale',
  discountPercent: '10',
  taxId: '',
  email: '',
  phone: '',
  address: '',
  city: '',
  creditLimit: '30000',
  creditDays: '30',
  notes: '',
  isActive: true
}

export function CustomersPage() {
  const { can } = useAuth()
  const canManage = can('customers.manage')
  const [rows, setRows] = useState<Customer[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [q, setQ] = useState('')
  const [tierFilter, setTierFilter] = useState<'all' | 'wholesale' | 'general' | 'with_balance'>('all')
  const [includeInactive, setIncludeInactive] = useState(false)

  const [form, setForm] = useState<FormState>(emptyForm)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorForm, setErrorForm] = useState('')

  // Configuración global de plazos de crédito y descuentos por nivel
  const [creditConfig, setCreditConfig] = useState<{
    creditTerms: number[]
    defaultCreditDays: number
    generalDiscountPercent: number
    wholesaleDiscountPercent: number
  }>({
    creditTerms: [7, 15, 30, 45, 60, 90],
    defaultCreditDays: 30,
    generalDiscountPercent: 0,
    wholesaleDiscountPercent: 10
  })
  const [configOpen, setConfigOpen] = useState(false)
  const [newTermInput, setNewTermInput] = useState('')
  const [savingConfig, setSavingConfig] = useState(false)

  // Detalle de Estado de Cuenta y Abonos a Crédito
  const [selectedCustomer, setSelectedCustomer] = useState<any | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [payModalSale, setPayModalSale] = useState<any | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payMethod, setPayMethod] = useState('cash')
  const [payRef, setPayRef] = useState('')
  const [payingSaving, setPayingSaving] = useState(false)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [list, cfg] = await Promise.all([
        window.posApi.customers.list({
          tenantId: TENANT_ID,
          q: q || undefined,
          includeInactive,
          limit: 200
        }),
        window.posApi.customers.getCreditConfig({ tenantId: TENANT_ID })
      ])
      setRows((list || []) as Customer[])
      if (cfg) setCreditConfig(cfg)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [includeInactive])

  const filteredRows = useMemo(() => {
    return rows.filter((c) => {
      if (tierFilter === 'wholesale') return c.customerTier === 'wholesale'
      if (tierFilter === 'general') return c.customerTier !== 'wholesale'
      if (tierFilter === 'with_balance') return (c.creditBalance || 0) > 0.009
      return true
    })
  }, [rows, tierFilter])

  const CUSTOMER_GROUP_OPTIONS: TableGroupOption<Customer>[] = [
    {
      value: 'tier',
      label: 'Categoría',
      key: (c) => (c.customerTier === 'wholesale' ? 'Mayorista' : 'Público General')
    },
    { value: 'city', label: 'Ciudad', key: (c) => c.city || 'Sin ciudad' },
    { value: 'active', label: 'Estatus', key: (c) => (c.isActive ? 'Activo' : 'Inactivo') }
  ]

  const {
    groupBy: customerGroupBy,
    changeGroupBy: changeCustomerGroupBy,
    groupedRows: customerGroupedRows,
    toggleGroup: toggleCustomerGroup
  } = useTableGrouping(filteredRows, CUSTOMER_GROUP_OPTIONS)

  const kpis = useMemo(() => {
    const wholesaleCount = rows.filter((c) => c.customerTier === 'wholesale').length
    const totalReceivable = rows.reduce((s, c) => s + (Number(c.creditBalance) || 0), 0)
    const totalCreditLimit = rows.reduce((s, c) => s + (Number(c.creditLimit) || 0), 0)
    return {
      total: rows.length,
      wholesaleCount,
      totalReceivable,
      totalCreditLimit
    }
  }, [rows])

  async function openCustomerDetail(id: string) {
    setDetailLoading(true)
    try {
      const detail = await window.posApi.customers.getById({ tenantId: TENANT_ID, id })
      setSelectedCustomer(detail)
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setDetailLoading(false)
    }
  }

  function startCreate() {
    setForm({
      ...emptyForm,
      discountPercent: String(creditConfig.wholesaleDiscountPercent ?? 10),
      creditDays: String(creditConfig.defaultCreditDays ?? 30)
    })
    setEditing(true)
    setErrorForm('')
    setNotice('')
  }

  function startEdit(c: Customer) {
    setForm({
      id: c.id,
      code: c.code || '',
      name: c.name,
      type: c.type,
      customerTier: c.customerTier || 'general',
      discountPercent: String(c.discountPercent ?? 0),
      taxId: c.taxId || '',
      email: c.email || '',
      phone: c.phone || '',
      address: c.address || '',
      city: c.city || '',
      creditLimit: String(c.creditLimit ?? 0),
      creditDays: String(c.creditDays ?? creditConfig.defaultCreditDays ?? 30),
      notes: c.notes || '',
      isActive: !!c.isActive
    })
    setEditing(true)
    setErrorForm('')
    setNotice('')
  }

  async function save() {
    setSaving(true)
    setErrorForm('')
    setNotice('')
    try {
      const saved = await window.posApi.customers.save({
        tenantId: TENANT_ID,
        id: form.id,
        code: form.code.trim() || null,
        name: form.name,
        type: form.type,
        customerTier: form.customerTier,
        discountPercent: Number(form.discountPercent) || 0,
        taxId: form.taxId || null,
        email: form.email || null,
        phone: form.phone || null,
        address: form.address || null,
        city: form.city || null,
        creditLimit: Number(form.creditLimit) || 0,
        creditDays: Number(form.creditDays) || 0,
        notes: form.notes || null,
        isActive: form.isActive
      })
      setNotice(form.id ? 'Cliente actualizado correctamente' : 'Cliente registrado correctamente')
      setEditing(false)
      setForm(emptyForm)
      await load()
      if (selectedCustomer?.id === saved?.id) {
        await openCustomerDetail(saved.id)
      }
    } catch (e) {
      setErrorForm(errMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function deactivate(c: Customer) {
    if (!window.confirm(`¿Desactivar al cliente "${c.name}"?`)) return
    setError('')
    setNotice('')
    try {
      await window.posApi.customers.remove({ tenantId: TENANT_ID, id: c.id })
      setNotice(`Cliente "${c.name}" desactivado`)
      await load()
    } catch (e) {
      setError(errMessage(e))
    }
  }

  function addTermDay() {
    const d = Math.trunc(Number(newTermInput))
    if (!Number.isFinite(d) || d <= 0 || d > 365) return
    if (!creditConfig.creditTerms.includes(d)) {
      const next = [...creditConfig.creditTerms, d].sort((a, b) => a - b)
      setCreditConfig({ ...creditConfig, creditTerms: next })
    }
    setNewTermInput('')
  }

  function removeTermDay(day: number) {
    if (creditConfig.creditTerms.length <= 1) return
    const next = creditConfig.creditTerms.filter((d) => d !== day)
    setCreditConfig({
      ...creditConfig,
      creditTerms: next,
      defaultCreditDays: next.includes(creditConfig.defaultCreditDays) ? creditConfig.defaultCreditDays : next[0]
    })
  }

  async function handleSaveCreditConfig() {
    setSavingConfig(true)
    setError('')
    try {
      const updated = await window.posApi.customers.saveCreditConfig({
        tenantId: TENANT_ID,
        creditTerms: creditConfig.creditTerms,
        defaultCreditDays: creditConfig.defaultCreditDays,
        generalDiscountPercent: creditConfig.generalDiscountPercent,
        wholesaleDiscountPercent: creditConfig.wholesaleDiscountPercent
      })
      setCreditConfig(updated)
      setConfigOpen(false)
      setNotice('Plazos de crédito y descuentos predeterminados guardados.')
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setSavingConfig(false)
    }
  }

  async function submitCreditPayment() {
    if (!payModalSale) return
    setPayingSaving(true)
    setError('')
    try {
      await window.posApi.sales.payCredit({
        tenantId: TENANT_ID,
        saleId: payModalSale.id,
        method: payMethod,
        amount: Number(payAmount) || 0,
        reference: payRef.trim() || 'Abono en módulo Clientes'
      })
      setNotice(`Abono registrado para el folio ${payModalSale.saleNumber}`)
      setPayModalSale(null)
      await load()
      if (selectedCustomer?.id) {
        await openCustomerDetail(selectedCustomer.id)
      }
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setPayingSaving(false)
    }
  }

  const formValid = form.name.trim().length > 0

  return (
    <div className="p-6 space-y-4">
      <PageHeader
        title="Catálogo de Clientes, Mayoristas y Líneas de Crédito"
        subtitle="Configura descuentos por tipo de cliente (Público General o Mayorista), límites de crédito, plazos en días y cuentas por cobrar."
        actions={
          <div className="flex items-center gap-2">
            {canManage ? (
              <>
                <Button
                  variant="secondary"
                  icon={<Settings2 size={15} />}
                  onClick={() => setConfigOpen(true)}
                >
                  Configurar Plazos de Crédito
                </Button>
                <Button variant="primary" icon={<Plus size={16} />} onClick={startCreate}>
                  Nuevo cliente
                </Button>
              </>
            ) : null}
          </div>
        }
      />

      {error || errorForm ? <Alert variant="error">{error || errorForm}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      {/* KPIs de Clientes y Cartera de Crédito */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-3.5">
          <p className="text-[11px] uppercase tracking-wider text-ink-muted">Clientes Activos</p>
          <p className="text-xl font-bold font-mono nums text-ink mt-1">{kpis.total}</p>
          <p className="text-xs text-ink-muted mt-0.5">{kpis.wholesaleCount} mayoristas registrados</p>
        </Card>
        <Card className="p-3.5">
          <p className="text-[11px] uppercase tracking-wider text-ink-muted">Descuentos Configurados</p>
          <p className="text-xl font-bold font-mono nums text-brand-700 mt-1">
            Mayoreo {creditConfig.wholesaleDiscountPercent}%
          </p>
          <p className="text-xs text-ink-muted mt-0.5">
            Público General: {creditConfig.generalDiscountPercent}%
          </p>
        </Card>
        <Card className="p-3.5">
          <p className="text-[11px] uppercase tracking-wider text-ink-muted">Plazos de Crédito</p>
          <p className="text-base font-bold font-mono nums text-ink mt-1">
            {creditConfig.creditTerms.map((d) => `${d}d`).join(' · ')}
          </p>
          <p className="text-xs text-ink-muted mt-0.5">
            Predeterminado: {creditConfig.defaultCreditDays} días
          </p>
        </Card>
        <Card className="p-3.5 border-amber-200 bg-amber-50/40">
          <p className="text-[11px] uppercase tracking-wider text-amber-800">Cuentas por Cobrar</p>
          <p className="text-xl font-bold font-mono nums text-amber-700 mt-1">
            {money(kpis.totalReceivable)}
          </p>
          <p className="text-xs text-ink-muted mt-0.5">
            Línea total autorizada: {money(kpis.totalCreditLimit)}
          </p>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <Card className={selectedCustomer ? 'lg:col-span-8' : 'lg:col-span-12'}>
          <TableToolbar
            title="Directorio de Clientes y Condiciones Comerciales"
            count={filteredRows.length}
            countLabel="cliente(s)"
            icon={<UsersIcon size={15} />}
            search={{
              value: q,
              onChange: (value) => setQ(value),
              placeholder: 'Código, nombre, ciudad...',
              width: 'w-48'
            }}
            filters={
              <>
                <div className="inline-flex rounded-md border border-line bg-surface-muted p-0.5 text-xs">
                  {(
                    [
                      ['all', 'Todos'],
                      ['wholesale', 'Mayoristas'],
                      ['general', 'Público Gral.'],
                      ['with_balance', 'Con Saldo']
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTierFilter(id)}
                      className={`px-2.5 py-1 rounded font-medium cursor-pointer transition-colors ${
                        tierFilter === id ? 'bg-brand-600 text-white' : 'text-ink-soft hover:text-ink'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-1.5 text-xs text-ink-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeInactive}
                    onChange={(e) => setIncludeInactive(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-line-strong accent-brand-600"
                  />
                  Inactivos
                </label>
                <Button size="sm" variant="ghost" onClick={() => void load()} loading={loading}>
                  Buscar
                </Button>
              </>
            }
            groupBy={customerGroupBy}
            onGroupByChange={changeCustomerGroupBy}
            groupOptions={CUSTOMER_GROUP_OPTIONS}
          />
          {loading && rows.length === 0 ? (
            <SkeletonRows rows={5} cols={6} />
          ) : filteredRows.length === 0 ? (
            <EmptyState
              icon={UsersIcon}
              title="Sin clientes para este filtro"
              description="Registra clientes mayoristas o ajusta el filtro de búsqueda."
              action={
                canManage ? (
                  <Button variant="primary" size="sm" onClick={startCreate}>
                    Nuevo cliente
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="max-h-[560px] overflow-y-auto">
              <Table>
                <THead>
                  <TR>
                    <TH className="data-cell-primary">Código</TH>
                    <TH>Cliente / Ciudad</TH>
                    <TH>Categoría</TH>
                    <TH align="right" className="data-cell-num">Descuento</TH>
                    <TH align="right" className="data-cell-num">Plazo</TH>
                    <TH align="right" className="data-cell-num">Límite Crédito</TH>
                    <TH align="right" className="data-cell-num">Saldo Pendiente</TH>
                    <TH align="right" className="data-cell-num">Disponible</TH>
                    {canManage ? <TH align="right" className="data-cell-actions">Acciones</TH> : null}
                  </TR>
                </THead>
                <TBody>
                  {customerGroupedRows.map((row) => {
                    if (row.kind === 'group') {
                      return (
                        <TableGroupRow
                          key={`group-${row.key}`}
                          group={row}
                          colSpan={canManage ? 9 : 8}
                          onToggle={() => toggleCustomerGroup(row.key)}
                        />
                      )
                    }
                    const c = row.row
                    return (
                    <TR
                      key={c.id}
                      onClick={() => void openCustomerDetail(c.id)}
                      className={selectedCustomer?.id === c.id ? 'bg-brand-soft/60 cursor-pointer' : 'cursor-pointer'}
                    >
                      <TD className="data-cell-primary font-mono text-xs font-bold text-ink">{c.code || '-'}</TD>
                      <TD>
                        <span className="font-semibold text-xs text-ink block">{c.name}</span>
                        <span className="text-[11px] text-ink-muted">
                          {[c.city, c.phone].filter(Boolean).join(' · ') || 'Sin datos de contacto'}
                        </span>
                      </TD>
                      <TD>
                        {c.customerTier === 'wholesale' ? (
                          <Badge tone="brand">
                            <UserCheck size={11} /> Mayorista
                          </Badge>
                        ) : (
                          <Badge tone="neutral">Público General</Badge>
                        )}
                      </TD>
                      <TD align="right" className="data-cell-num font-mono text-xs nums">
                        {c.discountPercent > 0 ? (
                          <span className="font-bold text-emerald-700">{c.discountPercent}%</span>
                        ) : (
                          <span className="text-ink-muted">0%</span>
                        )}
                      </TD>
                      <TD align="right" className="data-cell-num font-mono text-xs nums">
                        {c.creditDays > 0 ? `${c.creditDays} días` : 'Contado'}
                      </TD>
                      <TDMoney>{c.creditLimit > 0 ? money(c.creditLimit) : '-'}</TDMoney>
                      <TD align="right" className="data-cell-num font-mono text-xs nums">
                        {c.creditBalance > 0.009 ? (
                          <span className="font-bold text-amber-700">{money(c.creditBalance)}</span>
                        ) : (
                          <span className="text-ink-muted">$0.00</span>
                        )}
                      </TD>
                      <TD align="right" className="data-cell-num font-mono text-xs nums">
                        {c.creditLimit > 0 ? (
                          <span className="font-semibold text-emerald-700">{money(c.availableCredit)}</span>
                        ) : (
                          <span className="text-ink-muted">-</span>
                        )}
                      </TD>
                      {canManage ? (
                        <TD align="right" className="data-cell-actions" onClick={(e) => e.stopPropagation()}>
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="secondary" onClick={() => startEdit(c)}>
                              Editar
                            </Button>
                            {c.isActive && c.code !== '0001' ? (
                              <Button size="sm" variant="ghost" onClick={() => void deactivate(c)}>
                                Baja
                              </Button>
                            ) : null}
                          </div>
                        </TD>
                      ) : null}
                    </TR>
                    )
                  })}
                </TBody>
              </Table>
            </div>
          )}
        </Card>

        {/* Panel Derecho: Estado de Cuenta del Cliente y Cobranza de Crédito */}
        {selectedCustomer || detailLoading ? (
          <Card className="lg:col-span-4 border-slate-300 shadow-raised">
            <CardHeader
              title={
                selectedCustomer
                  ? `[${selectedCustomer.code || 'S/C'}] ${selectedCustomer.name}`
                  : 'Cargando cliente…'
              }
              description="Estado de cuenta, línea de crédito y abonos"
              actions={
                <Button size="sm" variant="ghost" onClick={() => setSelectedCustomer(null)}>
                  Cerrar
                </Button>
              }
            />
            {detailLoading || !selectedCustomer ? (
              <SkeletonRows rows={4} cols={2} />
            ) : (
              <div className="p-4 space-y-4 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={selectedCustomer.customerTier === 'wholesale' ? 'brand' : 'neutral'}>
                    {selectedCustomer.customerTier === 'wholesale' ? 'Cliente Mayorista' : 'Público General'}
                  </Badge>
                  <Badge tone="success">
                    <Percent size={11} /> Descuento: {selectedCustomer.discountPercent || 0}%
                  </Badge>
                  <Badge tone="info">
                    <CalendarClock size={11} /> Plazo: {selectedCustomer.creditDays || 0} días
                  </Badge>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-lg border border-line bg-surface-muted p-3">
                  <div>
                    <span className="text-[10px] uppercase text-ink-muted block">Límite</span>
                    <span className="font-mono font-bold text-ink text-xs">
                      {money(selectedCustomer.creditLimit || 0)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-amber-800 block">Saldo Deudor</span>
                    <span className="font-mono font-bold text-amber-700 text-xs">
                      {money(selectedCustomer.creditBalance || 0)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-emerald-800 block">Disponible</span>
                    <span className="font-mono font-bold text-emerald-700 text-xs">
                      {money(selectedCustomer.availableCredit || 0)}
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="font-semibold text-ink uppercase tracking-wider text-[11px]">
                    Historial de Ventas y Créditos ({selectedCustomer.recentSales?.length || 0})
                  </p>
                  {!selectedCustomer.recentSales || selectedCustomer.recentSales.length === 0 ? (
                    <p className="text-ink-muted py-4 text-center border border-dashed border-line rounded">
                      Este cliente aún no registra compras.
                    </p>
                  ) : (
                    <div className="max-h-[340px] overflow-y-auto divide-y divide-line border border-line rounded-lg">
                      {selectedCustomer.recentSales.map((s: any) => (
                        <div key={s.id} className="p-2.5 space-y-1.5 bg-surface">
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-bold text-ink">{s.saleNumber}</span>
                            <StatusBadge status={s.status} />
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-ink-muted">
                            <span>Fecha: {fmtDate(s.soldAt)}</span>
                            {s.isCredit ? (
                              <span className="text-amber-700 font-medium">
                                Crédito {s.creditDays}d · Vence: {s.dueAt ? String(s.dueAt).slice(0, 10) : '—'}
                              </span>
                            ) : (
                              <span>Contado</span>
                            )}
                          </div>
                          <div className="flex items-center justify-between font-mono text-xs pt-1 border-t border-line/60">
                            <span>Total: {money(s.totalAmount)}</span>
                            {Number(s.balanceDue) > 0.009 ? (
                              <span className="font-bold text-amber-700">
                                Saldo: {money(s.balanceDue)}
                              </span>
                            ) : (
                              <span className="text-emerald-700">Liquidado</span>
                            )}
                          </div>
                          {Number(s.balanceDue) > 0.009 && s.status !== 'void' ? (
                            <div className="pt-1 flex justify-end">
                              <Button
                                size="sm"
                                variant="primary"
                                icon={<Banknote size={12} />}
                                onClick={() => {
                                  setPayModalSale(s)
                                  setPayAmount(String(s.balanceDue))
                                  setPayMethod('cash')
                                  setPayRef('')
                                }}
                              >
                                Registrar Abono / Liquidar
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </Card>
        ) : null}
      </div>

      {/* Modal de Alta / Edición de Cliente */}
      <Modal
        open={editing}
        onClose={() => setEditing(false)}
        title={form.id ? 'Editar Cliente y Condiciones de Venta' : 'Nuevo Cliente'}
        description="Define si es Público en General o Cliente Mayorista, su porcentaje de descuento, límite de crédito y plazo en días."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(false)}>
              Cancelar
            </Button>
            <Button variant="primary" loading={saving} disabled={!formValid} onClick={() => void save()}>
              Guardar Cliente
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <Field label="Código de Cliente" hint="Ej. 2272 (opcional)">
            <Input
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              placeholder="Automático"
              className="font-mono"
            />
          </Field>
          <Field label="Nombre o Razón Social" required className="md:col-span-2">
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Ej. Calzado del Centro / Nombre del Cliente"
            />
          </Field>

          <Field label="Categoría de Venta (Mostrador)">
            <Select
              value={form.customerTier}
              onChange={(e) => {
                const nextTier = e.target.value as 'general' | 'wholesale'
                setForm({
                  ...form,
                  customerTier: nextTier,
                  discountPercent:
                    nextTier === 'wholesale'
                      ? String(creditConfig.wholesaleDiscountPercent ?? 10)
                      : String(creditConfig.generalDiscountPercent ?? 0)
                })
              }}
            >
              <option value="wholesale">Cliente Mayorista</option>
              <option value="general">Público en General</option>
            </Select>
          </Field>

          <Field label="Descuento asignado (%)">
            <Input
              type="number"
              min="0"
              max="100"
              step="0.5"
              value={form.discountPercent}
              onChange={(e) => setForm({ ...form, discountPercent: e.target.value })}
              className="font-mono nums"
            />
          </Field>

          <Field label="Tipo Fiscal">
            <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as FormState['type'] })}>
              <option value="individual">Persona Física</option>
              <option value="business">Empresa / Persona Moral</option>
            </Select>
          </Field>

          <Field label="Límite de Crédito ($ MXN)" hint="$0.00 = Solo ventas de contado">
            <Input
              type="number"
              min="0"
              step="100"
              value={form.creditLimit}
              onChange={(e) => setForm({ ...form, creditLimit: e.target.value })}
              className="font-mono nums"
            />
          </Field>

          <Field label="Plazo de Crédito (Días)">
            <Select
              value={form.creditDays}
              onChange={(e) => setForm({ ...form, creditDays: e.target.value })}
            >
              <option value="0">0 días (Solo Contado)</option>
              {creditConfig.creditTerms.map((days) => (
                <option key={days} value={String(days)}>
                  {days} días
                </option>
              ))}
            </Select>
          </Field>

          <Field label="RFC / Tax ID">
            <Input value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value })} />
          </Field>

          <Field label="Teléfono">
            <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <Field label="Correo electrónico">
            <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Ciudad / Plaza">
            <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          </Field>
          <Field label="Dirección" className="md:col-span-3">
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </Field>
          <Field label="Notas comerciales / Días de entrega o cobro" className="md:col-span-3">
            <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
          <label className="flex items-center gap-2 text-sm text-ink-soft cursor-pointer">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="h-4 w-4 rounded border-line-strong accent-brand-600"
            />
            Cliente activo
          </label>
        </div>
      </Modal>

      {/* Modal de Configuración de Plazos de Crédito y Descuentos Base */}
      <Modal
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        title="Configurar Plazos de Crédito y Descuentos por Tipo de Cliente"
        description="Personaliza los plazos en días disponibles al otorgar crédito en mostrador y los descuentos base sugeridos."
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfigOpen(false)}>
              Cancelar
            </Button>
            <Button variant="primary" loading={savingConfig} onClick={() => void handleSaveCreditConfig()}>
              Guardar Configuración
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-ink">
              Plazos de crédito habilitados en Punto de Venta (días)
            </label>
            <div className="flex flex-wrap gap-2 p-3 rounded-lg border border-line bg-surface-muted">
              {creditConfig.creditTerms.map((day) => (
                <span
                  key={day}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface border border-line text-xs font-mono font-semibold text-ink"
                >
                  {day} días
                  {creditConfig.creditTerms.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => removeTermDay(day)}
                      className="text-ink-muted hover:text-danger cursor-pointer"
                      aria-label={`Quitar plazo de ${day} días`}
                    >
                      <Trash2 size={12} />
                    </button>
                  ) : null}
                </span>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min={1}
                max={365}
                value={newTermInput}
                onChange={(e) => setNewTermInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addTermDay()
                  }
                }}
                placeholder="Agregar plazo en días (ej. 21, 120)…"
                className="h-9 font-mono text-xs"
              />
              <Button variant="secondary" size="sm" onClick={addTermDay}>
                + Agregar Plazo
              </Button>
            </div>
          </div>

          <Field label="Plazo de crédito predeterminado">
            <Select
              value={String(creditConfig.defaultCreditDays)}
              onChange={(e) =>
                setCreditConfig({ ...creditConfig, defaultCreditDays: Number(e.target.value) || 30 })
              }
            >
              {creditConfig.creditTerms.map((d) => (
                <option key={d} value={String(d)}>
                  {d} días
                </option>
              ))}
            </Select>
          </Field>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-line">
            <Field label="Descuento base Público en General (%)">
              <Input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={String(creditConfig.generalDiscountPercent)}
                onChange={(e) =>
                  setCreditConfig({
                    ...creditConfig,
                    generalDiscountPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0))
                  })
                }
                className="font-mono nums"
              />
            </Field>
            <Field label="Descuento base Cliente Mayorista (%)">
              <Input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={String(creditConfig.wholesaleDiscountPercent)}
                onChange={(e) =>
                  setCreditConfig({
                    ...creditConfig,
                    wholesaleDiscountPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0))
                  })
                }
                className="font-mono nums"
              />
            </Field>
          </div>
        </div>
      </Modal>

      {/* Modal para Registrar Abono a Venta a Crédito */}
      <Modal
        open={Boolean(payModalSale)}
        onClose={() => setPayModalSale(null)}
        title={`Registrar Abono · Folio ${payModalSale?.saleNumber ?? ''}`}
        description={`Saldo pendiente actual: ${money(payModalSale?.balanceDue || 0)}`}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPayModalSale(null)}>
              Cancelar
            </Button>
            <Button
              variant="success"
              loading={payingSaving}
              disabled={(Number(payAmount) || 0) <= 0}
              onClick={() => void submitCreditPayment()}
            >
              Aplicar Abono
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Importe a abonar ($ MXN)">
            <Input
              type="number"
              min="0.01"
              max={payModalSale?.balanceDue || undefined}
              step="0.01"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="font-mono text-right nums"
            />
          </Field>
          <Field label="Forma de pago">
            <Select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
              <option value="cash">Efectivo</option>
              <option value="transfer">Transferencia</option>
              <option value="deposit">Depósito</option>
              <option value="card">Tarjeta</option>
            </Select>
          </Field>
          <Field label="Referencia / Comprobante">
            <Input
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              placeholder="Ej. Folio SPEI, ficha de depósito o recibo de cobro"
            />
          </Field>
        </div>
      </Modal>
    </div>
  )
}
