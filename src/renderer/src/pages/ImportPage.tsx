import { useState } from 'react'
import { FileUp } from 'lucide-react'
import { TENANT_ID, errMessage, getActiveWarehouse } from '../lib/helpers'
import { useWarehouses } from '../hooks/useWarehouses'
import { Alert, Badge, Button, Card, CardHeader, Field, Input, PageHeader, Select } from '../components/ui'

export function ImportPage() {
  const { warehouses } = useWarehouses()
  const [warehouseId, setWarehouseId] = useState(getActiveWarehouse)
  const [csvPath, setCsvPath] = useState('referencias/Ejemplo Catálogo de Productos.xlsx')
  const [result, setResult] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function runImport(customPath?: string) {
    const targetPath = (customPath ?? csvPath).trim()
    if (!targetPath) return
    if (customPath) setCsvPath(customPath)
    setLoading(true)
    setError('')
    try {
      setResult(await window.posApi.import.runCsvFb({ tenantId: TENANT_ID, warehouseId, csvPath: targetPath }))
    } catch (e) {
      setError(errMessage(e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="p-6 space-y-4 max-w-4xl">
      <PageHeader
        title="Importar Catálogo de Productos (Excel .XLSX / CSV)"
        subtitle="Soporta el Catálogo Zapatero Excel (Marca, Código Madre, Modelo/Subcódigo, Serie Code-128, Talla, Pares, Tipo, Estilo, ColorCor, Corte, Forro, Suela, Numeración) y catálogos CSV de Facebook."
      />

      {error ? <Alert variant="error">{error}</Alert> : null}

      <Card>
        <CardHeader
          title="Archivo de catálogo y almacén destino"
          description="Puedes importar directamente el archivo Excel de referencias o cualquier CSV del proyecto."
        />
        <div className="p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-ink-muted">Plantillas detectadas:</span>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void runImport('referencias/Ejemplo Catálogo de Productos.xlsx')}
            >
              Catálogo Calzado Excel (referencias/Ejemplo Catálogo de Productos.xlsx)
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setCsvPath('catalogo (2).csv')}>
              Catálogo Facebook (catalogo (2).csv)
            </Button>
          </div>

          <div className="flex flex-wrap gap-3 items-end">
            <div className="flex-1 min-w-[280px]">
              <Field
                label="Ruta del archivo (.xlsx o .csv)"
                hint="Busca en la raíz del proyecto, en referencias/ o en resources/"
              >
                <Input
                  value={csvPath}
                  onChange={(e) => setCsvPath(e.target.value)}
                  placeholder="referencias/Ejemplo Catálogo de Productos.xlsx"
                  className="font-mono text-xs"
                />
              </Field>
            </div>
            <div className="w-64">
              <Field label="Almacén destino">
                <Select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Button
              variant="success"
              size="lg"
              icon={<FileUp size={16} />}
              loading={loading}
              disabled={!csvPath.trim()}
              onClick={() => void runImport()}
            >
              Importar Catálogo
            </Button>
          </div>
        </div>
      </Card>

      {result ? (
        <Card>
          <CardHeader
            title="Importación completada"
            description={`Archivo ${result.file} · formato "${result.sep}"`}
            actions={<Badge tone="success">OK</Badge>}
          />
          <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Stat label="Modelos / Productos" value={result.products} />
            <Stat label="Variantes (Tallas/Series)" value={result.variantsCreated} />
            <Stat label="Filas leídas" value={result.total} />
            <Stat label="Nuevos insertados" value={result.inserted} />
            <Stat label="Actualizados" value={result.updated} />
            <Stat label="Omitidos" value={result.skipped} />
          </div>
        </Card>
      ) : null}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-lg border border-line p-3">
      <p className="text-[11px] uppercase tracking-wide text-ink-muted">{label}</p>
      <p className="mt-0.5 text-lg font-semibold nums text-ink">{value}</p>
    </div>
  )
}
