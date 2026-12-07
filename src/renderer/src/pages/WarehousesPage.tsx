import { useEffect, useState } from 'react'
import { Plus, Warehouse as WarehouseIcon } from 'lucide-react'
import { TENANT_ID, errMessage, getActiveWarehouse, setActiveWarehouse } from '../lib/helpers'
import { useWarehouses, type Warehouse } from '../hooks/useWarehouses'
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
  Select,
  SkeletonRows,
  Table,
  TableGroupRow,
  TableToolbar,
  TBody,
  TD,
  TH,
  THead,
  TR,
  useTableGrouping,
  type BadgeTone,
  type TableGroupOption
} from '../components/ui'

const ROLE_LABEL: Record<string, string> = {
  warehouse: 'Almacén (CEDIS)',
  pos: 'Punto de venta',
  mixed: 'Mixto (tienda)'
}

const ROLE_TONE: Record<string, BadgeTone> = {
  warehouse: 'info',
  pos: 'brand',
  mixed: 'success'
}

const WAREHOUSE_GROUP_OPTIONS: TableGroupOption<Warehouse>[] = [
  {
    value: 'roleType',
    label: 'Tipo de nodo',
    key: (w) => ROLE_LABEL[w.roleType] || w.roleType || 'Sin tipo'
  },
  {
    value: 'isActive',
    label: 'Estado',
    key: (w) => (w.isActive ? 'Activo' : 'Inactivo')
  }
]

type FormState = {
  id?: string
  code: string
  name: string
  roleType: 'warehouse' | 'pos' | 'mixed'
  isDefault: boolean
  isActive: boolean
  address: string
  phone: string
  email: string
}

const emptyForm: FormState = {
  code: '',
  name: '',
  roleType: 'mixed',
  isDefault: false,
  isActive: true,
  address: '',
  phone: '',
  email: ''
}

export function WarehousesPage() {
  const { warehouses, loading, error, reload } = useWarehouses()
  const [form, setForm] = useState<FormState>(emptyForm)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [errorForm, setErrorForm] = useState('')
  const [activeId, setActiveId] = useState(getActiveWarehouse)

  useEffect(() => {
    setActiveId(getActiveWarehouse())
  }, [])

  const {
    groupBy,
    changeGroupBy,
    groupedRows,
    toggleGroup
  } = useTableGrouping(warehouses, WAREHOUSE_GROUP_OPTIONS)

  function startCreate() {
    setForm(emptyForm)
    setEditing(true)
    setNotice('')
    setErrorForm('')
  }

  function startEdit(w: Warehouse) {
    setForm({
      id: w.id,
      code: w.code,
      name: w.name,
      roleType: w.roleType,
      isDefault: !!w.isDefault,
      isActive: !!w.isActive,
      address: (w as any).address || '',
      phone: (w as any).phone || '',
      email: (w as any).email || ''
    })
    setEditing(true)
    setNotice('')
    setErrorForm('')
  }

  async function save() {
    setSaving(true)
    setErrorForm('')
    setNotice('')
    try {
      await window.posApi.warehouses.save({
        tenantId: TENANT_ID,
        id: form.id,
        code: form.code,
        name: form.name,
        roleType: form.roleType,
        isDefault: form.isDefault,
        isActive: form.isActive,
        address: form.address || null,
        phone: form.phone || null,
        email: form.email || null
      })
      setNotice(form.id ? 'Nodo actualizado' : 'Nodo creado')
      setEditing(false)
      setForm(emptyForm)
      await reload()
    } catch (e) {
      setErrorForm(errMessage(e))
    } finally {
      setSaving(false)
    }
  }

  function useAsActive(w: Warehouse) {
    setActiveWarehouse(w.id)
    setActiveId(w.id)
    setNotice(`Almacén activo: ${w.name}`)
  }

  const formValid = form.code.trim().length > 0 && form.name.trim().length > 0

  return (
    <div className="p-6 space-y-4">
      <PageHeader
        title="Almacenes y nodos"
        subtitle="Nodos de la red logística: almacén puro (CEDIS), punto de venta o tienda mixta."
        actions={
          <Button variant="primary" icon={<Plus size={16} />} onClick={startCreate}>
            Nuevo nodo
          </Button>
        }
      />

      {error || errorForm ? <Alert variant="error">{error || errorForm}</Alert> : null}
      {notice ? <Alert variant="success">{notice}</Alert> : null}

      <Card>
        <TableToolbar
          title="Nodos registrados"
          count={warehouses.length}
          countLabel="nodos"
          icon={<WarehouseIcon size={15} />}
          primaryAction={
            <Button size="sm" variant="ghost" onClick={() => void reload()} loading={loading}>
              Actualizar
            </Button>
          }
          groupBy={groupBy}
          onGroupByChange={changeGroupBy}
          groupOptions={WAREHOUSE_GROUP_OPTIONS}
        />
        {loading && warehouses.length === 0 ? (
          <SkeletonRows rows={4} cols={5} />
        ) : warehouses.length === 0 ? (
          <EmptyState
            icon={WarehouseIcon}
            title="No hay nodos registrados"
            description="Creá el primero para empezar a operar."
            action={
              <Button variant="primary" size="sm" onClick={startCreate}>
                Nuevo nodo
              </Button>
            }
          />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH className="data-cell-primary">Código</TH>
                <TH>Nombre</TH>
                <TH>Tipo</TH>
                <TH align="right" className="data-cell-num">SKUs</TH>
                <TH align="right" className="data-cell-num">Unidades</TH>
                <TH>Estado</TH>
                <TH align="right" className="data-cell-actions">Acciones</TH>
              </TR>
            </THead>
            <TBody>
              {groupedRows.map((row) => {
                if (row.kind === 'group') {
                  return (
                    <TableGroupRow
                      key={`group-${row.key}`}
                      group={row}
                      colSpan={7}
                      onToggle={() => toggleGroup(row.key)}
                    />
                  )
                }
                const w = row.row
                return (
                  <TR key={w.id}>
                    <TD className="data-cell-primary font-mono text-xs text-ink">
                      {w.code}
                      {w.isDefault ? (
                        <span className="ml-2">
                          <Badge tone="warning">defecto</Badge>
                        </span>
                      ) : null}
                    </TD>
                    <TD className="text-ink">{w.name}</TD>
                    <TD>
                      <Badge tone={ROLE_TONE[w.roleType] || 'neutral'}>
                        {ROLE_LABEL[w.roleType] || w.roleType}
                      </Badge>
                    </TD>
                    <TD align="right" className="data-cell-num nums">
                      {w.skus ?? 0}
                    </TD>
                    <TD align="right" className="data-cell-num nums">
                      {w.units ?? 0}
                    </TD>
                    <TD>
                      <Badge tone={w.isActive ? 'success' : 'neutral'}>{w.isActive ? 'Activo' : 'Inactivo'}</Badge>
                    </TD>
                    <TD align="right" className="data-cell-actions">
                      <div className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={activeId === w.id}
                          onClick={() => useAsActive(w)}
                        >
                          {activeId === w.id ? 'Activo' : 'Usar aquí'}
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => startEdit(w)}>
                          Editar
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

      <Modal
        open={editing}
        onClose={() => setEditing(false)}
        title={form.id ? 'Editar nodo' : 'Nuevo nodo'}
        description="Definí el rol del nodo para que respete el flujo de stock."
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
          <Field label="Código" hint="Ej. cedis-01" required>
            <Input
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value })}
              placeholder="cedis-01"
              className="font-mono text-xs"
            />
          </Field>
          <Field label="Nombre" required>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Bodega central"
            />
          </Field>
          <Field label="Tipo de nodo">
            <Select
              value={form.roleType}
              onChange={(e) => setForm({ ...form, roleType: e.target.value as FormState['roleType'] })}
            >
              <option value="warehouse">Almacén puro (CEDIS)</option>
              <option value="pos">Punto de venta puro</option>
              <option value="mixed">Punto de venta mixto (tienda)</option>
            </Select>
          </Field>
          <Field label="Dirección">
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </Field>
          <Field label="Teléfono">
            <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <Field label="Correo">
            <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <label className="flex items-center gap-2 text-sm text-ink-soft cursor-pointer">
            <input
              type="checkbox"
              checked={form.isDefault}
              onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
              className="h-4 w-4 rounded border-line-strong accent-brand-600"
            />
            Usar como nodo por defecto
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-soft cursor-pointer">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="h-4 w-4 rounded border-line-strong accent-brand-600"
            />
            Nodo activo
          </label>
        </div>
      </Modal>
    </div>
  )
}
