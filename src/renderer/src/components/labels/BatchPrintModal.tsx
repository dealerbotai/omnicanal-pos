import { useState, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { Printer } from 'lucide-react'
import type { LabelElement } from '@shared/types/labels.types'
import type { SelectedRowItem } from './DataCrosserModal'
import { LabelRenderer, MM_TO_PX } from './LabelRenderer'
import { Button, Input, Modal, Select } from '../ui'

export function BatchPrintModal({
  open,
  onClose,
  widthMm,
  heightMm,
  elements,
  items
}: {
  open: boolean
  onClose: () => void
  widthMm: number
  heightMm: number
  elements: LabelElement[]
  items: SelectedRowItem[]
}) {
  const [printMode, setPrintMode] = useState<'thermal_roll' | 'sheet_grid'>('thermal_roll')
  const [labelsPerRow, setLabelsPerRow] = useState<1 | 2>(1)
  const [rollGapMm, setRollGapMm] = useState(0)
  const [sheetColumns, setSheetColumns] = useState(3)
  const [zoomPreview, setZoomPreview] = useState(1.2)

  const flattenedLabels = useMemo(() => {
    const list: any[] = []
    for (const it of items) {
      const count = Math.max(1, it.copies)
      for (let i = 0; i < count; i++) {
        list.push({
          uniqueId: `${it.row.rowKey}::copy-${i}`,
          data: it.row,
          copyIndex: i + 1,
          totalCopies: count
        })
      }
    }
    return list
  }, [items])

  const printRows = useMemo(() => {
    const size = printMode === 'thermal_roll' ? labelsPerRow : 1
    const rows: any[][] = []
    for (let i = 0; i < flattenedLabels.length; i += size) {
      rows.push(flattenedLabels.slice(i, i + size))
    }
    return rows
  }, [flattenedLabels, printMode, labelsPerRow])

  const activeLabelsPerRow = printMode === 'thermal_roll' ? labelsPerRow : 1
  const activeGapMm =
    printMode === 'thermal_roll' && labelsPerRow === 2 ? Math.max(0, rollGapMm || 0) : 0
  const rollWidthMm = widthMm * activeLabelsPerRow + activeGapMm * (activeLabelsPerRow - 1)

  function handlePrint() {
    window.print()
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Emisión e Impresión de Etiquetas en Lote"
        description={`Cruce de ${items.length} artículos · ${flattenedLabels.length} etiquetas listas para emitir.`}
        size="xl"
        footer={
          <div className="flex items-center justify-between w-full">
            <div className="text-xs text-ink-muted">
              Formato: <strong>{widthMm} × {heightMm} mm</strong> ·{' '}
              Modo:{' '}
              <strong>
                {printMode === 'thermal_roll'
                  ? `Rollo Térmico ${labelsPerRow}x · ancho ${rollWidthMm.toFixed(1)} mm`
                  : 'Hojas Carta / A4'}
              </strong>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={onClose}>
                Cerrar
              </Button>
              <Button
                variant="primary"
                icon={<Printer size={16} />}
                disabled={flattenedLabels.length === 0}
                onClick={handlePrint}
              >
                {`Imprimir ${flattenedLabels.length} Etiquetas`}
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="bg-surface-muted/60 p-3 rounded-card border border-line flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3">
              <span className="font-semibold text-ink">Tipo de Impresión:</span>
              <div className="inline-flex rounded-md border border-line p-0.5 bg-surface">
                <button
                  type="button"
                  onClick={() => setPrintMode('thermal_roll')}
                  className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                    printMode === 'thermal_roll'
                      ? 'bg-slate-800 text-white shadow-xs font-semibold'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Rollo Térmico (Zebra / Xprinter)
                </button>
                <button
                  type="button"
                  onClick={() => setPrintMode('sheet_grid')}
                  className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                    printMode === 'sheet_grid'
                      ? 'bg-slate-800 text-white shadow-xs font-semibold'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Hojas Carta / A4 Multi-etiqueta
                </button>
              </div>
            </div>

            {printMode === 'sheet_grid' ? (
              <div className="flex items-center gap-2">
                <span className="text-ink-muted">Columnas por hoja:</span>
                <Select
                  value={String(sheetColumns)}
                  onChange={(e) => setSheetColumns(Number(e.target.value) || 3)}
                  className="w-20 h-7 text-xs"
                >
                  <option value="2">2 cols</option>
                  <option value="3">3 cols</option>
                  <option value="4">4 cols</option>
                  <option value="5">5 cols</option>
                </Select>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-ink-muted">Etiquetas por fila:</span>
                <Select
                  value={String(labelsPerRow)}
                  onChange={(e) => setLabelsPerRow(Number(e.target.value) === 2 ? 2 : 1)}
                  className="w-24 h-7 text-xs"
                >
                  <option value="1">1 etiqueta</option>
                  <option value="2">2 etiquetas</option>
                </Select>
                {labelsPerRow === 2 ? (
                  <>
                    <span className="text-ink-muted">Separación:</span>
                    <Input
                      type="number"
                      min={0}
                      max={10}
                      step={0.5}
                      value={rollGapMm}
                      onChange={(e) => setRollGapMm(Math.max(0, Number(e.target.value) || 0))}
                      className="w-16 h-7 text-xs"
                    />
                    <span className="text-ink-muted">mm</span>
                  </>
                ) : null}
                <span className="text-[11px] text-ink-muted font-mono">
                  Ancho rollo: {rollWidthMm.toFixed(1)} mm
                </span>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <span className="text-ink-muted">Zoom vista previa:</span>
              <button
                type="button"
                onClick={() => setZoomPreview((z) => Math.max(0.6, z - 0.2))}
                className="px-2 py-0.5 bg-surface border border-line rounded hover:bg-surface-sunken"
              >
                −
              </button>
              <span className="w-12 text-center font-mono font-semibold">{Math.round(zoomPreview * 100)}%</span>
              <button
                type="button"
                onClick={() => setZoomPreview((z) => Math.min(2.5, z + 0.2))}
                className="px-2 py-0.5 bg-surface border border-line rounded hover:bg-surface-sunken"
              >
                +
              </button>
            </div>
          </div>

          <div className="max-h-[60vh] overflow-y-auto p-4 bg-slate-900 rounded-xl border border-slate-800">
            {flattenedLabels.length === 0 ? (
              <div className="py-12 text-center text-slate-400">
                No hay artículos seleccionados para emitir. Vuelve al diseñador y abre el Cruce de Datos.
              </div>
            ) : printMode === 'thermal_roll' ? (
              <div className="flex flex-col items-center gap-4">
                {printRows.map((row, rowIdx) => (
                  <div
                    key={`preview-row-${rowIdx}`}
                    className="flex justify-center"
                    style={{ gap: activeGapMm * MM_TO_PX * zoomPreview }}
                  >
                    {row.map((lbl: any, idx: number) => (
                      <div key={lbl.uniqueId} className="relative group">
                        <div className="absolute -top-3 left-2 bg-slate-800 border border-slate-700 text-slate-300 font-mono text-[9px] px-1.5 py-0.2 rounded shadow z-10">
                          Etiqueta #{rowIdx * activeLabelsPerRow + idx + 1} ({lbl.data.sku}{' '}
                          {lbl.data.size ? `· T${lbl.data.size}` : ''})
                        </div>
                        <div className="rounded-sm shadow-xl overflow-hidden bg-white">
                          <LabelRenderer
                            widthMm={widthMm}
                            heightMm={heightMm}
                            elements={elements}
                            data={lbl.data}
                            zoom={zoomPreview}
                          />
                        </div>
                      </div>
                    ))}
                    {row.length < activeLabelsPerRow ? (
                      <div style={{ width: widthMm * MM_TO_PX * zoomPreview }} />
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <div
                className="grid gap-3 justify-center"
                style={{
                  gridTemplateColumns: `repeat(${sheetColumns}, minmax(0, max-content))`
                }}
              >
                {flattenedLabels.map((lbl) => (
                  <div key={lbl.uniqueId} className="rounded-sm shadow-md overflow-hidden bg-white">
                    <LabelRenderer
                      widthMm={widthMm}
                      heightMm={heightMm}
                      elements={elements}
                      data={lbl.data}
                      zoom={zoomPreview}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Modal>

      {open &&
        createPortal(
          <div id="label-print-batch">
            <style>{`
              @media screen {
                #label-print-batch {
                  display: none !important;
                }
              }
              @media print {
                @page {
                  size: ${rollWidthMm}mm ${heightMm}mm;
                  margin: 0mm !important;
                }
                html, body {
                  margin: 0 !important;
                  padding: 0 !important;
                  width: ${rollWidthMm}mm !important;
                  height: auto !important;
                  background: white !important;
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                  overflow: visible !important;
                }
                #root,
                body > *:not(#label-print-batch) {
                  display: none !important;
                }
                #label-print-batch {
                  display: block !important;
                  position: static !important;
                  width: ${rollWidthMm}mm !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  background: white !important;
                }
                .label-print-row {
                  display: flex !important;
                  align-items: flex-start !important;
                  justify-content: flex-start !important;
                  gap: ${activeGapMm}mm !important;
                  width: ${rollWidthMm}mm !important;
                  height: ${heightMm}mm !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  box-sizing: border-box !important;
                  page-break-after: always !important;
                  break-after: page !important;
                }
                .label-print-row:last-child {
                  page-break-after: auto !important;
                  break-after: auto !important;
                }
                .label-print-unit,
                .label-print-spacer {
                  flex: 0 0 ${widthMm}mm !important;
                  width: ${widthMm}mm !important;
                  height: ${heightMm}mm !important;
                  max-width: ${widthMm}mm !important;
                  min-width: ${widthMm}mm !important;
                  max-height: ${heightMm}mm !important;
                  min-height: ${heightMm}mm !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  box-sizing: border-box !important;
                  overflow: hidden !important;
                }
                .label-print-unit {
                  display: block !important;
                  position: relative !important;
                  page-break-inside: avoid !important;
                  break-inside: avoid !important;
                }
                .label-print-spacer {
                  background: white !important;
                }
              }
            `}</style>
            {printRows.map((row, rowIdx) => (
              <div key={`print-row-${rowIdx}`} className="label-print-row">
                {row.map((lbl: any) => (
                  <div key={`print-${lbl.uniqueId}`} className="label-print-unit">
                    <LabelRenderer
                      widthMm={widthMm}
                      heightMm={heightMm}
                      elements={elements}
                      data={lbl.data}
                      zoom={1}
                    />
                  </div>
                ))}
                {row.length < activeLabelsPerRow ? <div className="label-print-spacer" /> : null}
              </div>
            ))}
          </div>,
          document.body
        )}
    </>
  )
}
