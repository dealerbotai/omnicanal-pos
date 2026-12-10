import { useMemo, type CSSProperties } from 'react'
import { Printer, X } from 'lucide-react'
import type {
  CompanyDynamicConfig,
  TechnicalSheetPartPhotos,
  TechnicalSheetSpecifications
} from '@shared/types/pos-api'

type TechnicalSheetMuestrasPrintSheetProps = {
  company: CompanyDynamicConfig | null
  folio: string
  modelName: string
  projectName: string
  stage: string
  designId: string
  customerRef: string
  colorName: string
  line: string
  lastCode: string
  gender: string
  realizoName: string
  recibioName: string
  notes: string
  photos: TechnicalSheetPartPhotos
  specs: TechnicalSheetSpecifications
  onClose: () => void
}

type RowDef = { label: string; value: string; optional?: boolean }
type CorteRowDef = {
  label: string
  value: string
  proveedor: string
  comentarios: string
  optional?: boolean
}

function specValue(specs: TechnicalSheetSpecifications, path: string): string {
  const parts = path.split('.')
  let current: any = specs
  for (const part of parts) {
    if (current == null) return ''
    current = current[part]
  }
  return current == null ? '' : String(current)
}

function firstSpec(specs: TechnicalSheetSpecifications, paths: string[]): string {
  for (const path of paths) {
    const value = specValue(specs, path)
    if (value.trim()) return value
  }
  return ''
}

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

function cleanCardSpec(raw: string): string {
  const trimmed = String(raw || '').trim()
  if (!trimmed || /^(?:n\/?a|-|—)$/i.test(trimmed)) return ''
  return trimmed
    .replace(/\s+(?:(?:TB|CH|TL)[-\s]*)?(?:DM2?|MTS?|PZA|PAR)\s*(?:\/|X|\s)\s*PAR\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
}

export interface SampleCardSummary {
  estilo: string
  horma: string
  tubo: string
  chinela: string
  tipoSuela: string
}

export function buildSampleCardSummary({
  modelName,
  designId,
  lastCode,
  colorName,
  specs
}: {
  modelName: string
  designId?: string
  lastCode?: string
  colorName?: string
  specs: TechnicalSheetSpecifications
}): SampleCardSummary {
  const estilo = (modelName || designId || '').trim().toUpperCase()
  const horma = (lastCode || '').trim().toUpperCase()
  const piel1 = cleanCardSpec(specValue(specs, 'corte.piel_corte_1'))
  const piel2 = cleanCardSpec(specValue(specs, 'corte.piel_corte_2'))
  const colorClean = cleanCardSpec(colorName || '')

  const tubo = piel1 || colorClean
  const chinela = piel2 || piel1 || colorClean

  const suelaBase = cleanCardSpec(specValue(specs, 'suela_estructura.suela'))
  const suelaColor =
    cleanCardSpec(specValue(specs, 'suela_estructura.cantos')) ||
    cleanCardSpec(specValue(specs, 'suela_estructura.stein'))
  const tipoSuela =
    suelaBase &&
    suelaColor &&
    !suelaBase.includes(',') &&
    !stripAccents(suelaBase).includes(stripAccents(suelaColor))
      ? `${suelaBase}, ${suelaColor}`
      : suelaBase || suelaColor

  return { estilo, horma, tubo, chinela, tipoSuela }
}

export function SampleIdentificationCards({
  company,
  data,
  brandName,
  compact = false
}: {
  company: CompanyDynamicConfig | null
  data: SampleCardSummary
  brandName?: string
  compact?: boolean
}) {
  const gridStyle: CSSProperties = {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: compact ? '3mm' : '4mm',
    marginTop: compact ? '1.5mm' : '2mm'
  }
  const cardStyle: CSSProperties = {
    border: '1.5pt solid #000',
    background: '#fff',
    color: '#000',
    padding: compact ? '4.5mm 5mm 3.5mm 6mm' : '7mm 7mm 5mm 8mm',
    minHeight: compact ? '38mm' : '54mm',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    boxSizing: 'border-box',
    fontFamily: "'Century Gothic', 'Inter Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    fontSize: compact ? '9pt' : '10.5pt',
    lineHeight: 1.42,
    textTransform: 'uppercase'
  }
  const logoWrapStyle: CSSProperties = {
    display: 'flex',
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    marginTop: compact ? '1.5mm' : '2mm',
    minHeight: compact ? '8mm' : '11mm'
  }
  const logoImgStyle: CSSProperties = {
    maxHeight: compact ? '8mm' : '11mm',
    maxWidth: compact ? '22mm' : '28mm',
    objectFit: 'contain'
  }
  const brandStyle: CSSProperties = {
    fontWeight: 900,
    fontSize: compact ? '8.5pt' : '10pt',
    letterSpacing: '0.5px'
  }

  return (
    <div className="ftm-sample-cards-grid" style={gridStyle}>
      {[0, 1].map((idx) => (
        <div key={idx} className="ftm-sample-card" style={cardStyle}>
          <div>
            <div>
              ESTILO: <strong style={{ fontWeight: 800 }}>{data.estilo}</strong>
            </div>
            <div>HORMA: {data.horma}</div>
            <div>TUBO: {data.tubo}</div>
            <div>CHINELA: {data.chinela}</div>
            <div>TIPO DE SUELA: {data.tipoSuela}</div>
          </div>
          <div className="ftm-sample-card-logo-wrap" style={logoWrapStyle}>
            {company?.logoDataUrl ? (
              <img src={company.logoDataUrl} alt="Logo" style={logoImgStyle} />
            ) : (
              <span style={brandStyle}>{brandName || company?.companyName || 'BARRANCA'}</span>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

function PageHeader({
  company,
  brandName,
  printedAt,
  page,
  total
}: {
  company: CompanyDynamicConfig | null
  brandName?: string
  printedAt: string
  page: number
  total: number
}) {
  return (
    <div className="ftm-header">
      <div className="ftm-logo-box">
        {company?.logoDataUrl ? (
          <img src={company.logoDataUrl} alt="Logo" className="ftm-logo" />
        ) : (
          <span className="ftm-logo-text">{brandName || company?.companyName || 'BARRANCA'}</span>
        )}
      </div>
      <div className="ftm-header-main">
        <div className="ftm-header-bar">DISEÑO &amp; DESARROLLO</div>
        <div className="ftm-header-title">FICHA TECNICA MUESTRAS</div>
      </div>
      <div className="ftm-header-right">
        <div className="ftm-header-date">{printedAt}</div>
        <div className="ftm-header-page">Pág.: {page} de {total}</div>
      </div>
    </div>
  )
}

function ComponentTable({ rows, note }: { rows: RowDef[]; note?: string }) {
  const visibleRows = rows.filter((row) => !row.optional || row.value.trim())
  return (
    <table className="ftm-table ftm-compact">
      <thead>
        <tr>
          <th style={{ width: '46%' }}>Componente</th>
          <th>Descripción</th>
        </tr>
      </thead>
      <tbody>
        {visibleRows.map((row, index) => (
          <tr key={`${row.label}-${index}`}>
            <td className="ftm-label-cell">{row.label}</td>
            <td>{row.value}</td>
          </tr>
        ))}
        {note ? (
          <tr>
            <td colSpan={2} className="ftm-empty-note">{note}</td>
          </tr>
        ) : null}
      </tbody>
    </table>
  )
}

export function TechnicalSheetMuestrasPrintSheet({
  company,
  modelName,
  designId,
  colorName,
  gender,
  lastCode,
  realizoName,
  recibioName,
  notes,
  photos,
  specs,
  onClose
}: TechnicalSheetMuestrasPrintSheetProps) {
  const printedAt = useMemo(
    () =>
      new Date().toLocaleDateString('es-MX', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }),
    []
  )

  const corrida = useMemo(() => {
    const preset = company?.sizePresets?.[0]
    if (preset && preset.minSize != null && preset.maxSize != null) {
      return `${preset.minSize} - ${preset.maxSize}`
    }
    if (company?.minSize != null && company?.maxSize != null) {
      return `${company.minSize} - ${company.maxSize}`
    }
    return ''
  }, [company])

  const brandLabel = specValue(specs, 'muestras.marca') || company?.companyName || 'BARRANCA'

  const makeCorteRow = (
    label: string,
    value: string,
    detailKey: string,
    optional = false
  ): CorteRowDef => ({
    label,
    value,
    proveedor: specs.corte_detalle?.[detailKey]?.proveedor || '',
    comentarios: specs.corte_detalle?.[detailKey]?.comentarios || '',
    optional
  })

  const campoRows: RowDef[] = [
    { label: 'ESTILO SISTEMA :', value: designId || '' },
    { label: 'ESTILO MUESTRA :', value: modelName || '' },
    { label: 'COLOR / NOMBRE:', value: colorName || '' },
    { label: 'COMENTARIO', value: notes || '' },
    { label: 'MARCA:', value: brandLabel },
    { label: 'TALLA:', value: specValue(specs, 'muestras.talla') },
    { label: 'GENERO:', value: gender || '' },
    { label: 'HORMA:', value: lastCode || '' },
    { label: 'MOLDURA:', value: specValue(specs, 'muestras.moldura') },
    { label: 'CONSTRUCCIÓN:', value: specValue(specs, 'muestras.construccion') },
    { label: 'CORRIDA:', value: specValue(specs, 'muestras.corrida') || corrida },
    { label: 'SCALLOP:', value: specValue(specs, 'muestras.scallop') },
    { label: 'TACÓN:', value: specValue(specs, 'suela_estructura.tacon') }
  ]

  const corteRows: CorteRowDef[] = [
    makeCorteRow('PIEL CHINELA / CORTE 2', specValue(specs, 'corte.piel_corte_2'), 'piel_corte_2'),
    makeCorteRow('CARNAZA (CHINELA)', specValue(specs, 'corte.carnuza_chinela'), 'carnuza_chinela', true),
    makeCorteRow('PIEL TUBO / CORTE 1', specValue(specs, 'corte.piel_corte_1'), 'piel_corte_1'),
    makeCorteRow('PIEL / SINTÉTICO FONDO', specValue(specs, 'corte.piel_fondo'), 'piel_fondo', true),
    makeCorteRow('PIEL TALÓN / CORTE 3', specValue(specs, 'corte.piel_corte_3'), 'piel_corte_3', true),
    makeCorteRow('PIEL OREJA / CORTE 4', specValue(specs, 'corte.piel_corte_4'), 'piel_corte_4', true),
    makeCorteRow('APLICACIÓN', specValue(specs, 'corte.aplicacion'), 'aplicacion', true),
    makeCorteRow('CIERRE', specValue(specs, 'suela_estructura.cierre'), 'cierre', true),
    makeCorteRow('VIVO', specValue(specs, 'accesorios.vivo'), 'vivo'),
    makeCorteRow('CHINELA FORRO', specValue(specs, 'corte.forro'), 'forro'),
    makeCorteRow('TUBOS FORRO', specValue(specs, 'corte.forro_tubos'), 'forro_tubos', true),
    makeCorteRow('FORRO DE TALÓN', specValue(specs, 'corte.forro_talon'), 'forro_talon', true),
    makeCorteRow('CUBRE CIERRE', specValue(specs, 'corte.cubre_cierre'), 'cubre_cierre', true),
    makeCorteRow('FORRO CUBRE ESPINAZO', specValue(specs, 'corte.forro_cubre_espinazo'), 'forro_cubre_espinazo', true),
    makeCorteRow('CORBATA', specValue(specs, 'corte.corbata'), 'corbata', true),
    makeCorteRow('ENTRETELA TUBOS / CALZADOR', specValue(specs, 'corte.entretela_tubo'), 'entretela_tubo'),
    makeCorteRow('ENTRETELA CHINELA', firstSpec(specs, ['corte.entretela_chinela', 'corte.pellon']), 'entretela_chinela', true),
    makeCorteRow('ENTRETELA TALÓN', specValue(specs, 'corte.entretela_talon'), 'entretela_talon', true),
    makeCorteRow('ENTRETELA °C / SEG', specValue(specs, 'corte.entretela_c_seg'), 'entretela_c_seg', true),
    makeCorteRow('REBAJADO TUBO', specValue(specs, 'corte.rebajado_tubo'), 'rebajado_tubo', true),
    makeCorteRow('REBAJADO CHINELA', specValue(specs, 'corte.rebajado_chinela'), 'rebajado_chinela', true),
    makeCorteRow('REBAJADO TALÓN', specValue(specs, 'corte.rebajado_talon'), 'rebajado_talon', true),
    makeCorteRow('CONTRAFUERTE', specValue(specs, 'suela_estructura.contrafuerte'), 'contrafuerte'),
    makeCorteRow(
      'FORRO PLANT REMOVIBLE',
      firstSpec(specs, ['corte.forro_plantilla', 'empaque.plantilla']),
      'forro_plantilla'
    ),
    makeCorteRow('CINTA DE REFUERZO (CINTILLA)', specValue(specs, 'corte.cintilla'), 'cintilla', true),
    makeCorteRow(
      'RELLENO PLANTA',
      firstSpec(specs, ['corte.relleno_planta', 'empaque.papel_relleno']),
      'relleno_planta'
    )
  ].filter((row) => !row.optional || row.value.trim() || row.proveedor.trim() || row.comentarios.trim())

  const pespunteRows: RowDef[] = [
    { label: 'HILOS ARMADO CHINELA', value: specValue(specs, 'bordados.hilo_bordado_chinela') || '#30' },
    { label: 'HILOS ARMADO TUBO', value: specValue(specs, 'bordados.hilo_bordado_tubo') || '#30' },
    { label: 'HILO ARMADO OREJA', value: specValue(specs, 'bordados.hilo_bordado_oreja') || '#30' },
    { label: 'HILO CERRADO TUBOS', value: specValue(specs, 'bordados.hilo_sobrecostura') || '#0' },
    { label: 'HILO FORRO Y BOBINAS', value: specValue(specs, 'bordados.hilo_armado') || '#8' },
    { label: 'ARMADO FORRO', value: specValue(specs, 'bordados.armado_forro') },
    { label: 'ETIQUETA TEXTIL DER.', value: specValue(specs, 'bordados.etiqueta_textil_der') },
    { label: 'ETIQUETA TEXTIL IZQ.', value: specValue(specs, 'bordados.etiqueta_textil_izq'), optional: true },
    { label: 'REFUERZO / OREJA', value: specValue(specs, 'bordados.refuerzo') },
    { label: 'RIBETE', value: specValue(specs, 'accesorios.ribete') },
    { label: 'CIERRE', value: specValue(specs, 'suela_estructura.cierre'), optional: true },
    {
      label: 'FOLEADO TUBO',
      value: firstSpec(specs, ['corte.foleado', 'corte.entretela_chinela', 'corte.pellon'])
    }
  ]

  const bordadoRows: RowDef[] = [
    { label: 'BORDADO TUBO', value: specValue(specs, 'bordados.bordado_tubo') },
    { label: 'HILO BORDADO TUBO', value: specValue(specs, 'bordados.hilo_bordado_tubo'), optional: true },
    { label: 'LÁSER TUBO', value: specValue(specs, 'bordados.laser_tubo'), optional: true },
    { label: 'BORDADO CHINELA', value: specValue(specs, 'bordados.bordado_chinela') },
    { label: 'HILO BORDADO CHINELA', value: specValue(specs, 'bordados.hilo_bordado_chinela'), optional: true },
    { label: 'BORDADO CALZADOR', value: specValue(specs, 'bordados.bordado_calzador'), optional: true },
    { label: 'HILO BORDADO CALZADOR', value: specValue(specs, 'bordados.hilo_bordado_calzador'), optional: true },
    { label: 'BORDADO OREJA', value: specValue(specs, 'bordados.bordado_oreja'), optional: true },
    { label: 'HILO BORDADO OREJA', value: specValue(specs, 'bordados.hilo_bordado_oreja'), optional: true },
    { label: 'BORDADO LOGO', value: specValue(specs, 'bordados.bordado_logo'), optional: true },
    { label: 'HILO DE LOGO', value: specValue(specs, 'bordados.hilo_logo'), optional: true }
  ]

  const montadoRows: RowDef[] = [
    { label: 'PUNTERA DE PLASTICO', value: specValue(specs, 'suela_estructura.puntera') },
    { label: 'CONTRAFUERTE', value: specValue(specs, 'suela_estructura.contrafuerte'), optional: true },
    { label: 'CASCO', value: specValue(specs, 'suela_estructura.casco') },
    { label: 'PLANTA', value: specValue(specs, 'suela_estructura.planta') },
    { label: 'CAMBRELLÓN', value: specValue(specs, 'suela_estructura.cambrellon'), optional: true },
    { label: 'SUELA', value: specValue(specs, 'suela_estructura.suela') },
    { label: 'TROQUEL / GRABADO SUELA', value: specValue(specs, 'otros.grabado_suela') },
    { label: 'RELLENO WELT(PLANTA)', value: specValue(specs, 'suela_estructura.relleno_welt') },
    { label: 'CERCO', value: specValue(specs, 'suela_estructura.cerco') },
    { label: 'ESPINAZO', value: specValue(specs, 'suela_estructura.espinazo') },
    { label: 'CUBRE ESPINAZO', value: specValue(specs, 'suela_estructura.cubre_espinazo') },
    { label: 'COSTURA / LANDIS', value: specValue(specs, 'suela_estructura.landis'), optional: true },
    { label: 'TACON', value: specValue(specs, 'suela_estructura.tacon'), optional: true },
    { label: 'FIRME', value: specValue(specs, 'suela_estructura.firme') },
    { label: 'HERRADURA', value: specValue(specs, 'suela_estructura.herradura'), optional: true },
    { label: 'PUNTA', value: specValue(specs, 'suela_estructura.punta') },
    { label: 'ACABADO CANTOS', value: specValue(specs, 'suela_estructura.cantos') },
    { label: 'ACABADO PISO', value: specValue(specs, 'suela_estructura.acabado') },
    { label: 'STEIN MESA TACON', value: specValue(specs, 'suela_estructura.stein') },
    { label: 'MESA CERCO', value: specValue(specs, 'suela_estructura.mesa_cerco') },
    { label: 'MESA TACÓN', value: specValue(specs, 'suela_estructura.mesa_tacon') }
  ]

  const adornoRows: RowDef[] = [
    { label: 'ADORNO PIEL / SINT. (ACC 1)', value: specValue(specs, 'accesorios.acc_1') },
    { label: 'ADORNO CHINELA (ACC 2)', value: specValue(specs, 'accesorios.acc_2'), optional: true },
    { label: 'ADORNO TUBO (ACC 3)', value: specValue(specs, 'accesorios.acc_3'), optional: true },
    { label: 'ADORNO SUELA (ACC 4)', value: specValue(specs, 'accesorios.acc_4'), optional: true },
    { label: 'ESTOPEROL', value: specValue(specs, 'accesorios.estoperol'), optional: true },
    { label: 'HERRAJE', value: specValue(specs, 'accesorios.herraje'), optional: true },
    { label: 'SOPORTE TUBO', value: specValue(specs, 'empaque.soporte') },
    {
      label: 'RELLENO CHINELA',
      value: firstSpec(specs, ['empaque.relleno_chinela', 'empaque.papel_relleno'])
    },
    { label: 'BOLSA PARA ENCAJILLAR', value: specValue(specs, 'empaque.bolsa') },
    { label: 'SEPARADOR CAJA', value: specValue(specs, 'empaque.separador_caja') },
    { label: 'CAJA', value: specValue(specs, 'empaque.caja') },
    { label: 'ASADERA', value: specValue(specs, 'empaque.asadera'), optional: true },
    { label: 'PLANTILLA REMOVIBLE', value: specValue(specs, 'empaque.plantilla') },
    { label: 'TRANSFER PLANTILLA', value: specValue(specs, 'empaque.transfer'), optional: true },
    { label: 'ETIQUETA / COLGANTE', value: specValue(specs, 'empaque.colgante') },
    { label: 'PAPEL PARA ENVOLVER', value: specValue(specs, 'empaque.papel_envolver') },
    { label: 'PICTOGRAMA / SERIGRAFÍA', value: specValue(specs, 'empaque.serigrafia'), optional: true },
    { label: 'ADICIONALES', value: specValue(specs, 'empaque.adicionales') }
  ]

  const secondaryPhotos = useMemo(
    () => [
      { label: 'CAÑA / TUBO', src: photos.tubo },
      { label: 'PALA / CHINELA', src: photos.chinela },
      { label: 'TALÓN', src: photos.talon },
      { label: 'SUELA', src: photos.suela },
      ...(photos.other || []).map((src, index) => ({
        label: `ADICIONAL ${index + 1}`,
        src
      }))
    ],
    [photos]
  )

  const loadedSecondaryPhotos = useMemo(
    () => secondaryPhotos.filter((photo) => Boolean(photo.src)),
    [secondaryPhotos]
  )

  const sampleCardData = useMemo(
    () =>
      buildSampleCardSummary({
        modelName,
        designId,
        lastCode,
        colorName,
        specs
      }),
    [modelName, designId, lastCode, colorName, specs]
  )

  return (
    <div className="ftm-overlay fixed inset-0 z-50 overflow-y-auto bg-slate-950/80 p-4">
      <style>{printStyles}</style>

      <div className="ftm-no-print mx-auto mb-4 flex max-w-[860px] flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-900 p-3.5 text-white shadow-2xl">
        <div>
          <div className="text-sm font-bold">Ficha Técnica Muestras · {modelName || 'Sin modelo'}</div>
          <div className="text-[11px] text-slate-300">
            Formato carta vertical · 3 páginas · Diseño &amp; Desarrollo
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold hover:bg-emerald-500"
          >
            <Printer size={15} />
            Imprimir Ahora
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 px-3 py-2 text-xs font-bold hover:bg-slate-800"
          >
            <X size={15} />
            Cerrar
          </button>
        </div>
      </div>

      <div id="printable-muestras">
        <section className="ftm-page">
          <PageHeader company={company} brandName={brandLabel} printedAt={printedAt} page={1} total={3} />

          <div className="ftm-body">
            <div className="ftm-photo">
              {photos.finished ? (
                <img src={photos.finished} alt="Referencia" className="ftm-photo-img" />
              ) : (
                <div className="ftm-photo-empty">FOTO / REFERENCIA</div>
              )}
              <div className="ftm-photo-copy">COPIAR REFERENCIA</div>
            </div>

            <table className="ftm-table ftm-fields">
              <tbody>
                {campoRows.map((row) => {
                  const isRed = row.label === 'COMENTARIO'
                  const isYellow = row.label === 'CORRIDA:'
                  return (
                    <tr key={row.label}>
                      <td className={`ftm-field-label${isRed ? ' ftm-red' : ''}`}>{row.label}</td>
                      <td className={isYellow ? 'ftm-yellow' : ''}>{row.value}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <table className="ftm-table ftm-section">
            <tbody>
              <tr>
                <td className="ftm-vertical" style={{ width: '9mm' }}>CORTE</td>
                <td className="ftm-section-content">
                  <table className="ftm-table ftm-compact">
                    <thead>
                      <tr>
                        <th style={{ width: '34%' }}>Componente</th>
                        <th style={{ width: '30%' }}>Descripción</th>
                        <th style={{ width: '18%' }}>Proveedor</th>
                        <th>Comentarios</th>
                      </tr>
                    </thead>
                    <tbody>
                      {corteRows.map((row) => (
                        <tr key={row.label}>
                          <td className="ftm-label-cell">{row.label}</td>
                          <td>{row.value}</td>
                          <td>{row.proveedor}</td>
                          <td>{row.comentarios}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </td>
              </tr>
            </tbody>
          </table>

          <table className="ftm-table ftm-section ftm-section-pespunte">
            <tbody>
              <tr>
                <td className="ftm-vertical" style={{ width: '9mm' }}>PESPUNTE &amp; PRELIMINARES</td>
                <td className="ftm-section-content" style={{ width: '40%' }}>
                  <ComponentTable rows={pespunteRows} />
                </td>
                <td className="ftm-vertical" style={{ width: '9mm' }}>BORDADO</td>
                <td className="ftm-section-content">
                  <ComponentTable rows={bordadoRows} />
                </td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="ftm-page">
          <PageHeader company={company} brandName={brandLabel} printedAt={printedAt} page={2} total={3} />

          <table className="ftm-table ftm-section ftm-section-montado">
            <tbody>
              <tr>
                <td className="ftm-vertical" style={{ width: '9mm' }}>MONTADO, AVÍOS &amp; ACABADO</td>
                <td className="ftm-section-content" style={{ width: '43%' }}>
                  <ComponentTable rows={montadoRows} />
                </td>
                <td className="ftm-vertical" style={{ width: '9mm' }}>ADORNO</td>
                <td className="ftm-section-content">
                  <ComponentTable rows={adornoRows} />
                </td>
              </tr>
            </tbody>
          </table>

          <table className="ftm-table ftm-notes">
            <tbody>
              <tr>
                <td colSpan={3} className="ftm-bar">NOTAS Y REFERENCIAS DE BORDADO</td>
              </tr>
              <tr>
                <td className="ftm-red ftm-center" style={{ width: '33%' }}>OTRO / SERIGRAFIA TUBO DELANTERO</td>
                <td className="ftm-red ftm-center" style={{ width: '33%' }}>SERIGRAFIA TUBO</td>
                <td className="ftm-red ftm-center">SERIGRAFIA PLANTILLA PIEL</td>
              </tr>
              <tr>
                <td className="ftm-notes-area">
                  {notes || firstSpec(specs, ['otros.serigrafia_tubo_delantero', 'otros.notas'])}
                </td>
                <td className="ftm-notes-area">{specValue(specs, 'empaque.serigrafia')}</td>
                <td className="ftm-notes-area">{specValue(specs, 'empaque.transfer')}</td>
              </tr>
            </tbody>
          </table>

          <table className="ftm-table ftm-signatures">
            <tbody>
              <tr>
                <td colSpan={5} className="ftm-bar">FIRMA Y FECHA POR DEPARTAMENTOS</td>
              </tr>
              <tr className="ftm-sign-header">
                <td>ENTREGA DISEÑO A CORTE</td>
                <td>CORTE</td>
                <td>BORDADO</td>
                <td>PESPUNTE</td>
                <td>MONTADO</td>
              </tr>
              <tr className="ftm-sign-row">
                <td></td>
                <td></td>
                <td></td>
                <td></td>
                <td></td>
              </tr>
              <tr className="ftm-sign-header">
                <td>RIEL</td>
                <td>ADORNO</td>
                <td>CALIDAD</td>
                <td colSpan={2}>FECHA ENTREGADA A DISEÑO</td>
              </tr>
              <tr className="ftm-sign-row">
                <td></td>
                <td></td>
                <td></td>
                <td colSpan={2}></td>
              </tr>
            </tbody>
          </table>

          <table className="ftm-table ftm-signatures">
            <tbody>
              <tr>
                <td colSpan={4} className="ftm-bar">FIRMAS AUTORIZADA LA MUESTRA</td>
              </tr>
              <tr className="ftm-sign-row ftm-sign-names">
                <td>ELABORO: {realizoName || ''}</td>
                <td>JEFE DE DISEÑO{recibioName ? `: ${recibioName}` : ''}</td>
                <td>ING COSTOS</td>
                <td>GERENCIA</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="ftm-page">
          <PageHeader company={company} brandName={brandLabel} printedAt={printedAt} page={3} total={3} />

          <SampleIdentificationCards company={company} brandName={brandLabel} data={sampleCardData} />

          {loadedSecondaryPhotos.length > 0 ? (
            <div className="ftm-photo-grid">
              {loadedSecondaryPhotos.map((photo, index) => (
                <div key={`${photo.label}-${index}`} className="ftm-photo-card">
                  <img src={photo.src} alt={photo.label} />
                  <div className="ftm-photo-card-label">{photo.label}</div>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  )
}

const printStyles = `
  .ftm-overlay { font-family: 'Inter Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
  #printable-muestras {
    width: 215.9mm;
    margin: 0 auto;
    background: #fff;
    color: #111;
    font-family: 'Inter Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    font-size: 7.5pt;
    line-height: 1.15;
    box-shadow: 0 18px 45px rgba(15, 23, 42, 0.28);
  }
  #printable-muestras .ftm-page {
    width: 215.9mm;
    height: 279.4mm;
    box-sizing: border-box;
    padding: 6mm 7mm 8mm;
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 1.6mm;
    page-break-after: always;
    break-after: page;
    background: #fff;
  }
  #printable-muestras .ftm-page:last-child { page-break-after: auto; break-after: auto; }
  #printable-muestras .ftm-header {
    display: grid;
    grid-template-columns: 54mm 1fr 32mm;
    border: 1px solid #111;
    height: 20mm;
  }
  #printable-muestras .ftm-logo-box {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 2mm;
    border-right: 1px solid #111;
  }
  #printable-muestras .ftm-logo { max-width: 46mm; max-height: 16mm; object-fit: contain; }
  #printable-muestras .ftm-logo-text { font-size: 13pt; font-weight: 900; letter-spacing: 0.5px; }
  #printable-muestras .ftm-header-main { display: flex; flex-direction: column; }
  #printable-muestras .ftm-header-bar {
    background: #F8CBAD;
    border-bottom: 1px solid #111;
    text-align: center;
    font-style: italic;
    font-weight: 800;
    font-size: 8.5pt;
    padding: 1.2mm;
    letter-spacing: 0.3px;
  }
  #printable-muestras .ftm-header-title {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    font-style: italic;
    font-weight: 900;
    font-size: 13pt;
    letter-spacing: 0.2px;
  }
  #printable-muestras .ftm-header-right {
    border-left: 1px solid #111;
    display: flex;
    flex-direction: column;
  }
  #printable-muestras .ftm-header-date {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 7pt;
    border-bottom: 1px solid #111;
  }
  #printable-muestras .ftm-header-page {
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 7pt;
    font-style: italic;
    font-weight: 700;
    padding: 1mm;
  }
  #printable-muestras .ftm-body { display: grid; grid-template-columns: 1fr 82mm; gap: 1.5mm; }
  #printable-muestras .ftm-photo {
    border: 1px solid #111;
    position: relative;
    min-height: 52mm;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  #printable-muestras .ftm-photo-img { max-width: 100%; max-height: 52mm; object-fit: contain; }
  #printable-muestras .ftm-photo-empty { color: #9ca3af; font-size: 8pt; letter-spacing: 1px; }
  #printable-muestras .ftm-photo-copy {
    position: absolute;
    bottom: 1mm;
    width: 100%;
    text-align: center;
    color: #e11d48;
    font-weight: 800;
    font-size: 8pt;
  }
  #printable-muestras .ftm-photo-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 3mm;
    margin-top: 1mm;
  }
  #printable-muestras .ftm-photo-card {
    border: 1px solid #111;
    padding: 1.5mm;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1mm;
  }
  #printable-muestras .ftm-photo-card img {
    width: 100%;
    height: 44mm;
    object-fit: contain;
  }
  #printable-muestras .ftm-photo-card-empty {
    height: 52mm;
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #9ca3af;
    font-size: 8pt;
    letter-spacing: 1px;
  }
  #printable-muestras .ftm-photo-card-label {
    text-align: center;
    font-size: 7pt;
    font-weight: 800;
    font-style: italic;
  }
  #printable-muestras .ftm-fields { height: 52mm; }
  #printable-muestras .ftm-fields tr { height: calc(52mm / 13); }
  #printable-muestras .ftm-field-label { width: 38%; font-weight: 800; font-style: italic; }
  #printable-muestras .ftm-table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }
  #printable-muestras .ftm-table td,
  #printable-muestras .ftm-table th {
    border: 1px solid #111;
    padding: 0.55mm 1.2mm;
    font-size: 7pt;
    vertical-align: middle;
    overflow-wrap: break-word;
  }
  #printable-muestras .ftm-table th {
    background: #F8CBAD;
    font-style: italic;
    font-weight: 800;
    text-align: center;
    font-size: 7.5pt;
  }
  #printable-muestras .ftm-label-cell { font-weight: 800; font-style: italic; }
  #printable-muestras .ftm-red { color: #e11d48; font-weight: 800; }
  #printable-muestras .ftm-yellow { background: #ffff00; }
  #printable-muestras .ftm-center { text-align: center; }
  #printable-muestras .ftm-section { margin-top: 0.6mm; }
  #printable-muestras .ftm-section-content { padding: 0; vertical-align: top; }
  #printable-muestras .ftm-section-content > .ftm-table td,
  #printable-muestras .ftm-section-content > .ftm-table th { border-top: 0; }
  #printable-muestras .ftm-section-content > .ftm-table tr:first-child th { border-top: 0; }
  #printable-muestras .ftm-vertical {
    background: #F8CBAD;
    font-weight: 900;
    font-size: 7.5pt;
    text-align: center;
    vertical-align: middle;
    padding: 0.5mm !important;
    writing-mode: vertical-rl;
    transform: rotate(180deg);
    white-space: nowrap;
    letter-spacing: 0.3px;
  }
  #printable-muestras .ftm-notes { margin-top: 0.6mm; }
  #printable-muestras .ftm-bar {
    background: #F8CBAD;
    text-align: center;
    font-style: italic;
    font-weight: 800;
    font-size: 8pt;
    padding: 1mm !important;
  }
  #printable-muestras .ftm-notes-area { height: 28mm; vertical-align: top; }
  #printable-muestras .ftm-signatures { margin-top: 0.6mm; }
  #printable-muestras .ftm-sign-header td {
    text-align: center;
    font-style: italic;
    font-weight: 800;
    font-size: 7pt;
  }
  #printable-muestras .ftm-sign-row td { height: 8mm; }
  #printable-muestras .ftm-sign-names td {
    height: 13mm;
    vertical-align: bottom;
    text-align: center;
    font-weight: 700;
    font-size: 7pt;
  }
  #printable-muestras .ftm-empty-note { text-align: center; color: #9ca3af; font-size: 6.5pt; }
  #printable-muestras .ftm-compact td,
  #printable-muestras .ftm-compact th { font-size: 6.8pt; }

  @media print {
    @page { size: letter portrait; margin: 0; }
    html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
    body * { visibility: hidden !important; }
    .ftm-overlay,
    #printable-muestras,
    #printable-muestras * { visibility: visible !important; }
    .ftm-overlay {
      position: static !important;
      display: block !important;
      inset: auto !important;
      padding: 0 !important;
      margin: 0 !important;
      overflow: visible !important;
      background: #fff !important;
      height: auto !important;
      max-height: none !important;
    }
    .ftm-no-print { display: none !important; }
    #printable-muestras {
      position: absolute !important;
      left: 0 !important;
      top: 0 !important;
      width: 215.9mm !important;
      max-height: none !important;
      margin: 0 !important;
      padding: 0 !important;
      border: 0 !important;
      border-radius: 0 !important;
      box-shadow: none !important;
      overflow: visible !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    #printable-muestras .ftm-page {
      width: 215.9mm !important;
      height: 279.4mm !important;
      min-height: 279.4mm !important;
      margin: 0 !important;
      padding: 6mm 7mm 8mm !important;
      border: 0 !important;
      box-shadow: none !important;
      overflow: hidden !important;
      page-break-after: always;
      break-after: page;
    }
    #printable-muestras .ftm-page:last-child { page-break-after: auto; break-after: auto; }
    #printable-muestras tr { break-inside: avoid; page-break-inside: avoid; }
  }
`
