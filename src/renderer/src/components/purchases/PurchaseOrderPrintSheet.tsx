// Tallas de calzado avanzando por medios puntos: 10, 10.5 (10½), 11, 11.5 (11½) ... 32
export const SIZES_HALF_STEPS_10_TO_32: string[] = []
for (let s = 10; s <= 32; s += 0.5) {
  SIZES_HALF_STEPS_10_TO_32.push(Number.isInteger(s) ? String(s) : s.toFixed(1))
}

export function formatShoeSize(sz: string | number | null | undefined): string {
  if (sz === null || sz === undefined) return ''
  const str = String(sz).trim()
  if (str.endsWith('.5')) {
    return `${str.slice(0, -2)}½`
  }
  return str
}

export const SIZES_10_TO_32 = Array.from({ length: 23 }, (_, i) => String(10 + i))

export type MatrixOrderRow = {
  key: string
  marca: string
  tipo: string
  estilo: string
  color: string
  corte: string
  suela: string
  cajas: number
  tallas: Record<string, number> // talla ('10'..'32') -> pares por caja
  totalPares: number
  precioSD: number
  descPorPar: number
  precioCD: number
  importe: number
  sizeRange?: string
}

const fmtNum = (n: number) =>
  (Number(n) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function formatShortEsDate(iso?: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return iso
  const months = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
  const day = String(d.getDate()).padStart(2, '0')
  const mon = months[d.getMonth()]
  const yr = String(d.getFullYear()).slice(-2)
  return `${day}-${mon}-${yr}`
}

/**
 * Convierte las partidas (`order.items`) de un pedido en renglones matriciales por corrida
 * listos para imprimirse en el formato oficial de Zapatería La Vencedora.
 */
export function buildMatrixRowsFromOrder(order: any): MatrixOrderRow[] {
  const items: any[] = order?.items || []
  const map = new Map<string, MatrixOrderRow>()

  for (const it of items) {
    let sm: any = null
    if (it.notes && typeof it.notes === 'string' && it.notes.trim().startsWith('{')) {
      try {
        sm = JSON.parse(it.notes)
      } catch {
        sm = null
      }
    }
    let prodMeta: any = null
    if (it.productMeta && typeof it.productMeta === 'string' && it.productMeta.trim().startsWith('{')) {
      try {
        prodMeta = JSON.parse(it.productMeta)
      } catch {
        prodMeta = null
      }
    }

    const marca = sm?.marca || it.labelLine || prodMeta?.marca || prodMeta?.brand || 'General'
    const tipo = sm?.tipo || it.labelSubline || prodMeta?.tipo || 'Calzado'
    const estilo = sm?.estilo || it.styleCode || prodMeta?.estilo || it.sku || '—'
    const color = sm?.color || it.color || prodMeta?.colorCor || '—'
    const corte = sm?.corte || it.materialUpper || prodMeta?.corte || '—'
    const suela = sm?.suela || it.materialSole || prodMeta?.suelaMaterial || it.materialLining || '—'
    const cajas = Number(sm?.cajas ?? it.packSize ?? 1) || 1
    const precioSD = Number(sm?.precioSD ?? it.unitCost ?? 0) || 0
    const qty = Number(it.quantity) || 0
    const lineDisc = Number(it.discountAmount) || 0
    const descPorPar =
      sm?.descPorPar != null
        ? Number(sm.descPorPar)
        : qty > 0
          ? Math.round((lineDisc / qty) * 100) / 100
          : 0
    const precioCD = Math.max(0, Math.round((precioSD - descPorPar) * 100) / 100)

    const rawSize = String(sm?.size ?? it.size ?? '').trim()
    const numSize = parseFloat(rawSize)
    const sizeCol = !isNaN(numSize) ? (numSize % 1 === 0 ? String(numSize) : numSize.toFixed(1)) : rawSize

    const rowKey =
      sm?.rowKey ||
      `${it.productId || estilo}__${color}__${cajas}__${precioSD}__${descPorPar}__${sm?.sizeRange || it.sizeRange || ''}`

    let row = map.get(rowKey)
    if (!row) {
      row = {
        key: rowKey,
        marca,
        tipo,
        estilo,
        color,
        corte,
        suela,
        cajas,
        tallas: {},
        totalPares: 0,
        precioSD,
        descPorPar,
        precioCD,
        importe: 0,
        sizeRange: sm?.sizeRange || it.sizeRange || ''
      }
      map.set(rowKey, row)
    }

    const pairsPerBox =
      sm?.pairsPerBox != null
        ? Number(sm.pairsPerBox)
        : cajas > 0
          ? Math.round((qty / cajas) * 100) / 100
          : qty

    if (sizeCol) {
      row.tallas[sizeCol] = (row.tallas[sizeCol] || 0) + pairsPerBox
    }
    row.totalPares += qty
    row.importe = Math.round(row.totalPares * row.precioCD * 100) / 100
  }

  return Array.from(map.values())
}

export function PurchaseOrderPrintSheet({ order }: { order: any }) {
  if (!order) return null

  let orderMeta: any = null
  if (order.meta && typeof order.meta === 'string' && order.meta.trim().startsWith('{')) {
    try {
      orderMeta = JSON.parse(order.meta)
    } catch {
      orderMeta = null
    }
  }

  const matrixRows = buildMatrixRowsFromOrder(order)

  // Insertar fila separadora en blanco cuando cambia la corrida (igual que en Ped_Nova Kids PDF)
  const displayRows: (MatrixOrderRow | null)[] = []
  for (let i = 0; i < matrixRows.length; i++) {
    const curr = matrixRows[i]
    const prev = i > 0 ? matrixRows[i - 1] : null
    if (
      prev &&
      ((curr.sizeRange && prev.sizeRange && curr.sizeRange !== prev.sizeRange) ||
        curr.precioSD !== prev.precioSD)
    ) {
      displayRows.push(null)
    }
    displayRows.push(curr)
  }

  // Rellenar hasta al menos 24 renglones para conservar la retícula oficial impresa
  const MIN_GRID_ROWS = 24
  while (displayRows.length < MIN_GRID_ROWS) {
    displayRows.push(null)
  }

  const grandTotalPares = matrixRows.reduce((acc, r) => acc + r.totalPares, 0)
  const grandTotalImporte = matrixRows.reduce((acc, r) => acc + r.importe, 0)

  const supplierCode = order.supplierCode || 'S/C'
  const supplierName = (order.supplierName || 'Sin proveedor').replace(/\s*\(Nova Kids\)\s*/i, '')
  const supplierEmail = order.supplierEmail || ''
  const supplierAddress = order.supplierAddress || ''
  const supplierPhone = order.supplierPhone || ''

  const folioDisplay = String(order.orderNumber || '1').replace(/^OC0*/, '') || order.orderNumber
  const fechaDisplay = orderMeta?.fechaImpresion || formatShortEsDate(order.expectedAt || order.createdAt)
  const hojaDisplay = orderMeta?.hoja || '1/1'
  const tipoPedido = orderMeta?.tipoPedido || 'Cajas'
  const tipoNumeracion = orderMeta?.tipoNumeracion || '10 a 30'

  return (
    <div className="po-print-sheet bg-white text-black font-sans text-[10px] leading-tight p-4 select-text">
      <style>{`
        @media print {
          @page {
            size: landscape;
            margin: 6mm;
          }
          body * {
            visibility: hidden !important;
          }
          .po-print-modal-root,
          .po-print-modal-root * {
            visibility: visible !important;
          }
          .po-print-modal-root {
            position: fixed !important;
            inset: 0 !important;
            background: #ffffff !important;
            z-index: 99999 !important;
            padding: 0 !important;
            margin: 0 !important;
            overflow: visible !important;
          }
          .po-no-print {
            display: none !important;
          }
          .po-print-sheet {
            width: 100% !important;
            max-width: none !important;
            box-shadow: none !important;
            padding: 0 !important;
          }
        }
        .po-table {
          border-collapse: collapse;
          width: 100%;
          table-layout: fixed;
        }
        .po-table th,
        .po-table td {
          border: 1px solid #111;
          padding: 1px 2px;
          font-size: 9.5px;
          line-height: 1.15;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
      `}</style>

      {/* Cabecera Superior */}
      <div className="grid grid-cols-12 gap-2 items-end mb-1">
        {/* Columna Izquierda: Sello Confianza + Tipo de pedido */}
        <div className="col-span-3 flex flex-col justify-between">
          <div className="flex items-center gap-2 mb-1 pl-2">
            <div className="border border-stone-400 px-2 py-1 rounded bg-stone-50 text-center">
              <div className="text-[7px] uppercase tracking-widest text-stone-500 font-bold">
                garantía · comodidad · calidad
              </div>
              <div className="bg-red-800 text-white text-[10px] font-bold px-2 py-0.5 mt-0.5 tracking-wide">
                confianza
              </div>
            </div>
          </div>
          <div className="border-2 border-black flex items-center justify-between px-2 py-0.5 text-[10px]">
            <span className="font-semibold">Tipo de pedido:</span>
            <span className="font-bold">{tipoPedido}</span>
          </div>
        </div>

        {/* Columna Central y Derecha: Zapatería La Vencedora */}
        <div className="col-span-9">
          <div className="text-center pb-0.5">
            <div className="text-[11px] font-bold tracking-wider uppercase text-stone-700">zapatería</div>
            <div
              className="text-2xl font-black italic tracking-tight text-red-700"
              style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}
            >
              La Vencedora
            </div>
            <div className="text-[10px] font-semibold text-blue-800 -mt-1">Vence y Convence</div>
          </div>
          <div className="border-t-2 border-red-800 pt-1 flex justify-between text-[9px]">
            <div>
              <div className="font-bold">Avenida Maria Morelos y Pavón No.92, Barrio de Ahuateno.</div>
              <div className="font-bold">
                Tel. y Fax: (231) 312 1364, E-Mail: lavencedora_compras@hotmail.com
              </div>
              <div className="font-bold">Nextel: 222 829 8515 ID:42*588180*1</div>
              <div className="font-bold">Teziutlán, Pue.</div>
            </div>
            <div className="text-right">
              <div className="font-bold">Nevado de Toluca 414 Col.Piletas</div>
              <div className="font-bold">Tel.: (477) 7 62 51 30</div>
              <div className="font-bold">León, Gto.</div>
            </div>
          </div>
        </div>
      </div>

      {/* Segunda Fila: Recuadro Sello, Datos del Proveedor y Folio del Pedido */}
      <div className="grid grid-cols-12 gap-2 mb-1.5 items-stretch">
        <div className="col-span-3 border-2 border-black min-h-[46px]" />

        <div className="col-span-7 border-2 border-black px-2 py-1 flex flex-col justify-between text-[10px]">
          <div className="flex justify-between gap-2">
            <div>
              <span className="font-semibold">Proveedor: </span>
              <span className="font-bold">
                [ {supplierCode} ] {supplierName}
              </span>
            </div>
            <div>
              <span className="font-semibold">E-Mail: </span>
              <span>{supplierEmail}</span>
            </div>
          </div>
          <div>
            <span className="font-semibold">Dirección: </span>
            <span>{supplierAddress}</span>
          </div>
          <div>
            <span className="font-semibold">Telefono: </span>
            <span>{supplierPhone}</span>
          </div>
        </div>

        <div className="col-span-2 border-2 border-black flex flex-col justify-between text-[10px]">
          <div className="border-b border-black px-1.5 py-0.5 text-center font-black text-sm">
            Pedido No. {folioDisplay}
          </div>
          <div className="border-b border-black px-1.5 py-0.5 flex justify-between">
            <span>Fecha:</span>
            <span className="font-semibold">{fechaDisplay}</span>
          </div>
          <div className="px-1.5 py-0.5 flex justify-between">
            <span>Hoja:</span>
            <span className="font-semibold">{hojaDisplay}</span>
          </div>
        </div>
      </div>

      {/* Tabla Matricial de Corridas (10 a 32) */}
      <table className="po-table">
        <colgroup>
          <col style={{ width: '4.8%' }} /> {/* Marca */}
          <col style={{ width: '4.5%' }} /> {/* Tipo */}
          <col style={{ width: '3.4%' }} /> {/* Estilo */}
          <col style={{ width: '9.5%' }} /> {/* Color */}
          <col style={{ width: '7.5%' }} /> {/* Corte */}
          <col style={{ width: '3.6%' }} /> {/* Suela */}
          <col style={{ width: '2.0%' }} /> {/* Cajas */}
          {SIZES_10_TO_32.map((s) => (
            <col key={s} style={{ width: '1.8%' }} />
          ))}
          <col style={{ width: '3.5%' }} /> {/* Total pares */}
          <col style={{ width: '4.2%' }} /> {/* Precio S/D */}
          <col style={{ width: '3.4%' }} /> {/* Desc $ */}
          <col style={{ width: '4.2%' }} /> {/* Precio C/D */}
          <col style={{ width: '6.0%' }} /> {/* Importe */}
        </colgroup>
        <thead>
          <tr className="bg-stone-100 font-semibold text-center">
            <th rowSpan={2}>Marca</th>
            <th rowSpan={2}>Tipo</th>
            <th rowSpan={2}>Estilo</th>
            <th rowSpan={2}>Color</th>
            <th rowSpan={2}>Corte</th>
            <th rowSpan={2}>Suela</th>
            <th rowSpan={2} className="p-0">
              <div
                style={{
                  writingMode: 'vertical-rl',
                  transform: 'rotate(180deg)',
                  margin: '0 auto',
                  fontSize: '8.5px'
                }}
              >
                Cajas
              </div>
            </th>
            <th colSpan={7} className="text-left px-1">
              Tipo de numeración: <span className="font-bold">{tipoNumeracion}</span>
            </th>
            <th colSpan={16} className="text-center">
              Numeración [ Pares por Caja ]
            </th>
            <th rowSpan={2}>
              Total
              <br />
              pares
            </th>
            <th rowSpan={2}>
              Precio
              <br />
              S/D
            </th>
            <th rowSpan={2}>
              Desc
              <br />$
            </th>
            <th rowSpan={2}>
              Precio
              <br />
              C/D
            </th>
            <th rowSpan={2}>Importe</th>
          </tr>
          <tr className="bg-stone-50 font-semibold text-center">
            {SIZES_10_TO_32.map((s) => (
              <th key={s} className="text-center font-mono text-[8.5px]">
                {s}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {displayRows.map((r, idx) => {
            if (!r) {
              return (
                <tr key={`empty-${idx}`} className="h-[15px]">
                  <td>&nbsp;</td>
                  <td />
                  <td />
                  <td />
                  <td />
                  <td />
                  <td />
                  {SIZES_10_TO_32.map((s) => (
                    <td key={s} />
                  ))}
                  <td />
                  <td />
                  <td />
                  <td />
                  <td />
                </tr>
              )
            }
            return (
              <tr key={r.key + '-' + idx} className="h-[15px]">
                <td className="text-[8.5px]">{r.marca}</td>
                <td className="text-[8px]">{r.tipo}</td>
                <td className="text-center font-semibold">{r.estilo}</td>
                <td className="text-[8.5px]">{r.color}</td>
                <td className="text-[8.5px]">{r.corte}</td>
                <td className="text-center">{r.suela}</td>
                <td className="text-center font-semibold">{r.cajas}</td>
                {SIZES_10_TO_32.map((s) => {
                  const v = r.tallas[s]
                  return (
                    <td key={s} className="text-center font-mono font-semibold">
                      {v ? v : ''}
                    </td>
                  )
                })}
                <td className="text-center font-bold">{r.totalPares}</td>
                <td className="text-right font-mono">{fmtNum(r.precioSD)}</td>
                <td className="text-right font-mono">{fmtNum(r.descPorPar)}</td>
                <td className="text-right font-mono font-semibold">{fmtNum(r.precioCD)}</td>
                <td className="text-right font-mono font-bold">{fmtNum(r.importe)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>

      {/* Pie de Tabla: Observaciones y Totales */}
      <div className="grid grid-cols-12 items-start pt-1.5 pb-1 text-[10px]">
        <div className="col-span-9 pr-4">
          <span className="font-bold mr-2">Observaciones:</span>
          <span>
            {order.notes ||
              'Para entregar el pedido favor de comunicarse con recepción de almacén en días y horarios establecidos.'}
          </span>
        </div>
        <div className="col-span-1 text-center font-bold text-[11px]">{grandTotalPares}</div>
        <div className="col-span-2 text-right font-black text-[11px]">${fmtNum(grandTotalImporte)}</div>
      </div>

      <div className="border border-black text-center py-0.5 text-[9.5px] font-medium">
        De ser posible, si cuenta con un correo electronico para recibir pedidos, informarlo al correo:
        lavencedora_compras@hotmail.com
      </div>
    </div>
  )
}
