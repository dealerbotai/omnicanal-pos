import { useState, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  BookOpen,
  CheckCircle2,
  HelpCircle,
  Keyboard,
  Lightbulb,
  Sparkles
} from 'lucide-react'
import { Badge } from '../ui/Feedback'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { HELP_ARTICLES, findContextualHelpArticle } from './help-data'

export function ContextualHelpModal({
  open,
  onClose,
  initialSectionId,
  pathname
}: {
  open: boolean
  onClose: () => void
  initialSectionId?: string
  pathname?: string
}) {
  const location = useLocation()
  const navigate = useNavigate()
  const currentContextual = findContextualHelpArticle(pathname || location.pathname)
  const [selectedId, setSelectedId] = useState<string>(initialSectionId || currentContextual.id)

  useEffect(() => {
    if (open) {
      setSelectedId(initialSectionId || findContextualHelpArticle(location.pathname).id)
    }
  }, [open, initialSectionId, location.pathname])

  const activeArticle =
    HELP_ARTICLES.find((a) => a.id === selectedId) || currentContextual

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Ayuda del Área: ${activeArticle.title}`}
      description={activeArticle.subtitle}
      size="lg"
      footer={
        <div className="flex items-center justify-between w-full gap-2">
          <Button
            variant="secondary"
            icon={<BookOpen size={15} />}
            onClick={() => {
              onClose()
              navigate('/help')
            }}
          >
            Abrir Manual de Usuario Completo
          </Button>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              icon={<Sparkles size={15} />}
              onClick={() => {
                onClose()
                window.dispatchEvent(new CustomEvent('omni-assistant:open'))
              }}
            >
              Preguntar a OmniAsistente IA
            </Button>
            <Button variant="primary" onClick={onClose}>
              Entendido
            </Button>
          </div>
        </div>
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
        {/* Selector lateral de áreas / segmentos */}
        <div className="md:col-span-4 border-r border-line pr-2 space-y-1 max-h-[62vh] overflow-y-auto">
          <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted px-2 mb-1.5">
            Áreas y Segmentos del Sistema
          </p>
          {HELP_ARTICLES.map((art) => {
            const isCurrentRoute = art.id === currentContextual.id
            const isSelected = art.id === activeArticle.id
            return (
              <button
                key={art.id}
                type="button"
                onClick={() => setSelectedId(art.id)}
                className={`w-full text-left px-2.5 py-2 rounded-md text-xs transition-colors cursor-pointer flex items-center justify-between gap-1.5 ${
                  isSelected
                    ? 'bg-brand-600 text-white font-semibold'
                    : 'text-ink-soft hover:bg-surface-sunken hover:text-ink'
                }`}
              >
                <span className="truncate">{art.title}</span>
                {isCurrentRoute ? (
                  <span
                    className={`text-[9px] px-1.5 py-0.2 rounded font-mono shrink-0 ${
                      isSelected ? 'bg-white/20 text-white' : 'bg-brand-50 text-brand-700'
                    }`}
                  >
                    Actual
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>

        {/* Contenido detallado del área */}
        <div className="md:col-span-8 space-y-4 max-h-[62vh] overflow-y-auto pr-1">
          <div className="p-3 rounded-lg bg-brand-soft border border-brand-line">
            <div className="flex items-center justify-between gap-2 mb-1">
              <Badge tone="brand">{activeArticle.category}</Badge>
              <span className="text-[11px] font-mono text-ink-muted">
                Ruta: {activeArticle.routePrefix}
              </span>
            </div>
            <p className="text-xs text-ink leading-relaxed mt-1">{activeArticle.summary}</p>
          </div>

          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-ink flex items-center gap-1.5 mb-2">
              <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400" />
              Guía Paso a Paso en esta Pantalla
            </h4>
            <ol className="space-y-2">
              {activeArticle.steps.map((step, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 text-xs text-ink bg-surface-muted/70 p-2.5 rounded-md border border-line"
                >
                  <span className="w-5 h-5 rounded-full bg-brand-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5 nums">
                    {idx + 1}
                  </span>
                  <span className="leading-relaxed">{step}</span>
                </li>
              ))}
            </ol>
          </div>

          {activeArticle.tips.length > 0 ? (
            <div className="p-3 rounded-lg bg-warning-soft border border-warning-line space-y-1.5">
              <p className="text-xs font-bold text-warning-ink flex items-center gap-1.5">
                <Lightbulb size={14} className="shrink-0" aria-hidden="true" />
                Consejos y Buenas Prácticas
              </p>
              <ul className="list-disc pl-5 space-y-1 text-xs text-warning-ink">
                {activeArticle.tips.map((tip, i) => (
                  <li key={i}>{tip}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {activeArticle.shortcuts && activeArticle.shortcuts.length > 0 ? (
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-ink flex items-center gap-1.5 mb-2">
                <Keyboard size={14} className="text-brand-600" />
                Atajos de Teclado Rápidos
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activeArticle.shortcuts.map((sc, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-2 p-2 rounded border border-line bg-surface text-xs"
                  >
                    <span className="text-ink-soft">{sc.action}</span>
                    <kbd className="px-2 py-0.5 rounded bg-surface-sunken border border-line font-mono text-[11px] font-bold text-ink shrink-0">
                      {sc.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  )
}

export function AreaHelpIconButton({
  sectionId,
  label = 'Ayuda de esta área'
}: {
  sectionId?: string
  label?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium bg-brand-50/80 hover:bg-brand-100 text-brand-700 border border-brand-200 transition-colors cursor-pointer shrink-0"
        title="Abrir guía de ayuda contextual para esta área o segmento"
      >
        <HelpCircle size={14} className="text-brand-600" />
        <span className="hidden sm:inline">{label}</span>
      </button>
      <ContextualHelpModal open={open} onClose={() => setOpen(false)} initialSectionId={sectionId} />
    </>
  )
}
