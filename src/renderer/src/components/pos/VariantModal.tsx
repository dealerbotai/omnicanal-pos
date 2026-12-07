import { useEffect, useMemo, useState } from 'react'
import { Button, Modal, Spinner, Thumb } from '../ui'
import { money } from '../../lib/helpers'
import { cn } from '../../lib/cn'

export type Variant = {
  id: string
  productId: string
  size: string | null
  color: string | null
  sku: string
  priceOverride: number | null
  quantityAvailable: number | null
  imageUrl?: string | null
}

const stockOf = (v: Variant) => (v.quantityAvailable == null ? Infinity : v.quantityAvailable)

/**
 * Selector de talla/color. Sólo se piden las dimensiones que el producto
 * realmente usa y las combinaciones agotadas se ven pero no se pueden elegir.
 */
export function VariantModal({
  product,
  variants,
  loading,
  onClose,
  onConfirm,
  confirmLabel = 'Agregar al carrito',
  showPrice = true
}: {
  product: { id: string; name: string; sku: string; salePrice: number; imageUrl?: string | null } | null
  variants: Variant[]
  loading: boolean
  onClose: () => void
  onConfirm: (variant: Variant, qty: number) => void
  /** Texto del botón principal (POS agrega al carrito, transferencias agrega a la lista). */
  confirmLabel?: string
  showPrice?: boolean
}) {
  const [size, setSize] = useState('')
  const [color, setColor] = useState('')
  const [qty, setQty] = useState(1)

  const sizes = useMemo(
    () =>
      Array.from(new Set(variants.map((v) => v.size || '').filter(Boolean))).sort(
        (a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0)
      ),
    [variants]
  )
  const colors = useMemo(() => Array.from(new Set(variants.map((v) => v.color || '').filter(Boolean))), [variants])

  useEffect(() => {
    if (!product) return
    setQty(1)
    // Si hay una sola opción, ya queda elegida.
    setSize(sizes.length === 1 ? sizes[0] : '')
    setColor(colors.length === 1 ? colors[0] : '')
  }, [product, sizes, colors])

  const selected =
    variants.find(
      (v) => (sizes.length === 0 || (v.size || '') === size) && (colors.length === 0 || (v.color || '') === color)
    ) || null

  function stockFor(nextSize: string, nextColor: string): number {
    const v = variants.find(
      (x) =>
        (sizes.length === 0 || (x.size || '') === nextSize) && (colors.length === 0 || (x.color || '') === nextColor)
    )
    return v ? stockOf(v) : 0
  }

  const maxQty = selected ? stockOf(selected) : 0
  const blocked = !selected || maxQty <= 0

  return (
    <Modal
      open={!!product}
      onClose={onClose}
      title={product?.name ?? ''}
      description={product ? `${product.sku}${showPrice ? ` · desde ${money(product.salePrice)}` : ''}` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            disabled={blocked}
            onClick={() => selected && onConfirm(selected, Math.max(1, qty))}
            data-autofocus
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {loading ? (
        <Spinner label="Cargando variantes" />
      ) : variants.length === 0 ? (
        <p className="text-sm text-ink-muted">Este producto no tiene variantes registradas.</p>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <Thumb
              src={
                selected?.imageUrl ||
                (color ? variants.find((v) => (v.color || '') === color && v.imageUrl)?.imageUrl : null) ||
                product?.imageUrl
              }
              alt=""
              size={56}
            />
            <p className="text-xs text-ink-muted">
              Elegí {sizes.length > 0 ? 'talla' : ''}
              {sizes.length > 0 && colors.length > 0 ? ' y ' : ''}
              {colors.length > 0 ? 'color' : ''} para ver la disponibilidad.
            </p>
          </div>

          {colors.length > 0 ? (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted mb-1.5">Color</p>
              <div className="flex flex-wrap gap-1.5">
                {colors.map((c) => {
                  const anyStock = variants.some(
                    (v) => (v.color || '') === c && stockOf(v) > 0
                  )
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColor(c)}
                      aria-pressed={color === c}
                      disabled={!anyStock}
                      className={cn(
                        'px-3 py-1.5 rounded-lg border text-sm transition-colors duration-150 cursor-pointer',
                        'disabled:opacity-45 disabled:cursor-not-allowed',
                        color === c
                          ? 'border-brand-600 bg-brand-soft text-brand-700 font-medium'
                          : 'border-line-strong text-ink-soft hover:border-ink-muted'
                      )}
                    >
                      {c}
                      {!anyStock ? <span className="ml-1 text-xs">agotado</span> : null}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          {sizes.length > 0 ? (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted mb-1.5">Talla</p>
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
                {sizes.map((s) => {
                  const stock = stockFor(s, colors.length > 0 ? color : '')
                  const out = stock <= 0
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSize(s)}
                      aria-pressed={size === s}
                      disabled={out}
                      title={out ? `Talla ${s}: agotada` : `Talla ${s}: ${stock} disponibles`}
                      className={cn(
                        'flex flex-col items-center px-2 py-1.5 rounded-lg border text-sm nums transition-colors duration-150 cursor-pointer',
                        'disabled:opacity-45 disabled:cursor-not-allowed',
                        size === s
                          ? 'border-brand-600 bg-brand-soft text-brand-700 font-semibold'
                          : 'border-line-strong text-ink-soft hover:border-ink-muted'
                      )}
                    >
                      <span>{s}</span>
                      <span className="text-[10px] font-normal text-ink-muted">
                        {stock === Infinity ? '∞' : stock}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          {selected ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface-muted px-3 py-2">
              <div className="min-w-0 text-sm">
                <p className="font-mono text-xs text-ink-muted truncate">{selected.sku}</p>
                <p className="text-ink font-semibold nums">
                  {showPrice ? money(selected.priceOverride ?? product?.salePrice ?? 0) : null}
                  <span
                    className={cn(
                      'text-xs font-normal',
                      showPrice && 'ml-2',
                      stockOf(selected) <= 0 ? 'text-danger-ink' : 'text-success-ink'
                    )}
                  >
                    {stockOf(selected) === Infinity ? 'sin control de stock' : `${stockOf(selected)} disponibles`}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  size="icon"
                  variant="secondary"
                  aria-label="Quitar una unidad"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                >
                  −
                </Button>
                <span className="w-8 text-center text-sm nums">{qty}</span>
                <Button
                  size="icon"
                  variant="secondary"
                  aria-label="Agregar una unidad"
                  onClick={() => setQty((q) => Math.min(maxQty === Infinity ? 999 : maxQty, q + 1))}
                >
                  +
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-ink-muted">Seleccioná las opciones para ver precio y disponibilidad.</p>
          )}
        </div>
      )}
    </Modal>
  )
}
