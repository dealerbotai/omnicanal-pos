import { v4 as uuidv4 } from 'uuid'
import type Database from 'better-sqlite3'

export function seedReferenceCatalogAndOrder(db: Database.Database) {
  const tenantId = 'eskinboots'

  try {
    // 1. Asegurar almacén R-04 referenciado en el Excel
    const whR04 = db.prepare('SELECT id FROM warehouses WHERE tenant_id=? AND code=?').get(tenantId, 'R-04')
    if (!whR04) {
      db.prepare(
        `INSERT INTO warehouses (id, tenant_id, code, name, role_type, is_default, is_active, address, phone, email, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,datetime('now','utc'),datetime('now','utc'))`
      ).run(
        'wh-r04',
        tenantId,
        'R-04',
        'Sucursal R-04 (Zapatería La Vencedora)',
        'mixed',
        0,
        1,
        'Avenida Maria Morelos y Pavón No.92, Barrio de Ahuateno, Teziutlán, Pue.',
        '(231) 312 1364',
        'lavencedora_compras@hotmail.com'
      )
    }

    // Actualizar datos de dirección en almacén principal / CEDIS para impresión
    db.prepare(
      `UPDATE warehouses SET
         address = COALESCE(address, 'Nevado de Toluca 414 Col.Piletas, León, Gto.'),
         phone = COALESCE(phone, '(477) 7 62 51 30'),
         email = COALESCE(email, 'lavencedora_compras@hotmail.com')
       WHERE tenant_id=? AND code='main'`
    ).run(tenantId)

    // 2. Auto-import desactivado para permitir repoblación limpia desde cero
    // (Anteriormente cargaba automáticamente referencias/Ejemplo Catálogo de Productos.xlsx)

    // 3. Asegurar proveedores de referencia (952 Ivan Ruiz Esquivel / Nova Kids y 101 HGros)
    let supNova = db
      .prepare("SELECT id FROM suppliers WHERE tenant_id=? AND (code='952' OR name LIKE '%Ivan Ruiz%')")
      .get(tenantId) as { id: string } | undefined

    if (!supNova) {
      const supId = 'sup-novakids-952'
      db.prepare(
        `INSERT INTO suppliers (id, tenant_id, code, name, contact_name, email, phone, address, city, notes, is_active, created_at, updated_at, version)
         VALUES (?,?,?,?,?,?,?,?,?,?,1,datetime('now','utc'),datetime('now','utc'),1)`
      ).run(
        supId,
        tenantId,
        '952',
        'Ivan Ruiz Esquivel (Nova Kids)',
        'Ivan Ruiz Esquivel',
        'calzado.novakids@gmail.com',
        '238 190 4707 - 238 107 64 76',
        'Calle Teziutlán Col. Puebla C.P.Tehuacán, Pue.',
        'Tehuacán, Pue.',
        'Proveedor oficial Nova Kids Huarache'
      )
      supNova = { id: supId }
    }

    const supHgros = db
      .prepare("SELECT id FROM suppliers WHERE tenant_id=? AND code='101'")
      .get(tenantId) as { id: string } | undefined
    if (!supHgros) {
      db.prepare(
        `INSERT INTO suppliers (id, tenant_id, code, name, contact_name, email, phone, address, city, notes, is_active, created_at, updated_at, version)
         VALUES (?,?,?,?,?,?,?,?,?,?,1,datetime('now','utc'),datetime('now','utc'),1)`
      ).run(
        uuidv4(),
        tenantId,
        '101',
        'Calzado HGros S.A. de C.V.',
        'Departamento de Ventas HGros',
        'ventas@hgros.com.mx',
        '(477) 710 20 30',
        'Blvd. Aeropuerto Km 5, Zona Industrial',
        'León, Gto.',
        'Catálogo general HGros (Tenis y Botas)'
      )
    }

    // 4. Sembrado automático de Pedidos y Clientes desactivado para producción limpia
    // En etapa de prueba y producción real solo existen clientes y pedidos reales del cliente.
  } catch (err) {
    console.error('[seedReferenceCatalogAndOrder] Aviso:', err)
  }
}
