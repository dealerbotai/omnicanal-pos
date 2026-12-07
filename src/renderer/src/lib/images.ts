import defaultImage from '../../../../default.jpg'

export function productImage(url?: string | null): string {
  return url && url.trim() ? url : defaultImage
}

export function onImageFallback(e: { currentTarget: HTMLImageElement }) {
  const el = e.currentTarget
  if (el.src !== defaultImage) el.src = defaultImage
}
