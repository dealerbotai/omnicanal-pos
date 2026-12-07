import React, { useMemo, useEffect, useState } from 'react'
import { Printer, X, Calendar, FileSpreadsheet, Layers } from 'lucide-react'
import type { ProductionCardRow, ProductionScheduleDetail, CompanyDynamicConfig } from '@shared/types/pos-api'

interface WeeklySchedulePrintSheetProps {
  schedule: ProductionScheduleDetail
  cards: ProductionCardRow[]
  onClose: () => void
}

export function WeeklySchedulePrintSheet({
  schedule,
  cards,
  onClose
}: WeeklySchedulePrintSheetProps) {
  const [companyCfg, setCompanyCfg] = useState<CompanyDynamicConfig | null>(null)

  useEffect(() => {
    window.posApi?.system?.getCompanyConfig?.({ tenantId: schedule.tenantId || 'eskinboots' })
      .then((cfg) => {
        if (cfg) setCompanyCfg(cfg)
      })
      .catch((err) => console.error('Error loading companyConfig for print:', err))
  }, [schedule.tenantId])
  // Agrupar tarjetas por corrida (ej. '15 al 21½ (Infantil)', '22 al 29½ (Adulto)', etc.)
  const corridaGroups = useMemo(() => {
    const groups: Record<string, ProductionCardRow[]> = {}
    for (const c of cards) {
      const key = c.corrida?.trim() || 'Corrida General'
      if (!groups[key]) groups[key] = []
      groups[key].push(c)
    }

    // Para cada grupo, calcular las tallas numéricas activas ordenadas
    return Object.entries(groups).map(([corridaName, groupCards]) => {
      const sizeSet = new Set<string>()
      for (const gc of groupCards) {
        for (const [sz, qty] of Object.entries(gc.tallas || {})) {
          if (Number(qty) > 0) sizeSet.add(sz)
        }
      }
      const sortedSizes = Array.from(sizeSet).sort((a, b) => Number(a) - Number(b))

      // Totales por columna de talla
      const sizeTotals: Record<string, number> = {}
      for (const sz of sortedSizes) {
        sizeTotals[sz] = groupCards.reduce((acc, gc) => acc + (Number(gc.tallas?.[sz]) || 0), 0)
      }
      const totalPairsCorrida = groupCards.reduce((acc, gc) => acc + (Number(gc.totalPairs) || 0), 0)

      return {
        corridaName,
        cards: groupCards,
        sizes: sortedSizes,
        sizeTotals,
        totalPairs: totalPairsCorrida
      }
    })
  }, [cards])

  const grandTotalPairs = useMemo(
    () => cards.reduce((acc, c) => acc + (Number(c.totalPairs) || 0), 0),
    [cards]
  )

  function handlePrint() {
    window.print()
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm overflow-y-auto p-4 md:p-6">
      <style>{`
        @media print {
          @page {
            size: letter landscape;
            margin: 8mm;
          }
          body * {
            visibility: hidden !important;
          }
          .weekly-sheet-print, .weekly-sheet-print * {
            visibility: visible !important;
          }
          .weekly-sheet-print {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            background: white !important;
            color: black !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .weekly-no-print {
            display: none !important;
          }
          .weekly-table {
            page-break-inside: auto;
          }
          .weekly-tr {
            page-break-inside: avoid;
            break-inside: avoid;
          }
          .corrida-block {
            page-break-inside: avoid;
            break-inside: avoid;
            margin-bottom: 14px !important;
          }
        }
      `}</style>

      {/* Barra de Herramientas de Vista Previa (No se imprime) */}
      <div className="weekly-no-print max-w-7xl mx-auto mb-4 bg-slate-900 text-white border border-slate-700 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
            <FileSpreadsheet size={22} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <span>Programación Semanal de Producción (Formato Horizontal)</span>
              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-xs font-mono">
                {schedule.weekCode} · {cards.length} Lotes / {grandTotalPairs} Pares
              </span>
            </h3>
            <p className="text-xs text-slate-300 flex items-center gap-1.5">
              <span>
                Muestra todos los pedidos que pertenecen a la semana seleccionada, desglosados por corrida y puntos.
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-colors cursor-pointer shadow-md"
          >
            <Printer size={15} />
            <span>Imprimir Programación Semanal</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs border border-slate-700 transition-colors cursor-pointer"
          >
            <X size={15} />
            <span>Cerrar</span>
          </button>
        </div>
      </div>

      {/* Contenedor Imprimible WYSIWYG */}
      <div className="weekly-sheet-print max-w-7xl mx-auto bg-white text-black p-6 rounded-lg shadow-xl border border-slate-300 font-sans text-xs">
        {/* Encabezado Principal Corporativo */}
        <div className="border-b-2 border-black pb-3 mb-4 flex flex-wrap justify-between items-center gap-4">
          <div className="flex items-center gap-3.5">
            {companyCfg?.logoDataUrl && (
              <img
                src={companyCfg.logoDataUrl}
                alt={companyCfg.companyName || 'Logo'}
                className="h-14 w-auto max-w-[130px] object-contain border border-slate-300 p-0.5 rounded"
              />
            )}
            <div>
              <div className="text-[10px] uppercase font-black tracking-widest text-slate-800">
                {companyCfg?.legalName || companyCfg?.companyName || 'PLANTA DE CALZADO ESKINBOOTS'}
                {companyCfg?.taxId ? ` · RFC: ${companyCfg.taxId}` : ''}
              </div>
              <h1 className="text-lg font-black uppercase text-slate-900 tracking-tight leading-tight">
                {schedule.label || `Programación Semana ${schedule.weekCode}`}
              </h1>
              <div className="text-[10px] text-slate-600 font-medium">
                {companyCfg?.letterheadHeader || companyCfg?.addressLine1
                  ? `${companyCfg?.letterheadHeader || ''} ${companyCfg?.addressLine1 ? `· ${companyCfg.addressLine1}` : ''} ${companyCfg?.phonePrimary ? `· Tel. ${companyCfg.phonePrimary}` : ''}`
                  : 'FÁBRICA, DISTRIBUCIÓN MAYORISTA Y PUNTO DE VENTA'}
              </div>
              <div className="text-xs text-slate-800 font-semibold flex items-center gap-2 mt-0.5">
                <Calendar size={13} className="text-slate-600 inline" />
                <span>Semana: <strong>{schedule.weekCode}</strong></span>
                <span>·</span>
                <span>Supervisor: <strong>{schedule.supervisorName || 'Jefe de Planta'}</strong></span>
              </div>
            </div>
          </div>

          <div className="text-right">
            <div className="inline-block border-2 border-black bg-slate-100 px-3 py-1.5 text-center rounded">
              <div className="text-[9px] font-bold text-slate-600 uppercase">Total Programado</div>
              <div className="text-base font-black font-mono text-slate-900">
                {grandTotalPairs} <span className="text-xs font-semibold">Pares</span>
              </div>
            </div>
          </div>
        </div>

        {/* Tablas por Corrida */}
        {corridaGroups.map((group, gIdx) => (
          <div key={group.corridaName} className="corrida-block mb-6">
            <div className="bg-slate-800 text-white px-3 py-1 font-bold text-xs uppercase flex justify-between items-center tracking-wide">
              <span>Corrida: {group.corridaName}</span>
              <span className="font-mono text-[11px] font-normal">
                {group.cards.length} Lotes · Subtotal: {group.totalPairs} Pares
              </span>
            </div>

            <div className="overflow-x-auto border border-black border-t-0">
              <table className="weekly-table w-full border-collapse text-[10px]">
                <thead>
                  <tr className="bg-slate-200 text-black border-b border-black font-bold">
                    <th className="border-r border-black p-1 text-center w-7">#</th>
                    <th className="border-r border-black p-1 text-left font-mono w-24">Pedido</th>
                    <th className="border-r border-black p-1 text-left">Cliente</th>
                    <th className="border-r border-black p-1 text-center">Modelo</th>
                    <th className="border-r border-black p-1 text-left">Piel (Corte)</th>
                    <th className="border-r border-black p-1 text-left">Color</th>
                    <th className="border-r border-black p-1 text-center font-mono w-16">Folio TJ</th>
                    <th className="border-r border-black p-1 text-left min-w-[120px]">Observaciones / Planta</th>
                    {group.sizes.map((sz) => (
                      <th
                        key={sz}
                        className="border-r border-black p-1 text-center font-mono font-bold bg-sky-100/80 w-8"
                      >
                        {sz}
                      </th>
                    ))}
                    <th className="p-1 text-right font-bold bg-amber-100/80 w-16">Pares</th>
                  </tr>
                </thead>
                <tbody>
                  {group.cards.map((card, idx) => (
                    <tr
                      key={card.id}
                      className="weekly-tr border-b border-slate-300 hover:bg-slate-50 leading-tight"
                    >
                      <td className="border-r border-slate-300 p-1 text-center font-mono text-slate-500">
                        {idx + 1}
                      </td>
                      <td className="border-r border-slate-300 p-1 font-mono font-bold text-slate-800 truncate max-w-[90px]">
                        {card.orderFolio || card.sourceOrdersFolios || '—'}
                      </td>
                      <td className="border-r border-slate-300 p-1 font-semibold text-slate-900 truncate max-w-[130px]">
                        {card.customerName}
                      </td>
                      <td className="border-r border-slate-300 p-1 text-center font-mono font-bold">
                        {card.modelo}
                      </td>
                      <td className="border-r border-slate-300 p-1 truncate max-w-[90px]">
                        {card.materialCorte}
                      </td>
                      <td className="border-r border-slate-300 p-1 truncate max-w-[100px]">
                        {card.color}
                      </td>
                      <td className="border-r border-slate-300 p-1 text-center font-mono font-bold text-slate-800">
                        {card.folio}
                      </td>
                      <td
                        className="border-r border-slate-300 p-1 font-mono text-[9px] text-slate-700 italic max-w-[140px] truncate"
                        title={card.notes || ''}
                      >
                        {card.notes || '—'}
                      </td>
                      {group.sizes.map((sz) => {
                        const count = Number(card.tallas?.[sz]) || 0
                        return (
                          <td
                            key={sz}
                            className={`border-r border-slate-300 p-1 text-center font-mono ${
                              count > 0 ? 'font-bold text-slate-950 bg-sky-50/50' : 'text-slate-300'
                            }`}
                          >
                            {count > 0 ? count : '-'}
                          </td>
                        )
                      })}
                      <td className="p-1 text-right font-mono font-bold text-slate-950 bg-amber-50/40">
                        {card.totalPairs}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-200 text-black border-t-2 border-black font-bold">
                    <td colSpan={8} className="border-r border-black p-1 text-right uppercase tracking-wider text-[9px]">
                      Total {group.corridaName}:
                    </td>
                    {group.sizes.map((sz) => (
                      <td
                        key={sz}
                        className="border-r border-black p-1 text-center font-mono font-black bg-sky-100"
                      >
                        {group.sizeTotals[sz] || 0}
                      </td>
                    ))}
                    <td className="p-1 text-right font-mono font-black text-xs bg-amber-200">
                      {group.totalPairs}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        ))}

        {/* Resumen Final de la Hoja y Firmas */}
        <div className="mt-6 pt-3 border-t-2 border-black flex flex-wrap justify-between items-end gap-6">
          <div className="flex gap-8 text-[10px]">
            <div>
              <div className="border-b border-black w-44 pb-0.5 text-center font-semibold text-slate-800">
                {schedule.supervisorName || 'Jefe de Planta'}
              </div>
              <div className="text-[9px] text-center text-slate-600 uppercase pt-1">
                Supervisor de Producción
              </div>
            </div>
            <div>
              <div className="border-b border-black w-44 pb-0.5 text-center font-semibold text-slate-800">
                &nbsp;
              </div>
              <div className="text-[9px] text-center text-slate-600 uppercase pt-1">
                Control de Calidad
              </div>
            </div>
            <div>
              <div className="border-b border-black w-44 pb-0.5 text-center font-semibold text-slate-800">
                &nbsp;
              </div>
              <div className="text-[9px] text-center text-slate-600 uppercase pt-1">
                Embarque / Almacén
              </div>
            </div>
          </div>

          <div className="text-right">
            <span className="text-[10px] uppercase font-bold text-slate-600 mr-2">
              Gran Total Semanal:
            </span>
            <span className="font-mono font-black text-sm text-slate-950 px-2 py-0.5 bg-slate-200 border border-black rounded">
              {grandTotalPairs} PARES
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
