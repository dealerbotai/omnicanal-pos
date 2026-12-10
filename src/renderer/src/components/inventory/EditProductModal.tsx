import { useState, useRef, useEffect } from 'react'
import {
  Camera,
  Check,
  Layers,
  Sparkles,
  Tag,
  Trash2,
  UploadCloud
} from "lucide-react"
import { Button, Field, Input, Modal, Textarea } from "../ui"
import type { CatalogProductRow } from "@shared/types/pos-api"
import { optimizeImageToWebP, formatBytes, getEskinBootsBucketUrl } from '../../lib/image-optimizer'
import { onImageFallback, productImage } from '../../lib/images'

export type EditableProductRow = {
  productId: string
  sku: string
  barcode?: string | null
  productName: string
  description?: string | null
  salePrice: number
  costPrice?: number | null
  taxRate?: number | null
  imageUrl?: string | null
  location?: string | null
  labelLine?: string | null
  labelSubline?: string | null
  styleCode?: string | null
  sizeRange?: string | null
  materialUpper?: string | null
  materialLining?: string | null
  materialSole?: string | null
  modelCode?: string | null
  internalCode?: string | null
  warehouseId?: string
}

interface EditProductModalProps {
  open: boolean
  onClose: () => void
  product: EditableProductRow | null
  tenantId: string
  warehouseId?: string
  onSaved: (updatedProduct: CatalogProductRow | null) => void
}

type TabKey = 'general' | 'specs' | 'image'

export function EditProductModal({
  open,
  onClose,
  product,
  tenantId,
  warehouseId,
  onSaved
}: EditProductModalProps) {
  const [activeTab, setActiveTab] = useState<TabKey>('general')

  // Form states - General
  const [name, setName] = useState('')
  const [sku, setSku] = useState('')
  const [barcode, setBarcode] = useState('')
  const [salePrice, setSalePrice] = useState<string>('0')
  const [costPrice, setCostPrice] = useState<string>('0')
  const [taxRate, setTaxRate] = useState<string>('0')
  const [location, setLocation] = useState('')
  const [description, setDescription] = useState('')

  // Form states - Footwear & Specs
  const [labelLine, setLabelLine] = useState('')
  const [labelSubline, setLabelSubline] = useState('')
  const [modelCode, setModelCode] = useState('')
  const [styleCode, setStyleCode] = useState('')
  const [sizeRange, setSizeRange] = useState('')
  const [materialUpper, setMaterialUpper] = useState('')
  const [materialLining, setMaterialLining] = useState('')
  const [materialSole, setMaterialSole] = useState('')
  const [internalCode, setInternalCode] = useState('')

  // Form states - Image
  const [imageUrl, setImageUrl] = useState('')
  const [imagePreviewUrl, setImagePreviewUrl] = useState('')
  const [uploadStats, setUploadStats] = useState<string | null>(null)
  const [optimizing, setOptimizing] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  useEffect(() => {
    if (product) {
      setName(product.productName || '')
      setSku(product.sku || '')
      setBarcode(product.barcode || '')
      setSalePrice(product.salePrice != null ? String(product.salePrice) : '0')
      setCostPrice(product.costPrice != null ? String(product.costPrice) : '0')
      setTaxRate(product.taxRate != null ? String(product.taxRate) : '0')
      setLocation(product.location || '')
      setDescription(product.description || '')

      setLabelLine(product.labelLine || '')
      setLabelSubline(product.labelSubline || '')
      setModelCode(product.modelCode || '')
      setStyleCode(product.styleCode || '')
      setSizeRange(product.sizeRange || '')
      setMaterialUpper(product.materialUpper || '')
      setMaterialLining(product.materialLining || '')
      setMaterialSole(product.materialSole || '')
      setInternalCode(product.internalCode || '')

      const initialImg = product.imageUrl || ''
      setImageUrl(initialImg)
      setImagePreviewUrl(initialImg)
      setUploadStats(null)
      setErrorMsg(null)
      setSuccessMsg(null)
      setActiveTab('general')
    }
  }, [product, open])

  if (!product) return null

  const suggestedBucketUrl = getEskinBootsBucketUrl(sku || product.sku, modelCode || product.modelCode)

  async function handleFileUpload(file: File) {
    setErrorMsg(null)
    setOptimizing(true)
    try {
      const res = await optimizeImageToWebP(file, 800, 0.82)
      setImageUrl(res.dataUrl)
      setImagePreviewUrl(res.dataUrl)
      setUploadStats(
        `Optimizado a WebP: ${formatBytes(res.originalSizeBytes)} ➔ ${formatBytes(res.sizeBytes)} (${res.width}×${res.height}px)`
      )
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al procesar la imagen')
    } finally {
      setOptimizing(false)
    }
  }

  function handleUseBucketUrl() {
    setImageUrl(suggestedBucketUrl)
    setImagePreviewUrl(suggestedBucketUrl)
    setUploadStats('Vinculado con el bucket del Servidor Propio (PNG)')
  }

  function handleClearImage() {
    setImageUrl('')
    setImagePreviewUrl('')
    setUploadStats(null)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!product) return
    if (!name.trim()) {
      setErrorMsg('El nombre del producto no puede estar vacío.')
      return
    }
    if (!sku.trim()) {
      setErrorMsg('El SKU no puede estar vacío.')
      return
    }

    setSaving(true)
    setErrorMsg(null)
    try {
      const res = await window.posApi.products.updateDetails({
        tenantId,
        productId: product.productId,
        warehouseId: warehouseId || product.warehouseId,
        name: name.trim(),
        sku: sku.trim(),
        barcode: barcode.trim() || null,
        salePrice: parseFloat(salePrice) || 0,
        costPrice: parseFloat(costPrice) || 0,
        taxRate: parseFloat(taxRate) || 0,
        location: location.trim() || null,
        description: description.trim() || null,

        labelLine: labelLine.trim() || null,
        labelSubline: labelSubline.trim() || null,
        modelCode: modelCode.trim() || null,
        styleCode: styleCode.trim() || null,
        sizeRange: sizeRange.trim() || null,
        materialUpper: materialUpper.trim() || null,
        materialLining: materialLining.trim() || null,
        materialSole: materialSole.trim() || null,
        internalCode: internalCode.trim() || null,

        imageUrl: imageUrl.trim() || null
      })

      setSuccessMsg('Características e imagen guardadas con éxito.')
      setTimeout(() => {
        onSaved(res.product)
        onClose()
      }, 400)
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al actualizar el producto')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Editar Producto: ${product.productName}`}
      description={`SKU: ${product.sku} · ID: ${product.productId.slice(0, 8)}...`}
      size="xl"
      footer={
        <div className="flex items-center justify-between w-full">
          <div className="text-xs font-semibold">
            {errorMsg ? (
              <span className="text-rose-600">{errorMsg}</span>
            ) : successMsg ? (
              <span className="text-emerald-600">{successMsg}</span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button variant="primary" loading={saving} onClick={handleSubmit}>
              Guardar Cambios
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Selector de Pestañas */}
        <div className="flex border-b border-line gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('general')}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 transition-colors ${
              activeTab === 'general'
                ? 'border-brand-600 text-brand-600 dark:text-brand-400'
                : 'border-transparent text-ink-soft hover:text-ink'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            1. Generales y Precios
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('specs')}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 transition-colors ${
              activeTab === 'specs'
                ? 'border-brand-600 text-brand-600 dark:text-brand-400'
                : 'border-transparent text-ink-soft hover:text-ink'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            2. Ficha Calzado / Insumos
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('image')}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 flex items-center gap-1.5 transition-colors ${
              activeTab === 'image'
                ? 'border-brand-600 text-brand-600 dark:text-brand-400'
                : 'border-transparent text-ink-soft hover:text-ink'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            3. Foto e Imagen {imageUrl ? '✓' : ''}
          </button>
        </div>

        {/* TAB 1: DATOS GENERALES Y PRECIOS */}
        {activeTab === 'general' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="sm:col-span-2">
              <Field label="Nombre del Producto">
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Bota Vaquera 9239" />
              </Field>
            </div>

            <Field label="SKU / Clave">
              <Input value={sku} onChange={(e) => setSku(e.target.value)} className="font-mono uppercase font-bold" />
            </Field>

            <Field label="Código de Barras (EAN / Barcode)">
              <Input
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="Escanea o escribe el código"
                className="font-mono"
              />
            </Field>

            <Field label="Precio de Venta ($ MXN)">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={salePrice}
                onChange={(e) => setSalePrice(e.target.value)}
                className="font-bold font-mono text-emerald-700 dark:text-emerald-400"
              />
            </Field>

            <Field label="Precio de Costo ($ MXN)">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                className="font-mono"
              />
            </Field>

            <Field label="Tasa IVA (%)">
              <Input
                type="number"
                step="1"
                min="0"
                max="100"
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
                className="font-mono"
              />
            </Field>

            <Field label="Ubicación en Almacén">
              <Input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Ej. Estante B-04 / Pasillo 2"
              />
            </Field>

            <div className="sm:col-span-2">
              <Field label="Descripción / Notas Comerciales">
                <Textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Detalles sobre piel, horma o especificaciones..."
                />
              </Field>
            </div>
          </div>
        )}

        {/* TAB 2: FICHA TÉCNICA DE CALZADO / INSUMOS */}
        {activeTab === 'specs' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
            <Field label="Línea">
              <Input
                value={labelLine}
                onChange={(e) => setLabelLine(e.target.value)}
                placeholder="Ej. Bota Vaquera / Casual"
              />
            </Field>

            <Field label="Sublínea">
              <Input
                value={labelSubline}
                onChange={(e) => setLabelSubline(e.target.value)}
                placeholder="Ej. Caballero / Dama"
              />
            </Field>

            <Field label="Modelo (Código)">
              <Input
                value={modelCode}
                onChange={(e) => setModelCode(e.target.value)}
                placeholder="Ej. 9239 o 2401"
                className="font-mono font-bold"
              />
            </Field>

            <Field label="Estilo">
              <Input
                value={styleCode}
                onChange={(e) => setStyleCode(e.target.value)}
                placeholder="Ej. Rodeo / Chelsea / Puntera"
              />
            </Field>

            <Field label="Corrida / Tallas">
              <Input
                value={sizeRange}
                onChange={(e) => setSizeRange(e.target.value)}
                placeholder="Ej. 25 - 29.5"
                className="font-mono"
              />
            </Field>

            <Field label="Código Interno / Fábrica">
              <Input
                value={internalCode}
                onChange={(e) => setInternalCode(e.target.value)}
                placeholder="Ej. PRD-092"
                className="font-mono"
              />
            </Field>

            <Field label="Piel / Corte">
              <Input
                value={materialUpper}
                onChange={(e) => setMaterialUpper(e.target.value)}
                placeholder="Ej. Vacuno / Piel Grasa / Gamuza"
              />
            </Field>

            <Field label="Forro">
              <Input
                value={materialLining}
                onChange={(e) => setMaterialLining(e.target.value)}
                placeholder="Ej. Porcino / Textil / Badana"
              />
            </Field>

            <Field label="Suela">
              <Input
                value={materialSole}
                onChange={(e) => setMaterialSole(e.target.value)}
                placeholder="Ej. Hule / Ranil / Cuero"
              />
            </Field>
          </div>
        )}

        {/* TAB 3: FOTO E IMAGEN DEL PRODUCTO */}
        {activeTab === 'image' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
              {/* Previsualizador */}
              <div className="md:col-span-5 flex flex-col items-center justify-center p-4 bg-surface-muted rounded-2xl border border-line">
                <div className="w-48 h-48 rounded-xl overflow-hidden bg-white shadow-sm border border-line flex items-center justify-center relative group">
                  <img
                    src={productImage(imagePreviewUrl || imageUrl)}
                    alt={name || 'Producto'}
                    onError={onImageFallback}
                    className="w-full h-full object-contain p-2"
                  />
                  {imagePreviewUrl && (
                    <button
                      type="button"
                      onClick={handleClearImage}
                      title="Quitar imagen"
                      className="absolute top-2 right-2 p-1.5 rounded-full bg-rose-600 text-white shadow-md hover:bg-rose-700 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="mt-2 text-center">
                  <div className="text-[11px] font-bold text-ink truncate max-w-[200px]">{name}</div>
                  <div className="text-[10px] text-ink-soft font-mono">{sku}</div>
                  {uploadStats && (
                    <div className="mt-1 text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                      {uploadStats}
                    </div>
                  )}
                </div>
              </div>

              {/* Controles de Carga */}
              <div className="md:col-span-7 space-y-3">
                {/* 1. Botón de Enlace Rápido al Bucket EskinBoots */}
                <div className="p-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                      Bucket EskinBoots Detectado
                    </span>
                    <Button
                      size="xs"
                      variant="primary"
                      onClick={handleUseBucketUrl}
                      className="bg-amber-600 hover:bg-amber-700 text-white font-bold"
                    >
                      <Check className="w-3 h-3 mr-1" /> Aplicar Imagen de Bucket
                    </Button>
                  </div>
                  <p className="text-[11px] text-amber-800 dark:text-amber-300 font-mono truncate">
                    {suggestedBucketUrl}
                  </p>
                </div>

                {/* 2. Subir Archivo Local con optimizador WebP */}
                <div className="p-3 rounded-xl border border-line bg-surface space-y-2">
                  <div className="text-xs font-bold text-ink flex items-center gap-1.5">
                    <UploadCloud className="w-3.5 h-3.5 text-brand-600" />
                    Cargar Foto desde Computadora o Celular
                  </div>
                  <p className="text-[11px] text-ink-soft">
                    Se redimensionará a <strong>800×800 px</strong> y se comprimirá automáticamente a formato{' '}
                    <strong>WebP ultra-ligero</strong> (~50 KB) para que no sature la memoria.
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file) handleFileUpload(file)
                    }}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={optimizing}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full"
                  >
                    <Camera className="w-3.5 h-3.5 mr-1.5" /> Seleccionar Archivo de Imagen...
                  </Button>
                </div>

                {/* 3. URL Directa */}
                <Field label="O pegar URL Directa de Imagen" hint="Debe comenzar con https://">
                  <div className="flex gap-2">
                    <Input
                      value={imageUrl}
                      onChange={(e) => {
                        setImageUrl(e.target.value)
                        setImagePreviewUrl(e.target.value)
                      }}
                      placeholder="https://.../imagen.webp"
                      className="text-xs font-mono"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setImagePreviewUrl(imageUrl)}
                      title="Probar URL"
                    >
                      Ver
                    </Button>
                  </div>
                </Field>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
