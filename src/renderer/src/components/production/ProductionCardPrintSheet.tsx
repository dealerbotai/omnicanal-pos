import { useEffect, useState } from 'react'
import { Printer, X, CheckCircle2, Layers, Users } from 'lucide-react'
import { SIZES_HALF_STEPS_10_TO_32, formatShoeSize } from '../purchases/PurchaseOrderPrintSheet'
import { code128Bars } from '@shared/lib/barcode'
import type { ProductionCardRow, ProductionDepartmentStage, CompanyDynamicConfig } from '@shared/types/pos-api'

export const PRODUCTION_DEPARTMENTS: {
  key: ProductionDepartmentStage
  code: string
  label: string
  shortLabel: string
  description: string
}[] = [
  {
    key: 'corte',
    code: '01-COR',
    label: '1. CORTE Y SUAJADO',
    shortLabel: 'Corte',
    description: 'Troquelado de piel/sintético y habilitado de forro'
  },
  {
    key: 'pespunte',
    code: '02-PES',
    label: '2. PESPUNTE Y COSTURA',
    shortLabel: 'Pespunte',
    description: 'Armado de chinela, doblillado y costura de tiras'
  },
  {
    key: 'montado',
    code: '03-MON',
    label: '3. MONTADO DE HORMA',
    shortLabel: 'Montado',
    description: 'Fijación de planta, centrado y montado en horma'
  },
  {
    key: 'ensuelado',
    code: '04-ENS',
    label: '4. ENSUELADO Y PEGADO',
    shortLabel: 'Ensuelado',
    description: 'Cardado, halogenado, pegamento PU y prensado de suela'
  },
  {
    key: 'adorno_empaque',
    code: '05-ADO',
    label: '5. ADORNO Y EMPAQUE',
    shortLabel: 'Adorno/Empaque',
    description: 'Limpieza, flameado, plantilla, revisión de calidad y encajillado'
  }
]

function SingleProductionCardSheet({
  card,
  index,
  total,
  companyCfg
}: {
  card: ProductionCardRow
  index: number
  total: number
  companyCfg?: CompanyDynamicConfig | null
}) {
  const geo = code128Bars(card.barcode || card.folio, 1.5, 34)

  const breakdown = card.customersBreakdown || []
  const activeSizes = Object.keys(card.tallas || {})
    .filter((s) => (Number(card.tallas?.[s]) || 0) > 0)
    .sort((a, b) => Number(a) - Number(b))

  const minSize = activeSizes.length > 0 ? Math.floor(Number(activeSizes[0])) : 12
  const maxSize = activeSizes.length > 0 ? Math.ceil(Number(activeSizes[activeSizes.length - 1])) : 26
  const sheetSizes: string[] = []
  for (let s = Math.max(10, minSize); s <= Math.min(32, maxSize); s += 0.5) {
    sheetSizes.push(Number.isInteger(s) ? String(s) : s.toFixed(1))
  }

  return (
    <div className="prod-card-sheet bg-white text-black border-2 border-black p-4 mb-6 font-sans text-[11px] leading-tight break-inside-avoid">
      {/* Encabezado Principal de la Tarjeta Viajera */}
      <div className="grid grid-cols-12 gap-2 border-b-2 border-black pb-2 mb-2 items-center">
        <div className="col-span-4 flex items-center gap-2">
          {companyCfg?.logoDataUrl && (
            <img
              src={companyCfg.logoDataUrl}
              alt="Logo"
              className="h-10 w-auto max-w-[80px] object-contain border border-black p-0.5 bg-white shrink-0"
            />
          )}
          <div>
            <div className="inline-block bg-black text-white font-extrabold text-[9px] uppercase tracking-widest px-1.5 py-0.5 mb-0.5">
              TARJETA VIAJERA DE PRODUCCIÓN
            </div>
            <div className="text-sm font-black tracking-tight uppercase">
              {companyCfg?.legalName || companyCfg?.companyName || 'ESKINBOOTS'} · {card.marca || 'PLANTA'}
            </div>
            <div className="text-[9px] font-semibold text-neutral-700">
              Control de Piso por Departamentos · {card.estilo} {card.modelo}
            </div>
          </div>
        </div>

        <div className="col-span-4 text-center border-x-2 border-black px-2">
          <div className="text-[9px] font-bold uppercase tracking-wider text-neutral-600">
            SEMANA LABORAL PROGRAMADA
          </div>
          <div className="text-sm font-black uppercase">{card.weekCode}</div>
          <div className="text-[10px] font-semibold">{card.weekLabel}</div>
          {card.workOrderFolio && (
            <div className="mt-0.5 inline-block border border-black px-2 py-0.5 text-[10px] font-extrabold bg-neutral-100">
              ORDEN DE PRODUCCIÓN: {card.workOrderFolio}
            </div>
          )}
        </div>

        <div className="col-span-4 flex flex-col items-end justify-center">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase">FOLIO TARJETA:</span>
            <span className="text-lg font-black font-mono border-2 border-black px-2 py-0.5 bg-neutral-100">
              {card.folio}
            </span>
          </div>
          <svg
            width={geo.width}
            height={geo.height}
            viewBox={`0 0 ${geo.width} ${geo.height}`}
            className="mt-1 max-w-[200px] h-7"
          >
            {geo.bars.map((b, i) => (
              <rect key={i} x={b.x} y={0} width={b.width} height={geo.height} fill="#000" />
            ))}
          </svg>
          <div className="text-[9px] font-mono text-neutral-600">
            Tarjeta {index + 1} de {total} · Prioridad: {card.priority.toUpperCase()}
          </div>
        </div>
      </div>

      {/* Ficha Técnica del Modelo y Materiales */}
      <div className="grid grid-cols-12 gap-2 mb-2.5">
        <div className="col-span-7 border-2 border-black p-2">
          <div className="text-[9px] font-extrabold uppercase tracking-wider bg-neutral-200 px-1.5 py-0.5 mb-1.5 border-b border-black">
            ESPECIFICACIÓN DEL MODELO CONSOLIDADO (1 LÍNEA DE MODELO = 1 TARJETA)
          </div>
          <div className="grid grid-cols-3 gap-y-1.5 gap-x-2 text-[11px]">
            <div>
              <span className="text-[9px] font-bold uppercase text-neutral-600 block">MARCA / LÍNEA:</span>
              <span className="font-bold">{card.marca}</span>
            </div>
            <div>
              <span className="text-[9px] font-bold uppercase text-neutral-600 block">ESTILO / CÓDIGO:</span>
              <span className="font-black text-sm">{card.estilo}</span>
            </div>
            <div>
              <span className="text-[9px] font-bold uppercase text-neutral-600 block">MODELO:</span>
              <span className="font-bold">{card.modelo}</span>
            </div>
            <div className="col-span-2">
              <span className="text-[9px] font-bold uppercase text-neutral-600 block">COLOR / COMBINACIÓN:</span>
              <span className="font-extrabold">{card.color}</span>
            </div>
            <div>
              <span className="text-[9px] font-bold uppercase text-neutral-600 block">HORMA / CORRIDA:</span>
              <span className="font-bold">
                {card.horma || 'Estándar'} ({card.corrida})
              </span>
            </div>
          </div>
        </div>

        <div className="col-span-5 border-2 border-black p-2">
          <div className="text-[9px] font-extrabold uppercase tracking-wider bg-neutral-200 px-1.5 py-0.5 mb-1.5 border-b border-black">
            INSUMOS Y MATERIALES DE FABRICACIÓN (ALMACÉN INSUMOS)
          </div>
          <div className="space-y-1 text-[11px]">
            <div className="flex justify-between border-b border-dotted border-neutral-400 pb-0.5">
              <span className="font-bold uppercase text-[9.5px] text-neutral-700">1. CORTE / PIEL:</span>
              <span className="font-extrabold">{card.materialCorte}</span>
            </div>
            <div className="flex justify-between border-b border-dotted border-neutral-400 pb-0.5">
              <span className="font-bold uppercase text-[9.5px] text-neutral-700">2. FORRO / PLANTA:</span>
              <span className="font-bold">{card.materialForro}</span>
            </div>
            <div className="flex justify-between border-b border-dotted border-neutral-400 pb-0.5">
              <span className="font-bold uppercase text-[9.5px] text-neutral-700">3. SUELA:</span>
              <span className="font-extrabold">{card.materialSuela}</span>
            </div>
            <div className="flex justify-between pt-0.5">
              <span className="font-bold uppercase text-[9.5px] text-neutral-700">PEDIDOS ORIGEN:</span>
              <span className="font-mono font-bold text-[10px]">
                {card.sourceOrdersFolios || card.orderFolio}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Matriz Consolidada de Puntos (Tallas 10 a 32) */}
      <div className="border-2 border-black mb-2.5">
        <div className="flex items-center justify-between bg-neutral-900 text-white px-2 py-1 text-[10px] font-extrabold uppercase">
          <span>
            CORRIDA TOTAL DE PUNTOS A PRODUCIR DE ESTE MODELO (PUNTOS ACTIVOS:{' '}
            {activeSizes.map(formatShoeSize).join(', ')})
          </span>
          <span>
            LOTES / CAJAS: {card.lotesCount} · TOTAL A FABRICAR: {card.totalPairs} PARES
          </span>
        </div>
        <table className="w-full border-collapse table-fixed text-center">
          <thead>
            <tr className="bg-neutral-100">
              <th className="border border-black text-[9px] font-extrabold w-16 py-1">PUNTO</th>
              {sheetSizes.map((sz) => {
                const hasQty = (Number(card.tallas?.[sz]) || 0) > 0
                return (
                  <th
                    key={sz}
                    className={`border border-black text-[9px] py-0.5 ${
                      hasQty ? 'font-black bg-neutral-200 text-black' : 'font-normal text-neutral-400'
                    }`}
                  >
                    {formatShoeSize(sz)}
                  </th>
                )
              })}
              <th className="border border-black text-[9px] font-extrabold w-14 py-1 bg-neutral-200">
                LOTES
              </th>
              <th className="border border-black text-[9px] font-extrabold w-16 py-1 bg-neutral-300">
                PARES
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-black font-extrabold text-[9.5px] py-1.5 bg-neutral-50">
                PARES
              </td>
              {sheetSizes.map((sz) => {
                const val = Number(card.tallas?.[sz]) || 0
                return (
                  <td
                    key={sz}
                    className={`border border-black text-[10.5px] py-1.5 font-mono ${
                      val > 0 ? 'font-black text-black bg-amber-50/60' : 'text-neutral-300'
                    }`}
                  >
                    {val > 0 ? val : '·'}
                  </td>
                )
              })}
              <td className="border border-black font-black text-xs font-mono bg-neutral-100">
                {card.lotesCount}
              </td>
              <td className="border border-black font-black text-sm font-mono bg-neutral-200">
                {card.totalPairs}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Desglose por Cliente / Pedido (Cuando varios pedidos de distintos clientes piden el mismo modelo en los mismos o diferentes puntos) */}
      {breakdown.length > 0 && (
        <div className="border border-black mb-2.5 p-1.5 bg-neutral-50">
          <div className="text-[9px] font-extrabold uppercase tracking-wider mb-1 flex items-center justify-between">
            <span>
              DESGLOSE DE PARTIDAS POR CLIENTE QUE INTEGRAN ESTA TARJETA DE MODELO ({breakdown.length}{' '}
              {breakdown.length === 1 ? 'PARTIDA' : 'PARTIDAS DE PEDIDOS'})
            </span>
            <span>ASIGNACIÓN PARA EMPAQUE Y EMBARQUE</span>
          </div>
          <table className="w-full border-collapse text-[9.5px]">
            <thead>
              <tr className="bg-neutral-200 text-left">
                <th className="border border-black px-1.5 py-0.5 w-24">FOLIO PEDIDO</th>
                <th className="border border-black px-1.5 py-0.5">CLIENTE SOLICITANTE</th>
                <th className="border border-black px-1.5 py-0.5 w-28">DESTINO</th>
                <th className="border border-black px-1.5 py-0.5">DISTRIBUCIÓN DE PUNTOS PEDIDOS</th>
                <th className="border border-black px-1.5 py-0.5 w-14 text-center">LOTES</th>
                <th className="border border-black px-1.5 py-0.5 w-16 text-right">PARES</th>
              </tr>
            </thead>
            <tbody>
              {breakdown.map((b, idx) => {
                const pointsStr = Object.entries(b.tallas || {})
                  .filter(([, q]) => Number(q) > 0)
                  .map(([sz, q]) => `Pto ${sz}: ${q}p`)
                  .join(' · ')
                return (
                  <tr key={`${b.orderItemId}-${idx}`}>
                    <td className="border border-black px-1.5 py-0.5 font-mono font-bold">
                      {b.orderFolio}
                    </td>
                    <td className="border border-black px-1.5 py-0.5 font-bold">{b.customerName}</td>
                    <td className="border border-black px-1.5 py-0.5">{b.customerCity || '—'}</td>
                    <td className="border border-black px-1.5 py-0.5 font-mono">{pointsStr}</td>
                    <td className="border border-black px-1.5 py-0.5 text-center font-mono font-bold">
                      {b.lotesCount}
                    </td>
                    <td className="border border-black px-1.5 py-0.5 text-right font-mono font-extrabold">
                      {b.totalPairs}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Talones / Cupones de Control para las 5 Áreas de Producción */}
      <div className="border-t-2 border-dashed border-black pt-2">
        <div className="text-[9px] font-extrabold uppercase tracking-wider mb-1.5 flex items-center justify-between">
          <span>
            RUTA Y TALONES DE CONTROL POR ÁREAS DE PRODUCCIÓN — FOLIO: {card.folio}
          </span>
          <span>FIRMA DE OPERARIO, FECHA Y PARES ENTREGADOS POR DEPARTAMENTO</span>
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {PRODUCTION_DEPARTMENTS.map((dept) => (
            <div key={dept.key} className="border-2 border-black p-1.5 flex flex-col justify-between min-h-[92px]">
              <div>
                <div className="flex items-center justify-between bg-neutral-200 px-1 py-0.5 border-b border-black mb-1">
                  <span className="text-[8.5px] font-black">{dept.shortLabel.toUpperCase()}</span>
                  <span className="text-[8px] font-mono font-bold">{card.folio}</span>
                </div>
                <div className="text-[8px] text-neutral-700 leading-tight mb-1">
                  Est. <strong>{card.estilo}</strong> · {card.color.slice(0, 18)}
                </div>
                <div className="text-[8.5px] font-bold">
                  Meta: <span className="font-mono">{card.totalPairs} pares</span> ({card.lotesCount}{' '}
                  lotes)
                </div>
              </div>

              <div className="space-y-1 mt-2 text-[8px] text-neutral-700">
                <div className="border-b border-black pb-0.5">Operario: ________________</div>
                <div className="flex justify-between">
                  <span>Fecha: ____/____</span>
                  <span>Pares OK: _____</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {card.notes && (
        <div className="mt-1.5 text-[9px] text-neutral-700 border border-neutral-400 px-2 py-0.5">
          <strong>OBSERVACIONES DE PLANTA:</strong> {card.notes}
        </div>
      )}
    </div>
  )
}

export function ProductionCardPrintSheet({
  cards,
  title,
  onClose,
  onMarkPrinted
}: {
  cards: ProductionCardRow[]
  title?: string
  onClose: () => void
  onMarkPrinted?: (cardIds: string[]) => void
}) {
  const [marked, setMarked] = useState(false)
  const [companyCfg, setCompanyCfg] = useState<CompanyDynamicConfig | null>(null)

  useEffect(() => {
    window.posApi?.system?.getCompanyConfig?.({ tenantId: cards[0]?.tenantId || 'eskinboots' })
      .then((cfg) => {
        if (cfg) setCompanyCfg(cfg)
      })
      .catch((err) => console.error('Error loading companyConfig for cards print:', err))
  }, [cards])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!cards || cards.length === 0) return null

  const totalPairs = cards.reduce((acc, c) => acc + c.totalPairs, 0)

  function handlePrint() {
    if (onMarkPrinted && !marked) {
      onMarkPrinted(cards.map((c) => c.id))
      setMarked(true)
    }
    window.print()
  }

  return (
    <div className="prod-print-modal-root fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm overflow-y-auto p-4 sm:p-6">
      <style>{`
        @media print {
          @page {
            size: landscape;
            margin: 6mm;
          }
          body * {
            visibility: hidden !important;
          }
          .prod-print-modal-root,
          .prod-print-modal-root * {
            visibility: visible !important;
          }
          .prod-print-modal-root {
            position: absolute !important;
            inset: 0 !important;
            background: #ffffff !important;
            padding: 0 !important;
            margin: 0 !important;
            overflow: visible !important;
          }
          .prod-no-print {
            display: none !important;
          }
          .prod-card-sheet {
            page-break-after: always;
            break-after: page;
            margin-bottom: 0 !important;
          }
          .prod-card-sheet:last-child {
            page-break-after: auto;
            break-after: auto;
          }
        }
      `}</style>

      {/* Barra de Herramientas de Vista Previa (No se imprime) */}
      <div className="prod-no-print max-w-6xl mx-auto mb-4 bg-slate-900 text-white border border-slate-700 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-xl">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
            <Layers size={20} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <span>{title || 'Impresión Oficial de Tarjetas de Producción'}</span>
              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-xs font-mono">
                {cards.length} {cards.length === 1 ? 'Tarjeta' : 'Tarjetas'} · {totalPairs} Pares
              </span>
            </h3>
            <p className="text-xs text-slate-300 flex items-center gap-1.5">
              <Users size={12} className="text-cyan-400" />
              <span>
                Cada tarjeta consolida 1 línea de modelo (con todos sus puntos sumados) y contiene los
                talones con folio para Corte, Pespunte, Montado, Ensuelado y Adorno/Empaque.
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {marked && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 bg-emerald-950/60 border border-emerald-700 px-2.5 py-1 rounded-lg">
              <CheckCircle2 size={14} /> Folios registrados para impresión
            </span>
          )}
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-colors cursor-pointer shadow"
          >
            <Printer size={15} />
            <span>Imprimir Tarjetas de Producción ({cards.length})</span>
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

      {/* Contenedor de Hojas de Tarjetas */}
      <div className="max-w-6xl mx-auto">
        {cards.map((card, idx) => (
          <SingleProductionCardSheet
            key={card.id}
            card={card}
            index={idx}
            total={cards.length}
            companyCfg={companyCfg}
          />
        ))}
      </div>
    </div>
  )
}
