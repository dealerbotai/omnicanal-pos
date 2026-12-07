import {
  Children,
  cloneElement,
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type LabelHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes
} from 'react'
import { cn } from '../../lib/cn'

const CONTROL = [
  'w-full h-[36px] rounded-control border border-line-strong bg-surface px-[12px] text-[14px] leading-[1.35] text-ink',
  'shadow-sm',
  'placeholder:text-ink-muted/70 transition-all duration-200',
  'hover:border-slate-400',
  'focus:outline-none focus:border-focus focus:ring-[3px] focus:ring-focus/15',
  'disabled:cursor-not-allowed disabled:bg-disabled disabled:border-line disabled:text-disabled-ink',
  'read-only:bg-disabled read-only:border-line read-only:text-disabled-ink'
].join(' ')

export function Label({ className, children, ...rest }: LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn('block text-[13px] font-medium tracking-normal text-label mb-[6px]', className)}
      {...rest}
    >
      {children}
    </label>
  )
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref
) {
  return <input ref={ref} className={cn(CONTROL, 'h-[36px]', className)} {...rest} />
})

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...rest },
  ref
) {
  return (
    <select ref={ref} className={cn(CONTROL, 'h-[36px] pr-8', className)} {...rest}>
      {children}
    </select>
  )
})

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...rest }, ref) {
    return <textarea ref={ref} className={cn(CONTROL, 'py-2 min-h-[76px]', className)} {...rest} />
  }
)

export type FieldProps = {
  label?: ReactNode
  hint?: ReactNode
  error?: string | null
  required?: boolean
  className?: string
  children: ReactElement
}

export function Field({ label, hint, error, required, className, children }: FieldProps) {
  const autoId = useId()
  const child = Children.only(children) as ReactElement<any>
  const id: string = child.props.id || autoId
  const errorId = error ? `${id}-error` : undefined
  const hintId = hint && !error ? `${id}-hint` : undefined
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined

  const control = cloneElement(child, {
    id,
    required,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy
  })

  return (
    <div className={cn('space-y-0', className)}>
      {label ? (
        <Label htmlFor={id}>
          {label}
          {required ? (
            <span className="text-danger" aria-hidden="true">
              {' '}
              *
            </span>
          ) : null}
        </Label>
      ) : null}
      {control}
      {error ? (
        <p id={errorId} role="alert" className="mt-1 text-xs font-medium text-danger-ink">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="mt-1 text-[11px] text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  )
}
