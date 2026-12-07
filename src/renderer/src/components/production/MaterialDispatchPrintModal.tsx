import React from 'react'
import { Printer, X, FileText, CheckCircle2 } from 'lucide-react'
import { Modal, Button } from '../ui'
import { money, fmtDate } from '../../lib/helpers'
import type { ProductionMaterialDispatchRow } from '@shared/types/pos-api'

interface MaterialDispatchPrintModalProps {
  open: boolean
  onClose: () => void
  dispatch: ProductionMaterialDispatchRow | null
}

export function MaterialDispatchPrintModal({
  open,
  onClose,
  dispatch
}: MaterialDispatchPrintModalProps) {
  if (!dispatch) return null

  function handlePrint() {
    window.print()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={
        <div className="flex items-center justify-between w-full pr-6">
          <div className="flex items-center gap-2">
            <FileText className="text-amber-600" size={18} />
            <span className="font-bold">Comprobante · Vale de Salida de Material #{dispatch.dispatchFolio}</span>
          </div>
          <Button variant="primary" size="sm" onClick={handlePrint} className="flex items-center gap-1.5 text-xs font-bold">
            <Printer size={13} />
            <span>Imprimir Vale</span>
          </Button>
        </div>
      }
    >
      <div className="p-4 space-y-4 print:p-0 print:m-0 text-ink">
        {/* Membrete formal */}
        <div className="border-b-2 border-slate-700 dark:border-slate-300 pb-3 flex justify-between items-start">
          <div>
            <h2 className="text-lg font-black tracking-wider uppercase text-slate-900 dark:text-white">
              BARRANCA BOOTS / ESKINBOOTS
            </h2>
            <p className="text-xs text-ink-muted">Planta de Calzado León · Almacén Central de Insumos</p>
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
              VALE OFICIAL DE SALIDA Y TRASPASO DE INSUMOS
            </p>
          </div>
          <div className="text-right">
            <div className="text-sm font-mono font-bold text-slate-800 dark:text-slate-100">
              FOLIO: <span className="text-amber-600">{dispatch.dispatchFolio}</span>
            </div>
            <div className="text-xs text-ink-muted">
              Fecha: {dispatch.createdAt ? fmtDate(dispatch.createdAt) : new Date().toLocaleDateString('es-MX')}
            </div>
            <div className="text-[11px] font-mono text-emerald-600 font-bold uppercase">
              ESTADO: REGISTRADO / ENTREGADO
            </div>
          </div>
        </div>

        {/* Metadatos de la Entrega */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 p-3 rounded-lg bg-canvas border border-line text-xs">
          <div>
            <span className="text-ink-muted block text-[10px] uppercase font-bold">Área Destino:</span>
            <strong className="text-sm text-ink">{dispatch.destinationArea}</strong>
          </div>
          <div>
            <span className="text-ink-muted block text-[10px] uppercase font-bold">Motivo:</span>
            <span className="font-semibold text-ink">{dispatch.reason}</span>
          </div>
          <div>
            <span className="text-ink-muted block text-[10px] uppercase font-bold">Solicitado / Recibe:</span>
            <span className="text-ink">{dispatch.requestedBy || 'N/A'}</span>
          </div>
          <div>
            <span className="text-ink-muted block text-[10px] uppercase font-bold">Entregado por:</span>
            <span className="text-ink">{dispatch.dispatchedBy || 'Almacén'}</span>
          </div>
        </div>

        {/* Recuadro Destacado de Justificación */}
        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs">
          <span className="text-[10px] uppercase font-bold tracking-wider text-amber-800 dark:text-amber-300 block mb-1">
            Justificación Operativa Autorizada:
          </span>
          <p className="text-slate-800 dark:text-slate-200 font-medium italic">
            "{dispatch.justification}"
          </p>
        </div>

        {/* Tabla de Partidas */}
        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
          <div className="erp-grid-wrap">
            <table className="erp-grid">
              <thead>
                <tr>
                  <th className="w-8 text-center data-cell-num">#</th>
                  <th className="data-cell-primary">Insumo / Descripción</th>
                  <th className="w-24">Categoría</th>
                  <th className="w-20 text-right data-cell-num">Cant.</th>
                  <th className="w-16 text-center">Unidad</th>
                  <th className="w-24 text-right data-cell-num">Costo Unit.</th>
                  <th className="w-24 text-right data-cell-num">Importe</th>
                  <th>Notas / Lote</th>
                </tr>
              </thead>
              <tbody>
                {(dispatch.items || []).map((it, idx) => (
                  <tr key={it.id || idx}>
                    <td className="erp-row-num data-cell-num">{idx + 1}</td>
                    <td className="font-medium text-slate-900 dark:text-slate-100 data-cell-primary">
                      <span className="font-mono text-slate-400 mr-1.5">[{it.materialCode}]</span>
                      <span>{it.materialName}</span>
                    </td>
                    <td className="text-[11px] text-slate-500 uppercase">{it.category}</td>
                    <td className="text-right font-mono font-bold text-slate-900 dark:text-white data-cell-num">
                      {it.quantity}
                    </td>
                    <td className="text-center text-slate-500 font-mono">{it.unit}</td>
                    <td className="text-right font-mono text-slate-500 data-cell-num">{money(it.unitCost)}</td>
                    <td className="text-right font-mono font-bold text-slate-900 dark:text-slate-100 data-cell-num">{money(it.lineTotal)}</td>
                    <td className="text-slate-500 text-[11px]">{it.notes || '-'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3} className="text-right uppercase text-[11px] tracking-wider text-slate-500 dark:text-slate-400">
                    Totales del Vale:
                  </td>
                  <td className="text-right font-mono font-bold text-slate-900 dark:text-white data-cell-num">{dispatch.totalQuantity}</td>
                  <td />
                  <td className="text-right uppercase text-[11px] tracking-wider text-slate-500 dark:text-slate-400">Valuado:</td>
                  <td className="text-right font-mono text-emerald-700 dark:text-emerald-400 font-bold data-cell-num">
                    {money(dispatch.totalCost)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Firmas de Responsabilidad */}
        <div className="pt-8 pb-2 grid grid-cols-2 gap-8 text-center text-xs">
          <div>
            <div className="border-t border-slate-400 dark:border-slate-600 pt-1.5 font-bold">
              {dispatch.dispatchedBy || 'Almacenista en Turno'}
            </div>
            <p className="text-[11px] text-ink-muted">Entrega / Almacén de Insumos</p>
          </div>
          <div>
            <div className="border-t border-slate-400 dark:border-slate-600 pt-1.5 font-bold">
              {dispatch.requestedBy || 'Operador / Supervisor'}
            </div>
            <p className="text-[11px] text-ink-muted">Recibe / Línea de Producción ({dispatch.destinationArea})</p>
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-3 border-t border-line print:hidden">
        <Button variant="secondary" onClick={onClose}>
          Cerrar
        </Button>
        <Button variant="primary" onClick={handlePrint} className="flex items-center gap-1.5 font-bold">
          <Printer size={14} />
          <span>Imprimir Vale</span>
        </Button>
      </div>
    </Modal>
  )
}
