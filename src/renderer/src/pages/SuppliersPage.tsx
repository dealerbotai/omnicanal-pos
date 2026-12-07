import { useEffect, useState } from 'react'
import { Plus, Truck } from 'lucide-react'
import { TENANT_ID, errMessage } from '../lib/helpers'
import { useAuth } from '../app/AuthProvider'
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  SkeletonRows,
  Table,
  TableGroupRow,
  TableToolbar,
  TBody,
  TD,
  Textarea,
  TH,
  THead,
  TR,
  useTableGrouping,
  type TableGroupOption
} from '../components/ui'

type Supplier = {
  id: string
  code: string | null
  name: string
  contactName: string | null
  taxId: string | null
  email: string | null
  phone: string | null
  address: string | null
  city: string | null
  website: string | null
  notes: string | null
  isActive: number
}

const SUPPLIER_GROUP_OPTIONS: TableGroupOption<Supplier>[] = [
  {
    value: 'active',
    label: 'Estado',
    key: (s) => (s.isActive ? 'Activo' : 'Inactivo')
  },
  {
    value: 'city',
    label: 'Ciudad',
    key: (s) => s.city || 'Sin ciudad'
  }
]

type FormState = {
  id?: string
  name: string
  contactName: string
  taxId: string
  email: string
  phone: string
  address: string
  city: string
  website: string
  notes: string
  isActive: boolean
}

const emptyForm: FormState = {
  name: '',
  contactName: '',
  taxId: '',
  email: '',
  phone: '',
  address: '',
  city: '',
  website: '',
  notes: '',
  isActive: true
}

export function SuppliersPage() {
  const { can, session } = useAuth()
  const canManage = can('suppliers.manage')
  const tenantId = session?.tenantId || TENANT_ID
  const [rows, setRows] = useState<Supplier[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [q, setQ] = useState('')
  const [includeInactive, setIncludeInactive] = useState(false)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorForm, setErrorForm] = useState('')

  async function load() {
    setLoading(true)
    setError('')
    try {
      const list = await window.posApi.suppliers.list({
        tenantId,
        q: q || undefined,
        includeInactive
      })
      setRows((list || []) as Supplier[])
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [includeInactive, tenantId])

  function startCreate() {
    setForm(emptyForm)
    setEditing(true)
    setErrorForm('')
    setNotice('')
  }

  function startEdit(s: Supplier) {
    setForm({
      id: s.id,
      name: s.name,
      contactName: s.contactName || '',
      taxId: s.taxId || '',
      email: s.email || '',
      phone: s.phone || '',
      address: s.address || '',
      city: s.city || '',
      website: s.website || '',
      notes: s.notes || '',
      isActive: !!s.isActive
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
      await window.posApi.suppliers.save({
        tenantId,
        id: form.id,
        name: form.name,
        contactName: form.contactName || null,
        taxId: form.taxId || null,
        email: form.email || null,
        phone: form.phone || null,
        address: form.address || null,
        city: form.city || null,
        website: form.website || null,
        notes: form.notes || null,
        isActive: form.isActive
      })
      setNotice(form.id ? 'Proveedor actualizado' : 'Proveedor creado')
      setEditing(false)
      setForm(emptyForm)
      await load()
    } catch (e) {
      setErrorForm(errMessage(e))
    } finally {
      setSaving(false)
    }
  }

  async function deactivate(s: Supplier) {
    if (!window.confirm(`¿Desactivar al proveedor "${s.name}"?`)) return
    setError('')
    setNotice('')
    try {
      await window.posApi.suppliers.remove({ tenantId, id: s.id })
      setNotice(`Proveedor "${s.name}" desactivado`)
      await load()
    } catch (e) {
      setError(errMessage(e))
    }
  }

  const formValid = form.name.trim().length > 0

  const {
    groupBy,
    changeGroupBy,
    groupedRows,
    toggleGroup
  } = useTableGrouping(rows, SUPPLIER_GROUP_OPTIONS)

  return (
    <div className="p-6 space-y-4">
      <PageHeader
        title="Proveedores"
        subtitle="Origen de las compras (pedidos) que ingresan mercancía al inventario."
        actions={
          canManage ? (
            <Button variant="primary" icon={<Plus size={16} />} onClick={startCreate}>
              Nuevo proveedor
            </Button>
          ) : null
        }
      />

      {error || errorForm ? <Alert variant="error">{error || errorForm}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <Card>
        <div
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') void load()
          }}
        >
          <TableToolbar
            title="Proveedores registrados"
            count={rows.length}
            countLabel="resultado(s)"
            icon={<Truck size={15} />}
            search={{
              value: q,
              onChange: setQ,
              placeholder: 'Buscar nombre, contacto, RFC…',
              width: 'w-56'
            }}
            filters={
              <label className="flex items-center gap-1.5 text-xs text-ink-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeInactive}
                  onChange={(e) => setIncludeInactive(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-line-strong accent-brand-600"
                />
                Inactivos
              </label>
            }
            primaryAction={
              <Button size="sm" variant="ghost" onClick={() => void load()} loading={loading}>
                Buscar
              </Button>
            }
            groupBy={groupBy}
            onGroupByChange={changeGroupBy}
            groupOptions={SUPPLIER_GROUP_OPTIONS}
          />
        </div>
        {loading && rows.length === 0 ? (
          <SkeletonRows rows={4} cols={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Truck}
            title="No hay proveedores"
            description="Creá el primero para poder registrar pedidos de compra."
            action={
              canManage ? (
                <Button variant="primary" size="sm" onClick={startCreate}>
                  Nuevo proveedor
                </Button>
              ) : undefined
            }
          />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Código</TH>
                <TH>Nombre</TH>
                <TH>Contacto</TH>
                <TH>Teléfono</TH>
                <TH>Ciudad</TH>
                <TH>Estado</TH>
                {canManage ? <TH align="right">Acciones</TH> : null}
              </TR>
            </THead>
            <TBody>
              {groupedRows.map((row) => {
                if (row.kind === 'group') {
                  return (
                    <TableGroupRow
                      key={`group-${row.key}`}
                      group={row}
                      colSpan={canManage ? 7 : 6}
                      onToggle={() => toggleGroup(row.key)}
                    />
                  )
                }
                const s = row.row
                return (
                  <TR key={s.id}>
                    <TD className="font-mono text-xs text-ink">{s.code || '—'}</TD>
                    <TD className="text-ink">{s.name}</TD>
                    <TD>{s.contactName || '—'}</TD>
                    <TD>{s.phone || '—'}</TD>
                    <TD>{s.city || '—'}</TD>
                    <TD>
                      <Badge tone={s.isActive ? 'success' : 'neutral'}>{s.isActive ? 'Activo' : 'Inactivo'}</Badge>
                    </TD>
                    {canManage ? (
                      <TD align="right">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="secondary" onClick={() => startEdit(s)}>
                            Editar
                          </Button>
                          {s.isActive ? (
                            <Button size="sm" variant="ghost" onClick={() => void deactivate(s)}>
                              Desactivar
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
        )}
      </Card>

      <Modal
        open={editing}
        onClose={() => setEditing(false)}
        title={form.id ? 'Editar proveedor' : 'Nuevo proveedor'}
        description="Los proveedores se usan en los pedidos de compra."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(false)}>
              Cancelar
            </Button>
            <Button variant="primary" loading={saving} disabled={!formValid} onClick={() => void save()}>
              Guardar
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Field label="Nombre" required className="md:col-span-2">
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Nombre o razón social"
            />
          </Field>
          <Field label="Contacto">
            <Input value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} />
          </Field>
          <Field label="RFC / Tax ID">
            <Input value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value })} />
          </Field>
          <Field label="Teléfono">
            <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <Field label="Correo">
            <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Ciudad">
            <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          </Field>
          <Field label="Sitio web">
            <Input value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
          </Field>
          <Field label="Dirección" className="md:col-span-2">
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </Field>
          <Field label="Notas" className="md:col-span-2">
            <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
          <label className="flex items-center gap-2 text-sm text-ink-soft cursor-pointer">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="h-4 w-4 rounded border-line-strong accent-brand-600"
            />
            Proveedor activo
          </label>
        </div>
      </Modal>
    </div>
  )
}
