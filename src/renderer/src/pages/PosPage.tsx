import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Barcode,
  CalendarClock,
  CreditCard,
  Keyboard,
  Package,
  Percent,
  Printer,
  Receipt,
  Search,
  ShoppingBag,
  Trash2,
  UserCheck,
  Users,
  Wallet,
  Warehouse
} from 'lucide-react'
import { TENANT_ID, errMessage, fmtTime, getActiveWarehouse, money } from '../lib/helpers'
import { useBarcodeScanner } from '../hooks/useBarcodeScanner'
import {
  buildCartLineKey,
  calculateCartSummary,
  formatProductDisplayName,
  resolveEffectiveUnitPrice,
  resolveSalePaymentLabel
} from '@shared/domain/sales'
import type { SaleSummaryRow } from '@shared/types/contracts/sales.contract'
import type { CreatedSaleResult } from '@shared/types/contracts/sales.contract'
import type { CodiChargeDto } from '@shared/types/contracts/codi.contract'
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Select,
  SkeletonRows,
  StatusBadge,
  Table,
  TableGroupRow,
  TableToolbar,
  TBody,
  TD,
  TDMoney,
  TFoot,
  TH,
  THead,
  Thumb,
  toast,
  TR,
  useTableGrouping,
  useViewMode,
  ViewModeToggle,
  type TableGroupOption
} from '../components/ui'
import {
  PaymentModal,
  type CheckoutConfirmPayload,
  type PosCustomerOption
} from '../components/pos/PaymentModal'
import { VariantModal, type Variant } from '../components/pos/VariantModal'
import { CodiPaymentModal } from '../components/pos/CodiPaymentModal'
import { TicketModal, type TicketSale } from '../components/pos/TicketModal'

type Product = {
  id: string
  sku: string
  barcode: string | null
  name: string
  salePrice: number
  taxRate: number
  trackInventory: number
  quantityAvailable: number | null
  hasVariants: number
  imageUrl: string | null
  isClearance?: number
  clearancePrice?: number | null
}

type CartLine = {
  key: string
  productId: string
  variantId: string | null
  sku: string
  name: string
  price: number
  taxRate: number
  qty: number
  stock: number | null
  isClearance?: number
  imageUrl?: string | null
}

const QUICK_DISCOUNTS = [0, 5, 8, 10, 12, 15, 20]

const PRODUCT_GROUP_OPTIONS: TableGroupOption<Product>[] = [
  {
    value: 'isClearance',
    label: 'Condición',
    key: (p) => (p.isClearance ? 'Remate' : 'Normal')
  },
  {
    value: 'warehouse',
    label: 'Almacén',
    key: () => getActiveWarehouse()
  }
]

const POS_SALE_GROUP_OPTIONS: TableGroupOption<SaleSummaryRow>[] = [
  {
    value: 'customer',
    label: 'Cliente',
    key: (s) => s.customerName || 'Público en General'
  },
  {
    value: 'paymentMethod',
    label: 'Forma de pago',
    key: (s) => resolveSalePaymentLabel(s)
  },
  { value: 'status', label: 'Estado', key: (s) => String(s.status || 'Sin estatus') }
]

export function PosPage() {
  const [warehouseId] = useState(getActiveWarehouse)
  const [query, setQuery] = useState('')
  const [products, setProducts] = useState<Product[]>([])
  const [cart, setCart] = useState<CartLine[]>([])
  const [recent, setRecent] = useState<SaleSummaryRow[]>([])
  const [error, setError] = useState('')
  const [searching, setSearching] = useState(true)
  const [view, setView] = useViewMode('pos.productsView', 'grid')

  const {
    groupBy: productGroupBy,
    changeGroupBy: changeProductGroupBy,
    groupedRows: productTableRows,
    toggleGroup: toggleProductGroup
  } = useTableGrouping(products, PRODUCT_GROUP_OPTIONS)
  const {
    groupBy: posSaleGroupBy,
    changeGroupBy: changePosSaleGroupBy,
    groupedRows: posSaleTableRows,
    toggleGroup: togglePosSaleGroup
  } = useTableGrouping(recent, POS_SALE_GROUP_OPTIONS, (s) => Number(s.totalAmount) || 0)

  // Clientes, Descuentos y Configuración de Plazos de Crédito
  const [customers, setCustomers] = useState<PosCustomerOption[]>([])
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null)
  const [discountPercent, setDiscountPercent] = useState<number>(0)
  const [creditConfig, setCreditConfig] = useState<{
    creditTerms: number[]
    defaultCreditDays: number
    generalDiscountPercent: number
    wholesaleDiscountPercent: number
  }>({
    creditTerms: [7, 15, 30, 45, 60, 90],
    defaultCreditDays: 30,
    generalDiscountPercent: 0,
    wholesaleDiscountPercent: 10
  })

  const [variantProduct, setVariantProduct] = useState<Product | null>(null)
  const [variants, setVariants] = useState<Variant[]>([])
  const [loadingVariants, setLoadingVariants] = useState(false)

  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [payError, setPayError] = useState('')
  const [charging, setCharging] = useState(false)

  // CobroDirecto (CoDi vía pey): el QR se genera antes de crear la venta.
  const [codiOpen, setCodiOpen] = useState(false)
  const [codiCharge, setCodiCharge] = useState<CodiChargeDto | null>(null)
  const [codiError, setCodiError] = useState('')
  const [registeringCodiSale, setRegisteringCodiSale] = useState(false)

  const [ticket, setTicket] = useState<TicketSale | null>(null)
  const [ticketOpen, setTicketOpen] = useState(false)
  const [ticketLoading, setTicketLoading] = useState(false)

  const searchTimer = useRef<number | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const customerSelectRef = useRef<HTMLSelectElement>(null)
  const discountInputRef = useRef<HTMLInputElement>(null)
  const [cashSessionOpen, setCashSessionOpen] = useState<boolean | null>(null)

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  )

  const {
    grossSubtotal,
    discountAmount,
    taxAmount: tax,
    total,
    itemCount,
    hasClearanceItems
  } = useMemo(() => calculateCartSummary(cart, discountPercent), [cart, discountPercent])

  const loadCustomersAndCreditConfig = useCallback(async () => {
    try {
      const [custRows, cfg] = await Promise.all([
        window.posApi.customers.list({ tenantId: TENANT_ID, limit: 200 }),
        window.posApi.customers.getCreditConfig({ tenantId: TENANT_ID })
      ])
      const list = (custRows || []) as PosCustomerOption[]
      setCustomers(list)
      if (cfg) setCreditConfig(cfg)
      if (!selectedCustomerId && list.length > 0) {
        const generalCust = list.find((c) => c.code === '0001')
        if (generalCust) {
          setSelectedCustomerId(generalCust.id)
          setDiscountPercent(Number(generalCust.discountPercent) || cfg?.generalDiscountPercent || 0)
        }
      }
    } catch (e) {
      console.error('Error cargando clientes/crédito en POS:', e)
    }
  }, [selectedCustomerId])

  function handleSelectCustomer(custId: string | null) {
    setSelectedCustomerId(custId)
    if (!custId) {
      setDiscountPercent(creditConfig.generalDiscountPercent || 0)
      return
    }
    const found = customers.find((c) => c.id === custId)
    if (found) {
      if (found.discountPercent > 0) {
        setDiscountPercent(Number(found.discountPercent))
      } else if (found.customerTier === 'wholesale') {
        setDiscountPercent(creditConfig.wholesaleDiscountPercent || 10)
      } else {
        setDiscountPercent(creditConfig.generalDiscountPercent || 0)
      }
    }
  }

  function switchTierQuick(tier: 'general' | 'wholesale') {
    if (tier === 'general') {
      const general = customers.find((c) => c.code === '0001' || c.customerTier === 'general')
      handleSelectCustomer(general?.id || null)
    } else {
      const wholesale = customers.find((c) => c.customerTier === 'wholesale' && c.code !== '0001')
      if (wholesale) {
        handleSelectCustomer(wholesale.id)
      } else {
        setDiscountPercent(creditConfig.wholesaleDiscountPercent || 10)
      }
    }
  }

  const searchProducts = useCallback(
    async (q: string) => {
      setSearching(true)
      try {
        const rows = await window.posApi.products.list({ tenantId: TENANT_ID, warehouseId, q, limit: 60 })
        setProducts((rows || []) as Product[])
      } catch (e) {
        setError(errMessage(e))
      } finally {
        setSearching(false)
      }
    },
    [warehouseId]
  )

  const loadRecent = useCallback(async () => {
    try {
      const rows = await window.posApi.sales.listRecent({ tenantId: TENANT_ID, warehouseId, limit: 8 })
      setRecent((rows || []) as any[])
    } catch (e) {
      setError(errMessage(e))
    }
  }, [warehouseId])

  useEffect(() => {
    void searchProducts('')
    void loadRecent()
    void loadCustomersAndCreditConfig()
    window.posApi?.sessions
      ?.getOpen?.({ tenantId: TENANT_ID, warehouseId } as any)
      .then((sess: any) => setCashSessionOpen(Boolean(sess?.id)))
      .catch(() => setCashSessionOpen(null))
    searchRef.current?.focus()
  }, [loadCustomersAndCreditConfig, loadRecent, searchProducts, warehouseId])

  // Atajos ergonómicos Cero-Mouse para cajero en Mostrador
  useEffect(() => {
    function onPosKey(e: KeyboardEvent) {
      if (checkoutOpen || ticketOpen || Boolean(variantProduct)) return
      const tag = (e.target as HTMLElement | null)?.tagName
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'

      if (e.key === 'F8') {
        e.preventDefault()
        if (cart.length > 0) {
          setPayError('')
          setCheckoutOpen(true)
        } else {
          toast.info('Ticket vacío', 'Agrega al menos un artículo antes de cobrar.')
        }
        return
      }

      if (e.altKey && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
        return
      }

      if (!isTyping && e.key === '/') {
        e.preventDefault()
        searchRef.current?.focus()
        return
      }

      if (e.altKey && e.key.toLowerCase() === 'c') {
        e.preventDefault()
        customerSelectRef.current?.focus()
        return
      }

      if (e.altKey && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        discountInputRef.current?.focus()
        discountInputRef.current?.select()
        return
      }

      if (e.altKey && e.key === 'Delete' && cart.length > 0) {
        e.preventDefault()
        if (cart.length <= 1 || window.confirm('¿Vaciar todas las partidas del ticket actual?')) {
          setCart([])
          toast.info('Ticket vaciado')
        }
      }
    }

    window.addEventListener('keydown', onPosKey)
    return () => window.removeEventListener('keydown', onPosKey)
  }, [cart.length, checkoutOpen, ticketOpen, variantProduct])

  useEffect(() => {
    if (searchTimer.current) window.clearTimeout(searchTimer.current)
    searchTimer.current = window.setTimeout(() => void searchProducts(query), 300)
    return () => {
      if (searchTimer.current) window.clearTimeout(searchTimer.current)
    }
  }, [query, searchProducts])

  async function openVariants(p: Product) {
    setVariantProduct(p)
    setVariants([])
    setLoadingVariants(true)
    try {
      const rows = await window.posApi.products.variantsList({
        tenantId: TENANT_ID,
        productId: p.id,
        warehouseId
      })
      setVariants((rows || []) as Variant[])
    } catch (e) {
      setError(errMessage(e))
      setVariantProduct(null)
    } finally {
      setLoadingVariants(false)
    }
  }

  function pushLine(line: Omit<CartLine, 'key' | 'qty'>, qty = 1) {
    const key = buildCartLineKey(line.productId, line.variantId)
    const inCart = cart.find((l) => l.key === key)
    const nextQty = (inCart?.qty || 0) + qty
    if (line.stock != null && nextQty > line.stock) {
      const msg = `Stock insuficiente para ${line.name} (disponible: ${line.stock})`
      setError(msg)
      toast.warning('Existencia insuficiente', msg)
      return
    }
    setError('')
    setCart((prev) =>
      inCart ? prev.map((l) => (l.key === key ? { ...l, qty: nextQty } : l)) : [...prev, { ...line, key, qty }]
    )
  }

  function addToCart(p: Product) {
    if (p.hasVariants) {
      void openVariants(p)
      return
    }
    const isClearance = Boolean(p.isClearance)
    const effectivePrice = resolveEffectiveUnitPrice({
      isClearance,
      clearancePrice: p.clearancePrice,
      baseSalePrice: p.salePrice,
      requirePositiveClearance: true
    })
    pushLine({
      productId: p.id,
      variantId: null,
      sku: p.sku,
      name: p.name,
      price: effectivePrice,
      taxRate: p.taxRate || 0,
      stock: p.trackInventory ? p.quantityAvailable : null,
      isClearance: isClearance ? 1 : 0,
      imageUrl: p.imageUrl
    })
  }

  function confirmVariant(variant: Variant, qty: number) {
    if (!variantProduct) return
    const isClearance = Boolean(variantProduct.isClearance)
    const effectivePrice = resolveEffectiveUnitPrice({
      isClearance,
      clearancePrice: variantProduct.clearancePrice,
      variantPriceOverride: variant.priceOverride,
      baseSalePrice: variantProduct.salePrice,
      requirePositiveClearance: true
    })
    pushLine(
      {
        productId: variantProduct.id,
        variantId: variant.id,
        sku: variant.sku,
        name: formatProductDisplayName(variantProduct.name, variant),
        price: effectivePrice,
        taxRate: variantProduct.taxRate || 0,
        stock: variantProduct.trackInventory ? variant.quantityAvailable : null,
        isClearance: isClearance ? 1 : 0,
        imageUrl: variant.imageUrl || variantProduct.imageUrl
      },
      qty
    )
    setVariantProduct(null)
  }

  function changeQty(key: string, delta: number) {
    const line = cart.find((l) => l.key === key)
    if (!line) return
    const next = line.qty + delta
    if (next <= 0) {
      setCart((prev) => prev.filter((l) => l.key !== key))
      return
    }
    if (line.stock != null && next > line.stock) {
      setError(`Stock insuficiente para ${line.name} (disponible: ${line.stock})`)
      return
    }
    setError('')
    setCart((prev) => prev.map((l) => (l.key === key ? { ...l, qty: next } : l)))
  }

  const addToCartRef = useRef(addToCart)
  addToCartRef.current = addToCart

  const addByCode = useCallback(
    async (code: string) => {
      const clean = (code || '').trim()
      if (!clean) return
      try {
        const rows = (await window.posApi.products.list({
          tenantId: TENANT_ID,
          warehouseId,
          q: clean,
          limit: 5
        })) as Product[]
        const exact =
          rows.find((p) => (p.barcode || '').replace(/\D/g, '') === clean.replace(/\D/g, '')) ||
          rows.find((p) => (p.sku || '').toLowerCase() === clean.toLowerCase()) ||
          rows[0]
        if (!exact) {
          setError(`Ningún producto coincide con el código ${clean}`)
          return
        }
        addToCartRef.current(exact)
      } catch (e) {
        setError(errMessage(e))
      }
    },
    [warehouseId]
  )

  const handleBarcodeScan = useCallback(
    (code: string) => {
      void addByCode(code)
    },
    [addByCode]
  )

  useBarcodeScanner({ onScan: handleBarcodeScan })

  /** Post-venta común: toast, ticket, limpieza del carrito y recargas. */
  async function handleSaleCreated(res: CreatedSaleResult) {
    setCheckoutOpen(false)
    setCodiOpen(false)
    setCodiCharge(null)
    setCart([])
    const summaryMsg = res.isCredit
      ? `Folio ${res.saleNumber} a crédito (${res.creditDays}d) · Saldo: ${money(res.balanceDue)}`
      : `Folio ${res.saleNumber} cobrado por ${money(res.totalAmount)}`
    toast.success('Venta registrada', summaryMsg)
    setTicket({
      saleNumber: res.saleNumber,
      soldAt: res.soldAt ?? null,
      warehouseCode: warehouseId,
      items: (res.items || []).map((i: any) => ({
        name: i.name,
        qty: i.qty,
        priceUnit: i.price,
        lineTotal: i.lineTotal,
        sku: i.sku,
        isClearance: i.isClearance
      })),
      payments: res.payments || [],
      subtotal: res.subtotal,
      discountPercent: res.discountPercent,
      discountAmount: res.discountAmount,
      taxAmount: res.taxAmount,
      totalAmount: res.totalAmount,
      cashReceived: res.cashReceived,
      changeAmount: res.changeAmount,
      isCredit: res.isCredit,
      creditDays: res.creditDays,
      dueAt: res.dueAt,
      paidAmount: res.paidAmount,
      balanceDue: res.balanceDue,
      customerName: res.customerName,
      customerCode: res.customerCode,
      customerTier: res.customerTier,
      status: res.status
    })
    setTicketOpen(true)
    await Promise.all([loadRecent(), searchProducts(query), loadCustomersAndCreditConfig()])
  }

  async function confirmPayment(payload: CheckoutConfirmPayload) {
    if (cart.length === 0 || charging) return
    setCharging(true)
    setPayError('')
    try {
      const res = await window.posApi.sales.create({
        tenantId: TENANT_ID,
        warehouseId,
        customerId: payload.customerId ?? selectedCustomerId,
        discountPercent,
        isCredit: payload.isCredit,
        creditDays: payload.creditDays,
        payments: payload.payments,
        cashReceived: payload.cashReceived,
        items: cart.map((l) => ({
          productId: l.productId,
          variantId: l.variantId,
          qty: l.qty,
          priceUnit: l.price
        }))
      })
      await handleSaleCreated(res)
    } catch (e) {
      setPayError(errMessage(e))
    } finally {
      setCharging(false)
    }
  }

  /** CobroDirecto: genera el QR CoDi por el total del carrito. La venta se
   *  crea solo cuando el pago queda confirmado (ver confirmCodiSale). */
  async function openCodiCheckout(amount: number) {
    if (cart.length === 0) return
    setCodiError('')
    try {
      const charge = await window.posApi.codi.createCharge({
        tenantId: TENANT_ID,
        amount,
        concept: 'Venta POS · CobroDirecto'
      })
      setCodiCharge(charge)
      setCheckoutOpen(false)
      setCodiOpen(true)
    } catch (e) {
      setPayError(errMessage(e))
    }
  }

  /** CobroDirecto: registra la venta con el pago CoDi ya confirmado. */
  async function confirmCodiSale(charge: CodiChargeDto) {
    if (cart.length === 0 || registeringCodiSale) return
    setRegisteringCodiSale(true)
    setCodiError('')
    try {
      const res = await window.posApi.codi.confirmSale({
        tenantId: TENANT_ID,
        chargeId: charge.id,
        sale: {
          tenantId: TENANT_ID,
          warehouseId,
          customerId: selectedCustomerId,
          discountPercent,
          items: cart.map((l) => ({
            productId: l.productId,
            variantId: l.variantId,
            qty: l.qty,
            priceUnit: l.price
          }))
        }
      })
      await handleSaleCreated(res)
    } catch (e) {
      setCodiError(errMessage(e))
    } finally {
      setRegisteringCodiSale(false)
    }
  }

  async function openTicket(sale: any) {
    setTicketOpen(true)
    setTicketLoading(true)
    setTicket(null)
    try {
      const detail = await window.posApi.sales.getById({ tenantId: TENANT_ID, id: sale.id })
      if (!detail) throw new Error('Venta no encontrada')
      setTicket({
        saleNumber: detail.saleNumber,
        soldAt: detail.soldAt,
        warehouseCode: warehouseId,
        items: (detail.items || []).map((i: any) => ({
          name: i.displayName || i.name,
          qty: i.qty,
          priceUnit: i.priceUnit,
          lineTotal: i.lineTotal,
          sku: i.sku,
          isClearance: i.isClearance
        })),
        payments: detail.payments || [],
        subtotal: detail.subtotal,
        discountPercent: detail.discountPercent,
        discountAmount: detail.discountAmount,
        taxAmount: detail.taxAmount,
        totalAmount: detail.totalAmount,
        cashReceived: detail.cashReceived,
        changeAmount: detail.changeAmount,
        isCredit: detail.isCredit,
        creditDays: detail.creditDays,
        dueAt: detail.dueAt,
        paidAmount: detail.paidAmount,
        balanceDue: detail.balanceDue,
        customerName: detail.customerName,
        customerCode: detail.customerCode,
        customerTier: detail.customerTier,
        status: detail.status
      })
    } catch (e) {
      setError(errMessage(e))
      setTicketOpen(false)
    } finally {
      setTicketLoading(false)
    }
  }

  async function voidSale(sale: any) {
    if (!window.confirm(`¿Anular el folio ${sale.saleNumber}? Se reintegrará la existencia al almacén.`)) return
    setError('')
    try {
      await window.posApi.sales.void({ tenantId: TENANT_ID, id: sale.id, reason: 'Anulada desde POS' })
      toast.info(`Folio ${sale.saleNumber} anulado`, 'La existencia fue reintegrada al almacén.')
      await Promise.all([loadRecent(), searchProducts(query), loadCustomersAndCreditConfig()])
    } catch (e) {
      const msg = errMessage(e)
      setError(msg)
      toast.error('No se pudo anular el folio', msg)
    }
  }

  function stockBadge(p: Product) {
    if (!p.trackInventory) return <span className="text-[11px] text-ink-muted">Libre</span>
    const qty = p.quantityAvailable ?? 0
    return (
      <Badge tone={qty <= 0 ? 'danger' : qty <= 5 ? 'warning' : 'neutral'}>
        {qty <= 0 ? 'Agotado' : `${qty} u.`}
      </Badge>
    )
  }

  function productRow(p: Product, dense: boolean) {
    const isClearance = Boolean(p.isClearance)
    const effectivePrice =
      isClearance && p.clearancePrice != null && p.clearancePrice > 0 ? p.clearancePrice : p.salePrice
    return (
      <button
        type="button"
        onClick={() => addToCart(p)}
        className="w-full text-left px-3.5 py-2 hover:bg-brand-soft/60 transition-colors duration-100 cursor-pointer"
      >
        <div className="flex items-center gap-3">
          <Thumb src={p.imageUrl} alt="" size={dense ? 30 : 36} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="text-xs font-semibold text-ink truncate">{p.name}</p>
              {isClearance ? (
                <span className="shrink-0 inline-flex items-center rounded bg-rose-600 text-white font-bold text-[9px] px-1 py-0.2 tracking-wider">
                  REMATE
                </span>
              ) : null}
            </div>
            <p className="text-[11px] text-ink-muted font-mono truncate">
              {p.sku}
              {p.hasVariants ? ' · Seleccionar talla/color' : ''}
            </p>
          </div>
          <div className="text-right shrink-0">
            {isClearance ? (
              <div>
                <p className="text-[10px] text-ink-muted line-through nums">{money(p.salePrice)}</p>
                <p className="text-xs font-bold font-mono nums text-rose-600">{money(effectivePrice)}</p>
              </div>
            ) : (
              <p className="text-xs font-bold font-mono nums text-ink">{money(p.salePrice)}</p>
            )}
            <div className="mt-0.5 flex justify-end">{stockBadge(p)}</div>
          </div>
        </div>
      </button>
    )
  }

  function productCard(p: Product) {
    const isClearance = Boolean(p.isClearance)
    const effectivePrice =
      isClearance && p.clearancePrice != null && p.clearancePrice > 0 ? p.clearancePrice : p.salePrice
    return (
      <button
        type="button"
        onClick={() => addToCart(p)}
        className="group flex flex-col text-left bg-surface border border-line rounded-card overflow-hidden shadow-card hover:border-brand-400 hover:shadow-raised active:scale-[0.99] transition-all duration-150 cursor-pointer w-full h-full"
      >
        <div className="relative">
          <Thumb src={p.imageUrl} alt="" fluid className="w-full h-28 rounded-none border-0" />
          <div className="absolute top-1.5 right-1.5">{stockBadge(p)}</div>
          {isClearance ? (
            <div className="absolute top-1.5 left-1.5">
              <span className="inline-flex items-center rounded bg-rose-600 text-white font-bold text-[9px] px-1.5 py-0.5 tracking-wider shadow-sm">
                REMATE
              </span>
            </div>
          ) : null}
        </div>
        <div className="p-2.5 flex-1 flex flex-col justify-between space-y-1.5">
          <div>
            <p className="text-xs font-semibold text-ink group-hover:text-brand-700 line-clamp-1">
              {p.name}
            </p>
            <p className="text-[11px] text-ink-muted font-mono truncate">{p.sku}</p>
          </div>
          <div className="pt-1 border-t border-line/60 flex items-center justify-between gap-1">
            {isClearance ? (
              <div className="flex items-baseline gap-1">
                <span className="text-[10px] text-ink-muted line-through nums">{money(p.salePrice)}</span>
                <span className="text-xs font-bold font-mono nums text-rose-600">{money(effectivePrice)}</span>
              </div>
            ) : (
              <span className="text-xs font-bold font-mono nums text-ink">{money(p.salePrice)}</span>
            )}
            {p.hasVariants ? (
              <span className="text-[10px] font-semibold text-brand-700 bg-brand-50 px-1.5 py-0.5 rounded">
                Tallas →
              </span>
            ) : (
              <span className="text-[10px] text-ink-muted group-hover:text-brand-600 font-medium">
                + Agregar
              </span>
            )}
          </div>
        </div>
      </button>
    )
  }

  const isWholesaleSelected = selectedCustomer?.customerTier === 'wholesale'

  return (
    <div className="p-5 space-y-4">
      {/* Cabecera de Terminal POS */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-line">
        <div className="flex items-center gap-3">
          <span className="h-4 w-1 rounded-full bg-brand-600" aria-hidden="true" />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-semibold text-ink tracking-tight">
                Terminal Punto de Venta
              </h1>
              <span className="inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-mono font-semibold text-emerald-700">
                <Barcode size={12} />
                LECTOR ACTIVO
              </span>
            </div>
            <p className="text-xs text-ink-muted flex items-center gap-1.5 mt-0.5">
              <Warehouse size={12} className="text-brand-600" />
              Sucursal / Almacén: <strong className="font-mono text-ink">{warehouseId}</strong> · Venta a Público General o Mayorista con Descuento y Crédito
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {cashSessionOpen !== null ? (
            <Link
              to="/cash"
              title="Ir a Corte de Turno y Caja (F5)"
              className="inline-flex"
            >
              <Badge tone={cashSessionOpen ? 'success' : 'warning'}>
                <Wallet size={12} />
                {cashSessionOpen ? 'Caja abierta' : 'Abrir fondo de caja'}
              </Badge>
            </Link>
          ) : null}
          <Badge tone={isWholesaleSelected ? 'brand' : 'neutral'}>
            {isWholesaleSelected ? <UserCheck size={12} /> : <Users size={12} />}
            {selectedCustomer ? selectedCustomer.name : 'Público en General'}
            {discountPercent > 0 ? ` (-${discountPercent}%)` : ''}
          </Badge>
          <Badge tone="brand">
            <ShoppingBag size={12} aria-hidden="true" />
            {itemCount} {itemCount === 1 ? 'partida' : 'partidas'}
          </Badge>
          <ViewModeToggle value={view} onChange={setView} options={['table', 'list', 'grid']} />
        </div>
      </div>

      {error ? (
        <Alert variant="error" onRetry={() => void searchProducts(query)}>
          {error}
        </Alert>
      ) : null}

      {/* Layout Principal: Catálogo (8 cols) + Ticket Digital Registradora (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 space-y-3">
          <Card>
            <TableToolbar
              title="Catálogo de Artículos Disponibles"
              count={products.length}
              countLabel="registros"
              icon={<Package size={15} />}
              primaryAction={
                <span className="text-[11px] font-mono text-ink-muted">
                  Vista: {view === 'grid' ? 'Mosaico' : view === 'list' ? 'Compacta' : 'Tabla Contable'}
                </span>
              }
              filters={
                <>
                  <div className="relative w-full max-w-2xl">
                    <Search
                      size={15}
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
                    />
                    <Input
                      id="pos-search"
                      ref={searchRef}
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void addByCode(query)
                        }
                      }}
                      autoComplete="off"
                      data-tour="pos-search"
                      placeholder="Escanear código de barras, teclear SKU o nombre del modelo y presionar Enter…"
                      className="pl-9 font-mono text-xs h-9 w-full"
                    />
                  </div>
                  {query ? (
                    <Button size="sm" variant="ghost" onClick={() => setQuery('')}>
                      Limpiar
                    </Button>
                  ) : null}
                </>
              }
              groupBy={productGroupBy}
              onGroupByChange={changeProductGroupBy}
              groupOptions={PRODUCT_GROUP_OPTIONS}
            />
            {searching && products.length === 0 ? (
              <SkeletonRows rows={6} cols={3} />
            ) : products.length === 0 ? (
              <EmptyState
                icon={Package}
                title="Sin coincidencias en catálogo"
                description={
                  query
                    ? `Ningún artículo coincide con “${query}”.`
                    : 'Importa tu catálogo maestro desde el módulo Importar CSV (F10).'
                }
              />
            ) : view === 'grid' ? (
              <div className="p-3 grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5 max-h-[540px] overflow-y-auto">
                {products.map((p) => (
                  <div key={p.id}>{productCard(p)}</div>
                ))}
              </div>
            ) : view === 'list' ? (
              <div className="divide-y divide-line max-h-[540px] overflow-y-auto">
                {products.map((p) => (
                  <div key={p.id}>{productRow(p, false)}</div>
                ))}
              </div>
            ) : (
              <div className="max-h-[540px] overflow-y-auto">
                <Table>
                  <THead>
                    <TR>
                      <TH className="w-11">Img</TH>
                      <TH className="data-cell-primary">Descripción</TH>
                      <TH>SKU</TH>
                      <TH align="right" className="data-cell-num">P. Unitario</TH>
                      <TH align="right" className="data-cell-num">Existencia</TH>
                      <TH align="right" className="data-cell-actions">Acción</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {productTableRows.map((row) => {
                      if (row.kind === 'group') {
                        return (
                          <TableGroupRow
                            key={`group-${row.key}`}
                            group={row}
                            colSpan={6}
                            onToggle={() => toggleProductGroup(row.key)}
                          />
                        )
                      }
                      const p = row.row
                      const isClearance = Boolean(p.isClearance)
                      const effectivePrice =
                        isClearance && p.clearancePrice != null && p.clearancePrice > 0 ? p.clearancePrice : p.salePrice
                      return (
                        <TR key={p.id}>
                          <TD>
                            <Thumb src={p.imageUrl} alt="" size={30} />
                          </TD>
                          <TD className="data-cell-primary text-ink font-medium text-xs">
                            <div className="flex items-center gap-1.5">
                              <span>{p.name}</span>
                              {isClearance ? (
                                <span className="inline-flex items-center rounded bg-rose-600 text-white font-bold text-[9px] px-1 py-0.2">
                                  REMATE
                                </span>
                              ) : null}
                            </div>
                          </TD>
                          <TD className="font-mono text-xs">{p.sku}</TD>
                          <TD align="right" className="data-cell-num font-mono text-xs">
                            {isClearance ? (
                              <div className="flex flex-col items-end">
                                <span className="text-[10px] text-ink-muted line-through">{money(p.salePrice)}</span>
                                <span className="font-bold text-rose-600">{money(effectivePrice)}</span>
                              </div>
                            ) : (
                              money(p.salePrice)
                            )}
                          </TD>
                          <TD align="right" className="data-cell-num">{stockBadge(p)}</TD>
                          <TD align="right" className="data-cell-actions">
                            <Button size="sm" variant="subtle" onClick={() => addToCart(p)}>
                              {p.hasVariants ? 'Talla/Color' : '+ Agregar'}
                            </Button>
                          </TD>
                        </TR>
                      )
                    })}
                  </TBody>
                </Table>
              </div>
            )}
          </Card>
        </div>

        {/* Columna Derecha: Registradora / Ticket en Curso */}
        <Card className="lg:col-span-4 lg:sticky lg:top-4 border-slate-300 shadow-raised">
          {/* Visor Digital de Registradora */}
          <div className="bg-slate-900 text-white p-4 border-b border-slate-800">
            <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-400">
              <span>TOTAL A COBRAR (MXN)</span>
              <span>{itemCount} UNIDADES</span>
            </div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl font-bold font-mono nums text-emerald-400 tracking-tight">
                {money(total)}
              </span>
              {cart.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-[11px] text-rose-400 hover:text-rose-300 underline cursor-pointer"
                >
                  Vaciar ticket
                </button>
              ) : null}
            </div>
            {discountPercent > 0 && grossSubtotal > 0 ? (
              <div className="mt-1 flex items-center justify-between text-[11px] font-mono text-amber-300">
                <span>Desc. aplicado ({discountPercent}%)</span>
                <span>-{money(discountAmount)}</span>
              </div>
            ) : null}
          </div>

          {/* Selector de Cliente (Público en General vs Mayorista) y Descuento */}
          <div data-tour="pos-customer" className="p-3 bg-surface-muted/80 border-b border-line space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5 p-0.5 rounded-md bg-surface border border-line">
              <button
                type="button"
                onClick={() => switchTierQuick('general')}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded text-[11px] font-semibold transition-all cursor-pointer ${
                  !isWholesaleSelected
                    ? 'bg-slate-800 text-white shadow-xs'
                    : 'text-ink-soft hover:text-ink'
                }`}
              >
                <Users size={12} />
                Público en General
              </button>
              <button
                type="button"
                onClick={() => switchTierQuick('wholesale')}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded text-[11px] font-semibold transition-all cursor-pointer ${
                  isWholesaleSelected
                    ? 'bg-brand-600 text-white shadow-xs'
                    : 'text-ink-soft hover:text-ink'
                }`}
              >
                <UserCheck size={12} />
                Cliente Mayorista
              </button>
            </div>

            <div>
              <label htmlFor="pos-customer-select" className="block text-[11px] font-medium text-ink-soft mb-1">
                Cliente asignado al ticket <span className="text-ink-muted font-mono">(Alt+C)</span>
              </label>
              <Select
                ref={customerSelectRef}
                id="pos-customer-select"
                value={selectedCustomerId || ''}
                onChange={(e) => handleSelectCustomer(e.target.value || null)}
                className="h-8 text-xs"
              >
                <option value="">Público en General (Sin registro)</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code ? `[${c.code}] ` : ''}
                    {c.name} · {c.customerTier === 'wholesale' ? `Mayorista (-${c.discountPercent}%)` : 'General'}
                  </option>
                ))}
              </Select>
            </div>

            {/* Control de Descuento por Cliente */}
            <div data-tour="pos-discount" className="space-y-1.5 pt-1 border-t border-line/70">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-ink-soft flex items-center gap-1">
                  <Percent size={11} className="text-brand-600" />
                  Descuento (%) <span className="text-ink-muted font-mono">(Alt+D)</span>
                </span>
                <div className="flex items-center gap-1">
                  <Input
                    ref={discountInputRef}
                    id="pos-discount-input"
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={String(discountPercent)}
                    onChange={(e) =>
                      setDiscountPercent(Math.max(0, Math.min(100, Number(e.target.value) || 0)))
                    }
                    className="w-16 h-6 text-right font-mono text-xs px-1.5 nums"
                  />
                  <span className="text-xs font-mono text-ink-muted">%</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {QUICK_DISCOUNTS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDiscountPercent(d)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border transition-colors cursor-pointer ${
                      discountPercent === d
                        ? 'bg-brand-600 text-white border-brand-600'
                        : 'bg-surface text-ink-soft border-line hover:border-brand-400'
                    }`}
                  >
                    {d}%
                  </button>
                ))}
              </div>
            </div>

            {/* Indicador de Línea de Crédito del Cliente */}
            {selectedCustomer && selectedCustomer.code !== '0001' ? (
              <div className="rounded bg-surface border border-line px-2.5 py-1.5 text-[11px] flex items-center justify-between">
                <span className="text-ink-soft flex items-center gap-1">
                  <CalendarClock size={12} className="text-amber-600" />
                  Plazo: <strong>{selectedCustomer.creditDays || creditConfig.defaultCreditDays}d</strong>
                </span>
                <span className="font-mono text-ink">
                  Créd. Disp:{' '}
                  <strong
                    className={
                      selectedCustomer.availableCredit > 0 ? 'text-emerald-700' : 'text-rose-600'
                    }
                  >
                    {money(selectedCustomer.availableCredit)}
                  </strong>
                </span>
              </div>
            ) : null}
          </div>

          <div className="max-h-[260px] overflow-y-auto divide-y divide-line bg-surface">
            {cart.length === 0 ? (
              <EmptyState
                icon={ShoppingBag}
                title="Ticket sin partidas"
                description="Escanea un código de barras o haz clic en un artículo del catálogo."
                className="py-7"
              />
            ) : (
              cart.map((l) => (
                <div key={l.key} className="px-3.5 py-2.5 hover:bg-surface-muted/60 transition-colors">
                  <div className="flex justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Thumb src={l.imageUrl} alt="" size={32} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-semibold text-ink truncate">{l.name}</span>
                          {Boolean(l.isClearance) ? (
                            <span className="shrink-0 inline-flex items-center rounded bg-rose-100 text-rose-700 border border-rose-300 font-bold text-[9px] px-1 py-0.2">
                              REMATE
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-bold font-mono nums text-ink whitespace-nowrap">
                      {money(l.price * l.qty)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-ink-muted font-mono mt-0.5">
                    <span>{l.sku}</span>
                    <span>
                      {l.qty} × {money(l.price)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-2">
                    <div className="inline-flex items-center rounded border border-line-strong bg-surface-muted">
                      <button
                        type="button"
                        aria-label={`Quitar una unidad de ${l.name}`}
                        onClick={() => changeQty(l.key, -1)}
                        className="h-6 w-7 flex items-center justify-center text-xs font-bold text-ink hover:bg-surface-sunken cursor-pointer"
                      >
                        −
                      </button>
                      <span className="w-8 text-center text-xs font-mono font-semibold nums text-ink border-x border-line">
                        {l.qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Agregar una unidad de ${l.name}`}
                        onClick={() => changeQty(l.key, 1)}
                        className="h-6 w-7 flex items-center justify-center text-xs font-bold text-ink hover:bg-surface-sunken cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                    <button
                      type="button"
                      aria-label={`Quitar ${l.name} del carrito`}
                      onClick={() => setCart((prev) => prev.filter((x) => x.key !== l.key))}
                      className="inline-flex items-center gap-1 text-[11px] text-ink-muted hover:text-danger transition-colors cursor-pointer"
                    >
                      <Trash2 size={12} />
                      Quitar
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="border-t border-line bg-surface-muted/80 px-4 py-3 space-y-1.5 text-xs">
            <div className="flex justify-between text-ink-soft">
              <span>Subtotal lista</span>
              <span className="font-mono nums">{money(grossSubtotal)}</span>
            </div>
            {discountPercent > 0 ? (
              <div className="space-y-0.5">
                <div className="flex justify-between text-emerald-700 font-medium">
                  <span>
                    Descuento {isWholesaleSelected ? 'Mayorista' : 'Cliente'} ({discountPercent}%)
                  </span>
                  <span className="font-mono nums">-{money(discountAmount)}</span>
                </div>
                {hasClearanceItems ? (
                  <p className="text-[10px] text-amber-700 leading-tight">
                    * Partidas en [REMATE] exentas de descuento adicional.
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="flex justify-between text-ink-soft">
              <span>Impuestos (IVA trasladado)</span>
              <span className="font-mono nums">{money(tax)}</span>
            </div>
            <div className="pt-1.5 border-t border-line flex justify-between text-sm font-bold text-ink">
              <span>Importe Neto</span>
              <span className="font-mono nums">{money(total)}</span>
            </div>
            <Button
              data-tour="pos-pay"
              variant="primary"
              size="lg"
              fullWidth
              icon={<CreditCard size={16} />}
              className="mt-2 font-semibold"
              disabled={cart.length === 0}
              onClick={() => {
                setPayError('')
                setCheckoutOpen(true)
              }}
            >
              <span>{`Cobrar (${money(total)})`}</span>
              <kbd className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-mono bg-white/20 text-white">
                F8
              </kbd>
            </Button>
          </div>
        </Card>
      </div>

      {/* Tabla de Ventas Recientes del Almacén */}
      <Card>
        <TableToolbar
          title="Últimos Folios Emitidos en Sucursal"
          count={recent.length}
          countLabel="folios"
          icon={<Receipt size={15} />}
          primaryAction={
            <Button size="sm" variant="secondary" icon={<Receipt size={13} />} onClick={() => void loadRecent()}>
              Refrescar
            </Button>
          }
          groupBy={posSaleGroupBy}
          onGroupByChange={changePosSaleGroupBy}
          groupOptions={POS_SALE_GROUP_OPTIONS}
        />
        {recent.length === 0 ? (
          <EmptyState icon={Receipt} title="Sin ventas registradas" description="Aún no se han emitido folios en este almacén." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH className="data-cell-primary">Folio</TH>
                <TH className="data-cell-date">Hora</TH>
                <TH>Cliente / Categoría</TH>
                <TH>Condición / Pago</TH>
                <TH>Estado</TH>
                <TH align="right" className="data-cell-num">Descuento</TH>
                <TH align="right" className="data-cell-num">Importe</TH>
                <TH align="right" className="data-cell-num">Saldo Crédito</TH>
                <TH align="right" className="data-cell-actions">Operaciones</TH>
              </TR>
            </THead>
            <TBody>
              {posSaleTableRows.map((row) => {
                if (row.kind === 'group') {
                  return (
                    <TableGroupRow
                      key={`group-${row.key}`}
                      group={row}
                      colSpan={9}
                      onToggle={() => togglePosSaleGroup(row.key)}
                      sumLabel="Total"
                    />
                  )
                }
                const s = row.row
                return (
                  <TR key={s.id}>
                    <TD className="data-cell-primary font-mono text-xs font-semibold text-ink">{s.saleNumber}</TD>
                  <TD className="data-cell-date nums font-mono text-xs">{fmtTime(s.soldAt)}</TD>
                  <TD className="text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium text-ink truncate max-w-[180px]">
                        {s.customerName
                          ? `${s.customerCode ? `[${s.customerCode}] ` : ''}${s.customerName}`
                          : 'Público en General'}
                      </span>
                      {s.customerTier === 'wholesale' ? (
                        <Badge tone="brand">Mayorista</Badge>
                      ) : null}
                    </div>
                  </TD>
                  <TD className="text-xs">
                    {s.isCredit ? (
                      <Badge tone="warning">
                        Crédito {s.creditDays || 30}d{s.dueAt ? ` · Vence ${String(s.dueAt).slice(0, 10)}` : ''}
                      </Badge>
                    ) : s.paymentMethod === 'mixed' ? (
                      <Badge tone="info">Pago mixto</Badge>
                    ) : s.paymentMethod === 'card' ? (
                      'Tarjeta'
                    ) : s.paymentMethod === 'transfer' ? (
                      'Transferencia'
                    ) : (
                      'Efectivo'
                    )}
                  </TD>
                  <TD>
                    <StatusBadge status={s.status} />
                  </TD>
                  <TD align="right" className="data-cell-num font-mono text-xs nums text-emerald-700">
                    {Number(s.discountAmount) > 0
                      ? `-${money(s.discountAmount)} (${s.discountPercent || 0}%)`
                      : '—'}
                  </TD>
                  <TDMoney>{money(s.totalAmount)}</TDMoney>
                  <TD align="right" className="data-cell-num font-mono text-xs nums">
                    {Number(s.balanceDue) > 0.009 ? (
                      <span className="font-semibold text-amber-700">{money(s.balanceDue)}</span>
                    ) : (
                      <span className="text-ink-muted">$0.00</span>
                    )}
                  </TD>
                  <TD align="right" className="data-cell-actions">
                    <div className="flex justify-end gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<Printer size={12} />}
                        onClick={() => void openTicket(s)}
                      >
                        Ticket
                      </Button>
                      {s.status !== 'void' ? (
                        <Button size="sm" variant="ghost" onClick={() => void voidSale(s)}>
                          Anular
                        </Button>
                      ) : null}
                    </div>
                    </TD>
                  </TR>
                )
              })}
            </TBody>
            {recent.length > 0 ? (
              <TFoot>
                <TR>
                  <TD colSpan={6} className="text-xs font-semibold text-ink-soft">
                    Suma de últimos folios activos ({recent.filter((r) => r.status !== 'void').length})
                  </TD>
                  <TDMoney className="font-bold">
                    {money(
                      recent
                        .filter((r) => r.status !== 'void')
                        .reduce((acc, r) => acc + (Number(r.totalAmount) || 0), 0)
                    )}
                  </TDMoney>
                  <TDMoney className="text-warning-ink font-semibold">
                    {money(
                      recent
                        .filter((r) => r.status !== 'void')
                        .reduce((acc, r) => acc + (Number(r.balanceDue) || 0), 0)
                    )}
                  </TDMoney>
                  <TD />
                </TR>
              </TFoot>
            ) : null}
          </Table>
        )}
      </Card>

      {/* Barra Visible de Atajos Rápidos de Cajero (Ergonomía Cero-Mouse) */}
      <div className="bg-surface border border-line rounded-lg px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-soft shadow-xs">
        <div className="flex items-center gap-1.5 font-semibold text-ink">
          <Keyboard size={13} className="text-brand-600 dark:text-brand-400" />
          <span>Atajos de Caja:</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            <kbd className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-surface-muted border border-line text-ink">/</kbd>{' '}
            o <kbd className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-surface-muted border border-line text-ink">Alt+B</kbd> Buscar
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-surface-muted border border-line text-ink">Alt+C</kbd> Cliente
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-surface-muted border border-line text-ink">Alt+D</kbd> Descuento
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-brand-soft border border-brand-line text-brand-700 dark:text-brand-300 font-bold">F8</kbd> Cobrar
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-surface-muted border border-line text-ink">Alt+Supr</kbd> Vaciar
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-surface-muted border border-line text-ink">F4</kbd> Ventas
          </span>
          <span>
            <kbd className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-surface-muted border border-line text-ink">F5</kbd> Corte
          </span>
        </div>
      </div>

      <VariantModal
        product={variantProduct}
        variants={variants}
        loading={loadingVariants}
        onClose={() => setVariantProduct(null)}
        onConfirm={confirmVariant}
      />

      <PaymentModal
        open={checkoutOpen}
        subtotal={grossSubtotal}
        discountPercent={discountPercent}
        discountAmount={discountAmount}
        total={total}
        customer={selectedCustomer}
        customers={customers}
        creditTerms={creditConfig.creditTerms}
        defaultCreditDays={creditConfig.defaultCreditDays}
        onSelectCustomer={(id) => handleSelectCustomer(id)}
        onClose={() => setCheckoutOpen(false)}
        onConfirm={(payload) => void confirmPayment(payload)}
        onCodi={(payload) => void openCodiCheckout(payload.amount)}
        submitting={charging}
        error={payError}
      />

      <CodiPaymentModal
        open={codiOpen}
        tenantId={TENANT_ID}
        charge={codiCharge}
        onChargeUpdate={setCodiCharge}
        onClose={() => setCodiOpen(false)}
        onNewCharge={() => void openCodiCheckout(total)}
        onRegisterSale={(charge) => void confirmCodiSale(charge)}
        registeringSale={registeringCodiSale}
        error={codiError}
      />

      <TicketModal open={ticketOpen} onClose={() => setTicketOpen(false)} sale={ticket} loading={ticketLoading} />
    </div>
  )
}
