export type TourStep = {
  target: string
  title: string
  body: string
}

const GLOBAL_STEPS: TourStep[] = [
  {
    target: 'global-launcher',
    title: 'Launcher de módulos',
    body: 'Regresa en un clic a la Consola Central para abrir cualquier módulo del sistema.'
  },
  {
    target: 'global-search',
    title: 'Cargar módulo (Ctrl + K)',
    body: 'Pulsa Ctrl + K en cualquier momento para buscar y cargar otro módulo o consultar productos sin salir del teclado.'
  },
  {
    target: 'global-topbar',
    title: 'Barra superior',
    body: 'Muestra el área actual, el buscador global (Ctrl + K), la sucursal activa y el estado de sincronización.'
  },
  {
    target: 'global-warehouse',
    title: 'Sucursal activa',
    body: 'Es el almacén con el que opera esta terminal. Cámbialo desde Sucursales y Bodegas (F6).'
  },
  {
    target: 'global-network',
    title: 'Estado de sincronización',
    body: 'Verde = sincronizado con PocketBase. Ámbar = modo local; tus operaciones se guardan y se enviarán al volver la conexión.'
  },
  {
    target: 'page-content',
    title: 'Área de trabajo',
    body: 'Aquí se captura y consulta la información de este módulo. Usa los filtros y botones de acción para operar.'
  },
  {
    target: 'global-help',
    title: 'Ayuda contextual',
    body: 'Abre la guía paso a paso de esta pantalla, con atajos y consejos. También puedes usar F1 para el manual completo.'
  },
  {
    target: 'global-onboarding',
    title: 'Onboarding',
    body: 'Vuelve a lanzar este recorrido cuando quieras. Te ilumina cada elemento y bloquea el resto para evitar errores.'
  }
]

function withGlobal(steps: TourStep[]): TourStep[] {
  const seen = new Set<string>()
  const result: TourStep[] = []
  for (const step of [...steps, ...GLOBAL_STEPS]) {
    if (seen.has(step.target)) continue
    seen.add(step.target)
    result.push(step)
  }
  return result
}

export const SCREEN_TOURS: Record<string, TourStep[]> = {
  '/pos': withGlobal([
    {
      target: 'pos-search',
      title: 'Buscar o escanear',
      body: 'Escanea el código de barras o escribe SKU, modelo o talla. Enter agrega el artículo al ticket.'
    },
    {
      target: 'pos-ticket',
      title: 'Ticket actual',
      body: 'Revisa cantidades, tallas y precios. Puedes ajustar cantidades antes de cobrar.'
    },
    {
      target: 'pos-customer',
      title: 'Cliente',
      body: 'Asigna público general o un cliente mayorista para aplicar su descuento y crédito.'
    },
    {
      target: 'pos-discount',
      title: 'Descuento',
      body: 'Ajusta el porcentaje permitido. Los remates no aceptan descuentos adicionales.'
    },
    {
      target: 'pos-pay',
      title: 'Cobrar',
      body: 'Abre el cobro (F8): contado, pago mixto o crédito. Confirma para imprimir el ticket.'
    }
  ]),
  '/sales': withGlobal([
    { target: 'sales-filters', title: 'Filtros', body: 'Filtra por fechas, almacén, estado o folio para localizar una venta.' },
    { target: 'sales-table', title: 'Historial de ventas', body: 'Cada fila es un ticket. Revisa saldo, estado y cliente.' },
    { target: 'sales-actions', title: 'Acciones', body: 'Ver detalle, reimprimir, registrar abono o anular según tus permisos.' }
  ]),
  '/cash': withGlobal([
    { target: 'cash-open', title: 'Apertura de caja', body: 'Registra el cajero y el fondo inicial antes de empezar a cobrar.' },
    { target: 'cash-summary', title: 'Resumen del turno', body: 'Consulta tickets, formas de pago y el efectivo esperado en el cajón.' },
    { target: 'cash-close', title: 'Corte y arqueo', body: 'Captura el efectivo contado y cierra el turno; el sistema calcula la diferencia.' },
    { target: 'cash-history', title: 'Historial de cajas', body: 'Consulta cortes anteriores y su detalle de arqueo.' }
  ]),
  '/reports': withGlobal([
    { target: 'reports-filters', title: 'Periodo y sucursal', body: 'Elige fechas y almacén, y pulsa Consultar.' },
    { target: 'reports-kpis', title: 'Indicadores', body: 'Ventas, ticket promedio, inventario a costo, margen y alertas de stock.' },
    { target: 'reports-export', title: 'Exportar', body: 'Descarga el reporte consolidado en CSV/Excel.' }
  ]),
  '/inventory': withGlobal([
    { target: 'inventory-filters', title: 'Filtros y almacén', body: 'Selecciona la sucursal y busca por SKU, estilo, color o talla.' },
    { target: 'inventory-table', title: 'Kardex', body: 'Consulta existencias por variante y ajusta con los botones + y −.' },
    { target: 'inventory-new', title: 'Nuevo producto', body: 'Da de alta modelos, precios, remates y atributos de calzado.' },
    { target: 'inventory-labels', title: 'Etiquetas', body: 'Selecciona variantes y genera etiquetas térmicas Code-128.' }
  ]),
  '/sync': withGlobal([
    { target: 'sync-url', title: 'URL de PocketBase', body: 'Debe apuntar al nodo PocketBase en Tailscale o a la URL de Funnel.' },
    { target: 'sync-token', title: 'Token compartido', body: 'Debe coincidir con el token del servidor. Déjalo vacío solo si el servidor no exige token.' },
    { target: 'sync-test', title: 'Probar conexión', body: 'Verifica que responda mode: pocketbase. Si falla, revisa URL, token y Tailscale.' },
    { target: 'sync-run', title: 'Sincronizar deltas', body: 'Envía y recibe cambios pendientes de forma inmediata.' },
    { target: 'sync-reset', title: 'Resincronizar todo', body: 'Reconcilia todas las tablas cuando una terminal estuvo mucho tiempo sin conectar.' }
  ]),
  '/technical-sheets': withGlobal([
    { target: 'ts-model', title: 'Modelo y folio', body: 'Selecciona o crea la ficha del modelo que vas a costear y producir.' },
    { target: 'ts-tabs', title: 'Pestañas', body: 'Especificaciones, Estructura BOM & Costos y Simulación de Explosión.' },
    { target: 'ts-bom', title: 'Materiales (BOM)', body: 'Agrega insumos con consumo por par, costo unitario y merma.' },
    { target: 'ts-indirect', title: 'Costos indirectos', body: 'Agrega conceptos manuales (renta, energía, fletes) con su costo por par.' },
    { target: 'ts-summary', title: 'Resumen de costos', body: 'Materiales + mano de obra + indirectos = costo total por par y por lote.' },
    { target: 'ts-print', title: 'Imprimir Ficha', body: 'Genera la Ficha Técnica Muestras de 3 hojas con las fotografías de las piezas.' },
    { target: 'ts-costs', title: 'Hoja de Costos', body: 'Imprime una hoja dedicada con el desglose de costos por par y por lote.' }
  ]),
  '/laundry': withGlobal([
    { target: 'laundry-machines', title: 'Equipos en local', body: 'Selecciona una lavadora o secadora, asigna el servicio y controla el ciclo.' },
    { target: 'laundry-orders', title: 'Órdenes por encargo', body: 'Captura órdenes por kilo o prenda con fecha promesa y ticket escaneable.' },
    { target: 'laundry-checkout', title: 'Cobro', body: 'Escanea el ticket o selecciona la orden, elige método de pago y emite el comprobante.' },
    { target: 'laundry-supplies', title: 'Insumos', body: 'Vende detergente, suavizante y bolsas junto con el servicio.' },
    { target: 'laundry-keyboard', title: 'Teclado táctil', body: 'En pantallas táctiles aparece solo al tocar un campo. Actívalo o desactívalo con este botón.' }
  ]),
  '/production': withGlobal([
    { target: 'production-orders', title: 'Pedidos de clientes', body: 'Captura pedidos por medios puntos en la cuadrícula de tallas.' },
    { target: 'production-schedule', title: 'Programación semanal', body: 'Asigna partidas a la semana; ahí se genera el folio de la tarjeta viajera.' },
    { target: 'production-cards', title: 'Tarjetas y avance', body: 'Escanea la tarjeta para avanzar por departamento e imprimir etiquetas.' }
  ]),
  '/hr': withGlobal([
    { target: 'hr-directory', title: 'Directorio', body: 'Alta de colaboradores y su esquema: nómina fija, destajo, mixto o freelance.' },
    { target: 'hr-incidents', title: 'Destajo e incidencias', body: 'Registra vales de producción, bonos, faltas y horas extra.' },
    { target: 'hr-payroll', title: 'Pre-nómina', body: 'Calcula e imprime la corrida con deducciones y recibos.' }
  ]),
  '/checador': withGlobal([
    { target: 'checador-clock', title: 'Reloj checador', body: 'Valida entradas, comidas y salidas de colaboradores activos en RH.' },
    { target: 'checador-peripherals', title: 'Periféricos', body: 'Vincula lector USB o smartphone por QR LAN para autorizaciones.' }
  ]),
  '/tannery': withGlobal([
    { target: 'tannery-batches', title: 'Lotes en tambor', body: 'Registra piel cruda, fórmula química y controla la variación de ±5%.' },
    { target: 'tannery-outputs', title: 'Salidas en dm²', body: 'Mide la piel por calidad; el costo real se inyecta al almacén de corte.' }
  ]),
  '/purchases': withGlobal([
    { target: 'purchases-list', title: 'Pedidos', body: 'Consulta órdenes por proveedor y estado.' },
    { target: 'purchases-new', title: 'Nuevo pedido', body: 'Captura cajas y corridas; al recibir se suman los pares al almacén.' }
  ]),
  '/customers': withGlobal([
    { target: 'customers-list', title: 'Cartera', body: 'Busca clientes y revisa su crédito y descuento.' },
    { target: 'customers-new', title: 'Nuevo cliente', body: 'Captura límite de crédito, plazo y descuento preferencial.' }
  ]),
  '/suppliers': withGlobal([
    { target: 'suppliers-list', title: 'Proveedores', body: 'Consulta fabricantes y sus condiciones.' },
    { target: 'suppliers-new', title: 'Nuevo proveedor', body: 'Registra contacto, RFC y condiciones comerciales.' }
  ]),
  '/warehouses': withGlobal([
    { target: 'warehouses-list', title: 'Nodos', body: 'Consulta sucursales, CEDIS y bodegas con sus existencias.' },
    { target: 'warehouses-active', title: 'Usar aquí', body: 'Define la sucursal activa de esta terminal.' }
  ]),
  '/transfers': withGlobal([
    { target: 'transfers-form', title: 'Nuevo traspaso', body: 'Elige origen, destino y las variantes a mover.' },
    { target: 'transfers-list', title: 'En tránsito', body: 'Recibe o cancela los folios pendientes desde el destino.' }
  ]),
  '/channels': withGlobal([
    { target: 'channels-list', title: 'Canales', body: 'Consulta tiendas conectadas y su estado.' },
    { target: 'channels-new', title: 'Vincular canal', body: 'Configura plataforma, URL, token y almacén de respaldo.' }
  ]),
  '/users': withGlobal([
    { target: 'users-list', title: 'Usuarios', body: 'Consulta cuentas, rol y estado.' },
    { target: 'users-new', title: 'Nuevo usuario', body: 'Crea la cuenta y personaliza sus permisos ACL por módulo.' }
  ]),
  '/config': withGlobal([
    { target: 'config-tabs', title: 'Configuración', body: 'Identidad, tallas, colores, parámetros e IA.' },
    { target: 'config-save', title: 'Guardar', body: 'Aplica los cambios a esta terminal y los sincroniza con las demás.' }
  ]),
  '/import': withGlobal([
    { target: 'import-file', title: 'Archivo', body: 'Selecciona el Excel zapatero o CSV y el almacén destino.' },
    { target: 'import-run', title: 'Importar', body: 'Ejecuta la importación idempotente y revisa el resumen.' }
  ]),
  '/label-designer': withGlobal([
    { target: 'label-canvas', title: 'Lienzo', body: 'Diseña la etiqueta en milímetros con capas, códigos y textos dinámicos.' },
    { target: 'label-print', title: 'Imprimir lote', body: 'Filtra existencias y manda a rollo térmico o hojas.' }
  ]),
  '/admin-dashboard': withGlobal([
    { target: 'dashboard-kpis', title: 'Indicadores', body: 'Ventas, inventario, producción, tenería y personal en una vista.' },
    { target: 'dashboard-tenants', title: 'Empresas', body: 'Consulta el pulso de cada razón social.' }
  ]),
  '/audit': withGlobal([
    { target: 'audit-filters', title: 'Filtros', body: 'Filtra por severidad, módulo, usuario o fecha.' },
    { target: 'audit-table', title: 'Bitácora', body: 'Revisa accesos, cancelaciones y cambios sensibles.' }
  ]),
  '/tickets': withGlobal([
    { target: 'tickets-list', title: 'Service Desk', body: 'Consulta tus tickets o todos los del equipo según tu permiso.' },
    { target: 'tickets-new', title: 'Nuevo ticket', body: 'Reporta fallas, cambios, anomalías o soporte técnico.' }
  ]),
  '/help': withGlobal([
    { target: 'help-search', title: 'Buscador', body: 'Filtra guías por área o palabra clave.' },
    { target: 'help-articles', title: 'Manual', body: 'Consulta pasos, consejos y atajos de cada módulo.' }
  ]),
  '/licenses': withGlobal([
    { target: 'licenses-list', title: 'Empresas', body: 'Consulta licencias, plan y vigencia.' },
    { target: 'licenses-new', title: 'Nueva empresa', body: 'Da de alta la razón social, administrador y módulos contratados.' }
  ]),
  '/': withGlobal([
    { target: 'launcher-search', title: 'Buscador', body: 'Encuentra módulos o acciones por nombre.' },
    { target: 'launcher-cards', title: 'Módulos', body: 'Entra a cualquier área operativa con un clic.' }
  ])
}

export function findScreenTour(pathname: string): { key: string; steps: TourStep[] } {
  const clean = (pathname || '/').split('?')[0].replace(/\/+$/, '') || '/'
  const exact = SCREEN_TOURS[clean]
  if (exact) return { key: clean, steps: exact }

  const candidates = Object.keys(SCREEN_TOURS)
    .filter((prefix) => prefix !== '/' && (clean === prefix || clean.startsWith(`${prefix}/`)))
    .sort((a, b) => b.length - a.length)

  if (candidates.length > 0) {
    const key = candidates[0]
    return { key, steps: SCREEN_TOURS[key] }
  }

  return { key: clean, steps: GLOBAL_STEPS }
}
