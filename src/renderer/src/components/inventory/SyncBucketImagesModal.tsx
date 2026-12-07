import { useState } from 'react'
import { Sparkles, RefreshCw, CheckCircle2, AlertTriangle } from 'lucide-react'
import { Button, Field, Input, Modal } from '../ui'

interface SyncBucketImagesModalProps {
  open: boolean
  onClose: () => void
  tenantId: string
  totalProductsCount: number
  onSyncComplete: () => void
}

export function SyncBucketImagesModal({
  open,
  onClose,
  tenantId,
  totalProductsCount,
  onSyncComplete
}: SyncBucketImagesModalProps) {
  const [bucketUrl, setBucketUrl] = useState(
    window.posApi?.ownServerConfig?.bucketBaseUrl || 'http://100.87.226.30:4580/botas/'
  )
  const [syncing, setSyncing] = useState(false)
  const [result, setResult] = useState<{
    matchedCount: number
    totalCount: number
    message: string
  } | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  async function handleSync() {
    setSyncing(true)
    setErrorMsg(null)
    setResult(null)
    try {
      const res = await window.posApi.products.syncBucketImages({
        tenantId,
        bucketBaseUrl: bucketUrl.trim()
      })
      setResult(res)
      onSyncComplete()
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al sincronizar imágenes del bucket')
    } finally {
      setSyncing(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Sincronizar Imágenes de Catálogo desde Bucket"
      description="Vincula automáticamente las fotos de calzado e insumos almacenadas en el Servidor Propio (Tailscale)."
      size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {result ? 'Cerrar' : 'Cancelar'}
          </Button>
          {!result && (
            <Button
              variant="primary"
              loading={syncing}
              onClick={handleSync}
              className="bg-amber-600 hover:bg-amber-700 text-white font-bold"
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Iniciar Sincronización
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-2 text-amber-900 dark:text-amber-200">
          <div className="font-bold flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-amber-600" />
            Emparejamiento Inteligente por Modelo (MOD.XXXX.png)
          </div>
          <p className="text-[11px] leading-relaxed">
            Esta herramienta recorre los <strong>{totalProductsCount} productos</strong> del almacén y asocia la
            fotografía correspondiente basándose en su SKU o código de modelo (por ejemplo:{' '}
            <code className="px-1 py-0.5 rounded bg-white dark:bg-zinc-900 border font-mono">MOD.9239.png</code>).
          </p>
        </div>

        <Field
          label="URL Base del Bucket en el Servidor Propio"
          hint="Donde están alojadas las imágenes PNG/WebP públicas"
        >
          <Input
            value={bucketUrl}
            onChange={(e) => setBucketUrl(e.target.value)}
            className="font-mono text-xs"
            disabled={syncing}
          />
        </Field>

        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        {result && (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 space-y-2">
            <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200 font-bold text-sm">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              ¡Sincronización Completada!
            </div>
            <div className="text-xs text-emerald-900 dark:text-emerald-100">
              {result.message}
            </div>
            <div className="text-[11px] text-ink-soft">
              Las imágenes ya están visibles en la tabla de inventario, punto de venta y catálogo.
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
