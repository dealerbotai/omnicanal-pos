export type LabelElement = {
  id: string
  type: 'text' | 'barcode' | 'qr' | 'rect' | 'line' | 'inverted_block' | 'badge' | 'image'
  name: string
  x: number // mm
  y: number // mm
  width: number // mm
  height: number // mm
  rotation?: number // 0, 90, 180, 270
  locked?: boolean // Bloqueo de capa estilo Photoshop
  hidden?: boolean // Visibilidad de capa estilo Photoshop (oculta/visible)

  // Contenido y enlace
  field?: string // Nombre de la variable vinculada (ej. 'productName', 'size', 'price', etc.)
  staticText?: string // Texto fijo si no está enlazado
  prefix?: string // Prefijo visual (ej. '$', 'T: ')
  suffix?: string // Sufijo visual (ej. ' MXN', ' u.')

  // Tipografía y formato de texto
  fontFamily?: string // 'Arial', 'Courier New', 'Times New Roman', 'Impact', 'Consolas'
  fontSize?: number // pt
  fontWeight?: 'normal' | 'bold'
  fontStyle?: 'normal' | 'italic'
  textAlign?: 'left' | 'center' | 'right'
  color?: string // Color de texto / tinta
  lineHeight?: number

  // Formas y bordes
  backgroundColor?: string
  borderColor?: string
  borderWidth?: number // mm
  borderRadius?: number // mm
  lineOrientation?: 'horizontal' | 'vertical'

  // Opciones de Código de barras
  barcodeType?: 'code128' | 'ean13'
  showHumanReadable?: boolean

  // Opciones de Bloque invertido
  invertedTextColor?: string

  // Opciones de Badge
  badgeTone?: 'danger' | 'warning' | 'brand' | 'neutral'

  // Opciones de Imagen / Logotipo
  imageUrl?: string
  imageFit?: 'contain' | 'cover' | 'fill'
}

export type DynamicQueryConfig = {
  warehouseId?: string
  clearanceFilter?: 'all' | 'clearance_only' | 'regular_only'
  stockFilter?: 'all' | 'in_stock' | 'out_of_stock'
  searchQuery?: string
  size?: string
  color?: string
  minPrice?: number | null
  maxPrice?: number | null
  sortBy?: 'name_asc' | 'name_desc' | 'sku_asc' | 'size_asc' | 'price_asc' | 'price_desc' | 'stock_desc'
  limit?: number
}

export type LabelTemplateRecord = {
  id: string
  tenantId: string
  name: string
  description: string | null
  widthMm: number
  heightMm: number
  orientation: 'landscape' | 'portrait'
  isDefault: number
  elementsJson: string
  queryConfigJson: string
  createdAt: string
  updatedAt: string
}

export type QdfImportResult = {
  template: LabelTemplateRecord
  title: string
  company: string
  printer: string | null
  port: string | null
  dataSource: string | null
  sheet: string | null
  sourceFields: string[]
  warnings: string[]
}

export type DynamicLabelQueryResultRow = {
  rowKey: string
  productId: string
  variantId: string | null
  productName: string
  sku: string
  barcode: string | null
  size: string | null
  color: string | null
  salePrice: number
  clearancePrice: number | null
  effectivePrice: number
  isClearance: number
  quantityOnHand: number
  quantityAvailable: number
  warehouseId: string | null
  warehouseCode: string | null
  warehouseName: string | null
  labelLine: string | null
  labelSubline: string | null
  styleCode: string | null
  sizeRange: string | null
  materialUpper: string | null
  materialLining: string | null
  materialSole: string | null
  modelCode: string | null
  internalCode: string | null
  imageUrl: string | null
}
