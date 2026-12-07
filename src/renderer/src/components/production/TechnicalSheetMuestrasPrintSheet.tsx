import { useMemo } from 'react'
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

type RowDef = { label: string; value: string }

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

function PageHeader({
  company,
  printedAt,
  page,
  total
}: {
  company: CompanyDynamicConfig | null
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
          <span className="ftm-logo-text">{company?.companyName || 'BARRANCA'}</span>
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
  return (
    <table className="ftm-table ftm-compact">
      <thead>
        <tr>
          <th style={{ width: '46%' }}>Componente</th>
          <th>Descripción</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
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
  gender,
  lastCode,
  realizoName,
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

  const campoRows: RowDef[] = [
    { label: 'ESTILO SISTEMA :', value: designId || '' },
    { label: 'ESTILO MUESTRA :', value: modelName || '' },
    { label: 'COMENTARIO', value: notes || '' },
    { label: 'MARCA:', value: company?.companyName || 'BARRANCA' },
    { label: 'TALLA:', value: '' },
    { label: 'GENERO:', value: gender || '' },
    { label: 'HORMA:', value: lastCode || '' },
    { label: 'MOLDURA:', value: '' },
    { label: 'CONSTRUCCIÓN:', value: '' },
    { label: 'CORRIDA:', value: corrida },
    { label: 'SCALLOP:', value: '' },
    { label: 'TACÓN:', value: specValue(specs, 'suela_estructura.tacon') }
  ]

  const corteRows: RowDef[] = [
    { label: 'PIEL CHINELA/ CALZADOR', value: firstSpec(specs, ['corte.piel_corte_2', 'corte.carnuza_chinela']) },
    { label: 'PIEL TUBO', value: specValue(specs, 'corte.piel_corte_1') },
    { label: 'PIEL OREJA', value: specValue(specs, 'corte.piel_corte_4') },
    { label: 'VIVO', value: specValue(specs, 'accesorios.vivo') },
    { label: 'CHINELA FORRO', value: specValue(specs, 'corte.forro') },
    { label: 'TUBOS FORRO', value: '' },
    { label: 'FORRO DE TALON', value: '' },
    { label: 'FORRO CUBRE ESPINAZO', value: '' },
    { label: 'CORBATA', value: '' },
    { label: 'ENTRETELA TUBOS/CALZADOR', value: specValue(specs, 'corte.entretela_tubo') },
    { label: 'CONTRAFUERTE', value: specValue(specs, 'suela_estructura.contrafuerte') },
    { label: 'FORRO PLANT REMOVIBLE', value: specValue(specs, 'empaque.plantilla') },
    { label: 'CINTA DE REFUERZO', value: specValue(specs, 'corte.cintilla') },
    { label: 'RELLENO PLANTA', value: specValue(specs, 'empaque.papel_relleno') }
  ]

  const pespunteRows: RowDef[] = [
    { label: 'HILOS ARMADO CHINELA', value: specValue(specs, 'bordados.hilo_bordado_chinela') || '#30' },
    { label: 'HILOS ARMADO TUBO', value: specValue(specs, 'bordados.hilo_bordado_tubo') || '#30' },
    { label: 'HILO ARMADO OREJA', value: specValue(specs, 'bordados.hilo_bordado_oreja') || '#30' },
    { label: 'HILO CERRADO TUBOS', value: specValue(specs, 'bordados.hilo_sobrecostura') || '#0' },
    { label: 'HILO FORRO Y BOBINAS', value: specValue(specs, 'bordados.hilo_armado') || '#8' },
    { label: 'ARMADO FORRO', value: '' },
    { label: 'ETIQUETA TEXTIL TUBO DELANTERO', value: '' },
    { label: 'REFUERZO', value: '' },
    { label: 'RIBETE', value: specValue(specs, 'accesorios.ribete') },
    { label: 'FOLEADO TUBO DELANTERO', value: specValue(specs, 'corte.pellon') }
  ]

  const bordadoRows: RowDef[] = [
    { label: 'TUBO', value: specValue(specs, 'bordados.bordado_tubo') },
    { label: '1 EXTREMO', value: '' },
    { label: '2 MEDIO', value: '' },
    { label: '3 INTERNO', value: '' },
    { label: 'CHINELA', value: specValue(specs, 'bordados.bordado_chinela') },
    { label: '1', value: '' },
    { label: '', value: '' },
    { label: '', value: '' },
    { label: '', value: '' },
    { label: '', value: '' }
  ]

  const montadoRows: RowDef[] = [
    { label: 'PUNTERA DE PLASTICO', value: specValue(specs, 'suela_estructura.puntera') },
    { label: 'CASCO', value: specValue(specs, 'suela_estructura.casco') },
    { label: 'PLANTA', value: specValue(specs, 'suela_estructura.planta') },
    { label: 'SUELA', value: specValue(specs, 'suela_estructura.suela') },
    { label: 'TROQUEL SUELA', value: specValue(specs, 'otros.grabado_suela') },
    { label: 'RELLENO WELT(PLANTA)', value: '' },
    { label: 'CERCO', value: specValue(specs, 'suela_estructura.cerco') },
    { label: 'ESPINAZO', value: specValue(specs, 'suela_estructura.espinazo') },
    { label: 'CUBRE ESPINAZO', value: '' },
    { label: 'FORRO CUBRE ESPINAZO', value: '' },
    { label: 'COSTURA', value: '' },
    { label: 'ESTAQUILLA', value: '' },
    { label: 'TACON', value: specValue(specs, 'suela_estructura.tacon') },
    { label: 'FIRME', value: specValue(specs, 'suela_estructura.firme') },
    { label: 'PUNTA', value: '' },
    { label: 'ACABADO CANTOS', value: specValue(specs, 'suela_estructura.cantos') },
    { label: 'ACABADO PISO', value: specValue(specs, 'suela_estructura.acabado') },
    { label: 'STEIN MESA TACON', value: specValue(specs, 'suela_estructura.stein') },
    { label: 'MESA CERCO', value: '' },
    { label: 'MESA TACÓN', value: '' }
  ]

  const adornoRows: RowDef[] = [
    { label: 'ADORNO PIEL', value: specValue(specs, 'accesorios.acc_1') },
    { label: 'SOPORTE TUBO', value: specValue(specs, 'empaque.soporte') },
    { label: 'RELLENO CHINELA', value: '' },
    { label: 'BOLSA PARA ENCAJILLAR', value: specValue(specs, 'empaque.bolsa') },
    { label: 'SEPARADOR CAJA', value: '' },
    { label: 'CAJA', value: specValue(specs, 'empaque.caja') },
    { label: 'PLANTILLA REMOVIBLE', value: specValue(specs, 'empaque.plantilla') },
    { label: 'ETIQUETA', value: specValue(specs, 'empaque.colgante') },
    { label: 'ADORNO CHINELA', value: specValue(specs, 'accesorios.acc_2') },
    { label: 'ADORNO TUBO', value: specValue(specs, 'accesorios.acc_3') },
    { label: 'ADORNO SUELA', value: specValue(specs, 'accesorios.acc_4') },
    { label: 'PICTOGRAMA', value: specValue(specs, 'empaque.serigrafia') }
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
          <PageHeader company={company} printedAt={printedAt} page={1} total={3} />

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
                          <td></td>
                          <td></td>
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
          <PageHeader company={company} printedAt={printedAt} page={2} total={3} />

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
                <td className="ftm-red ftm-center" style={{ width: '33%' }}>OTRO</td>
                <td className="ftm-red ftm-center" style={{ width: '33%' }}>SERIGRAFIA TUBO</td>
                <td className="ftm-red ftm-center">SERIGRAFIA PLANTILLA PIEL</td>
              </tr>
              <tr>
                <td className="ftm-notes-area">{notes || specValue(specs, 'otros.notas')}</td>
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
                <td>JEFE DE DISEÑO</td>
                <td>ING COSTOS</td>
                <td>GERENCIA</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="ftm-page">
          <PageHeader company={company} printedAt={printedAt} page={3} total={3} />

          <table className="ftm-table">
            <tbody>
              <tr>
                <td className="ftm-bar">FOTOGRAFÍAS DE PIEZAS Y VISTAS DEL PRODUCTO</td>
              </tr>
            </tbody>
          </table>

          <div className="ftm-photo-grid">
            {secondaryPhotos.map((photo, index) => (
              <div key={`${photo.label}-${index}`} className="ftm-photo-card">
                {photo.src ? (
                  <img src={photo.src} alt={photo.label} />
                ) : (
                  <div className="ftm-photo-card-empty">SIN FOTOGRAFÍA</div>
                )}
                <div className="ftm-photo-card-label">{photo.label}</div>
              </div>
            ))}
          </div>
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
    height: 52mm;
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
  #printable-muestras .ftm-fields tr { height: calc(52mm / 12); }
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
