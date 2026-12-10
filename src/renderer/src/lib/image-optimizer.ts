/**
 * Redimensiona y optimiza un DataURL de imagen a formato WebP usando Canvas en el navegador.
 * Limita el tamaño a maxDimension (por defecto 800px) y comprime a calidad WebP (por defecto 0.82).
 */
export async function optimizeDataUrlToWebP(
  sourceDataUrl: string,
  maxDimension = 800,
  quality = 0.82,
  originalSizeBytes = 0
): Promise<{ dataUrl: string; sizeBytes: number; originalSizeBytes: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onerror = () => reject(new Error('Formato de imagen inválido o no compatible'))
    img.onload = () => {
      let width = img.width
      let height = img.height

      if (width > maxDimension || height > maxDimension) {
        if (width > height) {
          height = Math.round((height * maxDimension) / width)
          width = maxDimension
        } else {
          width = Math.round((width * maxDimension) / height)
          height = maxDimension
        }
      }

      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        reject(new Error('No se pudo inicializar el contexto de imagen 2D'))
        return
      }

      // Rellenar fondo blanco limpio para calzado / productos
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(img, 0, 0, width, height)

      // Exportar a WebP (con fallback a JPEG si el motor no lo soportara)
      let dataUrl = canvas.toDataURL('image/webp', quality)
      if (!dataUrl.startsWith('data:image/webp')) {
        dataUrl = canvas.toDataURL('image/jpeg', quality)
      }

      const head = dataUrl.indexOf(',')
      const base64Len = dataUrl.length - (head + 1)
      const sizeBytes = Math.round((base64Len * 3) / 4)

      resolve({
        dataUrl,
        sizeBytes,
        originalSizeBytes,
        width,
        height
      })
    }
    img.src = sourceDataUrl
  })
}

/**
 * Redimensiona y optimiza una imagen (File o Blob) a formato WebP usando Canvas en el navegador.
 * Limita el tamaño a maxDimension (por defecto 800px) y comprime a calidad WebP (por defecto 0.82).
 */
export async function optimizeImageToWebP(
  file: File | Blob,
  maxDimension = 800,
  quality = 0.82
): Promise<{ dataUrl: string; sizeBytes: number; originalSizeBytes: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Error al leer el archivo de imagen'))
    reader.onload = () => {
      optimizeDataUrlToWebP(reader.result as string, maxDimension, quality, file.size)
        .then(resolve)
        .catch(reject)
    }
    reader.readAsDataURL(file)
  })
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/**
 * Deduce la URL sugerida en el bucket del Servidor Propio para un producto.
 */
export function getEskinBootsBucketUrl(sku?: string | null, modelCode?: string | null): string {
  const base = window.posApi?.ownServerConfig?.bucketBaseUrl || 'http://100.87.226.30:4580/botas/'
  const s = (sku || '').trim()
  const m = (modelCode || '').trim()

  if (s.startsWith('MOD.')) return `${base}${s}.png`
  if (s.startsWith('MOD-')) return `${base}${s}.png`
  if (m) {
    const clean = m.startsWith('MOD.') ? m : `MOD.${m}`
    return `${base}${clean}.png`
  }
  const match = s.match(/(\d{4})/)
  if (match) return `${base}MOD.${match[1]}.png`

  return `${base}${s || 'MOD.0000'}.png`
}
