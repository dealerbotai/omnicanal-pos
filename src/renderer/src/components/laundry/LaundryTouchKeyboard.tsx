import { useCallback, useEffect, useRef, useState } from 'react'
import { Keyboard, X } from 'lucide-react'

type ActiveField = HTMLInputElement | HTMLTextAreaElement
type KeyDef = { label: string; value?: string; wide?: boolean; action?: 'shift' | 'backspace' | 'enter' | 'space' | 'hide' | 'mode' }

const STORAGE_KEY = 'omnicanal.laundry.touchKeyboard'

function restoreNumericFieldType(field: HTMLInputElement) {
  if (field.dataset.touchInputType === 'text') {
    field.type = field.dataset.touchOriginalType || 'number'
    delete field.dataset.touchInputType
    delete field.dataset.touchOriginalType
  }
}

function restoreAllNumericFieldTypes() {
  document.querySelectorAll<HTMLInputElement>('input[data-touch-input-type="text"]').forEach((field) => {
    restoreNumericFieldType(field)
  })
}

function isEditableField(target: EventTarget | null): target is ActiveField {
  if (!(target instanceof HTMLInputElement) && !(target instanceof HTMLTextAreaElement)) return false
  if (target.disabled || target.readOnly) return false
  if (target instanceof HTMLInputElement) {
    const blocked = ['button', 'checkbox', 'radio', 'submit', 'reset', 'file', 'range', 'color', 'hidden', 'password']
    if (blocked.includes(target.type)) return false
  }
  return true
}

function isNumericField(field: ActiveField): boolean {
  if (!(field instanceof HTMLInputElement)) return false
  const mode = (field.inputMode || '').toLowerCase()
  return field.type === 'number' || mode === 'numeric' || mode === 'decimal'
}

function setNativeValue(field: ActiveField, value: string) {
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  if (setter) setter.call(field, value)
  else field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

function insertText(field: ActiveField, text: string) {
  if (!text) return
  if (isNumericField(field)) {
    if (text === '.') {
      if (field.value.includes('.')) return
    } else if (text === '-') {
      if (field.value.length > 0) return
    } else if (!/^[0-9]+$/.test(text)) {
      return
    }
  }
  const start = field.selectionStart ?? field.value.length
  const end = field.selectionEnd ?? start
  const next = field.value.slice(0, start) + text + field.value.slice(end)
  setNativeValue(field, next)
  const cursor = start + text.length
  try {
    field.setSelectionRange(cursor, cursor)
  } catch {
    /* number inputs may not support selection */
  }
  if (document.activeElement !== field) field.focus()
}

function backspace(field: ActiveField) {
  const start = field.selectionStart ?? field.value.length
  const end = field.selectionEnd ?? start
  if (start === 0 && end === 0) return
  const from = start === end ? start - 1 : start
  const next = field.value.slice(0, from) + field.value.slice(end)
  setNativeValue(field, next)
  try {
    field.setSelectionRange(from, from)
  } catch {
    /* noop */
  }
  if (document.activeElement !== field) field.focus()
}

function clearField(field: ActiveField) {
  setNativeValue(field, '')
  if (document.activeElement !== field) field.focus()
}

const NUMBER_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']
const LETTER_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'ñ'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm']
]
const SYMBOL_ROWS = [
  ['@', '#', '$', '%', '&', '-', '_', '+', '(', ')'],
  ['.', ',', ':', ';', '"', "'", '*', '=', '?', '!'],
  ['<', '>', '/', '\\', '{', '}', '[', ']']
]

const KEY_CLASS =
  'select-none touch-manipulation min-h-[46px] rounded-lg border border-slate-600 bg-slate-800 px-2 text-sm font-bold text-slate-100 shadow-sm active:bg-cyan-600 active:border-cyan-400 hover:bg-slate-700 transition-colors cursor-pointer'
const KEY_WIDE = 'flex-[2]'
const KEY_ACTION = 'bg-slate-700 text-cyan-200'

function Key({
  label,
  onPress,
  wide,
  action
}: {
  label: string
  onPress: () => void
  wide?: boolean
  action?: boolean
}) {
  return (
    <button
      type="button"
      onPointerDown={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
      onClick={onPress}
      className={`${KEY_CLASS} ${wide ? KEY_WIDE : ''} ${action ? KEY_ACTION : ''}`}
    >
      {label}
    </button>
  )
}

export function LaundryTouchKeyboard() {
  const [enabled, setEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY)
      if (saved != null) return saved === '1'
    } catch {
      /* noop */
    }
    return (
      typeof navigator !== 'undefined' &&
      ((navigator.maxTouchPoints ?? 0) > 0 ||
        (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches))
    )
  })
  const [visible, setVisible] = useState(false)
  const [numericMode, setNumericMode] = useState(false)
  const [shift, setShift] = useState(false)
  const [symbols, setSymbols] = useState(false)
  const activeRef = useRef<ActiveField | null>(null)

  const hide = useCallback(() => {
    setVisible(false)
    setShift(false)
    restoreAllNumericFieldTypes()
  }, [])

  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      if (!isEditableField(event.target)) return
      activeRef.current = event.target
      const numeric = isNumericField(event.target)
      setNumericMode(numeric)
      setShift(false)
      setSymbols(false)
      if (numeric && event.target instanceof HTMLInputElement && event.target.type === 'number') {
        event.target.dataset.touchInputType = 'text'
        event.target.dataset.touchOriginalType = 'number'
        event.target.type = 'text'
        event.target.inputMode = 'decimal'
      }
      if (enabled) {
        setVisible(true)
        const field = event.target
        window.setTimeout(() => {
          try {
            field.scrollIntoView({ block: 'center', behavior: 'smooth' })
          } catch {
            /* noop */
          }
        }, 80)
      }
    }

    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget
      if (isEditableField(next)) return
      window.setTimeout(() => {
        const current = document.activeElement
        if (current instanceof HTMLButtonElement) return
        if (!isEditableField(current)) {
          setVisible(false)
          restoreAllNumericFieldTypes()
        }
      }, 140)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide()
    }

    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
      document.removeEventListener('keydown', onKeyDown)
      restoreAllNumericFieldTypes()
    }
  }, [enabled, hide])

  const toggleEnabled = () => {
    setEnabled((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0')
      } catch {
        /* noop */
      }
      if (!next) {
        setVisible(false)
        restoreAllNumericFieldTypes()
      } else {
        const active = document.activeElement
        if (isEditableField(active)) {
          activeRef.current = active
          setNumericMode(isNumericField(active))
          setVisible(true)
        }
      }
      return next
    })
  }

  const press = (text: string) => {
    const field = activeRef.current
    if (!field) return
    insertText(field, text)
  }

  const handleAction = (action: KeyDef['action']) => {
    const field = activeRef.current
    if (!field) return
    if (action === 'shift') {
      setShift((prev) => !prev)
      return
    }
    if (action === 'backspace') {
      backspace(field)
      return
    }
    if (action === 'space') {
      if (!isNumericField(field)) insertText(field, ' ')
      return
    }
    if (action === 'enter') {
      if (field instanceof HTMLTextAreaElement) insertText(field, '\n')
      else field.blur()
      return
    }
    if (action === 'hide') {
      hide()
      return
    }
    if (action === 'mode') {
      setSymbols((prev) => !prev)
    }
  }

  const renderLetterKey = (letter: string) => {
    const label = shift ? letter.toUpperCase() : letter
    return <Key key={letter} label={label} onPress={() => press(label)} />
  }

  return (
    <>
      <button
        type="button"
        data-tour="laundry-keyboard"
        onClick={toggleEnabled}
        className={`fixed bottom-4 right-4 z-[65] inline-flex h-12 w-12 items-center justify-center rounded-full border shadow-lg transition-colors ${
          enabled
            ? 'border-cyan-400 bg-cyan-600 text-white'
            : 'border-slate-300 bg-white text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
        }`}
        title={enabled ? 'Desactivar teclado táctil de lavandería' : 'Activar teclado táctil de lavandería'}
        aria-label="Teclado táctil de lavandería"
      >
        <Keyboard size={22} />
      </button>

      {enabled && visible ? (
        <div className="fixed inset-x-0 bottom-0 z-[70] border-t border-slate-700 bg-slate-900/98 p-2 shadow-2xl backdrop-blur">
          <div className="mx-auto max-w-4xl">
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-300">
                Teclado táctil · Lavandería
              </span>
              <button
                type="button"
                onClick={hide}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold text-slate-300 hover:bg-slate-800"
              >
                <X size={13} /> Ocultar
              </button>
            </div>

            {numericMode ? (
              <div className="space-y-1.5">
                <div className="grid grid-cols-3 gap-1.5">
                  {['7', '8', '9', '4', '5', '6', '1', '2', '3'].map((key) => (
                    <Key key={key} label={key} onPress={() => press(key)} />
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <Key label="." onPress={() => press('.')} />
                  <Key label="0" onPress={() => press('0')} />
                  <Key label="⌫" action onPress={() => handleAction('backspace')} />
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <Key
                    label="Borrar"
                    action
                    onPress={() => {
                      if (activeRef.current) clearField(activeRef.current)
                    }}
                  />
                  <Key label="-" action onPress={() => press('-')} />
                  <Key label="Listo" wide action onPress={() => handleAction('enter')} />
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="grid grid-cols-10 gap-1">
                  {NUMBER_KEYS.map((key) => (
                    <Key key={key} label={key} onPress={() => press(key)} />
                  ))}
                </div>

                {(symbols ? SYMBOL_ROWS : LETTER_ROWS).map((row, index) => (
                  <div
                    key={`row-${index}`}
                    className={`grid gap-1 ${row.length === 10 ? 'grid-cols-10' : row.length === 7 ? 'grid-cols-7' : 'grid-cols-8'}`}
                  >
                    {row.map((key) => renderLetterKey(key))}
                  </div>
                ))}

                <div className="grid grid-cols-[1.4fr_1fr_2.2fr_1fr_1fr_1fr] gap-1.5">
                  <Key label={symbols ? 'ABC' : '123'} action onPress={() => handleAction('mode')} />
                  <Key label="⇧" action onPress={() => handleAction('shift')} />
                  <Key label="Espacio" wide action onPress={() => handleAction('space')} />
                  <Key label="⌫" action onPress={() => handleAction('backspace')} />
                  <Key label="Enter" action onPress={() => handleAction('enter')} />
                  <Key label="Ocultar" action onPress={() => handleAction('hide')} />
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  )
}
