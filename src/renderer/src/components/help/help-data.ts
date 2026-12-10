export type HelpArticleSection = {
  id: string
  routePrefix: string
  workspaceId: string
  title: string
  subtitle: string
  category: string
  summary: string
  steps: string[]
  tips: string[]
  shortcuts?: { keys: string; action: string }[]
}

export const HELP_ARTICLES: HelpArticleSection[] = [
  {
    id: 'pos',
    routePrefix: '/pos',
    workspaceId: 'pos',
    title: 'Punto de Venta (POS) y Cobro Cero-Mouse',
    subtitle: 'Escaneo Code-128 / EAN-13, selección de tallas, descuentos, pago mixto y crédito.',
    category: 'Ventas & Caja',
    summary:
      'El módulo POS permite cobrar ventas de mostrador en segundos usando lector láser o atajos de teclado sin necesidad de usar el ratón.',
    steps: [
      'Asegúrate de tener un Turno de Caja abierto (F5) para registrar cobros en efectivo.',
      'Escanea el código de barras directamente o pulsa Alt + B (o /) para buscar por SKU, modelo o talla.',
      'Si el calzado tiene corrida, selecciona el punto exacto en el modal de variantes.',
      'Pulsa Alt + C para asignar un cliente mayorista o acreditado y Alt + D para ajustar el descuento (%).',
      'Presiona F8 para abrir la ventana de cobro, elige Contado, Pago Mixto o Crédito e imprime el ticket térmico.'
    ],
    tips: [
      'Los artículos en Liquidación / Remate aplican automáticamente su precio especial y muestran la insignia REMATE.',
      'El menú lateral se contrae automáticamente en POS para ampliar la vista; puedes alternarlo con Ctrl + B.'
    ],
    shortcuts: [
      { keys: 'F8', action: 'Abrir ventana de cobro / otorgar crédito' },
      { keys: 'Alt + B  o  /', action: 'Enfocar buscador / lector de código de barras' },
      { keys: 'Alt + C', action: 'Seleccionar cliente asignado al ticket' },
      { keys: 'Alt + D', action: 'Enfocar porcentaje de descuento' },
      { keys: 'Alt + Supr', action: 'Vaciar partidas del ticket actual' },
      { keys: 'Esc', action: 'Cerrar modal activo' }
    ]
  },
  {
    id: 'sales',
    routePrefix: '/sales',
    workspaceId: 'pos',
    title: 'Tickets, Créditos e Historial de Ventas',
    subtitle: 'Consulta de folios, reimpresión térmica, abonos de cartera y anulaciones.',
    category: 'Ventas & Caja',
    summary:
      'Consulta todas las ventas por sucursal, filtra créditos pendientes, registra abonos de clientes y reimprime tickets.',
    steps: [
      'Filtra por rango de fechas, almacén, estado (Pagadas, Crédito pendiente, Anuladas) o número de folio.',
      'Haz clic en "Ver" y luego en "Imprimir ticket" para reimprimir el comprobante térmico con membrete.',
      'En ventas a crédito, usa "Registrar Abono" para aplicar pagos parciales o liquidar el saldo.',
      'Para revertir una operación pagada, usa "Anular" (requiere permiso sales.void o huella de supervisor).'
    ],
    tips: [
      'Al anular una venta, todas las unidades regresan automáticamente al kárdex del almacén correspondiente.'
    ],
    shortcuts: [{ keys: 'F4', action: 'Ir a Tickets y Créditos desde cualquier módulo' }]
  },
  {
    id: 'cash',
    routePrefix: '/cash',
    workspaceId: 'pos',
    title: 'Corte de Turno y Arqueo de Caja',
    subtitle: 'Apertura con fondo inicial, seguimiento en vivo y conciliación de efectivo.',
    category: 'Ventas & Caja',
    summary:
      'Controla el efectivo de cada cajero mediante turnos auditables con fondo fijo inicial, desglose de medios de pago y arqueo al cierre.',
    steps: [
      'Ingresa el nombre del cajero y el Fondo Inicial en efectivo y presiona "Abrir caja".',
      'Durante el turno, las ventas y enganches en efectivo incrementan automáticamente el Efectivo Esperado.',
      'Al cerrar jornada, cuenta físicamente billetes y monedas y captura el Efectivo Contado (arqueo).',
      'Verifica la diferencia calculada (cuadre exacto, sobrante o faltante) y pulsa "Cerrar caja y arquear".'
    ],
    tips: [
      'En la tabla inferior puedes auditar el historial completo de cortes anteriores por sucursal.'
    ],
    shortcuts: [{ keys: 'F5', action: 'Ir a Corte de Turno' }]
  },
  {
    id: 'reports',
    routePrefix: '/reports',
    workspaceId: 'pos',
    title: 'Reportes Ejecutivos y Valuación',
    subtitle: 'Ingresos, margen potencial, productos estrella, cartera y exportación CSV.',
    category: 'Ventas & Caja',
    summary:
      'Analiza el desempeño financiero y de inventario por periodo y sucursal con exportación directa para contabilidad.',
    steps: [
      'Selecciona las fechas Desde / Hasta y el Almacén (Todos o una sucursal específica) y pulsa "Consultar".',
      'Revisa Ventas netas, Ticket promedio, Valor de inventario a costo, Margen potencial y Alertas de bajo stock.',
      'Haz clic en "Exportar reporte" para descargar el CSV consolidado.'
    ],
    tips: [
      'También puedes pedir resúmenes en tiempo real al OmniAsistente IA presionando Ctrl + Espacio.'
    ]
  },
  {
    id: 'inventory',
    routePrefix: '/inventory',
    workspaceId: 'inventory',
    title: 'Kardex, Tallas, Inventario y Etiquetas',
    subtitle: 'Catálogo maestro de calzado, corridas, precios de remate, ajustes y etiquetas 50×30 mm.',
    category: 'Catálogo & Stock',
    summary:
      'Administra existencias por almacén, variantes de talla/color, metadatos de etiqueta de calzado y conteos físicos.',
    steps: [
      'Selecciona el Almacén y busca por SKU, estilo, color o talla; alterna entre vista Tabla, Lista o Mosaico.',
      'Usa "Nuevo producto" o "+ variante" para registrar modelos, corridas y precios de liquidación.',
      'Ajusta conteos físicos con los controles + / − (permiso inventory.adjust) o edita atributos en "Etiqueta".',
      'Marca las filas deseadas y pulsa "Etiquetas (N)" para imprimir stickers Code-128 / EAN-13.'
    ],
    tips: [
      'Los rangos de tallas y colores oficiales se configuran centralmente en Configuración (F12).'
    ],
    shortcuts: [{ keys: 'F3', action: 'Ir a Kardex e Inventario' }]
  },
  {
    id: 'import',
    routePrefix: '/import',
    workspaceId: 'inventory',
    title: 'Importar Catálogo Excel (.XLSX) y CSV',
    subtitle: 'Carga masiva idempotente de catálogos zapateros de 22 columnas y catálogos web.',
    category: 'Catálogo & Stock',
    summary:
      'Importa libros Excel de calzado agrupando modelos, tallas, series Code-128, materiales y existencias iniciales.',
    steps: [
      'Selecciona una plantilla detectada o escribe la ruta del archivo .xlsx / .csv.',
      'Elige el Almacén destino donde se sumarán los pares iniciales.',
      'Presiona "Importar Catálogo" y revisa el conteo de registros insertados y actualizados.'
    ],
    tips: [
      'Reimportar el mismo archivo actualiza datos sin duplicar SKUs ni series.'
    ],
    shortcuts: [{ keys: 'F10', action: 'Ir a Importar Catálogo' }]
  },
  {
    id: 'label-designer',
    routePrefix: '/label-designer',
    workspaceId: 'inventory',
    title: 'Diseñador Visual de Etiquetas e Impresión en Lote',
    subtitle: 'Lienzo milimétrico WYSIWYG, logotipos, giro 90° exacto y rollos de 1 o 2 columnas.',
    category: 'Catálogo & Stock',
    summary:
      'Diseña etiquetas térmicas para cajas de calzado, góndolas y remates con reglas en mm/cm, imán de cuadrícula y cruce dinámico.',
    steps: [
      'Selecciona una plantilla base (ej. Calzado 50×30 mm) o define ancho y alto personalizados.',
      'Agrega Texto, Campo Dinámico, Código de Barras, QR, Bloque Invertido o Imagen / Logo.',
      'Rota elementos a 0°, 90°, 180° o 270°; el marco selector intercambia ancho y alto para alinear a 0 mm.',
      'Pulsa "Imprimir Muestra" o abre "Cruce de Datos" para imprimir lotes en Rollo Térmico (1 o 2 etiquetas por fila).'
    ],
    tips: [
      'Usa Ver Grid e Imán Cuadrícula de forma independiente en la barra superior.'
    ],
    shortcuts: [
      { keys: 'Flechas ← ↑ → ↓', action: 'Desplazar capa 0.5 mm' },
      { keys: 'Shift + Flechas', action: 'Desplazar capa 1.0 mm' },
      { keys: 'Esc', action: 'Deseleccionar elemento' }
    ]
  },
  {
    id: 'customers',
    routePrefix: '/customers',
    workspaceId: 'commercial',
    title: 'Clientes Mayoristas y Líneas de Crédito',
    subtitle: 'Directorio comercial, niveles de descuento automático y plazos autorizados.',
    category: 'Comercial & Compras',
    summary:
      'Administra clientes minoristas y mayoristas, su descuento predeterminado en POS y su límite y plazo de crédito.',
    steps: [
      'Haz clic en "Nuevo cliente" y captura nombre, RFC, teléfono y ciudad.',
      'Configura su porcentaje de descuento fijo y su Límite y Días de Crédito autorizados.',
      'Guarda el registro para habilitarlo de inmediato en POS y Pedidos de Producción.'
    ],
    tips: [
      'Los cajeros también cuentan con permiso para registrar nuevos clientes desde mostrador.'
    ],
    shortcuts: [{ keys: 'Ctrl + 3', action: 'Ir al área Comercial (Clientes)' }]
  },
  {
    id: 'suppliers',
    routePrefix: '/suppliers',
    workspaceId: 'commercial',
    title: 'Catálogo de Proveedores',
    subtitle: 'Padrón de fabricantes de calzado, curtidurías y abastecedores de insumos.',
    category: 'Comercial & Compras',
    summary:
      'Registra proveedores y ejecutivos de cuenta vinculados a Pedidos de Compra y Facturas de Insumos de Planta.',
    steps: [
      'Haz clic en "Nuevo proveedor" y captura razón social, contacto, RFC, teléfono y condiciones.',
      'Usa el buscador para localizar proveedores por nombre o RFC y editar sus datos.'
    ],
    tips: [
      'Desactivar un proveedor lo oculta en nuevas órdenes conservando intacto su historial contable.'
    ]
  },
  {
    id: 'purchases',
    routePrefix: '/purchases',
    workspaceId: 'commercial',
    title: 'Pedidos de Compra Matriciales de Calzado',
    subtitle: 'Captura por cajas y corridas (tallas 10 a 32), impresión horizontal y recepción.',
    category: 'Comercial & Compras',
    summary:
      'Gestiona órdenes a fabricantes por cajas cerradas y distribución de pares por talla con formato horizontal imprimible.',
    steps: [
      'Pulsa "Nuevo pedido (Corridas / Cajas)" y elige Proveedor y Almacén destino.',
      'Autocompleta desde catálogo o usa los presets de caja de 12 pares (12-14, 15-17, 18-21, 22-26, 25-28).',
      'Imprime el formato oficial horizontal (Landscape) para enviar al fabricante.',
      'Al llegar la mercancía, presiona "Recibir pedido" para ingresar automáticamente los pares por talla al kárdex.'
    ],
    tips: [
      'Usa el botón "Duplicar" en cualquier renglón para pedir el mismo modelo en otro color o corrida.'
    ]
  },
  {
    id: 'production',
    routePrefix: '/production',
    workspaceId: 'production',
    title: 'Planta de Producción, Tarjetas Viajeras e Insumos',
    subtitle: 'Pedidos por medios puntos, programación semanal, avance en planta y almacén de materiales.',
    category: 'Fábrica & Producción',
    summary:
      'Controla pedidos de clientes, programación por semana laboral, tarjetas viajeras con código de barras, etiquetas térmicas y despacho de insumos.',
    steps: [
      'En "1. Pedidos de Clientes", captura corridas con medios puntos en el modal de pantalla completa.',
      'En "2. Programación Semanal", asigna lotes a la semana laboral para generar sus Folios de Tarjeta Viajera.',
      'Escanea las tarjetas para avanzar lotes por Corte, Pespunte, Montado y Adorno o imprimir etiquetas en rollo térmico.',
      'En "Almacén de Insumos", registra facturas de proveedores y despachos de materiales a piso.'
    ],
    tips: [
      'Desde el modal de etiquetas de Producción puedes elegir cualquier diseño guardado en el Diseñador de Etiquetas.'
    ],
    shortcuts: [{ keys: 'Ctrl + 6', action: 'Ir a Planta de Producción' }]
  },
  {
    id: 'technical-sheets',
    routePrefix: '/technical-sheets',
    workspaceId: 'production',
    title: 'Fichas Técnicas, BOM y Explosión de Materiales',
    subtitle: 'Especificaciones por departamento, fotografías, consumos por par y costeo real.',
    category: 'Fábrica & Producción',
    summary:
      'Documenta cada modelo con sus materiales (BOM), mermas, mano de obra a destajo y simulación de explosión de insumos.',
    steps: [
      'Navega por las 6 sub-pestañas sin scroll (1. Fotos y Muestra, 2. Corte, 3. Pespunte y Bordado, 4. Montado y Acabado, 5. Adorno y Empaque, 6. Notas y Otros) con contadores de avance por segmento.',
      'Usa "Importar Excel" para cargar un archivo (.xlsx / .xlsm / .xls) con una o varias hojas donde cada hoja crea o actualiza un modelo y extrae sus imágenes incrustadas.',
      'En "Estructura BOM & Costos", alterna entre las sub-pestañas Materiales (BOM), Mano de Obra y Costos Indirectos manuales viendo el resumen superior fijo.',
      'Revisa el resumen: materiales + mano de obra + indirectos = costo total por par y por lote.',
      'Usa "Imprimir Ficha" para la Ficha Técnica Muestras de 3 hojas y "Hoja de Costos" para el desglose.'
    ],
    tips: [
      'Los costos de piel curtida en Tenería se actualizan automáticamente en el catálogo de materiales.',
      'Puedes usar "Copiar Ficha" y "Pegar Portapapeles" (o Ctrl+V) en formato tabular por bloques compatible ida y vuelta con Excel, además de pegar imágenes directamente en cada recuadro fotográfico.',
      'La Ficha Técnica Muestras imprime la imagen principal en la hoja 1 y las 2 tarjetas de identificación del modelo (ESTILO, HORMA, TUBO, CHINELA, TIPO DE SUELA) en la hoja 3, junto con las fotos adicionales si existen.',
      'Puedes lanzar el onboarding interactivo desde el botón "Onboarding" de la barra superior para ver cada elemento iluminado.'
    ]
  },
  {
    id: 'tannery',
    routePrefix: '/tannery',
    workspaceId: 'production',
    title: 'Tenería y Curtido de Pieles',
    subtitle: 'Lotes en tambor (Kg), control de recetas químicas (±5%) y rendimiento en dm².',
    category: 'Fábrica & Producción',
    summary:
      'Administra el proceso de curtido desde piel cruda o wet-blue hasta la medición final en dm² e inyección costeada a planta.',
    steps: [
      'Abre un lote indicando peso en Kg, tambor y receta química maestra.',
      'Registra dosificaciones reales; desviaciones mayores a ±5% requieren autorización gerencial.',
      'Captura la salida en dm² por calidad para calcular rendimiento (dm²/Kg) y enviar la piel costeada a Producción.'
    ],
    tips: [
      'Activa la casilla de inyección automática al cerrar el lote para actualizar existencias de corte al instante.'
    ]
  },
  {
    id: 'warehouses',
    routePrefix: '/warehouses',
    workspaceId: 'logistics',
    title: 'Sucursales, Bodegas y Almacenes',
    subtitle: 'Catálogo de nodos logísticos (CEDIS, tiendas y puntos de venta) y selección local.',
    category: 'Logística & Almacenes',
    summary:
      'Administra las bodegas y sucursales de la empresa y define con qué almacén opera la estación actual.',
    steps: [
      'Revisa las unidades y SKUs disponibles en cada nodo registrado.',
      'Pulsa "Nuevo nodo" para dar de alta una bodega o sucursal.',
      'Haz clic en "Usar aquí" para fijar ese almacén como activo en esta computadora.'
    ],
    tips: [
      'El almacén activo seleccionado se muestra permanentemente en la cabecera superior y barra de estado.'
    ],
    shortcuts: [{ keys: 'F6', action: 'Ir a Sucursales y Bodegas' }]
  },
  {
    id: 'transfers',
    routePrefix: '/transfers',
    workspaceId: 'logistics',
    title: 'Traspasos de Mercancía entre Almacenes',
    subtitle: 'Envíos en tránsito desde CEDIS hacia sucursales y confirmación de recepción.',
    category: 'Logística & Almacenes',
    summary:
      'Controla el traslado auditable de pares y productos entre bodegas descontando en origen al enviar y sumando en destino al recibir.',
    steps: [
      'Selecciona almacén Origen y Destino, agrega productos/tallas y pulsa "Crear transferencia".',
      'El folio queda en estado "En tránsito" hasta que la mercancía llega físicamente a la sucursal.',
      'En destino, presiona "Recibir" para sumar las unidades al kárdex receptor (o "Cancelar" para devolverlas al origen).'
    ],
    tips: [
      'Puedes dictarle un borrador de traspaso al OmniAsistente IA (Ctrl + Espacio) y confirmarlo con un clic.'
    ],
    shortcuts: [{ keys: 'F7', action: 'Ir a Traspasos entre Almacenes' }]
  },
  {
    id: 'laundry',
    routePrefix: '/laundry',
    workspaceId: 'laundry',
    title: 'Lavandería, Autoservicio y Renta de Equipos',
    subtitle: 'Ciclos en sala, encargos por kilo/prenda, rentas a domicilio y venta de insumos.',
    category: 'Lavandería & Alquiler',
    summary:
      'Gestiona máquinas de lavado/secado con temporizador, órdenes con código Code-128, rentas externas e insumos.',
    steps: [
      'En Equipos en Local, inicia ciclos de lavado o secado y libera bahías al concluir.',
      'En Órdenes, recibe ropa por kilo o pieza e imprime su comprobante con código de barras.',
      'En Caja / Insumos, escanea el ticket de la orden o vende detergente, suavizante y bolsas.',
      'En pantallas táctiles usa el teclado en pantalla: aparece al tocar un campo y tiene layout numérico para importes y kilos.'
    ],
    tips: [
      'Escanea el código Code-128 del ticket del cliente para liquidar saldos pendientes sin buscar manualmente.',
      'El botón flotante del teclado (abajo a la derecha) activa o desactiva el teclado táctil solo en Lavandería.'
    ],
    shortcuts: [{ keys: 'Ctrl + 8', action: 'Ir a Lavandería y Autoservicio' }]
  },
  {
    id: 'hr',
    routePrefix: '/hr',
    workspaceId: 'checador',
    title: 'Recursos Humanos: Nómina LFT, Destajo y Freelancers',
    subtitle: 'Expedientes, 4 regímenes de pago, vales de destajo por par/lote y pre-nómina.',
    category: 'RRHH & Checador',
    summary:
      'Administra personal de sueldo fijo LFT, operarios a destajo, esquema mixto y freelancers en una sola pre-nómina.',
    steps: [
      'En "1. Directorio y Expedientes", da de alta al colaborador eligiendo Nómina Fija, Destajo, Mixto o Freelance.',
      'Activa "Crear usuario de acceso al sistema" si el colaborador operará una terminal POS/ERP.',
      'En "2. Destajo e Incidencias", captura vales de pares producidos, horas extra, vacaciones o faltas.',
      'En "3. Pre-Nómina y Liquidación", genera la corrida del periodo e imprime recibos con membrete y desglose de deducciones.'
    ],
    tips: [
      'Las cuentas de usuario creadas desde RRHH se replican automáticamente por PocketBase (Tailscale) a todas las terminales.'
    ],
    shortcuts: [{ keys: 'Ctrl + 7', action: 'Ir a Recursos Humanos y Nómina' }]
  },
  {
    id: 'checador',
    routePrefix: '/checador',
    workspaceId: 'checador',
    title: 'Checador Biométrico LFT (Art. 132) y Kiosco',
    subtitle: 'Entradas, comidas y salidas con sello digital, lector USB y smartphone QR LAN.',
    category: 'RRHH & Checador',
    summary:
      'Registra asistencia del personal activo en RRHH y habilita autorizaciones biométricas de supervisor en mostrador.',
    steps: [
      'Enrola la huella del colaborador o vincúlalo a su expediente de Recursos Humanos.',
      'Registra Entrada, Salida a Comida, Regreso y Salida de Jornada con sello LFT132-HMAC.',
      'En "Periféricos Híbridos", vincula un smartphone por QR LAN para autorizar descuentos o anulaciones en POS.'
    ],
    tips: [
      'Solo los empleados activos en Recursos Humanos pueden registrar marcas en el checador.'
    ]
  },
  {
    id: 'sync',
    routePrefix: '/sync',
    workspaceId: 'system',
    title: 'Sincronización Multi-Sucursal (PocketBase + SQLite Local)',
    subtitle: 'Instancias idénticas Offline-First, réplica Delta por fila y avisos en tiempo real (SSE).',
    category: 'Sistema & Configuración',
    summary:
      'Todas las instalaciones de Omnicanal son iguales: guardan al instante en better-sqlite3 local y sincronizan deltas con PocketBase en Tailscale.',
    steps: [
      'En la máquina con Tailscale ejecuta server\\pocketbase\\Iniciar-PocketBase.cmd (puerto 4580).',
      'Verifica la URL Principal de PocketBase (ej. http://100.87.226.30:4580) y pulsa "Probar conexión".',
      'Haz clic en "Guardar y sincronizar"; los cambios posteriores viajarán automáticamente en tiempo real (SSE).'
    ],
    tips: [
      'Si se corta el internet, puedes seguir cobrando y operando sin interrupción; los cambios en pb_sync_outbox se envían solos al reconectar.'
    ],
    shortcuts: [{ keys: 'F9', action: 'Ir a Sincronización Multi-Sucursal' }]
  },
  {
    id: 'channels',
    routePrefix: '/channels',
    workspaceId: 'system',
    title: 'Canales Omnicanal (E-Commerce)',
    subtitle: 'Vinculación con Shopify, WooCommerce y Facebook / Meta Commerce.',
    category: 'Sistema & Configuración',
    summary:
      'Conecta tiendas en línea asignando qué almacén físico respaldará el inventario publicado y los pedidos web.',
    steps: [
      'Haz clic en "Vincular canal" y selecciona la plataforma digital.',
      'Ingresa nombre, URL de la tienda, Token / API Key y el Almacén destino.',
      'Activa o pausa el canal en cualquier momento desde la tabla principal.'
    ],
    tips: [
      'Fuera de la pantalla POS, presiona F8 para abrir directamente Canales Omnicanal.'
    ],
    shortcuts: [{ keys: 'F8', action: 'Ir a Canales Omnicanal (fuera de POS)' }]
  },
  {
    id: 'users',
    routePrefix: '/users',
    workspaceId: 'system',
    title: 'Usuarios, Roles y Permisos Granulares (ACL)',
    subtitle: 'Control de acceso por módulo y sub-permiso con réplica automática entre terminales.',
    category: 'Sistema & Configuración',
    summary:
      'Define quién puede iniciar sesión, qué áreas ve en su menú lateral y qué operaciones delicadas puede ejecutar.',
    steps: [
      'Haz clic en "Nuevo usuario" o edita un operador existente.',
      'Elige su Rol Base (Administrador, Supervisor, Cajero o Solo lectura).',
      'Ajusta en la matriz ACL los módulos y permisos específicos y guarda los cambios.'
    ],
    tips: [
      'Un usuario creado en una Terminal A se sincroniza vía PocketBase (Tailscale) para poder iniciar sesión en cualquier Terminal B.'
    ],
    shortcuts: [{ keys: 'F11', action: 'Ir a Usuarios y Permisos ACL' }]
  },
  {
    id: 'config',
    routePrefix: '/config',
    workspaceId: 'system',
    title: 'Identidad, Logotipo, Tallas, Colores y Ajustes',
    subtitle: 'Membretes corporativos, corridas permitidas, variables operativas y claves de IA.',
    category: 'Sistema & Configuración',
    summary:
      'Personaliza el logotipo, encabezados de tickets/reportes, numeración de calzado, colores, parámetros fiscales y el motor de voz IA.',
    steps: [
      'Pestaña 1: Sube el logotipo oficial y textos de membrete para tickets, compras y nómina.',
      'Pestañas 2 y 3: Define rangos de tallas (con o sin medios puntos) y el catálogo oficial de colores.',
      'Pestañas 4 y 5: Ajusta IVA y parámetros dinámicos, selecciona el Almacén Activo y registra claves Groq o Gemini.'
    ],
    tips: [
      'El logotipo guardado aquí queda disponible con un solo clic dentro del Diseñador de Etiquetas.'
    ],
    shortcuts: [{ keys: 'F12', action: 'Ir a Configuración del Sistema' }]
  },
  {
    id: 'admin-dashboard',
    routePrefix: '/admin-dashboard',
    workspaceId: 'system',
    title: 'Dashboard Ejecutivo Multi-Empresa',
    subtitle: 'Visión gerencial consolidada de ventas, inventarios, planta, tenería y RRHH.',
    category: 'Sistema & Configuración',
    summary:
      'Concentra los indicadores clave de todas las áreas operativas y razones sociales activas en un solo tablero.',
    steps: [
      'Revisa las métricas del día y acumuladas del mes en ventas, stock crítico, órdenes semanales y lotes de tenería.',
      'Haz clic en los accesos rápidos para profundizar en el módulo operativo correspondiente.'
    ],
    tips: [
      'Disponible para perfiles Administrador y Superadmin.'
    ]
  },
  {
    id: 'audit',
    routePrefix: '/audit',
    workspaceId: 'system',
    title: 'Bitácora Forense y Auditoría del Sistema',
    subtitle: 'Trazabilidad de inicios de sesión, accesos a pantallas y operaciones críticas.',
    category: 'Sistema & Configuración',
    summary:
      'Registra quién, cuándo y en qué sucursal ejecutó cobros, anulaciones, ajustes de stock, cambios de permisos o inicios de sesión.',
    steps: [
      'Filtra por nivel de severidad (INFO, WARN, SECURITY, ERROR), módulo o rango de fechas.',
      'Usa el buscador para rastrear un usuario o folio específico e inspecciona el detalle técnico del evento.'
    ],
    tips: [
      'Optimizado con índices compuestos en SQLite WAL para consultar miles de eventos en milisegundos.'
    ]
  }
]

export function findContextualHelpArticle(pathname: string, workspaceId?: string): HelpArticleSection {
  const clean = pathname || '/pos'
  const exact = HELP_ARTICLES.find(
    (a) => clean === a.routePrefix || clean.startsWith(`${a.routePrefix}/`)
  )
  if (exact) return exact

  if (workspaceId) {
    const byWs = HELP_ARTICLES.find((a) => a.workspaceId === workspaceId)
    if (byWs) return byWs
  }

  return HELP_ARTICLES[0]
}
