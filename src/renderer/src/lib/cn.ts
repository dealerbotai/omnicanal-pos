import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/**
 * Une clases resolviendo conflictos de Tailwind.
 * Permite que quien usa un componente pise los estilos por defecto.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}
