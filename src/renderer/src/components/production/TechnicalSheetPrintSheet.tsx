import { useMemo, type ReactNode } from 'react'
import { Printer, X } from 'lucide-react'
import type {
  CompanyDynamicConfig,
  TechnicalSheetPartPhotos,
  TechnicalSheetSpecifications,
  TechnicalSheetBomItem,
  TechnicalSheetIndirectCostItem,
  TechnicalSheetLaborItem,
  MaterialExplosionReport
} from '@shared/types/pos-api'
import { money } from '../../lib/helpers'
import { SampleIdentificationCards, buildSampleCardSummary } from './TechnicalSheetMuestrasPrintSheet'

type TechnicalSheetPrintSheetProps = {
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
  bomItems: TechnicalSheetBomItem[]
  laborItems: TechnicalSheetLaborItem[]
  indirectCostItems: TechnicalSheetIndirectCostItem[]
  totalCostPerPair: number
  totalLaborCostPerPair: number
  totalIndirectCostPerPair: number
  totalCombinedCostPerPair: number
  explosionReport: MaterialExplosionReport | null
  onClose: () => void
  mode?: 'full' | 'costs'
}

const BOOT_COMPONENTS = [
  { name: 'Tubo / Caña', paths: ['corte.piel_corte_1'], detailPaths: ['corte.entretela_tubo', 'corte.rebajado_tubo'] },
  { name: 'Chinela / Pala', paths: ['corte.piel_corte_2', 'corte.carnuza_chinela'], detailPaths: ['corte.rebajado_chinela'] },
  { name: 'Laterales', paths: ['corte.piel_corte_3'], detailPaths: ['corte.rebajado_talon'] },
  { name: 'Oreja / Lengüeta', paths: ['corte.piel_corte_4'] },
  { name: 'Forro interior', paths: ['corte.forro'] },
  { name: 'Bordado de caña', paths: ['bordados.bordado_tubo'], detailPaths: ['bordados.hilo_bordado_tubo'] },
  { name: 'Bordado de chinela / pala', paths: ['bordados.bordado_chinela'], detailPaths: ['bordados.hilo_bordado_chinela'] },
  { name: 'Bordado de calzador', paths: ['bordados.bordado_calzador'] },
  { name: 'Bordado de oreja', paths: ['bordados.bordado_oreja'] },
  { name: 'Bordado de logo', paths: ['bordados.bordado_logo'], detailPaths: ['bordados.hilo_logo'] },
  { name: 'Hilos de armado y sobrecostura', paths: ['bordados.hilo_armado', 'bordados.hilo_sobrecostura'] },
  { name: 'Vivo / ribete / pespunte', paths: ['accesorios.vivo', 'accesorios.ribete'] },
  { name: 'Estoperol / tachuelas (studs)', paths: ['accesorios.estoperol'] },
  { name: 'Herraje / hebillas / arnés', paths: ['accesorios.herraje'] },
  { name: 'Accesorio western 1', paths: ['accesorios.acc_1'] },
  { name: 'Accesorio western 2', paths: ['accesorios.acc_2'] },
  { name: 'Accesorio western 3', paths: ['accesorios.acc_3'] },
  { name: 'Accesorio western 4', paths: ['accesorios.acc_4'] },
  { name: 'Puntera / casco', paths: ['suela_estructura.puntera', 'suela_estructura.casco'] },
  { name: 'Contrafuerte', paths: ['suela_estructura.contrafuerte'] },
  { name: 'Cambrellón', paths: ['suela_estructura.cambrellon'] },
  { name: 'Herradura', paths: ['suela_estructura.herradura'] },
  { name: 'Suela', paths: ['suela_estructura.suela'] },
  { name: 'Tacón', paths: ['suela_estructura.tacon'] },
  { name: 'Planta', paths: ['suela_estructura.planta'] },
  { name: 'Plantilla', paths: ['empaque.plantilla'] },
  { name: 'Acabado / cierre', paths: ['suela_estructura.acabado', 'suela_estructura.cierre'] },
  { name: 'Grabado de suela', paths: ['otros.grabado_suela'] },
  { name: 'Barranca / fabricante', paths: ['otros.barranca'] }
]

const SPEC_FIELDS: { path: string; label: string }[] = [
  { path: 'corte.cintilla', label: 'Cintilla' },
  { path: 'corte.carnuza_chinela', label: 'Carnuza (Chinela)' },
  { path: 'corte.forro', label: 'Forro' },
  { path: 'corte.piel_corte_1', label: 'Piel - Corte 1' },
  { path: 'corte.piel_corte_2', label: 'Piel - Corte 2' },
  { path: 'corte.piel_corte_3', label: 'Piel - Corte 3' },
  { path: 'corte.piel_corte_4', label: 'Piel - Corte 4' },
  { path: 'corte.entretela_tubo', label: 'Entretela Tubo' },
  { path: 'corte.entretela_chinela', label: 'Entretela Chinela' },
  { path: 'corte.entretela_talon', label: 'Entretela Talón' },
  { path: 'corte.rebajado_tubo', label: 'Rebajado Tubo' },
  { path: 'corte.rebajado_chinela', label: 'Rebajado Chinela' },
  { path: 'corte.rebajado_talon', label: 'Rebajado Talón' },
  { path: 'bordados.bordado_tubo', label: 'Bordado Tubo' },
  { path: 'bordados.bordado_chinela', label: 'Bordado Chinela' },
  { path: 'bordados.bordado_calzador', label: 'Bordado Calzador' },
  { path: 'bordados.bordado_oreja', label: 'Bordado Oreja' },
  { path: 'bordados.bordado_logo', label: 'Bordado Logo' },
  { path: 'bordados.hilo_bordado_tubo', label: 'Hilo Bordado Tubo' },
  { path: 'bordados.hilo_bordado_chinela', label: 'Hilo Bordado Chinela' },
  { path: 'bordados.hilo_bordado_calzador', label: 'Hilo Bordado Calzador' },
  { path: 'bordados.hilo_bordado_oreja', label: 'Hilo Bordado Oreja' },
  { path: 'bordados.hilo_logo', label: 'Hilo Logo' },
  { path: 'bordados.hilo_armado', label: 'Hilo Armado' },
  { path: 'bordados.hilo_sobrecostura', label: 'Hilo Sobrecostura' },
  { path: 'accesorios.vivo', label: 'Vivo' },
  { path: 'accesorios.ribete', label: 'Ribete' },
  { path: 'accesorios.estoperol', label: 'Estoperol' },
  { path: 'accesorios.herraje', label: 'Herraje' },
  { path: 'accesorios.acc_1', label: 'Accesorio 1' },
  { path: 'accesorios.acc_2', label: 'Accesorio 2' },
  { path: 'accesorios.acc_3', label: 'Accesorio 3' },
  { path: 'accesorios.acc_4', label: 'Accesorio 4' },
  { path: 'suela_estructura.puntera', label: 'Puntera' },
  { path: 'suela_estructura.planta', label: 'Planta' },
  { path: 'suela_estructura.contrafuerte', label: 'Contrafuerte' },
  { path: 'suela_estructura.casco', label: 'Casco' },
  { path: 'suela_estructura.suela', label: 'Suela' },
  { path: 'suela_estructura.cambrellon', label: 'Cambrellón' },
  { path: 'suela_estructura.cerco', label: 'Cerco' },
  { path: 'suela_estructura.herradura', label: 'Herradura' },
  { path: 'suela_estructura.landis', label: 'Landis' },
  { path: 'suela_estructura.espinazo', label: 'Espinazo' },
  { path: 'suela_estructura.firme', label: 'Firme' },
  { path: 'suela_estructura.tacon', label: 'Tacón' },
  { path: 'suela_estructura.stein', label: 'Stein' },
  { path: 'suela_estructura.acabado', label: 'Acabado' },
  { path: 'suela_estructura.cierre', label: 'Cierre' },
  { path: 'suela_estructura.cantos', label: 'Cantos' },
  { path: 'empaque.plantilla', label: 'Plantilla' },
  { path: 'empaque.transfer', label: 'Transfer' },
  { path: 'empaque.caja', label: 'Caja' },
  { path: 'empaque.serigrafia', label: 'Serigrafía' },
  { path: 'empaque.bolsa', label: 'Bolsa' },
  { path: 'empaque.soporte', label: 'Soporte' },
  { path: 'empaque.asadera', label: 'Asadera' },
  { path: 'empaque.papel_relleno', label: 'Papel Relleno' },
  { path: 'empaque.colgante', label: 'Colgante' },
  { path: 'otros.grabado_suela', label: 'Grabado Suela' },
  { path: 'otros.barranca', label: 'Barranca' },
  { path: 'otros.notas', label: 'Notas de especificación' }
]

function pickSpec(specs: TechnicalSheetSpecifications, paths: string[]): string {
  const values: string[] = []
  for (const path of paths) {
    const value = path.split('.').reduce<unknown>((acc, key) => (acc as Record<string, unknown> | undefined)?.[key], specs)
    if (typeof value === 'string' && value.trim() && !values.includes(value.trim())) values.push(value.trim())
  }
  return values.join(' · ')
}

function SheetHeader({
  company,
  folio,
  modelName,
  line,
  page,
  totalPages
}: {
  company: CompanyDynamicConfig | null
  folio: string
  modelName: string
  line: string
  page: number
  totalPages: number
}) {
  return (
    <>
      <div className="tsf-letterhead">
        <div className="tsf-letterhead-left">
          {company?.logoDataUrl ? <img className="tsf-logo" src={company.logoDataUrl} alt="Logo" /> : null}
          <div>
            <div className="tsf-brand-name">{company?.companyName || 'NOMBRE DE EMPRESA'}</div>
            <div className="tsf-brand-head">{company?.letterheadHeader || 'FABRICACIÓN Y DISTRIBUCIÓN DE CALZADO'}</div>
            <div className="tsf-brand-sub">
              {company?.letterheadSubheader || 'Especificaciones técnicas de producto'}
            </div>
            {company?.slogan ? <div className="tsf-brand-sub">{company.slogan}</div> : null}
          </div>
        </div>
        <div className="tsf-letterhead-right">
          <strong>RFC: {company?.taxId || '—'}</strong>
          <span>{company?.addressLine1 || ''}</span>
          <span>{company?.cityState || ''}</span>
          <span>Tel: {company?.phonePrimary || ''}</span>
        </div>
      </div>
      <div className="tsf-titlebar">
        <div className="tsf-titlebar-title">
          <div>FICHA TECNO</div>
          <div>DESCRIPTIVA</div>
        </div>
        <div className="tsf-titlebar-ref">
          <strong>{folio || 'FT-SIN-FOLIO'}</strong>
          <span>{line || modelName || '—'}</span>
          <span>DISEÑO, ESPECIFICACIONES Y COSTOS POR PAR</span>
          <span>{company?.website || ''}</span>
        </div>
        <div className="tsf-titlebar-model">
          <span>ESTILO / MODELO</span>
          <strong>{modelName || '—'}</strong>
          <span>PÁGINA {page} DE {totalPages}</span>
        </div>
      </div>
    </>
  )
}

function SheetFooter({
  company,
  folio,
  page,
  totalPages
}: {
  company: CompanyDynamicConfig | null
  folio: string
  page: number
  totalPages: number
}) {
  return (
    <div className="tsf-footer">
      <div>
        <strong>
          {company?.legalName || company?.companyName || 'Empresa'} · RFC {company?.taxId || '—'} · {folio || 'FT-SIN-FOLIO'}
        </strong>
        <span>{company?.letterheadFooter || 'Documentación técnica generada por Omnicanal ERP.'}</span>
      </div>
      <div className="tsf-footer-ref">
        <span>{company?.companyName || ''}</span>
        <strong>Pag. {page} / {totalPages}</strong>
      </div>
    </div>
  )
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <div className="tsf-section-title">{children}</div>
}

export function TechnicalSheetPrintSheet({
  company,
  folio,
  modelName,
  projectName,
  stage,
  designId,
  customerRef,
  colorName,
  line,
  lastCode,
  gender,
  realizoName,
  recibioName,
  notes,
  photos,
  specs,
  bomItems,
  laborItems,
  indirectCostItems,
  totalCostPerPair,
  totalLaborCostPerPair,
  totalIndirectCostPerPair,
  totalCombinedCostPerPair,
  explosionReport,
  onClose,
  mode = 'full'
}: TechnicalSheetPrintSheetProps) {
  const isCostSheet = mode === 'costs'
  const sizes = useMemo(() => {
    const hasSizeConfig = Boolean(
      (company?.sizePresets?.length ?? 0) > 0 || company?.minSize != null || company?.maxSize != null
    )
    if (!hasSizeConfig) return []
    const range =
      company?.sizePresets?.[0] ||
      {
        minSize: company?.minSize ?? 0,
        maxSize: company?.maxSize ?? 0,
        allowHalfSizes: company?.allowHalfSizes ?? false
      }
    const result: string[] = []
    for (let size = range.minSize; size <= range.maxSize; size += 1) {
      result.push(String(size))
      if (range.allowHalfSizes && size < range.maxSize) result.push(`${size}.5`)
    }
    return result.slice(0, 24)
  }, [company])

  const capturedSpecRows = useMemo(
    () =>
      SPEC_FIELDS.map((field) => ({ label: field.label, value: pickSpec(specs, [field.path]) })).filter(
        (row) => row.value
      ),
    [specs]
  )

  const totalPages = explosionReport ? 5 : 4

  const componentRows = useMemo(
    () =>
      BOOT_COMPONENTS.map((component) => ({
        name: component.name,
        value: pickSpec(specs, component.paths) || '—',
        detail: pickSpec(specs, component.detailPaths || []) || ''
      })),
    [specs]
  )

  const modelBadges = [
    { label: 'ESTILO', value: line || '—' },
    { label: 'HORMA / PUNTA', value: lastCode || '—' },
    { label: 'TACÓN', value: pickSpec(specs, ['suela_estructura.tacon']) || '—' },
    { label: 'COLOR / ACABADO', value: colorName || '—' },
    { label: 'GÉNERO', value: gender || '—' },
    { label: 'ETAPA', value: stage || '—' }
  ]

  const generalRows = [
    ['ESTILO / TIPO', line || '—'],
    ['PIEL PRINCIPAL / TUBO', pickSpec(specs, ['corte.piel_corte_1']) || '—'],
    ['PIEL LATERAL / CHINELA', pickSpec(specs, ['corte.piel_corte_2', 'corte.carnuza_chinela']) || '—'],
    ['COLOR / ACABADO', colorName || '—'],
    ['FORRO INTERIOR', pickSpec(specs, ['corte.forro']) || '—'],
    ['HORMA / PUNTA', lastCode || '—'],
    ['TIPO DE TACÓN', pickSpec(specs, ['suela_estructura.tacon']) || '—'],
    ['SUELA', pickSpec(specs, ['suela_estructura.suela']) || '—'],
    ['CIERRE', pickSpec(specs, ['suela_estructura.cierre']) || '—'],
    ['MARCA', company?.companyName || '—'],
    ['COLECCIÓN', projectName || '—'],
    ['CLIENTE / REF.', customerRef || '—']
  ]

  const descriptionRows = [
    ['DESCRIPCIÓN COMERCIAL', notes || pickSpec(specs, ['otros.notas']) || '—'],
    ['COLECCIÓN / TEMPORADA', projectName || '—'],
    ['CLIENTE / REFERENCIA', customerRef || '—'],
    ['ID DE DISEÑO', designId || '—']
  ]

  const qualityRows = [
    ['CALIBRE Y REBAJADO', pickSpec(specs, ['corte.rebajado_tubo', 'corte.rebajado_chinela', 'corte.rebajado_talon']) || '—'],
    ['ENTRETELAS', pickSpec(specs, ['corte.entretela_tubo', 'corte.entretela_chinela', 'corte.entretela_talon']) || '—'],
    ['HILOS Y COSTURAS', pickSpec(specs, ['bordados.hilo_armado', 'bordados.hilo_sobrecostura', 'bordados.hilo_logo']) || '—'],
    ['BORDADOS', pickSpec(specs, ['bordados.bordado_tubo', 'bordados.bordado_chinela', 'bordados.bordado_oreja', 'bordados.bordado_logo']) || '—'],
    ['HERRAJES Y CIERRE', pickSpec(specs, ['accesorios.herraje', 'suela_estructura.cierre', 'accesorios.acc_1', 'accesorios.acc_2']) || '—'],
    ['SUELA Y TACÓN', pickSpec(specs, ['suela_estructura.suela', 'suela_estructura.tacon', 'suela_estructura.herradura']) || '—'],
    ['PLANTILLA Y EMPAQUE', pickSpec(specs, ['empaque.plantilla', 'empaque.caja', 'empaque.bolsa']) || '—']
  ]

  const photoList = [
    { label: 'PRODUCTO TERMINADO', src: photos.finished },
    { label: 'CAÑA / TUBO', src: photos.tubo },
    { label: 'PALA / CHINELA', src: photos.chinela },
    { label: 'TALÓN', src: photos.talon },
    { label: 'SUELA', src: photos.suela }
  ].filter((photo) => Boolean(photo.src))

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

  const printStyles = `
    .tsf-overlay { font-family: 'Inter Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
    #printable-technical-sheet {
      width: 215.9mm;
      margin: 0 auto;
      background: #fff;
      color: #1f2937;
      font-family: 'Inter Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 8pt;
      line-height: 1.25;
      box-shadow: 0 18px 45px rgba(15, 23, 42, 0.28);
    }
    #printable-technical-sheet .tsf-page {
      width: 215.9mm;
      height: 279.4mm;
      box-sizing: border-box;
      padding: 7mm 9mm 11mm;
      position: relative;
      display: flex;
      flex-direction: column;
      break-after: page;
      page-break-after: always;
      background: #fff;
    }
    #printable-technical-sheet .tsf-page:last-child { break-after: auto; page-break-after: auto; }
    #printable-technical-sheet .tsf-letterhead {
      display: flex;
      justify-content: space-between;
      gap: 4mm;
      border-bottom: 2px solid #0f3d37;
      padding-bottom: 2mm;
    }
    #printable-technical-sheet .tsf-letterhead-left { display: flex; align-items: center; gap: 3mm; max-width: 66%; }
    #printable-technical-sheet .tsf-logo { max-width: 24mm; max-height: 16mm; object-fit: contain; }
    #printable-technical-sheet .tsf-brand-name { font-size: 12pt; font-weight: 800; color: #0f3d37; text-transform: uppercase; line-height: 1.05; }
    #printable-technical-sheet .tsf-brand-head { font-size: 8pt; font-weight: 700; color: #365149; margin-top: 1mm; }
    #printable-technical-sheet .tsf-brand-sub { font-size: 7pt; color: #5b6b60; }
    #printable-technical-sheet .tsf-letterhead-right { text-align: right; font-size: 7pt; color: #365149; display: flex; flex-direction: column; }
    #printable-technical-sheet .tsf-letterhead-right strong { color: #0f3d37; font-size: 8pt; }
    #printable-technical-sheet .tsf-titlebar {
      display: grid;
      grid-template-columns: 1fr 1.3fr 0.9fr;
      border: 1px solid #0f3d37;
      border-top: 0;
      background: #e4f0ed;
    }
    #printable-technical-sheet .tsf-titlebar > div { padding: 2.5mm 3mm; }
    #printable-technical-sheet .tsf-titlebar > div + div { border-left: 1px solid #a9c5c1; }
    #printable-technical-sheet .tsf-titlebar-title { font-size: 19pt; font-weight: 800; color: #0f3d37; line-height: 0.95; letter-spacing: -0.5px; }
    #printable-technical-sheet .tsf-titlebar-ref { display: flex; flex-direction: column; gap: 1px; font-size: 7.5pt; color: #365149; }
    #printable-technical-sheet .tsf-titlebar-ref strong { font-size: 12pt; color: #0f3d37; }
    #printable-technical-sheet .tsf-titlebar-model { display: flex; flex-direction: column; gap: 1px; align-items: flex-end; text-align: right; font-size: 7pt; color: #365149; }
    #printable-technical-sheet .tsf-titlebar-model strong { font-size: 11pt; color: #0f3d37; }
    #printable-technical-sheet .tsf-content { padding-top: 3mm; }
    #printable-technical-sheet .tsf-section-title {
      background: #0f3d37;
      color: #fff;
      font-size: 8pt;
      font-weight: 700;
      letter-spacing: 0.8px;
      padding: 1.4mm 2mm;
      margin: 2.5mm 0 1.5mm;
    }
    #printable-technical-sheet .tsf-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    #printable-technical-sheet .tsf-table th,
    #printable-technical-sheet .tsf-table td { border: 1px solid #9fb5af; padding: 1.2mm 1.6mm; vertical-align: top; overflow-wrap: break-word; }
    #printable-technical-sheet .tsf-table th { background: #d7e7e3; color: #0f3d37; font-size: 7pt; text-align: left; }
    #printable-technical-sheet .tsf-key { background: #edf4f2; font-weight: 700; color: #0f3d37; width: 24%; }
    #printable-technical-sheet .tsf-compact td,
    #printable-technical-sheet .tsf-compact th { font-size: 7pt; padding: 1mm 1.4mm; }
    #printable-technical-sheet .tsf-muted { color: #5b6b60; }
    #printable-technical-sheet .tsf-profile { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.5mm; margin: 2.5mm 0; }
    #printable-technical-sheet .tsf-profile-item { border: 1px solid #9fb5af; background: #f5faf8; padding: 1.5mm; }
    #printable-technical-sheet .tsf-profile-item span { display: block; font-size: 6.5pt; color: #5b6b60; }
    #printable-technical-sheet .tsf-profile-item strong { display: block; font-size: 8pt; color: #0f3d37; }
    #printable-technical-sheet .tsf-sizes { display: flex; flex-wrap: wrap; gap: 1mm; margin-top: 1.5mm; }
    #printable-technical-sheet .tsf-size { border: 1px solid #9fb5af; padding: 0.8mm 1.5mm; font-size: 7pt; background: #f5faf8; }
    #printable-technical-sheet .tsf-photos { display: flex; gap: 2mm; justify-content: center; align-items: flex-start; margin: 2mm 0; }
    #printable-technical-sheet .tsf-photo { text-align: center; font-size: 6.5pt; color: #5b6b60; }
    #printable-technical-sheet .tsf-photo img { max-width: 32mm; max-height: 26mm; border: 1px solid #c8d6d2; object-fit: contain; }
    #printable-technical-sheet .tsf-features { column-count: 2; column-gap: 4mm; font-size: 7pt; }
    #printable-technical-sheet .tsf-feature { break-inside: avoid; margin-bottom: 1.6mm; }
    #printable-technical-sheet .tsf-feature strong { color: #0f3d37; }
    #printable-technical-sheet .tsf-note { border: 1px solid #9fb5af; background: #f5faf8; padding: 2mm; font-size: 7pt; margin: 2mm 0; }
    #printable-technical-sheet .tsf-signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 12mm; margin-top: 5mm; }
    #printable-technical-sheet .tsf-signature { border-top: 1px solid #1f2937; padding-top: 1.5mm; font-size: 7pt; text-align: center; }
    #printable-technical-sheet .tsf-footer {
      margin-top: auto;
      padding-top: 2mm;
      border-top: 1px solid #0f3d37;
      display: flex;
      justify-content: space-between;
      gap: 4mm;
      font-size: 6.5pt;
      color: #4b5c55;
    }
    #printable-technical-sheet .tsf-footer strong { display: block; color: #0f3d37; }
    #printable-technical-sheet .tsf-footer span { display: block; }
    #printable-technical-sheet .tsf-footer-ref { text-align: right; white-space: nowrap; }
    #printable-technical-sheet .tsf-footer-ref strong { font-size: 9pt; }

    @media print {
      @page { size: letter portrait; margin: 0; }
      html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
      body * { visibility: hidden !important; }
      .tsf-overlay,
      #printable-technical-sheet,
      #printable-technical-sheet * { visibility: visible !important; }
      .tsf-overlay {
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
      .tsf-no-print { display: none !important; }
      #printable-technical-sheet {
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
      #printable-technical-sheet .tsf-page {
        width: 215.9mm !important;
        height: 279.4mm !important;
        min-height: 279.4mm !important;
        margin: 0 !important;
        padding: 7mm 9mm 11mm !important;
        border: 0 !important;
        box-shadow: none !important;
        overflow: hidden !important;
        break-after: page;
        page-break-after: always;
      }
      #printable-technical-sheet .tsf-page:last-child { break-after: auto; page-break-after: auto; }
      #printable-technical-sheet .tsf-feature,
      #printable-technical-sheet tr { break-inside: avoid; page-break-inside: avoid; }
    }
  `

  if (isCostSheet) {
    const printedAt = new Date().toLocaleDateString('es-MX', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    })
    const pairsPerLot = 60
    return (
      <div className="tsf-overlay fixed inset-0 z-50 overflow-y-auto bg-slate-950/80 p-4">
        <style>{printStyles}</style>

        <div className="tsf-no-print mx-auto mb-4 flex max-w-[860px] flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-900 p-3.5 text-white shadow-2xl">
          <div>
            <div className="text-sm font-bold">Hoja de Costos · {modelName || 'Sin modelo'}</div>
            <div className="text-[11px] text-slate-300">
              Formato de impresión carta vertical · 1 página · Costos por par y por lote de {pairsPerLot} pares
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

        <div id="printable-technical-sheet">
          <section className="tsf-page">
            <SheetHeader company={company} folio={folio} modelName={modelName} line={line} totalPages={1} page={1} />
            <div className="tsf-content">
              <SectionTitle>HOJA DE COSTOS POR PAR</SectionTitle>
              <table className="tsf-table tsf-compact">
                <tbody>
                  <tr>
                    <td className="tsf-key">MODELO</td>
                    <td>{modelName || '—'}</td>
                    <td className="tsf-key">FOLIO</td>
                    <td>{folio || '—'}</td>
                  </tr>
                  <tr>
                    <td className="tsf-key">LÍNEA / ESTILO</td>
                    <td>{line || '—'}</td>
                    <td className="tsf-key">COLOR</td>
                    <td>{colorName || '—'}</td>
                  </tr>
                  <tr>
                    <td className="tsf-key">CLIENTE / REF.</td>
                    <td>{customerRef || '—'}</td>
                    <td className="tsf-key">ETAPA</td>
                    <td>{stage || '—'}</td>
                  </tr>
                  <tr>
                    <td className="tsf-key">FECHA DE IMPRESIÓN</td>
                    <td>{printedAt}</td>
                    <td className="tsf-key">PARES POR LOTE</td>
                    <td>{pairsPerLot}</td>
                  </tr>
                </tbody>
              </table>

              <SectionTitle>ESTRUCTURA DE MATERIALES (BOM)</SectionTitle>
              {bomItems.length > 0 ? (
                <table className="tsf-table tsf-compact">
                  <thead>
                    <tr>
                      <th style={{ width: '4%' }}>#</th>
                      <th style={{ width: '11%' }}>CÓDIGO</th>
                      <th style={{ width: '27%' }}>MATERIAL</th>
                      <th style={{ width: '11%' }}>CATEGORÍA</th>
                      <th style={{ width: '9%' }}>CONS./PAR</th>
                      <th style={{ width: '7%' }}>UNIDAD</th>
                      <th style={{ width: '11%' }}>COSTO UNIT.</th>
                      <th style={{ width: '7%' }}>MERMA</th>
                      <th style={{ width: '13%' }}>IMPORTE/PAR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bomItems.map((item, index) => (
                      <tr key={item.id || index}>
                        <td>{index + 1}</td>
                        <td>{item.materialCode}</td>
                        <td>
                          {item.description}
                          {item.notes ? <div className="tsf-muted">{item.notes}</div> : null}
                        </td>
                        <td>{item.category || 'General'}</td>
                        <td>{Number(item.consumptionPerPair || 0).toFixed(2)}</td>
                        <td>{item.unit}</td>
                        <td>{money(item.unitCost)}</td>
                        <td>{Number(item.wastePercentage || 0)}%</td>
                        <td>{money(item.totalCostPerPair)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={8} className="tsf-key" style={{ textAlign: 'right' }}>
                        TOTAL MATERIALES / PAR
                      </td>
                      <td><strong>{money(totalCostPerPair)}</strong></td>
                    </tr>
                  </tfoot>
                </table>
              ) : (
                <div className="tsf-note">No hay materiales registrados en el BOM.</div>
              )}

              <SectionTitle>MANO DE OBRA POR CONCEPTO</SectionTitle>
              {laborItems.length > 0 ? (
                <table className="tsf-table tsf-compact">
                  <thead>
                    <tr>
                      <th style={{ width: '4%' }}>#</th>
                      <th style={{ width: '13%' }}>CLAVE</th>
                      <th style={{ width: '33%' }}>CONCEPTO / OPERACIÓN</th>
                      <th style={{ width: '18%' }}>DEPARTAMENTO</th>
                      <th style={{ width: '14%' }}>COSTO / PAR</th>
                      <th style={{ width: '18%' }}>NOTAS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {laborItems.map((item, index) => (
                      <tr key={item.id || index}>
                        <td>{index + 1}</td>
                        <td>{item.code || `MO-${String(index + 1).padStart(2, '0')}`}</td>
                        <td>{item.concept}</td>
                        <td>{item.department || 'General'}</td>
                        <td>{money(item.costPerPair)}</td>
                        <td>{item.notes || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={4} className="tsf-key" style={{ textAlign: 'right' }}>
                        TOTAL MANO DE OBRA / PAR
                      </td>
                      <td colSpan={2}><strong>{money(totalLaborCostPerPair)}</strong></td>
                    </tr>
                  </tfoot>
                </table>
              ) : (
                <div className="tsf-note">No hay conceptos de mano de obra registrados.</div>
              )}

              <SectionTitle>COSTOS INDIRECTOS</SectionTitle>
              {indirectCostItems.length > 0 ? (
                <table className="tsf-table tsf-compact">
                  <thead>
                    <tr>
                      <th style={{ width: '5%' }}>#</th>
                      <th style={{ width: '45%' }}>CONCEPTO / GASTO</th>
                      <th style={{ width: '32%' }}>NOTAS / JUSTIFICACIÓN</th>
                      <th style={{ width: '18%' }}>COSTO / PAR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {indirectCostItems.map((item, index) => (
                      <tr key={item.id || index}>
                        <td>{index + 1}</td>
                        <td>{item.concept}</td>
                        <td>{item.notes || '—'}</td>
                        <td>{money(item.costPerPair)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3} className="tsf-key" style={{ textAlign: 'right' }}>
                        TOTAL INDIRECTOS / PAR
                      </td>
                      <td><strong>{money(totalIndirectCostPerPair)}</strong></td>
                    </tr>
                  </tfoot>
                </table>
              ) : (
                <div className="tsf-note">No hay costos indirectos registrados.</div>
              )}

              <SectionTitle>RESUMEN DE COSTOS</SectionTitle>
              <table className="tsf-table tsf-compact">
                <thead>
                  <tr>
                    <th>MATERIALES / PAR</th>
                    <th>MANO DE OBRA / PAR</th>
                    <th>INDIRECTOS / PAR</th>
                    <th>COSTO TOTAL / PAR</th>
                    <th>COSTO LOTE ({pairsPerLot} PARES)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{money(totalCostPerPair)}</td>
                    <td>{money(totalLaborCostPerPair)}</td>
                    <td>{money(totalIndirectCostPerPair)}</td>
                    <td><strong>{money(totalCombinedCostPerPair)}</strong></td>
                    <td><strong>{money(totalCombinedCostPerPair * pairsPerLot)}</strong></td>
                  </tr>
                </tbody>
              </table>

              {notes ? (
                <>
                  <SectionTitle>OBSERVACIONES</SectionTitle>
                  <div className="tsf-note">{notes}</div>
                </>
              ) : null}

              <SectionTitle>FIRMAS</SectionTitle>
              <div className="tsf-signatures">
                <div className="tsf-signature">REALIZÓ: {realizoName || '_______________________________'}</div>
                <div className="tsf-signature">AUTORIZÓ COSTO: _______________________________</div>
              </div>
            </div>
            <SheetFooter company={company} folio={folio} totalPages={1} page={1} />
          </section>
        </div>
      </div>
    )
  }

  return (
    <div className="tsf-overlay fixed inset-0 z-50 overflow-y-auto bg-slate-950/80 p-4">
      <style>{printStyles}</style>

      <div className="tsf-no-print mx-auto mb-4 flex max-w-[860px] flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-900 p-3.5 text-white shadow-2xl">
        <div>
          <div className="text-sm font-bold">Ficha Técnica · {modelName || 'Sin modelo'}</div>
          <div className="text-[11px] text-slate-300">
            Formato de impresión carta vertical · {totalPages} páginas · Membrete tomado de Configuración de Identidad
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

      <div id="printable-technical-sheet">
        <section className="tsf-page">
          <SheetHeader company={company} folio={folio} modelName={modelName} line={line} totalPages={totalPages} page={1} />
          <div className="tsf-content">
            <div className="tsf-profile">
              {modelBadges.map((badge) => (
                <div key={badge.label} className="tsf-profile-item">
                  <span>{badge.label}</span>
                  <strong>{badge.value}</strong>
                </div>
              ))}
            </div>

            {sizes.length > 0 ? (
              <div className="tsf-note">
                <strong>TALLAS MEX · CORRIDA CONFIGURADA</strong>
                <div className="tsf-sizes">
                  {sizes.map((size) => (
                    <span key={size} className="tsf-size">
                      {size}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            <SectionTitle>DATOS GENERALES</SectionTitle>
            <table className="tsf-table tsf-compact">
              <tbody>
                {Array.from({ length: Math.ceil(generalRows.length / 2) }).map((_, rowIndex) => (
                  <tr key={rowIndex}>
                    {generalRows.slice(rowIndex * 2, rowIndex * 2 + 2).map(([label, value], columnIndex) => (
                      <FragmentCell key={columnIndex} label={label} value={value} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>

            <SectionTitle>DESCRIPCIÓN DEL MODELO</SectionTitle>
            <table className="tsf-table tsf-compact">
              <tbody>
                {descriptionRows.map(([label, value]) => (
                  <tr key={label}>
                    <td className="tsf-key">{label}</td>
                    <td>{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <SectionTitle>CONTROL DE CALIDAD Y CONSTRUCCIÓN</SectionTitle>
            <table className="tsf-table tsf-compact">
              <tbody>
                {qualityRows.map(([label, value]) => (
                  <tr key={label}>
                    <td className="tsf-key">{label}</td>
                    <td>{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <SheetFooter company={company} folio={folio} totalPages={totalPages} page={1} />
        </section>

        <section className="tsf-page">
          <SheetHeader company={company} folio={folio} modelName={modelName} line={line} totalPages={totalPages} page={2} />
          <div className="tsf-content">
            <SectionTitle>COMPONENTE / ESPECIFICACIÓN / DETALLE</SectionTitle>
            <table className="tsf-table tsf-compact">
              <thead>
                <tr>
                  <th style={{ width: '25%' }}>COMPONENTE</th>
                  <th style={{ width: '35%' }}>ESPECIFICACIÓN</th>
                  <th>DETALLE</th>
                </tr>
              </thead>
              <tbody>
                {componentRows.map((row, index) => (
                  <tr key={`${row.name}-${index}`}>
                    <td>{row.name}</td>
                    <td>{row.value}</td>
                    <td>{row.detail || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <SectionTitle>VISTAS DEL PRODUCTO</SectionTitle>
            <SampleIdentificationCards company={company} data={sampleCardData} compact />
            {photoList.length > 0 ? (
              <div className="tsf-photos">
                {photoList.map((photo) => (
                  <div key={photo.label} className="tsf-photo">
                    <img src={photo.src} alt={photo.label} />
                    <div>{photo.label}</div>
                  </div>
                ))}
              </div>
            ) : null}

            <SectionTitle>DETALLES DE ADORNO Y CONSTRUCCIÓN</SectionTitle>
            <div className="tsf-features">
              <div className="tsf-feature">
                <strong>Bordado de caña y pala.</strong>{' '}
                {pickSpec(specs, ['bordados.bordado_tubo', 'bordados.bordado_chinela']) || 'Sin bordado registrado.'}
              </div>
              <div className="tsf-feature">
                <strong>Hilos y sobrecostura.</strong>{' '}
                {pickSpec(specs, ['bordados.hilo_armado', 'bordados.hilo_sobrecostura']) || 'Sin especificación de hilos.'}
              </div>
              <div className="tsf-feature">
                <strong>Tachuelas, arnés y correas.</strong>{' '}
                {pickSpec(specs, ['accesorios.estoperol', 'accesorios.herraje', 'accesorios.acc_1', 'accesorios.acc_2']) ||
                  'Sin accesorios registrados.'}
              </div>
              <div className="tsf-feature">
                <strong>Horma y punta.</strong> {lastCode || 'Sin horma registrada.'}
              </div>
              <div className="tsf-feature">
                <strong>Tacón y herradura.</strong>{' '}
                {pickSpec(specs, ['suela_estructura.tacon', 'suela_estructura.herradura']) || 'Sin tacón registrado.'}
              </div>
              <div className="tsf-feature">
                <strong>Forro y plantilla.</strong>{' '}
                {pickSpec(specs, ['corte.forro', 'empaque.plantilla']) || 'Sin forro o plantilla registrados.'}
              </div>
            </div>
          </div>
          <SheetFooter company={company} folio={folio} totalPages={totalPages} page={2} />
        </section>

        <section className="tsf-page">
          <SheetHeader company={company} folio={folio} modelName={modelName} line={line} totalPages={totalPages} page={3} />
          <div className="tsf-content">
            <SectionTitle>ESPECIFICACIONES CAPTURADAS</SectionTitle>
            {capturedSpecRows.length > 0 ? (
              <div className="tsf-features">
                {capturedSpecRows.map((row) => (
                  <div key={row.label} className="tsf-feature">
                    <strong>{row.label}:</strong> {row.value}
                  </div>
                ))}
              </div>
            ) : (
              <div className="tsf-note">No hay especificaciones registradas en la ficha.</div>
            )}

            <SectionTitle>ESTRUCTURA DE MATERIALES (BOM)</SectionTitle>
            {bomItems.length > 0 ? (
              <table className="tsf-table tsf-compact">
                <thead>
                  <tr>
                    <th>MATERIAL</th>
                    <th style={{ width: '18%' }}>CANT. / PAR</th>
                    <th style={{ width: '18%' }}>IMPORTE / PAR</th>
                  </tr>
                </thead>
                <tbody>
                  {bomItems.map((item, index) => (
                    <tr key={item.id || index}>
                      <td>
                        {item.description} <span className="tsf-muted">({item.materialCode})</span>
                        <div className="tsf-muted">
                          {[
                            item.category ? `Categoría: ${item.category}` : '',
                            `Costo unit.: ${money(item.unitCost)}`,
                            `Merma: ${Number(item.wastePercentage) || 0}%`,
                            item.notes || ''
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </td>
                      <td>{item.consumptionPerPair.toFixed(2)} {item.unit}</td>
                      <td>{money(item.totalCostPerPair)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="tsf-note">No hay materiales registrados en la estructura BOM de esta ficha.</div>
            )}

            <SectionTitle>FIRMAS DE ACEPTACIÓN</SectionTitle>
            <div className="tsf-signatures">
              <div className="tsf-signature">REALIZÓ: {realizoName || '_______________________________'}</div>
              <div className="tsf-signature">RECIBIÓ: {recibioName || '_______________________________'}</div>
            </div>
          </div>
          <SheetFooter company={company} folio={folio} totalPages={totalPages} page={3} />
        </section>

        <section className="tsf-page">
          <SheetHeader company={company} folio={folio} modelName={modelName} line={line} totalPages={totalPages} page={4} />
          <div className="tsf-content">
            <SectionTitle>COLECCIÓN, CLIENTE Y CANAL</SectionTitle>
            <table className="tsf-table tsf-compact">
              <tbody>
                <tr>
                  <td className="tsf-key">COLECCIÓN / TEMPORADA</td>
                  <td>{projectName || '—'}</td>
                  <td className="tsf-key">CLIENTE / REFERENCIA</td>
                  <td>{customerRef || '—'}</td>
                </tr>
                <tr>
                  <td className="tsf-key">ESTILO</td>
                  <td>{line || '—'}</td>
                  <td className="tsf-key">GÉNERO</td>
                  <td>{gender || '—'}</td>
                </tr>
                <tr>
                  <td className="tsf-key">HORMA / PUNTA</td>
                  <td>{lastCode || '—'}</td>
                  <td className="tsf-key">ETAPA</td>
                  <td>{stage || '—'}</td>
                </tr>
                <tr>
                  <td className="tsf-key">ID DE DISEÑO</td>
                  <td colSpan={3}>{designId || '—'}</td>
                </tr>
                <tr>
                  <td className="tsf-key">DESCRIPCIÓN</td>
                  <td colSpan={3}>{notes || pickSpec(specs, ['otros.notas']) || '—'}</td>
                </tr>
              </tbody>
            </table>

            <SectionTitle>NOTAS CAPTURADAS EN LA FICHA</SectionTitle>
            <div className="tsf-note">
              {notes || pickSpec(specs, ['otros.notas']) || 'Sin notas registradas en la ficha.'}
            </div>

            <SectionTitle>MANO DE OBRA REGISTRADA</SectionTitle>
            {laborItems.length > 0 ? (
              <table className="tsf-table tsf-compact">
                <thead>
                  <tr>
                    <th>CONCEPTO</th>
                    <th style={{ width: '25%' }}>DEPARTAMENTO</th>
                    <th style={{ width: '18%' }}>COSTO / PAR</th>
                  </tr>
                </thead>
                <tbody>
                  {laborItems.map((item, index) => (
                    <tr key={item.id || index}>
                      <td>
                        {item.code ? <span className="tsf-muted">[{item.code}] </span> : null}
                        {item.concept}
                        {item.notes ? <div className="tsf-muted">{item.notes}</div> : null}
                      </td>
                      <td>{item.department || 'General'}</td>
                      <td>{money(item.costPerPair)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="tsf-note">No hay conceptos de mano de obra registrados en la ficha.</div>
            )}

            <SectionTitle>COSTOS INDIRECTOS REGISTRADOS</SectionTitle>
            {indirectCostItems.length > 0 ? (
              <table className="tsf-table tsf-compact">
                <thead>
                  <tr>
                    <th>CONCEPTO / GASTO</th>
                    <th style={{ width: '25%' }}>NOTAS</th>
                    <th style={{ width: '18%' }}>COSTO / PAR</th>
                  </tr>
                </thead>
                <tbody>
                  {indirectCostItems.map((item, index) => (
                    <tr key={item.id || index}>
                      <td>{item.concept}</td>
                      <td>{item.notes || '—'}</td>
                      <td>{money(item.costPerPair)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="tsf-note">No hay costos indirectos registrados en la ficha.</div>
            )}

            <SectionTitle>RESUMEN DE COSTOS POR PAR</SectionTitle>
            <table className="tsf-table tsf-compact">
              <thead>
                <tr>
                  <th>MATERIALES</th>
                  <th>MANO DE OBRA</th>
                  <th>INDIRECTOS</th>
                  <th>COSTO INTEGRADO</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{money(totalCostPerPair)}</td>
                  <td>{money(totalLaborCostPerPair)}</td>
                  <td>{money(totalIndirectCostPerPair)}</td>
                  <td><strong>{money(totalCombinedCostPerPair)}</strong></td>
                </tr>
              </tbody>
            </table>
          </div>
          <SheetFooter company={company} folio={folio} totalPages={totalPages} page={4} />
        </section>

        {explosionReport ? (
          <section className="tsf-page">
            <SheetHeader
              company={company}
              folio={folio}
              modelName={modelName}
              line={line}
              totalPages={totalPages}
              page={5}
            />
            <div className="tsf-content">
              <SectionTitle>SIMULACIÓN DE EXPLOSIÓN DE PRODUCCIÓN</SectionTitle>
              <table className="tsf-table tsf-compact">
                <tbody>
                  <tr>
                    <td className="tsf-key">PARES PROYECTADOS</td>
                    <td>{explosionReport.pairsCount}</td>
                    <td className="tsf-key">INSUMOS REQUERIDOS</td>
                    <td>{explosionReport.totalItemsCount}</td>
                  </tr>
                  <tr>
                    <td className="tsf-key">INSUMOS CON DÉFICIT</td>
                    <td>{explosionReport.shortageItemsCount}</td>
                    <td className="tsf-key">COSTO TOTAL PROYECTADO</td>
                    <td>{money(explosionReport.totalProjectedCost)}</td>
                  </tr>
                </tbody>
              </table>

              <SectionTitle>REQUERIMIENTOS POR INSUMO</SectionTitle>
              {explosionReport.materials.length > 0 ? (
                <table className="tsf-table tsf-compact">
                  <thead>
                    <tr>
                      <th>MATERIAL</th>
                      <th style={{ width: '14%' }}>REQUERIDO</th>
                      <th style={{ width: '12%' }}>STOCK</th>
                      <th style={{ width: '12%' }}>DÉFICIT</th>
                      <th style={{ width: '14%' }}>ESTATUS</th>
                      <th style={{ width: '16%' }}>COSTO</th>
                    </tr>
                  </thead>
                  <tbody>
                    {explosionReport.materials.map((mat, index) => (
                      <tr key={`${mat.materialCode}-${index}`}>
                        <td>
                          {mat.description} <span className="tsf-muted">({mat.materialCode})</span>
                        </td>
                        <td>
                          {mat.requiredQuantity.toFixed(2)} {mat.unit}
                        </td>
                        <td>{mat.stockOnHand.toFixed(2)}</td>
                        <td>{mat.deficit.toFixed(2)}</td>
                        <td>{mat.status === 'deficit' ? 'COMPRAR' : 'CUBIERTO'}</td>
                        <td>{money(mat.totalProjectedCost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="tsf-note">No hay insumos calculados en la simulación.</div>
              )}
            </div>
            <SheetFooter
              company={company}
              folio={folio}
              totalPages={totalPages}
              page={5}
            />
          </section>
        ) : null}
      </div>
    </div>
  )
}

function FragmentCell({ label, value }: { label: string; value: string }) {
  return (
    <>
      <td className="tsf-key">{label}</td>
      <td>{value}</td>
    </>
  )
}
