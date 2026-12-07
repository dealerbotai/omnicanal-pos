import { onImageFallback, productImage } from '../../lib/images'
import { cn } from '../../lib/cn'

/**
 * Miniatura cuadrada con tamaño reservado (evita CLS) y fallback a la
 * imagen por defecto si la URL del producto falla.
 */
export function Thumb({
  src,
  alt,
  size = 40,
  fluid = false,
  className
}: {
  src?: string | null
  alt: string
  size?: number
  /** Cuando el tamaño lo define el contenedor (tarjetas en grilla). */
  fluid?: boolean
  className?: string
}) {
  return (
    <img
      src={productImage(src)}
      alt={alt}
      width={fluid ? undefined : size}
      height={fluid ? undefined : size}
      loading="lazy"
      decoding="async"
      onError={onImageFallback}
      style={fluid ? undefined : { width: size, height: size }}
      className={cn('rounded-lg object-cover border border-line bg-surface-sunken shrink-0', className)}
    />
  )
}
