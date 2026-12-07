import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  HelpCircle,
  Keyboard,
  Lightbulb,
  Search,
  Sparkles
} from 'lucide-react'
import { Badge, Button, Card, CardHeader, Input, PageHeader } from '../components/ui'
import { HELP_ARTICLES } from '../components/help/help-data'

const GLOBAL_SHORTCUTS = [
  { keys: 'Ctrl + K', area: 'Global', description: 'Abrir Paleta de Comandos (ir a módulo, buscar SKU o acción)' },
  { keys: 'Ctrl + B', area: 'Global', description: 'Contraer o expandir menú lateral (Sidebar)' },
  { keys: 'Ctrl + Espacio', area: 'OmniAsistente IA', description: 'Mostrar u ocultar copiloto de voz y texto' },
  { keys: 'F1 – F12', area: 'Navegación Rápida', description: 'F1 Ayuda · F2 POS · F3 Stock · F4 Ventas · F5 Caja · F9 Sync · F12 Config' },
  { keys: 'F8 / Alt+C / Alt+D', area: 'Mostrador POS', description: 'Cobrar ticket (F8), elegir cliente (Alt+C) o descuento (Alt+D)' },
  { keys: 'Flechas / Shift+Flechas', area: 'Diseñador Etiquetas', description: 'Mover elemento seleccionado 0.5 mm o 1.0 mm' },
  { keys: 'Esc', area: 'General', description: 'Cerrar ventana modal, paleta Ctrl+K o asistente' }
]

const FAQ_ITEMS = [
  {
    q: '¿Todas las terminales usan el mismo programa o hay una versión Cliente y otra Servidor?',
    a: 'Todas las instancias de Omnicanal ERP & POS son 100% idénticas. Cada computadora trabaja al instante sobre su propia base local better-sqlite3 (Offline-First) y sincroniza únicamente las filas modificadas (deltas) en tiempo real (SSE) contra PocketBase alojado en la máquina con Tailscale (puerto 4580).'
  },
  {
    q: '¿Si doy de alta un Usuario A en una Terminal X, puede iniciar sesión en otra Terminal Y?',
    a: 'Sí. Al crear o editar un usuario en Usuarios y Permisos (F11) o desde Recursos Humanos (/hr), el cambio se replica automáticamente vía PocketBase en Tailscale. Al escribir sus credenciales en otra Terminal Y, el sistema descarga su perfil, empresa, logotipo y permisos.'
  },
  {
    q: '¿Cómo funcionan en Recursos Humanos los trabajadores por Nómina, a Destajo y Freelancers?',
    a: 'En Recursos Humanos (/hr) cada expediente permite elegir entre Nómina Fija LFT, Destajo Puro (pago por par, pieza o lote producido), Esquema Mixto (sueldo garantía + destajo) y Freelancer / Honorarios. Al generar la Pre-Nómina se consolidan todos los regímenes automáticamente.'
  },
  {
    q: '¿Cómo inserto una imagen o giro un elemento 90° en el Diseñador de Etiquetas sin márgenes fantasma?',
    a: 'En el Diseñador de Etiquetas (/label-designer), usa "Insertar Imagen / Logo" para subir un archivo o cargar con 1 clic el logotipo oficial configurado en F12. Al rotar cualquier capa a 90° o 270°, el marco selector intercambia ancho y alto automáticamente para alinearlo a 0 mm del borde.'
  }
]

export function HelpCenterPage() {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [selectedCategory, setSelectedCategory] = useState<string>('Todas')

  const categories = useMemo(() => {
    const set = new Set<string>(['Todas'])
    for (const a of HELP_ARTICLES) set.add(a.category)
    return Array.from(set)
  }, [])

  const filteredArticles = useMemo(() => {
    const q = search.trim().toLowerCase()
    return HELP_ARTICLES.filter((art) => {
      if (selectedCategory !== 'Todas' && art.category !== selectedCategory) return false
      if (!q) return true
      return (
        art.title.toLowerCase().includes(q) ||
        art.subtitle.toLowerCase().includes(q) ||
        art.summary.toLowerCase().includes(q) ||
        art.steps.some((s) => s.toLowerCase().includes(q)) ||
        art.tips.some((t) => t.toLowerCase().includes(q))
      )
    })
  }, [search, selectedCategory])

  return (
    <div className="p-6 space-y-6 max-w-6xl">
      <PageHeader
        title="Centro de Ayuda y Manual Operativo Interactivo"
        subtitle="Guía accesible paso a paso por área, atajos de teclado y resolución de dudas operativas."
        actions={
          <Button
            variant="primary"
            icon={<Sparkles size={15} />}
            onClick={() => window.dispatchEvent(new CustomEvent('omni-assistant:open'))}
          >
            Consultar a OmniAsistente IA
          </Button>
        }
      />

      {/* BUSCADOR Y FILTROS DE ÁREA */}
      <Card className="p-4 space-y-3">
        <div className="relative">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted pointer-events-none"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar ayuda por módulo, flujo o palabra clave (ej. destajo, etiqueta, rotación, logotipo, tallas, ACL)..."
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-brand-600 text-white'
                  : 'bg-surface-muted text-ink-soft hover:bg-surface-sunken border border-line'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </Card>

      {/* ARTÍCULOS DEL MANUAL POR MÓDULO / SEGMENTO */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filteredArticles.map((art) => (
          <Card key={art.id} className="flex flex-col justify-between">
            <div>
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    <BookOpen size={15} className="text-brand-600 shrink-0" />
                    {art.title}
                  </span>
                }
                description={art.subtitle}
                actions={<Badge tone="brand">{art.category}</Badge>}
              />
              <div className="p-4 space-y-3">
                <p className="text-xs text-ink-soft leading-relaxed">{art.summary}</p>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink flex items-center gap-1">
                    <CheckCircle2 size={13} className="text-emerald-600" />
                    Pasos Clave:
                  </p>
                  <ol className="space-y-1.5 text-xs text-ink">
                    {art.steps.map((st, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="font-mono font-bold text-brand-600 shrink-0">
                          {idx + 1}.
                        </span>
                        <span>{st}</span>
                      </li>
                    ))}
                  </ol>
                </div>

                {art.tips.length > 0 ? (
                  <div className="p-2.5 rounded-md bg-warning-soft border border-warning-line text-xs text-warning-ink space-y-1">
                    <p className="font-bold flex items-center gap-1 text-[11px]">
                      <Lightbulb size={13} className="shrink-0" aria-hidden="true" />
                      Tip Operativo:
                    </p>
                    {art.tips.map((t, i) => (
                      <p key={i}>{t}</p>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="px-4 py-2.5 border-t border-line bg-surface-muted/60 flex items-center justify-between">
              <span className="text-[11px] font-mono text-ink-muted">Ruta: {art.routePrefix}</span>
              <Button
                size="sm"
                variant="secondary"
                icon={<ArrowRight size={13} />}
                onClick={() => navigate(art.routePrefix)}
              >
                Ir a {art.title.split(' ')[0]}
              </Button>
            </div>
          </Card>
        ))}
      </div>

      {/* PREGUNTAS FRECUENTES Y ATAJOS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7">
          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <HelpCircle size={15} className="text-brand-600" />
                  Preguntas Frecuentes (FAQ)
                </span>
              }
              description="Respuestas rápidas sobre multiterminal, RRHH (nómina/destajo/freelance), etiquetas y configuración."
            />
            <div className="p-4 space-y-3">
              {FAQ_ITEMS.map((item, i) => (
                <div key={i} className="p-3 rounded-lg border border-line bg-surface-muted/50 space-y-1">
                  <p className="text-xs font-bold text-ink">{item.q}</p>
                  <p className="text-xs text-ink-soft leading-relaxed">{item.a}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="lg:col-span-5">
          <Card>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <Keyboard size={15} className="text-brand-600" />
                  Atajos de Teclado del Sistema
                </span>
              }
              description="Acelera la operación diaria en mostrador y diseño."
            />
            <div className="p-4 space-y-2">
              {GLOBAL_SHORTCUTS.map((sc, i) => (
                <div
                  key={i}
                  className="p-2.5 rounded-lg border border-line bg-surface flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-ink">{sc.description}</p>
                    <p className="text-[10px] text-ink-muted">{sc.area}</p>
                  </div>
                  <kbd className="px-2.5 py-1 rounded bg-surface-sunken border border-line font-mono text-xs font-bold text-ink shrink-0">
                    {sc.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
