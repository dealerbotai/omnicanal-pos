import React, { useState, useMemo } from 'react'
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  PackageMinus,
  Plus,
  Trash2,
  X
} from 'lucide-react'
import { Modal, Button, Field, Input, Select, Textarea } from '../ui'
import { money, round2 } from '../../lib/helpers'
import type {
  ProductionMaterialRow,
  ProductionScheduleRow,
  ProductionMaterialDispatchRow
} from '@shared/types/pos-api'

const DESTINATION_AREAS = [
  'Corte',
  'Pespunte / Costura',
  'Montado / Ensuelado',
  'Acabado / Adorno',
  'Empaque y Terminado',
  'Muestras y Prototipos',
  'Mantenimiento / Maquinaria',
  'Tenería / Curtiduría',
  'Almacén General'
]

const DISPATCH_REASONS = [
  'Consumo a Producción / Orden de Trabajo',
  'Reposición por Merma o Defecto',
  'Muestra / Desarrollo de Modelo',
  'Pruebas Técnicas y Laboratorio',
  'Ajuste de Inventario Físico',
  'Traspaso a otra Área de Fábrica',
  'Otro'
]

interface MaterialDispatchModalProps {
  open: boolean
  onClose: () => void
  materials: ProductionMaterialRow[]
  schedules: ProductionScheduleRow[]
  currentUserName?: string
  tenantId: string
  onSuccess: (dispatch: ProductionMaterialDispatchRow) => void
}

interface DispatchLineItem {
  id: string
  materialId: string
  quantity: string
  unitCost: string
  notes: string
}

export function MaterialDispatchModal({
  open,
  onClose,
  materials,
  schedules,
  currentUserName,
  tenantId,
  onSuccess
}: MaterialDispatchModalProps) {
  const [destinationArea, setDestinationArea] = useState<string>('Corte')
  const [reason, setReason] = useState<string>('Consumo a Producción / Orden de Trabajo')
  const [justification, setJustification] = useState<string>('')
  const [requestedBy, setRequestedBy] = useState<string>('')
  const [dispatchedBy, setDispatchedBy] = useState<string>(currentUserName || 'Mario - Sistemas')
  const [scheduleId, setScheduleId] = useState<string>('')
  const [workOrderFolio, setWorkOrderFolio] = useState<string>('')
  const [notes, setNotes] = useState<string>('')

  const [items, setItems] = useState<DispatchLineItem[]>([
    {
      id: 'item-1',
      materialId: materials[0]?.id || '',
      quantity: '1',
      unitCost: String(materials[0]?.costUnit || 0),
      notes: ''
    }
  ])

  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  // Map for fast material lookup
  const materialsMap = useMemo(() => {
    const map = new Map<string, ProductionMaterialRow>()
    for (const m of materials) {
      map.set(m.id, m)
    }
    return map
  }, [materials])

  function handleAddLine() {
    const defaultMat = materials[0]
    setItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        materialId: defaultMat?.id || '',
        quantity: '1',
        unitCost: String(defaultMat?.costUnit || 0),
        notes: ''
      }
    ])
  }

  function handleRemoveLine(index: number) {
    if (items.length <= 1) return
    setItems((prev) => prev.filter((_, i) => i !== index))
  }

  function handleItemChange(index: number, field: keyof DispatchLineItem, value: string) {
    setItems((prev) => {
      const copy = [...prev]
      const current = { ...copy[index], [field]: value }
      if (field === 'materialId') {
        const mat = materialsMap.get(value)
        if (mat) {
          current.unitCost = String(mat.costUnit || 0)
        }
      }
      copy[index] = current
      return copy
    })
  }

  // Totales calculados en tiempo real
  const totals = useMemo(() => {
    let totalQty = 0
    let totalVal = 0
    let hasInsufficientStock = false

    for (const line of items) {
      const q = Number(line.quantity) || 0
      const c = Number(line.unitCost) || 0
      totalQty += q
      totalVal += q * c

      const mat = materialsMap.get(line.materialId)
      if (mat && q > (Number(mat.stockOnHand) || 0)) {
        hasInsufficientStock = true
      }
    }
    return {
      count: items.length,
      totalQty: round2(totalQty),
      totalVal: round2(totalVal),
      hasInsufficientStock
    }
  }, [items, materialsMap])

  async function handleSubmit() {
    setErrorMsg('')
    if (!justification.trim()) {
      setErrorMsg('La justificación de la salida es obligatoria. Por favor explica el motivo.')
      return
    }
    if (!destinationArea.trim()) {
      setErrorMsg('Selecciona el área o departamento de destino.')
      return
    }
    if (items.length === 0) {
      setErrorMsg('Debes incluir al menos una partida de material.')
      return
    }
    for (let i = 0; i < items.length; i++) {
      const line = items[i]
      if (!line.materialId) {
        setErrorMsg(`La partida #${i + 1} no tiene un insumo seleccionado.`)
        return
      }
      const q = Number(line.quantity)
      if (isNaN(q) || q <= 0) {
        setErrorMsg(`La partida #${i + 1} tiene una cantidad inválida (debe ser mayor a 0).`)
        return
      }
    }

    try {
      setSaving(true)
      const payload = {
        tenantId,
        destinationArea,
        reason,
        justification: justification.trim(),
        requestedBy: requestedBy.trim() || undefined,
        dispatchedBy: dispatchedBy.trim() || undefined,
        scheduleId: scheduleId || undefined,
        workOrderFolio: workOrderFolio.trim() || undefined,
        notes: notes.trim() || undefined,
        items: items.map((it) => ({
          materialId: it.materialId,
          quantity: Number(it.quantity) || 0,
          unitCost: Number(it.unitCost) || 0,
          notes: it.notes.trim() || undefined
        }))
      }

      const res = await window.posApi.production.materialDispatchCreate(payload)
      onSuccess(res)
      onClose()
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error al registrar la salida de material')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <PackageMinus size={20} />
          </div>
          <div>
            <span className="font-bold text-base">Vale de Salida de Material e Insumos</span>
            <p className="text-xs text-ink-muted font-normal">
              Descarga existencias del Almacén de Insumos hacia líneas de producción con justificación y partidas.
            </p>
          </div>
        </div>
      }
    >
      <div className="space-y-4 max-h-[80vh] overflow-y-auto px-1 pr-2">
        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-300 text-xs flex items-center gap-2">
            <AlertTriangle size={16} className="shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Encabezado de la Salida */}
        <div className="p-3.5 rounded-xl border border-line bg-card/60 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
            1. Encabezado del Vale de Salida
          </h4>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="Área / Departamento Destino *">
              <Select
                value={destinationArea}
                onChange={(e) => setDestinationArea(e.target.value)}
              >
                {DESTINATION_AREAS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Motivo de la Salida *">
              <Select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              >
                {DISPATCH_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Semana / Programa (Opcional)">
              <Select
                value={scheduleId}
                onChange={(e) => setScheduleId(e.target.value)}
              >
                <option value="">-- Sin programa específico --</option>
                {schedules.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.weekCode} {s.label ? `· ${s.label}` : ''}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="Solicitado por / Recibe">
              <Input
                placeholder="Ej. Juan Pérez (Supervisor de Corte)"
                value={requestedBy}
                onChange={(e) => setRequestedBy(e.target.value)}
              />
            </Field>

            <Field label="Entregado por (Almacén)">
              <Input
                placeholder="Ej. Mario - Sistemas / Almacenista"
                value={dispatchedBy}
                onChange={(e) => setDispatchedBy(e.target.value)}
              />
            </Field>

            <Field label="Orden / Tarjeta Relacionada (Opcional)">
              <Input
                placeholder="Ej. OP-0125 / TJ-0045"
                value={workOrderFolio}
                onChange={(e) => setWorkOrderFolio(e.target.value)}
              />
            </Field>
          </div>

          {/* Justificación detallada (OBLIGATORIA) */}
          <Field
            label={
              <span className="flex items-center gap-1.5 font-bold text-amber-700 dark:text-amber-400">
                <span>Justificación de la Salida de Material *</span>
                <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
                  Obligatorio
                </span>
              </span>
            }
            hint="Describe con detalle por qué se autoriza retirar este material (ej. 'Material para lote de 120 pares de botas vaqueras semana 46', 'Reposición de 5 hojas de forro por merma', etc.)"
          >
            <Textarea
              rows={2}
              placeholder="Escribe la justificación operativa aquí..."
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              className="font-medium"
            />
          </Field>
        </div>

        {/* Partidas de Material */}
        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50 dark:bg-slate-800/30">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60">
                <Boxes size={15} />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  2. Partidas de Materiales a Retirar
                </h4>
                <p className="text-[11px] text-slate-400 font-normal">
                  {items.length} partidas · Selecciona los insumos del catálogo, cantidad a entregar y observaciones
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleAddLine}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <Plus size={13} />
              <span>+ Agregar Partida</span>
            </button>
          </div>

          <div className="erp-grid-wrap">
            <table className="erp-grid">
              <thead>
                <tr>
                  <th className="w-8 text-center data-cell-num">#</th>
                  <th className="min-w-[260px] data-cell-primary">Insumo / Material</th>
                  <th className="w-28 text-right data-cell-num">Existencia</th>
                  <th className="w-28 text-right data-cell-num">Cant. Retirar</th>
                  <th className="w-20 text-center">Unidad</th>
                  <th className="w-28 text-right data-cell-num">Costo Unit.</th>
                  <th className="w-28 text-right data-cell-num">Subtotal</th>
                  <th className="min-w-[150px]">Nota / Lote</th>
                  <th className="w-10 text-center data-cell-actions"></th>
                </tr>
              </thead>
              <tbody>
                {items.map((line, idx) => {
                  const mat = materialsMap.get(line.materialId)
                  const currentStock = Number(mat?.stockOnHand || 0)
                  const reqQty = Number(line.quantity) || 0
                  const isStockWarning = mat && reqQty > currentStock
                  const lineTotal = reqQty * (Number(line.unitCost) || 0)

                  return (
                    <tr
                      key={line.id}
                      className={isStockWarning ? '!bg-rose-50/40 dark:!bg-rose-950/20' : ''}
                    >
                      <td className="erp-row-num data-cell-num">{idx + 1}</td>
                      <td className="!py-2 data-cell-primary">
                        <Select
                          value={line.materialId}
                          onChange={(e) => handleItemChange(idx, 'materialId', e.target.value)}
                          className="text-xs"
                        >
                          {materials.map((m) => (
                            <option key={m.id} value={m.id}>
                              [{m.code}] {m.name} ({m.category} · Stock: {m.stockOnHand} {m.unit})
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="text-right font-mono data-cell-num">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                            currentStock <= 0
                              ? 'bg-rose-50 text-rose-700 border-rose-200/70 dark:bg-rose-950/60 dark:border-rose-800 dark:text-rose-300'
                              : 'bg-slate-100 text-slate-700 border-slate-200/70 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {currentStock} {mat?.unit || ''}
                        </span>
                      </td>
                      <td className="!py-2 text-right data-cell-num">
                        <Input
                          type="number"
                          step="any"
                          min="0.01"
                          value={line.quantity}
                          onChange={(e) => handleItemChange(idx, 'quantity', e.target.value)}
                          className={`text-right font-mono text-xs w-24 ml-auto ${
                            isStockWarning
                              ? '!border-rose-500 font-bold text-rose-700 dark:text-rose-400'
                              : ''
                          }`}
                        />
                        {isStockWarning && (
                          <div className="text-[10px] text-rose-600 font-semibold tracking-tight mt-0.5">
                            ⚠️ Excede stock
                          </div>
                        )}
                      </td>
                      <td className="text-center font-mono text-slate-500 text-xs">
                        {mat?.unit || 'pieza'}
                      </td>
                      <td className="!py-2 text-right data-cell-num">
                        <Input
                          type="number"
                          step="any"
                          min="0"
                          value={line.unitCost}
                          onChange={(e) => handleItemChange(idx, 'unitCost', e.target.value)}
                          className="text-right font-mono text-xs w-24 ml-auto"
                        />
                      </td>
                      <td className="text-right font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap data-cell-num">
                        {money(lineTotal)}
                      </td>
                      <td className="!py-2">
                        <Input
                          placeholder="Obs. partida..."
                          value={line.notes}
                          onChange={(e) => handleItemChange(idx, 'notes', e.target.value)}
                          className="text-xs"
                        />
                      </td>
                      <td className="text-center data-cell-actions">
                        {items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveLine(idx)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                            title="Eliminar partida"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3} className="text-right uppercase text-[11px] tracking-wider text-slate-500 dark:text-slate-400">
                    Totales del Vale ({totals.count} partidas):
                  </td>
                  <td className="text-right font-mono font-bold text-slate-900 dark:text-slate-100 data-cell-num">
                    {totals.totalQty} uds.
                  </td>
                  <td colSpan={2} className="text-right uppercase text-[11px] tracking-wider text-slate-500 dark:text-slate-400">
                    {totals.hasInsufficientStock && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:border-amber-800 dark:text-amber-300 normal-case">
                        ⚠️ Algunas partidas exceden existencia
                      </span>
                    )}
                  </td>
                  <td className="text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap data-cell-num">
                    {money(totals.totalVal)}
                  </td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between pt-4 mt-2 border-t border-line">
        <p className="text-xs text-ink-muted">
          Al confirmar, el stock de cada insumo se descontará automáticamente de la base de datos.
        </p>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            onClick={handleSubmit}
            disabled={saving || !justification.trim() || items.length === 0}
            className="bg-amber-600 hover:bg-amber-700 text-white font-bold"
          >
            {saving ? 'Registrando salida...' : 'Confirmar y Descargar Inventario'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
