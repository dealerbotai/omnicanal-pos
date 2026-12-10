import os from 'os'
import { v4 as uuidv4 } from 'uuid'
import { getDb } from '../client'
import { recordAuditLog } from './audit.repo'

function ensureLaundryCancellationsTable(db: any) {
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS laundry_cancellations (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL,
        ticket_number TEXT NOT NULL,
        cancellation_type TEXT NOT NULL CHECK (cancellation_type IN ('ticket', 'item')),
        item_id TEXT,
        concept TEXT NOT NULL,
        amount REAL NOT NULL DEFAULT 0,
        machine_id TEXT,
        machine_code TEXT,
        workstation_id TEXT,
        user_id TEXT,
        username TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now','utc'))
      );
      CREATE INDEX IF NOT EXISTS idx_laundry_cancellations_tenant ON laundry_cancellations(tenant_id, created_at DESC);
    `)
  } catch (err) {
    console.error('Error ensuring laundry_cancellations table:', err)
  }
}

export type MachineRow = {
  id: string
  tenant_id: string
  code: string
  brand: string
  model: string | null
  serial_number: string | null
  capacity_kg: number
  machine_type: 'lavadora' | 'secadora' | 'doble_tina' | 'centro_lavado'
  status: 'available' | 'rented' | 'maintenance' | 'retired'
  rental_price_day: number
  rental_price_week: number
  rental_price_month: number
  deposit_amount: number
  purchase_date: string | null
  last_maintenance_date: string | null
  notes: string | null
  is_active: number
  created_at: string
  updated_at: string
  version: number
  current_rental?: any | null
}

export type RentalRow = {
  id: string
  tenant_id: string
  rental_number: string
  machine_id: string
  customer_id: string | null
  customer_name: string
  customer_phone: string
  customer_address: string
  customer_notes: string | null
  start_date: string
  end_date: string
  returned_date: string | null
  period_type: 'days' | 'week' | 'month' | 'custom'
  rental_amount: number
  deposit_amount: number
  deposit_returned: number
  delivery_fee: number
  total_amount: number
  paid_amount: number
  payment_status: 'pending' | 'partial' | 'paid'
  payment_method: 'cash' | 'card' | 'transfer' | 'other' | 'codi'
  rental_status: 'active' | 'completed' | 'overdue' | 'cancelled'
  delivered_by: string | null
  collected_by: string | null
  accessories_json: string | null
  inspection_notes: string | null
  created_at: string
  updated_at: string
  version: number
  machine_code?: string
  machine_brand?: string
  machine_model?: string
  machine_type?: string
  machine_location?: string
  ticket_number?: string
}

export type LaundryServiceRow = {
  id: string
  tenant_id: string
  name: string
  service_type?: 'lavado' | 'planchado' | 'otro'
  unit: 'kg' | 'pieza' | 'docena' | 'servicio'
  price: number
  estimated_hours: number
  description: string | null
  is_active: number
  created_at: string
  updated_at: string
}

export type LaundryOrderRow = {
  id: string
  tenant_id: string
  order_number: string
  customer_id: string | null
  customer_name: string
  customer_phone: string | null
  customer_address: string | null
  status: 'received' | 'washing' | 'ironed' | 'ready' | 'delivered' | 'cancelled'
  payment_status: 'pending' | 'partial' | 'paid'
  subtotal: number
  discount_amount: number
  total_amount: number
  paid_amount: number
  payment_method: string | null
  promised_at: string | null
  delivered_at: string | null
  notes: string | null
  created_at: string
  updated_at: string
  version: number
  items?: any[]
}

export const laundryRepo = {
  // ==========================================================================
  // MÁQUINAS / LAVADORAS
  // ==========================================================================
  listMachines(params: { tenantId: string; status?: string; search?: string }): MachineRow[] {
    const db = getDb()
    let query = `
      SELECT m.*,
             (SELECT json_object(
                'id', r.id,
                'rental_number', r.rental_number,
                'customer_name', r.customer_name,
                'customer_phone', r.customer_phone,
                'customer_address', r.customer_address,
                'start_date', r.start_date,
                'end_date', r.end_date,
                'rental_status', r.rental_status
              )
              FROM laundry_rentals r
              WHERE r.tenant_id = m.tenant_id
                AND r.machine_id = m.id
                AND r.rental_status IN ('active', 'overdue')
                AND date(r.created_at, 'localtime') >= date('now', 'localtime')
              ORDER BY r.created_at DESC
              LIMIT 1
             ) as current_rental_json
      FROM laundry_machines m
      WHERE m.tenant_id = ? AND m.is_active = 1
    `
    const args: any[] = [params.tenantId]

    if (params.status && params.status !== 'all') {
      query += ` AND m.status = ?`
      args.push(params.status)
    }

    if (params.search && params.search.trim()) {
      const term = `%${params.search.trim()}%`
      query += ` AND (m.code LIKE ? OR m.brand LIKE ? OR m.model LIKE ? OR m.serial_number LIKE ?)`
      args.push(term, term, term, term)
    }

    query += ` ORDER BY m.code ASC`
    const rows = db.prepare(query).all(...args) as any[]

    return rows.map((r) => {
      let current_rental = null
      if (r.current_rental_json) {
        try {
          current_rental = JSON.parse(r.current_rental_json)
        } catch {
          // ignore parse error
        }
      }
      // Si la máquina quedó marcada como rentada en fechas anteriores pero no tiene renta activa registrada hoy,
      // se considera disponible para operar hoy
      if (r.status === 'rented' && !current_rental) {
        return {
          ...r,
          status: 'available',
          current_rental: null,
          current_customer_name: null,
          current_cycle_ends_at: null,
          current_rental_id: null
        }
      }
      return {
        ...r,
        current_rental
      }
    })
  },

  getMachineById(params: { tenantId: string; id: string }): MachineRow | null {
    const db = getDb()
    const row = db
      .prepare(`SELECT * FROM laundry_machines WHERE tenant_id = ? AND id = ?`)
      .get(params.tenantId, params.id) as any
    return row || null
  },

  saveMachine(params: {
    tenantId: string
    id?: string
    code: string
    brand: string
    model?: string | null
    serialNumber?: string | null
    capacityKg?: number
    machineType?: string
    status?: string
    rentalPriceCycle?: number
    rentalPriceHour?: number
    rentalPriceDay?: number
    rentalPriceWeek?: number
    rentalPriceMonth?: number
    depositAmount?: number
    locationInStore?: string | null
    purchaseDate?: string | null
    lastMaintenanceDate?: string | null
    notes?: string | null
    isActive?: boolean
  }): { ok: boolean; id: string } {
    const db = getDb()
    const id = params.id || `mach-${uuidv4()}`
    const existing = db
      .prepare(`SELECT id, version FROM laundry_machines WHERE tenant_id = ? AND id = ?`)
      .get(params.tenantId, id) as any

    if (existing) {
      const isClearingStatus = params.status === 'available' || params.status === 'maintenance'
      if (isClearingStatus && existing.current_rental_id) {
        db.prepare(`
          UPDATE laundry_rentals
          SET rental_status = 'completed',
              returned_date = datetime('now','utc'),
              updated_at = datetime('now','utc'),
              version = version + 1
          WHERE tenant_id = ? AND id = ?
        `).run(params.tenantId, existing.current_rental_id)
      }

      db.prepare(`
        UPDATE laundry_machines
        SET code = ?,
            brand = ?,
            model = ?,
            serial_number = ?,
            capacity_kg = ?,
            machine_type = ?,
            status = COALESCE(?, status),
            current_cycle_ends_at = CASE WHEN ? = 1 THEN NULL ELSE current_cycle_ends_at END,
            current_customer_name = CASE WHEN ? = 1 THEN NULL ELSE current_customer_name END,
            current_rental_id = CASE WHEN ? = 1 THEN NULL ELSE current_rental_id END,
            rental_price_cycle = ?,
            rental_price_hour = ?,
            rental_price_day = ?,
            rental_price_week = ?,
            rental_price_month = ?,
            deposit_amount = ?,
            location_in_store = ?,
            purchase_date = ?,
            last_maintenance_date = ?,
            notes = ?,
            is_active = ?,
            updated_at = datetime('now','utc'),
            version = version + 1
        WHERE tenant_id = ? AND id = ?
      `).run(
        params.code.trim(),
        params.brand.trim(),
        params.model?.trim() || null,
        params.serialNumber?.trim() || null,
        Number(params.capacityKg || 16),
        params.machineType || 'lavadora',
        params.status || null,
        isClearingStatus ? 1 : 0,
        isClearingStatus ? 1 : 0,
        isClearingStatus ? 1 : 0,
        Number(params.rentalPriceCycle ?? 45),
        Number(params.rentalPriceHour ?? 60),
        Number(params.rentalPriceDay ?? 150),
        Number(params.rentalPriceWeek ?? 450),
        Number(params.rentalPriceMonth ?? 1200),
        Number(params.depositAmount ?? 0),
        params.locationInStore?.trim() || 'Sala de Máquinas',
        params.purchaseDate || null,
        params.lastMaintenanceDate || null,
        params.notes?.trim() || null,
        params.isActive === false ? 0 : 1,
        params.tenantId,
        id
      )
    } else {
      db.prepare(`
        INSERT INTO laundry_machines (
          id, tenant_id, code, brand, model, serial_number, capacity_kg,
          machine_type, status, rental_price_cycle, rental_price_hour,
          rental_price_day, rental_price_week, rental_price_month,
          deposit_amount, location_in_store, purchase_date,
          last_maintenance_date, notes, is_active, created_at, updated_at, version
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          datetime('now','utc'), datetime('now','utc'), 1
        )
      `).run(
        id,
        params.tenantId,
        params.code.trim(),
        params.brand.trim(),
        params.model?.trim() || null,
        params.serialNumber?.trim() || null,
        Number(params.capacityKg || 16),
        params.machineType || 'lavadora',
        params.status || 'available',
        Number(params.rentalPriceCycle ?? 45),
        Number(params.rentalPriceHour ?? 60),
        Number(params.rentalPriceDay ?? 150),
        Number(params.rentalPriceWeek ?? 450),
        Number(params.rentalPriceMonth ?? 1200),
        Number(params.depositAmount ?? 0),
        params.locationInStore?.trim() || 'Sala de Máquinas',
        params.purchaseDate || null,
        params.lastMaintenanceDate || null,
        params.notes?.trim() || null,
        params.isActive === false ? 0 : 1
      )
    }

    return { ok: true, id }
  },

  deleteMachine(params: { tenantId: string; id: string }): { ok: boolean } {
    const db = getDb()
    db.prepare(`UPDATE laundry_machines SET is_active = 0, updated_at = datetime('now','utc') WHERE tenant_id = ? AND id = ?`).run(
      params.tenantId,
      params.id
    )
    return { ok: true }
  },

  // ==========================================================================
  // RENTAS DE LAVADORAS
  // ==========================================================================
  listRentals(params: { tenantId: string; status?: string; search?: string; allDates?: boolean }): RentalRow[] {
    const db = getDb()

    // Auto-update overdue rentals
    db.prepare(`
      UPDATE laundry_rentals
      SET rental_status = 'overdue', updated_at = datetime('now','utc')
      WHERE tenant_id = ?
        AND rental_status = 'active'
        AND date(end_date) < date('now','localtime')
    `).run(params.tenantId)

    let query = `
      SELECT r.*,
             m.code as machine_code,
             m.brand as machine_brand,
             m.model as machine_model,
             m.machine_type as machine_type,
             m.location_in_store as machine_location,
             r.ticket_number as ticket_number
      FROM laundry_rentals r
      LEFT JOIN laundry_machines m ON m.id = r.machine_id AND m.tenant_id = r.tenant_id
      WHERE r.tenant_id = ?
    `
    const args: any[] = [params.tenantId]

    if (!params.allDates) {
      query += ` AND date(r.created_at, 'localtime') >= date('now', 'localtime')`
    }

    if (params.status && params.status !== 'all') {
      query += ` AND r.rental_status = ?`
      args.push(params.status)
    }

    if (params.search && params.search.trim()) {
      const term = `%${params.search.trim()}%`
      query += ` AND (r.rental_number LIKE ? OR r.customer_name LIKE ? OR r.customer_phone LIKE ? OR r.customer_address LIKE ? OR m.code LIKE ?)`
      args.push(term, term, term, term, term)
    }

    query += ` ORDER BY r.created_at DESC`
    return db.prepare(query).all(...args) as RentalRow[]
  },

  getRentalById(params: { tenantId: string; id: string }): RentalRow | null {
    const db = getDb()
    const row = db
      .prepare(`
        SELECT r.*,
               m.code as machine_code,
               m.brand as machine_brand,
               m.model as machine_model,
               m.machine_type as machine_type,
               m.location_in_store as machine_location,
               r.ticket_number as ticket_number
        FROM laundry_rentals r
        LEFT JOIN laundry_machines m ON m.id = r.machine_id AND m.tenant_id = r.tenant_id
        WHERE r.tenant_id = ? AND r.id = ?
      `)
      .get(params.tenantId, params.id) as any
    return row || null
  },

  createRental(params: {
    tenantId: string
    machineId: string
    customerId?: string | null
    customerName: string
    customerPhone: string
    customerAddress: string
    customerNotes?: string | null
    startDate: string
    endDate: string
    periodType?: 'days' | 'week' | 'month' | 'custom'
    rentalAmount: number
    depositAmount: number
    deliveryFee?: number
    paidAmount?: number
    paymentStatus?: 'pending' | 'partial' | 'paid'
    paymentMethod?: 'cash' | 'card' | 'transfer' | 'other' | 'codi'
    deliveredBy?: string | null
    accessoriesJson?: string | null
    inspectionNotes?: string | null
  }): { ok: boolean; id: string; rentalNumber: string } {
    const db = getDb()
    const id = `rent-${uuidv4()}`

    // Generate consecutive rental number: REN-YYYY-0001
    const year = new Date().getFullYear()
    const lastRow = db
      .prepare(`
        SELECT rental_number FROM laundry_rentals
        WHERE tenant_id = ? AND rental_number LIKE ?
        ORDER BY rental_number DESC LIMIT 1
      `)
      .get(params.tenantId, `REN-${year}-%`) as { rental_number: string } | undefined

    let seq = 1
    if (lastRow?.rental_number) {
      const parts = lastRow.rental_number.split('-')
      const lastSeq = parseInt(parts[2], 10)
      if (!isNaN(lastSeq)) seq = lastSeq + 1
    }
    const rentalNumber = `REN-${year}-${String(seq).padStart(4, '0')}`

    const rentalAmount = Number(params.rentalAmount || 0)
    const depositAmount = Number(params.depositAmount || 0)
    const deliveryFee = Number(params.deliveryFee || 0)
    const totalAmount = rentalAmount + depositAmount + deliveryFee
    const paidAmount = Number(params.paidAmount ?? totalAmount)
    const paymentStatus =
      params.paymentStatus ||
      (paidAmount >= totalAmount ? 'paid' : paidAmount > 0 ? 'partial' : 'pending')

    const createTx = db.transaction(() => {
      db.prepare(`
        INSERT INTO laundry_rentals (
          id, tenant_id, rental_number, machine_id, customer_id, customer_name,
          customer_phone, customer_address, customer_notes, start_date, end_date,
          period_type, rental_amount, deposit_amount, deposit_returned, delivery_fee,
          total_amount, paid_amount, payment_status, payment_method, rental_status,
          delivered_by, accessories_json, inspection_notes, created_at, updated_at, version
        ) VALUES (
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, 0, ?,
          ?, ?, ?, ?, 'active',
          ?, ?, ?, datetime('now','utc'), datetime('now','utc'), 1
        )
      `).run(
        id,
        params.tenantId,
        rentalNumber,
        params.machineId,
        params.customerId || null,
        params.customerName.trim(),
        params.customerPhone.trim(),
        params.customerAddress.trim(),
        params.customerNotes?.trim() || null,
        params.startDate,
        params.endDate,
        params.periodType || 'days',
        rentalAmount,
        depositAmount,
        deliveryFee,
        totalAmount,
        paidAmount,
        paymentStatus,
        params.paymentMethod || 'cash',
        params.deliveredBy?.trim() || null,
        params.accessoriesJson || null,
        params.inspectionNotes?.trim() || null
      )

      // Mark machine as rented
      db.prepare(`
        UPDATE laundry_machines
        SET status = 'rented', updated_at = datetime('now','utc'), version = version + 1
        WHERE tenant_id = ? AND id = ?
      `).run(params.tenantId, params.machineId)
    })

    createTx()
    return { ok: true, id, rentalNumber }
  },

  updateRentalStatus(params: {
    tenantId: string
    id: string
    rentalStatus: 'active' | 'completed' | 'overdue' | 'cancelled'
    returnedDate?: string | null
    depositReturned?: number
    collectedBy?: string | null
    inspectionNotes?: string | null
  }): { ok: boolean } {
    const db = getDb()
    const rental = db
      .prepare(`SELECT * FROM laundry_rentals WHERE tenant_id = ? AND id = ?`)
      .get(params.tenantId, params.id) as RentalRow | undefined

    if (!rental) throw new Error('Renta no encontrada')

    const tx = db.transaction(() => {
      db.prepare(`
        UPDATE laundry_rentals
        SET rental_status = ?,
            returned_date = COALESCE(?, returned_date),
            deposit_returned = COALESCE(?, deposit_returned),
            collected_by = COALESCE(?, collected_by),
            inspection_notes = COALESCE(?, inspection_notes),
            updated_at = datetime('now','utc'),
            version = version + 1
        WHERE tenant_id = ? AND id = ?
      `).run(
        params.rentalStatus,
        params.returnedDate || (params.rentalStatus === 'completed' ? new Date().toISOString() : null),
        params.depositReturned !== undefined ? Number(params.depositReturned) : null,
        params.collectedBy || null,
        params.inspectionNotes || null,
        params.tenantId,
        params.id
      )

      // If completed or cancelled, release the machine back to 'available'
      if (params.rentalStatus === 'completed' || params.rentalStatus === 'cancelled') {
        db.prepare(`
          UPDATE laundry_machines
          SET status = 'available', updated_at = datetime('now','utc'), version = version + 1
          WHERE tenant_id = ? AND id = ?
        `).run(params.tenantId, rental.machine_id)
      } else if (params.rentalStatus === 'active' || params.rentalStatus === 'overdue') {
        db.prepare(`
          UPDATE laundry_machines
          SET status = 'rented', updated_at = datetime('now','utc'), version = version + 1
          WHERE tenant_id = ? AND id = ?
        `).run(params.tenantId, rental.machine_id)
      }
    })

    tx()
    return { ok: true }
  },

  // ==========================================================================
  // CICLOS DE RENTA EN SALA / LOCAL IN-SITU (Autoservicio)
  // Soporta inicio de ciclo individual o por lote (múltiples máquinas en mismo ticket)
  // ==========================================================================
  startInStoreCycle(params: {
    tenantId: string
    machineId?: string
    customerName?: string
    customerPhone?: string
    durationMinutes?: number
    rentalAmount?: number
    paymentMethod?: 'cash' | 'card' | 'transfer' | 'other' | 'codi'
    paymentStatus?: 'pending' | 'paid'
    machines?: {
      machineId: string
      durationMinutes: number
      rentalAmount: number
    }[]
    supplies?: { supplyId: string; description: string; quantity: number; unitPrice: number }[]
  }): {
    ok: boolean
    rentalId: string
    rentalNumber: string
    ticketNumber: string
    endsAt: string
    totalAmount: number
    paymentStatus: 'pending' | 'partial' | 'paid'
    rentals: {
      rentalId: string
      rentalNumber: string
      machineId: string
      machineCode: string
      machineBrand: string
      machineType: string
      capacityKg: number
      locationInStore?: string
      durationMinutes: number
      rentalAmount: number
      endsAt: string
    }[]
  } {
    const db = getDb()

    // Normalizar lista de máquinas
    const items: { machineId: string; durationMinutes: number; rentalAmount: number }[] = []
    if (params.machines && Array.isArray(params.machines) && params.machines.length > 0) {
      for (const m of params.machines) {
        if (m && m.machineId) {
          items.push({
            machineId: m.machineId,
            durationMinutes: Number(m.durationMinutes || 45),
            rentalAmount: Number(m.rentalAmount || 0)
          })
        }
      }
    } else if (params.machineId) {
      items.push({
        machineId: params.machineId,
        durationMinutes: Number(params.durationMinutes || 45),
        rentalAmount: Number(params.rentalAmount || 0)
      })
    }

    if (items.length === 0) {
      throw new Error('Debes seleccionar al menos una lavadora o secadora.')
    }

    const now = new Date()
    const startDate = now.toISOString()
    const year = now.getFullYear()

    // Obtener consecutivo base para el folio/ticket
    const lastRow = db
      .prepare(`
        SELECT rental_number FROM laundry_rentals
        WHERE tenant_id = ? AND rental_number LIKE ?
        ORDER BY rental_number DESC LIMIT 1
      `)
      .get(params.tenantId, `CIC-${year}-%`) as { rental_number: string } | undefined

    let seq = 1
    if (lastRow?.rental_number) {
      const parts = lastRow.rental_number.split('-')
      const lastSeq = parseInt(parts[2], 10)
      if (!isNaN(lastSeq)) seq = lastSeq + 1
    }
    const baseTicketNumber = `CIC-${year}-${String(seq).padStart(4, '0')}`

    // Validar disponibilidad de todas las máquinas solicitadas
    const preparedMachines: {
      item: typeof items[0]
      machine: any
      rentalId: string
      rentalNumber: string
      endDate: string
    }[] = []

    for (let i = 0; i < items.length; i++) {
      const it = items[i]
      const machine = db.prepare('SELECT * FROM laundry_machines WHERE tenant_id = ? AND id = ?').get(params.tenantId, it.machineId) as any
      if (!machine) {
        throw new Error(`Máquina no encontrada (${it.machineId})`)
      }
      if (machine.status !== 'available') {
        const typeLabel = machine.machine_type === 'secadora' ? 'Secadora' : 'Lavadora'
        throw new Error(`La ${typeLabel} ${machine.code} no está disponible (estatus: ${machine.status})`)
      }

      const rentalId = `rent-${uuidv4()}`
      const durationMin = it.durationMinutes
      const endDate = new Date(now.getTime() + durationMin * 60 * 1000).toISOString()
      const rentalNumber = items.length === 1 ? baseTicketNumber : `${baseTicketNumber}-${i + 1}`

      preparedMachines.push({
        item: it,
        machine,
        rentalId,
        rentalNumber,
        endDate
      })
    }

    const customerName = (params.customerName || 'Cliente en Local').trim()
    const customerPhone = (params.customerPhone || '').trim() || 'Mostrador'
    const paymentMethod = params.paymentMethod || 'cash'
    // Por defecto los tickets emitidos en lavado se manejan pendientes hasta pagar en el Área de Cobro por código de barras
    const isPaidImmediately = params.paymentStatus === 'paid'
    const resolvedPaymentStatus: 'pending' | 'paid' = isPaidImmediately ? 'paid' : 'pending'

    let suppliesAmount = 0
    if (params.supplies && params.supplies.length > 0) {
      suppliesAmount = params.supplies.reduce((sum, s) => sum + (Number(s.quantity) * Number(s.unitPrice)), 0)
    }

    const totalRentalsAmount = items.reduce((sum, it) => sum + it.rentalAmount, 0)
    const grandTotal = totalRentalsAmount + suppliesAmount

    const tx = db.transaction(() => {
      // 1. Insertar cada máquina como registro en laundry_rentals con el mismo ticket_number
      for (let i = 0; i < preparedMachines.length; i++) {
        const pm = preparedMachines[i]
        const rowSuppliesAmount = i === 0 ? suppliesAmount : 0
        const rowTotal = pm.item.rentalAmount + rowSuppliesAmount
        const rowPaid = isPaidImmediately ? rowTotal : 0
        const machineTypeLabel = pm.machine.machine_type === 'secadora' ? 'Secadora' : 'Lavadora'

        db.prepare(`
          INSERT INTO laundry_rentals (
            id, tenant_id, rental_number, machine_id, service_mode,
            cycle_duration_minutes, cycles_count, customer_name, customer_phone,
            customer_address, customer_notes, start_date, end_date, period_type,
            rental_amount, deposit_amount, delivery_fee, supplies_amount, total_amount,
            paid_amount, payment_status, payment_method, rental_status,
            accessories_json, ticket_number, created_at, updated_at, version
          ) VALUES (
            ?, ?, ?, ?, 'in_store',
            ?, 1, ?, ?,
            'En el Local', ?, ?, ?, 'cycle',
            ?, 0, 0, ?, ?,
            ?, ?, ?, 'active',
            ?, ?, datetime('now','utc'), datetime('now','utc'), 1
          )
        `).run(
          pm.rentalId,
          params.tenantId,
          pm.rentalNumber,
          pm.item.machineId,
          pm.item.durationMinutes,
          customerName,
          customerPhone,
          `Uso de ${machineTypeLabel} (${pm.machine.code}) en sala (Ticket ${baseTicketNumber})`,
          startDate,
          pm.endDate,
          pm.item.rentalAmount,
          rowSuppliesAmount,
          rowTotal,
          rowPaid,
          resolvedPaymentStatus,
          paymentMethod,
          i === 0 ? JSON.stringify(params.supplies || []) : JSON.stringify([]),
          baseTicketNumber
        )

        // Actualizar estado de la máquina a 'rented'
        db.prepare(`
          UPDATE laundry_machines
          SET status = 'rented',
              current_cycle_ends_at = ?,
              current_customer_name = ?,
              current_rental_id = ?,
              updated_at = datetime('now','utc'),
              version = version + 1
          WHERE tenant_id = ? AND id = ?
        `).run(pm.endDate, customerName, pm.rentalId, params.tenantId, pm.item.machineId)
      }

      // 2. Registrar venta de insumos si los hay
      if (params.supplies && params.supplies.length > 0) {
        const saleId = `ins-sale-${uuidv4()}`
        const saleNum = `INS-${Date.now().toString().slice(-6)}`
        const salePaid = isPaidImmediately ? suppliesAmount : 0
        db.prepare(`
          INSERT INTO laundry_supply_sales (
            id, tenant_id, sale_number, customer_name, customer_phone,
            total_amount, paid_amount, payment_method, rental_id, notes,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','utc'), datetime('now','utc'))
        `).run(
          saleId,
          params.tenantId,
          saleNum,
          customerName,
          customerPhone,
          suppliesAmount,
          salePaid,
          paymentMethod,
          preparedMachines[0].rentalId,
          `Insumos incluidos en ticket ${baseTicketNumber}`
        )

        for (const it of params.supplies) {
          const qty = Number(it.quantity || 1)
          const price = Number(it.unitPrice || 0)
          const subtotal = qty * price
          db.prepare(`
            INSERT INTO laundry_supply_sale_items (id, tenant_id, sale_id, supply_id, description, quantity, unit_price, subtotal)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `).run(`item-${uuidv4()}`, params.tenantId, saleId, it.supplyId, it.description, qty, price, subtotal)

          // Descontar inventario
          db.prepare(`
            UPDATE laundry_supplies
            SET stock = MAX(0, stock - ?), updated_at = datetime('now','utc')
            WHERE tenant_id = ? AND id = ?
          `).run(qty, params.tenantId, it.supplyId)
        }
      }
    })

    tx()

    let maxEndsAt = preparedMachines[0].endDate
    for (const pm of preparedMachines) {
      if (pm.endDate > maxEndsAt) maxEndsAt = pm.endDate
    }

    return {
      ok: true,
      rentalId: preparedMachines[0].rentalId,
      rentalNumber: baseTicketNumber,
      ticketNumber: baseTicketNumber,
      endsAt: maxEndsAt,
      totalAmount: grandTotal,
      paymentStatus: resolvedPaymentStatus,
      rentals: preparedMachines.map((pm) => ({
        rentalId: pm.rentalId,
        rentalNumber: pm.rentalNumber,
        machineId: pm.item.machineId,
        machineCode: pm.machine.code,
        machineBrand: pm.machine.brand,
        machineType: pm.machine.machine_type,
        capacityKg: pm.machine.capacity_kg,
        locationInStore: pm.machine.location_in_store,
        durationMinutes: pm.item.durationMinutes,
        rentalAmount: pm.item.rentalAmount,
        endsAt: pm.endDate
      }))
    }
  },

  finishInStoreCycle(params: {
    tenantId: string
    machineId: string
    rentalId?: string
  }): { ok: boolean } {
    const db = getDb()
    const machine = db.prepare('SELECT * FROM laundry_machines WHERE tenant_id = ? AND id = ?').get(params.tenantId, params.machineId) as any
    if (!machine) throw new Error('Máquina no encontrada')

    const rentalId = params.rentalId || machine.current_rental_id

    const tx = db.transaction(() => {
      if (rentalId) {
        db.prepare(`
          UPDATE laundry_rentals
          SET rental_status = 'completed',
              returned_date = datetime('now','utc'),
              updated_at = datetime('now','utc'),
              version = version + 1
          WHERE tenant_id = ? AND id = ?
        `).run(params.tenantId, rentalId)
      }

      db.prepare(`
        UPDATE laundry_machines
        SET status = 'available',
            current_cycle_ends_at = NULL,
            current_customer_name = NULL,
            current_rental_id = NULL,
            updated_at = datetime('now','utc'),
            version = version + 1
        WHERE tenant_id = ? AND id = ?
      `).run(params.tenantId, params.machineId)
    })

    tx()
    return { ok: true }
  },

  // ==========================================================================
  // INSUMOS DE LAVANDERÍA (Ganchos, Bolsas, Jabón Oriental, etc.)
  // ==========================================================================
  listSupplies(params: { tenantId: string; search?: string; category?: string }) {
    const db = getDb()
    let query = `SELECT * FROM laundry_supplies WHERE tenant_id = ?`
    const args: any[] = [params.tenantId]

    if (params.category && params.category !== 'all') {
      query += ` AND category = ?`
      args.push(params.category)
    }
    const q = (params.search || '').trim().toLowerCase()
    if (q) {
      query += ` AND (LOWER(code) LIKE ? OR LOWER(name) LIKE ?)`
      args.push(`%${q}%`, `%${q}%`)
    }
    query += ` ORDER BY category ASC, name ASC`
    return db.prepare(query).all(...args) as any[]
  },

  saveSupply(params: {
    tenantId: string
    id?: string
    code: string
    name: string
    category: string
    unit: string
    costPrice: number
    salePrice: number
    stock: number
    minStock: number
    isActive?: boolean
  }): { ok: boolean; id: string } {
    const db = getDb()
    const id = params.id || `sup-${uuidv4()}`
    const existing = db.prepare('SELECT id FROM laundry_supplies WHERE tenant_id = ? AND id = ?').get(params.tenantId, id)

    if (existing) {
      db.prepare(`
        UPDATE laundry_supplies
        SET code = ?,
            name = ?,
            category = ?,
            unit = ?,
            cost_price = ?,
            sale_price = ?,
            stock = ?,
            min_stock = ?,
            is_active = ?,
            updated_at = datetime('now','utc')
        WHERE tenant_id = ? AND id = ?
      `).run(
        params.code.trim().toUpperCase(),
        params.name.trim(),
        params.category,
        params.unit,
        Number(params.costPrice || 0),
        Number(params.salePrice || 0),
        Number(params.stock || 0),
        Number(params.minStock || 5),
        params.isActive === false ? 0 : 1,
        params.tenantId,
        id
      )
    } else {
      db.prepare(`
        INSERT INTO laundry_supplies (
          id, tenant_id, code, name, category, unit,
          cost_price, sale_price, stock, min_stock, is_active,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','utc'), datetime('now','utc'))
      `).run(
        id,
        params.tenantId,
        params.code.trim().toUpperCase(),
        params.name.trim(),
        params.category,
        params.unit,
        Number(params.costPrice || 0),
        Number(params.salePrice || 0),
        Number(params.stock || 0),
        Number(params.minStock || 5),
        params.isActive === false ? 0 : 1
      )
    }

    return { ok: true, id }
  },

  deleteSupply(params: { tenantId: string; id: string }): { ok: boolean } {
    const db = getDb()
    db.prepare(`UPDATE laundry_supplies SET is_active = 0, updated_at = datetime('now','utc') WHERE tenant_id = ? AND id = ?`)
      .run(params.tenantId, params.id)
    return { ok: true }
  },

  createSupplySale(params: {
    tenantId: string
    customerName?: string
    customerPhone?: string
    paymentMethod?: 'cash' | 'card' | 'transfer' | 'other' | 'codi'
    paymentStatus?: 'pending' | 'paid'
    rentalId?: string
    orderId?: string
    notes?: string
    items: { supplyId: string; description: string; quantity: number; unitPrice: number }[]
  }) {
    const db = getDb()
    if (!params.items || params.items.length === 0) {
      throw new Error('Debe agregar al menos un insumo para la venta')
    }

    const saleId = `ins-sale-${uuidv4()}`
    const year = new Date().getFullYear()
    const lastRow = db
      .prepare(`SELECT sale_number FROM laundry_supply_sales WHERE tenant_id = ? AND sale_number LIKE ? ORDER BY sale_number DESC LIMIT 1`)
      .get(params.tenantId, `INS-${year}-%`) as { sale_number: string } | undefined

    let seq = 1
    if (lastRow?.sale_number) {
      const parts = lastRow.sale_number.split('-')
      const lastSeq = parseInt(parts[2], 10)
      if (!isNaN(lastSeq)) seq = lastSeq + 1
    }
    const saleNumber = `INS-${year}-${String(seq).padStart(4, '0')}`

    const customerName = (params.customerName || 'Venta de Mostrador').trim()
    const customerPhone = (params.customerPhone || '').trim() || null
    const paymentMethod = params.paymentMethod || 'cash'
    // Si está ligada a un ciclo en curso (rentalId) o se solicita 'pending', queda pendiente para cobro en caja con código de barras
    const isPaidImmediately = params.paymentStatus ? params.paymentStatus === 'paid' : !params.rentalId

    let totalAmount = 0
    for (const it of params.items) {
      totalAmount += Number(it.quantity || 1) * Number(it.unitPrice || 0)
    }
    const paidAmount = isPaidImmediately ? totalAmount : 0

    const savedItems: any[] = []
    let linkedTicketNumber: string | null = null

    const tx = db.transaction(() => {
      db.prepare(`
        INSERT INTO laundry_supply_sales (
          id, tenant_id, sale_number, customer_name, customer_phone,
          total_amount, paid_amount, payment_method, rental_id, order_id, notes,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','utc'), datetime('now','utc'))
      `).run(
        saleId,
        params.tenantId,
        saleNumber,
        customerName,
        customerPhone,
        totalAmount,
        paidAmount,
        paymentMethod,
        params.rentalId || null,
        params.orderId || null,
        params.notes?.trim() || null
      )

      for (const it of params.items) {
        const itemId = `ins-item-${uuidv4()}`
        const qty = Number(it.quantity || 1)
        const price = Number(it.unitPrice || 0)
        const subtotal = qty * price

        db.prepare(`
          INSERT INTO laundry_supply_sale_items (id, tenant_id, sale_id, supply_id, description, quantity, unit_price, subtotal)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(itemId, params.tenantId, saleId, it.supplyId, it.description, qty, price, subtotal)

        // Decrementar inventario
        db.prepare(`
          UPDATE laundry_supplies
          SET stock = MAX(0, stock - ?), updated_at = datetime('now','utc')
          WHERE tenant_id = ? AND id = ?
        `).run(qty, params.tenantId, it.supplyId)

        savedItems.push({
          id: itemId,
          supply_id: it.supplyId,
          description: it.description,
          quantity: qty,
          unit_price: price,
          subtotal
        })
      }

      // Si se asoció a un ciclo de lavado (rentalId), anexar el monto de insumos al ticket del lavado
      if (params.rentalId) {
        const rental = db
          .prepare(`SELECT * FROM laundry_rentals WHERE tenant_id = ? AND id = ?`)
          .get(params.tenantId, params.rentalId) as any
        if (rental) {
          linkedTicketNumber = rental.ticket_number || rental.rental_number
          let existingSupplies: any[] = []
          try {
            existingSupplies = rental.accessories_json ? JSON.parse(rental.accessories_json) : []
            if (!Array.isArray(existingSupplies)) existingSupplies = []
          } catch {
            existingSupplies = []
          }
          const mergedSupplies = [
            ...existingSupplies,
            ...params.items.map((it) => ({
              supplyId: it.supplyId,
              description: it.description,
              quantity: Number(it.quantity || 1),
              unitPrice: Number(it.unitPrice || 0)
            }))
          ]
          const newSuppliesAmt = Number(rental.supplies_amount || 0) + totalAmount
          const newTotalAmt = Number(rental.total_amount || 0) + totalAmount
          const newPaidAmt = Number(rental.paid_amount || 0) + paidAmount
          const newPayStatus =
            newPaidAmt >= newTotalAmt ? 'paid' : newPaidAmt > 0 ? 'partial' : 'pending'

          db.prepare(`
            UPDATE laundry_rentals
            SET supplies_amount = ?,
                total_amount = ?,
                paid_amount = ?,
                payment_status = ?,
                accessories_json = ?,
                updated_at = datetime('now','utc'),
                version = version + 1
            WHERE tenant_id = ? AND id = ?
          `).run(
            newSuppliesAmt,
            newTotalAmt,
            newPaidAmt,
            newPayStatus,
            JSON.stringify(mergedSupplies),
            params.tenantId,
            params.rentalId
          )
        }
      }
    })

    tx()

    return {
      ok: true,
      id: saleId,
      saleNumber,
      ticketNumber: linkedTicketNumber || saleNumber,
      totalAmount,
      sale: {
        id: saleId,
        tenant_id: params.tenantId,
        sale_number: saleNumber,
        ticket_number: linkedTicketNumber || saleNumber,
        customer_name: customerName,
        customer_phone: customerPhone,
        total_amount: totalAmount,
        paid_amount: paidAmount,
        payment_status: isPaidImmediately ? 'paid' : 'pending',
        payment_method: paymentMethod,
        created_at: new Date().toISOString(),
        items: savedItems
      }
    }
  },

  listSupplySales(params: { tenantId: string; startDate?: string; endDate?: string; allDates?: boolean }) {
    const db = getDb()
    let query = `
      SELECT s.*,
        (SELECT json_group_array(json_object(
          'id', i.id,
          'supply_id', i.supply_id,
          'description', i.description,
          'quantity', i.quantity,
          'unit_price', i.unit_price,
          'subtotal', i.subtotal
        )) FROM laundry_supply_sale_items i WHERE i.sale_id = s.id) as items_json
      FROM laundry_supply_sales s
      WHERE s.tenant_id = ?
    `
    const args: any[] = [params.tenantId]
    const effectiveStart = params.startDate || (!params.allDates ? new Date().toISOString().slice(0, 10) : undefined)
    if (effectiveStart) {
      query += ` AND date(s.created_at, 'localtime') >= ?`
      args.push(effectiveStart)
    }
    if (params.endDate) {
      query += ` AND date(s.created_at, 'localtime') <= ?`
      args.push(params.endDate)
    }
    query += ` ORDER BY s.created_at DESC`

    const rows = db.prepare(query).all(...args) as any[]
    return rows.map((r) => ({
      ...r,
      items: r.items_json ? JSON.parse(r.items_json) : []
    }))
  },

  // ==========================================================================
  // CATÁLOGO DE SERVICIOS DE LAVANDERÍA
  // ==========================================================================
  listServices(params: { tenantId: string; includeInactive?: boolean }): LaundryServiceRow[] {
    const db = getDb()
    let query = `SELECT * FROM laundry_services_catalog WHERE tenant_id = ?`
    if (!params.includeInactive) {
      query += ` AND is_active = 1`
    }
    query += ` ORDER BY CASE COALESCE(service_type, 'lavado') WHEN 'lavado' THEN 1 WHEN 'planchado' THEN 2 ELSE 3 END, name ASC`
    const rows = db.prepare(query).all(params.tenantId) as LaundryServiceRow[]
    return rows.map((r) => ({
      ...r,
      service_type:
        r.service_type === 'planchado' || r.service_type === 'otro' || r.service_type === 'lavado'
          ? r.service_type
          : r.name.toLowerCase().includes('planch')
          ? 'planchado'
          : 'lavado'
    }))
  },

  saveService(params: {
    tenantId: string
    id?: string
    name: string
    serviceType?: 'lavado' | 'planchado' | 'otro'
    unit: 'kg' | 'pieza' | 'docena' | 'servicio'
    price: number
    estimatedHours?: number
    description?: string | null
    isActive?: boolean
  }): { ok: boolean; id: string } {
    const db = getDb()
    const id = params.id || `srv-${uuidv4()}`
    const serviceType: 'lavado' | 'planchado' | 'otro' =
      params.serviceType === 'planchado' || params.serviceType === 'otro' || params.serviceType === 'lavado'
        ? params.serviceType
        : params.name.toLowerCase().includes('planch')
        ? 'planchado'
        : 'lavado'

    const existing = db
      .prepare(`SELECT id FROM laundry_services_catalog WHERE tenant_id = ? AND id = ?`)
      .get(params.tenantId, id)

    if (existing) {
      db.prepare(`
        UPDATE laundry_services_catalog
        SET name = ?,
            service_type = ?,
            unit = ?,
            price = ?,
            estimated_hours = ?,
            description = ?,
            is_active = ?,
            updated_at = datetime('now','utc')
        WHERE tenant_id = ? AND id = ?
      `).run(
        params.name.trim(),
        serviceType,
        params.unit,
        Number(params.price || 0),
        Number(params.estimatedHours || 24),
        params.description?.trim() || null,
        params.isActive === false ? 0 : 1,
        params.tenantId,
        id
      )
    } else {
      db.prepare(`
        INSERT INTO laundry_services_catalog (
          id, tenant_id, name, service_type, unit, price, estimated_hours, description, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','utc'), datetime('now','utc'))
      `).run(
        id,
        params.tenantId,
        params.name.trim(),
        serviceType,
        params.unit,
        Number(params.price || 0),
        Number(params.estimatedHours || 24),
        params.description?.trim() || null,
        params.isActive === false ? 0 : 1
      )
    }
    return { ok: true, id }
  },

  deleteService(params: { tenantId: string; id: string }): { ok: boolean } {
    const db = getDb()
    db.prepare(`UPDATE laundry_services_catalog SET is_active = 0, updated_at = datetime('now','utc') WHERE tenant_id = ? AND id = ?`).run(
      params.tenantId,
      params.id
    )
    return { ok: true }
  },

  // ==========================================================================
  // ÓRDENES DE SERVICIO DE LAVANDERÍA (ENCARGOS)
  // ==========================================================================
  listOrders(params: { tenantId: string; status?: string; search?: string; allDates?: boolean }): LaundryOrderRow[] {
    const db = getDb()
    let query = `
      SELECT o.*,
             (SELECT COUNT(*) FROM laundry_order_items i WHERE i.order_id = o.id) as item_count
      FROM laundry_orders o
      WHERE o.tenant_id = ?
    `
    const args: any[] = [params.tenantId]

    if (!params.allDates) {
      query += ` AND date(o.created_at, 'localtime') >= date('now', 'localtime')`
    }

    if (params.status && params.status !== 'all') {
      query += ` AND o.status = ?`
      args.push(params.status)
    }

    if (params.search && params.search.trim()) {
      const term = `%${params.search.trim()}%`
      query += ` AND (o.order_number LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ?)`
      args.push(term, term, term)
    }

    query += ` ORDER BY o.created_at DESC LIMIT 300`
    const rows = db.prepare(query).all(...args) as any[]
    if (rows.length === 0) return []

    const placeholders = rows.map(() => '?').join(', ')
    const allItems = db
      .prepare(
        `SELECT * FROM laundry_order_items WHERE tenant_id = ? AND order_id IN (${placeholders})`
      )
      .all(params.tenantId, ...rows.map((r) => r.id)) as any[]

    const itemsByOrder = new Map<string, any[]>()
    for (const item of allItems) {
      const list = itemsByOrder.get(item.order_id)
      if (list) list.push(item)
      else itemsByOrder.set(item.order_id, [item])
    }

    return rows.map((r) => ({
      ...r,
      items: itemsByOrder.get(r.id) ?? []
    }))
  },

  getOrderById(params: { tenantId: string; id: string }): LaundryOrderRow | null {
    const db = getDb()
    const order = db
      .prepare(`SELECT * FROM laundry_orders WHERE tenant_id = ? AND id = ?`)
      .get(params.tenantId, params.id) as any
    if (!order) return null

    order.items = db
      .prepare(`SELECT * FROM laundry_order_items WHERE tenant_id = ? AND order_id = ?`)
      .all(params.tenantId, order.id)
    return order
  },

  createOrder(params: {
    tenantId: string
    customerId?: string | null
    customerName: string
    customerPhone?: string | null
    customerAddress?: string | null
    promisedAt?: string | null
    notes?: string | null
    paymentMethod?: string | null
    paidAmount?: number
    discountAmount?: number
    items: {
      serviceId?: string | null
      description: string
      quantity: number
      unitPrice: number
      notes?: string | null
    }[]
  }): { ok: boolean; id: string; orderNumber: string } {
    const db = getDb()
    const id = `lord-${uuidv4()}`

    // Consecutive LAV-YYYY-0001
    const year = new Date().getFullYear()
    const lastRow = db
      .prepare(`
        SELECT order_number FROM laundry_orders
        WHERE tenant_id = ? AND order_number LIKE ?
        ORDER BY order_number DESC LIMIT 1
      `)
      .get(params.tenantId, `LAV-${year}-%`) as { order_number: string } | undefined

    let seq = 1
    if (lastRow?.order_number) {
      const parts = lastRow.order_number.split('-')
      const lastSeq = parseInt(parts[2], 10)
      if (!isNaN(lastSeq)) seq = lastSeq + 1
    }
    const orderNumber = `LAV-${year}-${String(seq).padStart(4, '0')}`

    let subtotal = 0
    for (const it of params.items) {
      subtotal += Number(it.quantity || 1) * Number(it.unitPrice || 0)
    }
    const discountAmount = Number(params.discountAmount || 0)
    const totalAmount = Math.max(0, subtotal - discountAmount)
    const paidAmount = Number(params.paidAmount ?? 0)
    const paymentStatus =
      paidAmount >= totalAmount ? 'paid' : paidAmount > 0 ? 'partial' : 'pending'

    const tx = db.transaction(() => {
      db.prepare(`
        INSERT INTO laundry_orders (
          id, tenant_id, order_number, customer_id, customer_name, customer_phone,
          customer_address, status, payment_status, subtotal, discount_amount,
          total_amount, paid_amount, payment_method, promised_at, notes,
          created_at, updated_at, version
        ) VALUES (
          ?, ?, ?, ?, ?, ?,
          ?, 'received', ?, ?, ?,
          ?, ?, ?, ?, ?,
          datetime('now','utc'), datetime('now','utc'), 1
        )
      `).run(
        id,
        params.tenantId,
        orderNumber,
        params.customerId || null,
        params.customerName.trim(),
        params.customerPhone?.trim() || null,
        params.customerAddress?.trim() || null,
        paymentStatus,
        subtotal,
        discountAmount,
        totalAmount,
        paidAmount,
        params.paymentMethod || 'cash',
        params.promisedAt || null,
        params.notes?.trim() || null
      )

      const insertItem = db.prepare(`
        INSERT INTO laundry_order_items (
          id, tenant_id, order_id, service_id, description, quantity, unit_price, subtotal, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','utc'), datetime('now','utc'))
      `)

      for (const it of params.items) {
        const qty = Number(it.quantity || 1)
        const price = Number(it.unitPrice || 0)
        insertItem.run(
          `loi-${uuidv4()}`,
          params.tenantId,
          id,
          it.serviceId || null,
          it.description.trim(),
          qty,
          price,
          qty * price,
          it.notes?.trim() || null
        )
      }
    })

    tx()
    return { ok: true, id, orderNumber }
  },

  updateOrderStatus(params: {
    tenantId: string
    id: string
    status: 'received' | 'washing' | 'ironed' | 'ready' | 'delivered' | 'cancelled'
    paymentStatus?: 'pending' | 'partial' | 'paid'
    paidAmount?: number
    deliveredAt?: string | null
  }): { ok: boolean } {
    const db = getDb()
    db.prepare(`
      UPDATE laundry_orders
      SET status = ?,
          payment_status = COALESCE(?, payment_status),
          paid_amount = COALESCE(?, paid_amount),
          delivered_at = CASE
            WHEN ? = 'delivered' AND delivered_at IS NULL THEN datetime('now','utc')
            ELSE delivered_at
          END,
          updated_at = datetime('now','utc'),
          version = version + 1
      WHERE tenant_id = ? AND id = ?
    `).run(
      params.status,
      params.paymentStatus || null,
      params.paidAmount !== undefined ? Number(params.paidAmount) : null,
      params.status,
      params.tenantId,
      params.id
    )
    return { ok: true }
  },

  /**
   * CobroDirecto · Lavandería: liquida una orden con un pago CoDi ya
   * confirmado (regla completa de pey). Idempotente: si la orden ya está
   * pagada con CoDi, no hace nada y devuelve la orden.
   *
   * "Entrega liberada": en este sistema no existe un bloqueo de entrega
   * separado — la entrega es un paso propio del operador (`status` →
   * 'delivered', que estampa `delivered_at`). Al quedar el saldo en 0 con
   * `payment_method='codi'`, la entrega ya no tiene cobro pendiente: el
   * botón «Entregar y Cobrar» la entrega sin cobrar nada más. Por eso aquí
   * NO se cambia `status`: marcar 'delivered' sin haber entregado la ropa
   * falsificaría la entrega. Devuelve la orden actualizada.
   */
  applyCodiPayment(params: { tenantId: string; orderId: string }): LaundryOrderRow {
    const db = getDb()
    const tx = db.transaction(() => {
      const order = db
        .prepare(`SELECT * FROM laundry_orders WHERE tenant_id = ? AND id = ?`)
        .get(params.tenantId, params.orderId) as LaundryOrderRow | undefined
      if (!order) throw new Error('Orden de lavandería no encontrada')
      if (order.status === 'cancelled') throw new Error('La orden está cancelada')
      if (order.payment_status === 'paid' && order.payment_method === 'codi') return

      const totalAmount = Number(order.total_amount || 0)
      db.prepare(`
        UPDATE laundry_orders
        SET payment_status = 'paid',
            payment_method = 'codi',
            paid_amount = ?,
            updated_at = datetime('now','utc'),
            version = version + 1
        WHERE tenant_id = ? AND id = ?
      `).run(totalAmount, params.tenantId, params.orderId)

      // Igual que payTicketByBarcode: las ventas de insumos de la orden
      // quedan liquidadas con el mismo método.
      db.prepare(`
        UPDATE laundry_supply_sales
        SET paid_amount = total_amount,
            payment_method = 'codi',
            updated_at = datetime('now','utc')
        WHERE tenant_id = ? AND order_id = ?
      `).run(params.tenantId, params.orderId)
    })
    tx()
    const updated = this.getOrderById({ tenantId: params.tenantId, id: params.orderId })
    if (!updated) throw new Error('Orden de lavandería no encontrada')
    return updated
  },

  // ==========================================================================
  // ESTADÍSTICAS GENERALES Y CONTROL DE OPERACIÓN
  // ==========================================================================
  getLaundryStats(params: { tenantId: string; allDates?: boolean }) {
    const db = getDb()
    const todayCondition = !params.allDates ? ` AND date(created_at, 'localtime') >= date('now', 'localtime')` : ''

    // 1. Machine counts
    const machineCounts = db
      .prepare(`
        SELECT
          COUNT(*) as total,
          SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) as available,
          SUM(CASE WHEN status = 'rented' THEN 1 ELSE 0 END) as rented,
          SUM(CASE WHEN status = 'maintenance' THEN 1 ELSE 0 END) as maintenance
        FROM laundry_machines
        WHERE tenant_id = ? AND is_active = 1
      `)
      .get(params.tenantId) as any

    // 2. Active rentals & Overdue rentals registrados desde hoy
    const rentalCounts = db
      .prepare(`
        SELECT
          COUNT(*) as total_active,
          SUM(CASE WHEN date(end_date) < date('now','localtime') THEN 1 ELSE 0 END) as overdue,
          SUM(CASE WHEN date(end_date) = date('now','localtime') THEN 1 ELSE 0 END) as expiring_today,
          SUM(rental_amount + delivery_fee) as rental_income
        FROM laundry_rentals
        WHERE tenant_id = ? AND rental_status IN ('active', 'overdue') ${todayCondition}
      `)
      .get(params.tenantId) as any

    // 3. Laundry orders registradas desde hoy
    const orderCounts = db
      .prepare(`
        SELECT
          COUNT(*) as total_orders,
          SUM(CASE WHEN status = 'received' THEN 1 ELSE 0 END) as pending_received,
          SUM(CASE WHEN status = 'washing' THEN 1 ELSE 0 END) as in_washing,
          SUM(CASE WHEN status = 'ready' THEN 1 ELSE 0 END) as ready_to_deliver,
          SUM(total_amount) as orders_revenue
        FROM laundry_orders
        WHERE tenant_id = ? AND status != 'cancelled' ${todayCondition}
      `)
      .get(params.tenantId) as any

    return {
      machines: {
        total: machineCounts?.total || 0,
        available: machineCounts?.available || 0,
        rented: machineCounts?.rented || 0,
        maintenance: machineCounts?.maintenance || 0,
        occupancyRate:
          machineCounts?.total > 0
            ? Math.round(((machineCounts?.rented || 0) / machineCounts.total) * 100)
            : 0
      },
      rentals: {
        active: rentalCounts?.total_active || 0,
        overdue: rentalCounts?.overdue || 0,
        expiringToday: rentalCounts?.expiring_today || 0,
        income: rentalCounts?.rental_income || 0
      },
      orders: {
        pendingReceived: orderCounts?.pending_received || 0,
        inWashing: orderCounts?.in_washing || 0,
        readyToDeliver: orderCounts?.ready_to_deliver || 0,
        totalActive:
          (orderCounts?.pending_received || 0) +
          (orderCounts?.in_washing || 0) +
          (orderCounts?.ready_to_deliver || 0),
        revenue: orderCounts?.orders_revenue || 0
      }
    }
  },

  // --- DASHBOARD EJECUTIVO Y OPERATIVO ---
  getDetailedLaundryDashboard(params: { tenantId: string; allDates?: boolean }) {
    const db = getDb()
    const stats = this.getLaundryStats(params)
    const todayCondition = !params.allDates ? ` AND date(created_at, 'localtime') >= date('now', 'localtime')` : ''

    // Ingresos de hoy (Rentas + Órdenes cobradas hoy)
    const incomeTodayRow = db
      .prepare(`
        SELECT (
          COALESCE((SELECT SUM(paid_amount) FROM laundry_rentals WHERE tenant_id = ? AND date(created_at, 'localtime') = date('now', 'localtime')), 0) +
          COALESCE((SELECT SUM(paid_amount) FROM laundry_orders WHERE tenant_id = ? AND date(created_at, 'localtime') = date('now', 'localtime')), 0)
        ) as income_today
      `)
      .get(params.tenantId, params.tenantId) as any

    // Ingresos del mes en curso
    const incomeMonthRow = db
      .prepare(`
        SELECT (
          COALESCE((SELECT SUM(paid_amount) FROM laundry_rentals WHERE tenant_id = ? AND strftime('%Y-%m', created_at, 'localtime') = strftime('%Y-%m', 'now', 'localtime')), 0) +
          COALESCE((SELECT SUM(paid_amount) FROM laundry_orders WHERE tenant_id = ? AND strftime('%Y-%m', created_at, 'localtime') = strftime('%Y-%m', 'now', 'localtime')), 0)
        ) as income_month
      `)
      .get(params.tenantId, params.tenantId) as any

    // Cobranza pendiente de operaciones registradas desde hoy
    const pendingCollectionRow = db
      .prepare(`
        SELECT (
          COALESCE((SELECT SUM(total_amount - paid_amount) FROM laundry_rentals WHERE tenant_id = ? AND payment_status != 'paid' ${todayCondition}), 0) +
          COALESCE((SELECT SUM(total_amount - paid_amount) FROM laundry_orders WHERE tenant_id = ? AND payment_status != 'paid' ${todayCondition}), 0)
        ) as pending_collection
      `)
      .get(params.tenantId, params.tenantId) as any

    // Top 5 servicios más demandados
    const topServices = db
      .prepare(`
        SELECT
          i.service_id as serviceId,
          COALESCE(s.name, i.description) as name,
          COUNT(DISTINCT i.order_id) as ordersCount,
          SUM(i.quantity) as totalQty,
          SUM(i.subtotal) as totalAmount
        FROM laundry_order_items i
        JOIN laundry_orders o ON o.id = i.order_id
        LEFT JOIN laundry_services_catalog s ON i.service_id = s.id
        WHERE i.tenant_id = ? AND o.status != 'cancelled' ${todayCondition.replace(/created_at/g, 'o.created_at')}
        GROUP BY i.service_id, COALESCE(s.name, i.description)
        ORDER BY totalAmount DESC
        LIMIT 5
      `)
      .all(params.tenantId) as any[]

    // Próximas rentas de hoy
    const expiringRentals = db
      .prepare(`
        SELECT
          r.id,
          r.rental_number as rentalNumber,
          m.code as machineCode,
          m.brand as machineBrand,
          r.customer_name as customerName,
          r.customer_phone as customerPhone,
          r.end_date as endDate,
          r.total_amount as totalAmount,
          (r.total_amount - r.paid_amount) as balanceDue,
          CASE WHEN date(r.end_date) < date('now', 'localtime') THEN 1 ELSE 0 END as isOverdue
        FROM laundry_rentals r
        JOIN laundry_machines m ON r.machine_id = m.id
        WHERE r.tenant_id = ? AND r.rental_status IN ('active', 'overdue') ${todayCondition.replace(/created_at/g, 'r.created_at')}
        ORDER BY r.end_date ASC
        LIMIT 6
      `)
      .all(params.tenantId) as any[]

    // Órdenes activas pendientes registradas desde hoy
    const urgentOrders = db
      .prepare(`
        SELECT
          o.id,
          o.order_number as orderNumber,
          o.customer_name as customerName,
          o.customer_phone as customerPhone,
          o.status,
          o.promised_at as promisedAt,
          o.total_amount as totalAmount,
          (o.total_amount - o.paid_amount) as balanceDue
        FROM laundry_orders o
        WHERE o.tenant_id = ? AND o.status IN ('received', 'washing', 'ironed', 'ready') ${todayCondition}
        ORDER BY CASE WHEN o.status = 'ready' THEN 1 WHEN o.status = 'ironed' THEN 2 WHEN o.status = 'washing' THEN 3 ELSE 4 END,
                 o.promised_at ASC
        LIMIT 6
      `)
      .all(params.tenantId) as any[]

    return {
      stats,
      incomeToday: Number(incomeTodayRow?.income_today || 0),
      incomeMonth: Number(incomeMonthRow?.income_month || 0),
      pendingCollection: Number(pendingCollectionRow?.pending_collection || 0),
      topServices: topServices.map((s) => ({
        serviceId: s.serviceId,
        name: s.name,
        ordersCount: Number(s.ordersCount || 0),
        totalQty: Number(s.totalQty || 0),
        totalAmount: Number(s.totalAmount || 0)
      })),
      expiringRentals: expiringRentals.map((r) => ({
        id: r.id,
        rentalNumber: r.rentalNumber,
        machineCode: r.machineCode,
        machineBrand: r.machineBrand,
        customerName: r.customerName,
        customerPhone: r.customerPhone,
        endDate: r.endDate,
        totalAmount: Number(r.totalAmount || 0),
        balanceDue: Number(r.balanceDue || 0),
        isOverdue: Boolean(r.isOverdue)
      })),
      urgentOrders: urgentOrders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        status: o.status,
        promisedAt: o.promisedAt,
        totalAmount: Number(o.totalAmount || 0),
        balanceDue: Number(o.balanceDue || 0)
      }))
    }
  },

  // --- REPORTEADOR INTEGRAL ---
  getLaundryReports(params: {
    tenantId: string
    type?: 'consolidated' | 'machines' | 'services' | 'debts'
    startDate?: string
    endDate?: string
  }) {
    const db = getDb()
    const type = params.type || 'consolidated'

    // Fechas por defecto: mes en curso
    const now = new Date()
    const firstDayMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0]
    const todayStr = now.toISOString().split('T')[0]
    const startDate = params.startDate || firstDayMonth
    const endDate = params.endDate || todayStr

    // Resumen financiero de rentas en el periodo
    const rentalSummary = db
      .prepare(`
        SELECT
          COUNT(*) as count,
          COALESCE(SUM(total_amount), 0) as billed,
          COALESCE(SUM(paid_amount), 0) as collected,
          COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN paid_amount ELSE 0 END), 0) as cash,
          COALESCE(SUM(CASE WHEN payment_method = 'card' THEN paid_amount ELSE 0 END), 0) as card,
          COALESCE(SUM(CASE WHEN payment_method = 'transfer' THEN paid_amount ELSE 0 END), 0) as transfer,
          COALESCE(SUM(CASE WHEN payment_method = 'other' THEN paid_amount ELSE 0 END), 0) as other,
        COALESCE(SUM(CASE WHEN payment_method = 'codi' THEN paid_amount ELSE 0 END), 0) as codi
        FROM laundry_rentals
        WHERE tenant_id = ?
          AND date(created_at, 'localtime') >= ?
          AND date(created_at, 'localtime') <= ?
      `)
      .get(params.tenantId, startDate, endDate) as any

    // Resumen financiero de órdenes en el periodo
    const orderSummary = db
      .prepare(`
        SELECT
          COUNT(*) as count,
          COALESCE(SUM(total_amount), 0) as billed,
          COALESCE(SUM(paid_amount), 0) as collected,
          COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN paid_amount ELSE 0 END), 0) as cash,
          COALESCE(SUM(CASE WHEN payment_method = 'card' THEN paid_amount ELSE 0 END), 0) as card,
          COALESCE(SUM(CASE WHEN payment_method = 'transfer' THEN paid_amount ELSE 0 END), 0) as transfer,
          COALESCE(SUM(CASE WHEN payment_method = 'other' THEN paid_amount ELSE 0 END), 0) as other,
        COALESCE(SUM(CASE WHEN payment_method = 'codi' THEN paid_amount ELSE 0 END), 0) as codi
        FROM laundry_orders
        WHERE tenant_id = ?
          AND date(created_at, 'localtime') >= ?
          AND date(created_at, 'localtime') <= ?
          AND status != 'cancelled'
      `)
      .get(params.tenantId, startDate, endDate) as any

    const totalBilled = Number(rentalSummary?.billed || 0) + Number(orderSummary?.billed || 0)
    const totalCollected = Number(rentalSummary?.collected || 0) + Number(orderSummary?.collected || 0)
    const totalPending = Math.max(0, totalBilled - totalCollected)

    let rows: any[] = []

    if (type === 'consolidated') {
      const rentalRows = db
        .prepare(`
          SELECT
            'renta' as kind,
            r.id,
            r.rental_number as folio,
            r.created_at as date,
            r.customer_name as customer,
            r.customer_phone as phone,
            ('Renta ' || m.code || ' (' || m.brand || ' ' || m.model || ')') as concept,
            r.total_amount as amount,
            r.paid_amount as paid,
            (r.total_amount - r.paid_amount) as balance,
            r.rental_status as status,
            r.payment_method as paymentMethod
          FROM laundry_rentals r
          JOIN laundry_machines m ON r.machine_id = m.id
          WHERE r.tenant_id = ?
            AND date(r.created_at, 'localtime') >= ?
            AND date(r.created_at, 'localtime') <= ?
        `)
        .all(params.tenantId, startDate, endDate) as any[]

      const orderRows = db
        .prepare(`
          SELECT
            'orden' as kind,
            o.id,
            o.order_number as folio,
            o.created_at as date,
            o.customer_name as customer,
            o.customer_phone as phone,
            'Servicios de Lavandería / Tintorería' as concept,
            o.total_amount as amount,
            o.paid_amount as paid,
            (o.total_amount - o.paid_amount) as balance,
            o.status as status,
            o.payment_method as paymentMethod
          FROM laundry_orders o
          WHERE o.tenant_id = ?
            AND date(o.created_at, 'localtime') >= ?
            AND date(o.created_at, 'localtime') <= ?
        `)
        .all(params.tenantId, startDate, endDate) as any[]

      rows = [...rentalRows, ...orderRows].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      )
    } else if (type === 'machines') {
      rows = db
        .prepare(`
          SELECT
            m.id,
            m.code,
            m.brand,
            m.model,
            m.machine_type as machineType,
            m.capacity_kg as capacityKg,
            m.status,
            COUNT(r.id) as timesRented,
            COALESCE(SUM(r.rental_amount), 0) as rentalRevenue,
            COALESCE(SUM(r.delivery_fee), 0) as deliveryRevenue,
            COALESCE(SUM(r.deposit_amount), 0) as depositsHeld
          FROM laundry_machines m
          LEFT JOIN laundry_rentals r ON m.id = r.machine_id
            AND r.tenant_id = ?
            AND date(r.created_at, 'localtime') >= ?
            AND date(r.created_at, 'localtime') <= ?
          WHERE m.tenant_id = ? AND m.is_active = 1
          GROUP BY m.id
          ORDER BY rentalRevenue DESC, timesRented DESC
        `)
        .all(params.tenantId, startDate, endDate, params.tenantId) as any[]
    } else if (type === 'services') {
      rows = db
        .prepare(`
          SELECT
            s.id,
            s.name,
            s.unit,
            s.price,
            COUNT(DISTINCT i.order_id) as timesOrdered,
            COALESCE(SUM(i.quantity), 0) as totalVolume,
            COALESCE(SUM(i.subtotal), 0) as totalRevenue
          FROM laundry_services_catalog s
          LEFT JOIN laundry_order_items i ON s.id = i.service_id
            AND i.tenant_id = ?
            AND date(i.created_at, 'localtime') >= ?
            AND date(i.created_at, 'localtime') <= ?
          WHERE s.tenant_id = ? AND s.is_active = 1
          GROUP BY s.id
          ORDER BY totalRevenue DESC
        `)
        .all(params.tenantId, startDate, endDate, params.tenantId) as any[]
    } else if (type === 'debts') {
      const rentalDebts = db
        .prepare(`
          SELECT
            'renta' as kind,
            r.id,
            r.rental_number as folio,
            r.created_at as date,
            r.customer_name as customer,
            r.customer_phone as phone,
            r.customer_address as address,
            ('Renta ' || m.code || ' (' || m.brand || ')') as concept,
            r.total_amount as amount,
            r.paid_amount as paid,
            (r.total_amount - r.paid_amount) as balance,
            r.end_date as dueDate,
            CASE WHEN date(r.end_date) < date('now', 'localtime') THEN 1 ELSE 0 END as isOverdue
          FROM laundry_rentals r
          JOIN laundry_machines m ON r.machine_id = m.id
          WHERE r.tenant_id = ? AND (r.total_amount - r.paid_amount) > 0
        `)
        .all(params.tenantId) as any[]

      const orderDebts = db
        .prepare(`
          SELECT
            'orden' as kind,
            o.id,
            o.order_number as folio,
            o.created_at as date,
            o.customer_name as customer,
            o.customer_phone as phone,
            o.customer_address as address,
            'Servicios de Lavado / Planchado' as concept,
            o.total_amount as amount,
            o.paid_amount as paid,
            (o.total_amount - o.paid_amount) as balance,
            o.promised_at as dueDate,
            CASE WHEN o.promised_at IS NOT NULL AND date(o.promised_at) < date('now', 'localtime') THEN 1 ELSE 0 END as isOverdue
          FROM laundry_orders o
          WHERE o.tenant_id = ? AND (o.total_amount - o.paid_amount) > 0 AND o.status != 'cancelled'
        `)
        .all(params.tenantId) as any[]

      rows = [...rentalDebts, ...orderDebts].sort((a, b) => b.balance - a.balance)
    }

    return {
      period: {
        startDate,
        endDate,
        filterType: type
      },
      summary: {
        totalBilled,
        totalCollected,
        totalPending,
        rentalsCount: Number(rentalSummary?.count || 0),
        rentalsBilled: Number(rentalSummary?.billed || 0),
        rentalsCollected: Number(rentalSummary?.collected || 0),
        ordersCount: Number(orderSummary?.count || 0),
        ordersBilled: Number(orderSummary?.billed || 0),
        ordersCollected: Number(orderSummary?.collected || 0),
        paymentMethods: {
          cash: Number(rentalSummary?.cash || 0) + Number(orderSummary?.cash || 0),
          card: Number(rentalSummary?.card || 0) + Number(orderSummary?.card || 0),
          transfer: Number(rentalSummary?.transfer || 0) + Number(orderSummary?.transfer || 0),
          other: Number(rentalSummary?.other || 0) + Number(orderSummary?.other || 0),
          codi: Number(rentalSummary?.codi || 0) + Number(orderSummary?.codi || 0)
        }
      },
      rows
    }
  },

  // --- CONTROL DE CLIENTES DE LAVANDERÍA ---
  listLaundryCustomers(params: { tenantId: string; search?: string }) {
    const db = getDb()
    const q = (params.search || '').trim().toLowerCase()

    // Consolidamos clientes únicos a partir de rentas, órdenes y catálogo de clientes
    const query = `
      WITH distinct_customers AS (
        SELECT DISTINCT customer_name as name, customer_phone as phone, customer_address as address
        FROM laundry_rentals
        WHERE tenant_id = ?
        UNION
        SELECT DISTINCT customer_name as name, customer_phone as phone, customer_address as address
        FROM laundry_orders
        WHERE tenant_id = ?
        UNION
        SELECT name, phone, address
        FROM customers
        WHERE tenant_id = ? AND is_active = 1
      )
      SELECT
        COALESCE(c.id, 'cust-' || substr(hex(randomblob(6)), 1, 10)) as id,
        dc.name,
        dc.phone,
        dc.address,
        c.notes,
        -- Métricas agregadas
        (
          SELECT COUNT(*) FROM laundry_rentals r
          WHERE r.tenant_id = ? AND (r.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND r.customer_phone = dc.phone))
        ) as totalRentals,
        (
          SELECT COUNT(*) FROM laundry_orders o
          WHERE o.tenant_id = ? AND (o.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND o.customer_phone = dc.phone))
        ) as totalOrders,
        (
          COALESCE((
            SELECT SUM(total_amount) FROM laundry_rentals r
            WHERE r.tenant_id = ? AND (r.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND r.customer_phone = dc.phone))
          ), 0) +
          COALESCE((
            SELECT SUM(total_amount) FROM laundry_orders o
            WHERE o.tenant_id = ? AND (o.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND o.customer_phone = dc.phone))
          ), 0)
        ) as totalSpent,
        (
          COALESCE((
            SELECT SUM(total_amount - paid_amount) FROM laundry_rentals r
            WHERE r.tenant_id = ? AND (r.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND r.customer_phone = dc.phone))
          ), 0) +
          COALESCE((
            SELECT SUM(total_amount - paid_amount) FROM laundry_orders o
            WHERE o.tenant_id = ? AND (o.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND o.customer_phone = dc.phone))
          ), 0)
        ) as balanceDue,
        (
          SELECT COUNT(*) FROM laundry_rentals r
          WHERE r.tenant_id = ? AND (r.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND r.customer_phone = dc.phone))
            AND r.rental_status IN ('active', 'overdue')
        ) as activeRentalsCount,
        (
          SELECT COUNT(*) FROM laundry_orders o
          WHERE o.tenant_id = ? AND (o.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND o.customer_phone = dc.phone))
            AND o.status IN ('received', 'washing', 'ironed', 'ready')
        ) as activeOrdersCount,
        (
          SELECT MAX(d) FROM (
            SELECT MAX(created_at) as d FROM laundry_rentals r WHERE r.tenant_id = ? AND (r.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND r.customer_phone = dc.phone))
            UNION ALL
            SELECT MAX(created_at) as d FROM laundry_orders o WHERE o.tenant_id = ? AND (o.customer_name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND o.customer_phone = dc.phone))
          )
        ) as lastActivityAt
      FROM distinct_customers dc
      LEFT JOIN customers c ON c.tenant_id = ? AND (c.name = dc.name OR (dc.phone IS NOT NULL AND dc.phone != '' AND c.phone = dc.phone))
      WHERE dc.name IS NOT NULL AND dc.name != ''
      ORDER BY totalSpent DESC, dc.name ASC
    `

    const rows = db
      .prepare(query)
      .all(
        params.tenantId,
        params.tenantId,
        params.tenantId,
        params.tenantId,
        params.tenantId,
        params.tenantId,
        params.tenantId,
        params.tenantId,
        params.tenantId,
        params.tenantId,
        params.tenantId,
        params.tenantId,
        params.tenantId,
        params.tenantId
      ) as any[]

    if (!q) return rows

    return rows.filter(
      (r) =>
        (r.name && r.name.toLowerCase().includes(q)) ||
        (r.phone && r.phone.toLowerCase().includes(q)) ||
        (r.address && r.address.toLowerCase().includes(q))
    )
  },

  // --- HISTORIAL DETALLADO POR CLIENTE ---
  getLaundryCustomerHistory(params: {
    tenantId: string
    customerId?: string
    customerName?: string
    customerPhone?: string
  }) {
    const db = getDb()
    const name = (params.customerName || '').trim()
    const phone = (params.customerPhone || '').trim()

    let rentalCondition = 'r.tenant_id = ? AND (r.customer_name = ?'
    let orderCondition = 'o.tenant_id = ? AND (o.customer_name = ?'
    const args = [params.tenantId, name]

    if (phone) {
      rentalCondition += ' OR r.customer_phone = ?'
      orderCondition += ' OR o.customer_phone = ?'
      args.push(phone)
    }
    rentalCondition += ')'
    orderCondition += ')'

    const rentals = db
      .prepare(`
        SELECT
          r.*,
          m.code as machine_code,
          m.brand as machine_brand,
          m.model as machine_model,
          m.capacity_kg as machine_capacity_kg
        FROM laundry_rentals r
        JOIN laundry_machines m ON r.machine_id = m.id
        WHERE ${rentalCondition}
        ORDER BY r.created_at DESC
      `)
      .all(...args) as any[]

    const orders = db
      .prepare(`
        SELECT o.*
        FROM laundry_orders o
        WHERE ${orderCondition}
        ORDER BY o.created_at DESC
      `)
      .all(...args) as any[]

    // Adjuntar items de órdenes
    for (const ord of orders) {
      ord.items = db
        .prepare('SELECT * FROM laundry_order_items WHERE order_id = ?')
        .all(ord.id)
    }

    return { rentals, orders }
  },

  // --- GUARDAR O ACTUALIZAR CLIENTE ---
  saveLaundryCustomer(params: {
    tenantId: string
    id?: string
    name: string
    phone?: string
    address?: string
    notes?: string
  }) {
    const db = getDb()
    const name = (params.name || '').trim()
    const phone = (params.phone || '').trim() || null
    const address = (params.address || '').trim() || null
    const notes = (params.notes || '').trim() || null

    if (!name) throw new Error('El nombre del cliente es obligatorio')

    let customerId = params.id

    if (customerId && !customerId.startsWith('cust-')) {
      // Actualizar cliente existente
      db.prepare(`
        UPDATE customers SET
          name = ?,
          phone = ?,
          address = ?,
          notes = ?,
          updated_at = datetime('now','utc')
        WHERE id = ? AND tenant_id = ?
      `).run(name, phone, address, notes, customerId, params.tenantId)
    } else {
      // Crear nuevo cliente
      customerId = uuidv4()
      db.prepare(`
        INSERT INTO customers (id, tenant_id, code, name, phone, address, notes, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, datetime('now','utc'), datetime('now','utc'))
      `).run(customerId, params.tenantId, `CLI-${Date.now().toString().slice(-5)}`, name, phone, address, notes)
    }

    return { ok: true, id: customerId }
  },

  // ==========================================================================
  // CAJA Y COBRO DE TICKETS POR CÓDIGO DE BARRAS (LAVADO INDIVIDUAL/GRUPO + INSUMOS + ÓRDENES)
  // ==========================================================================
  lookupTicketByBarcode(params: { tenantId: string; barcode: string }) {
    const db = getDb()
    let code = (params.barcode || '').trim().toUpperCase()
    if (!code) return null

    // Si es un sub-folio de grupo como CIC-2026-0001-2, obtener el folio raíz CIC-2026-0001
    const groupMatch = code.match(/^((?:CIC|REN)-\d{4}-\d{4})-\d+$/)
    if (groupMatch) {
      code = groupMatch[1]
    }

    // Si se escaneó el código de una máquina (ej. LAV-01) que tiene un ciclo activo o reciente, resolver a su ticket
    const machineRow = db
      .prepare(`SELECT id, current_rental_id FROM laundry_machines WHERE tenant_id = ? AND UPPER(code) = ?`)
      .get(params.tenantId, code) as any
    if (machineRow) {
      let targetRental: any = null
      if (machineRow.current_rental_id) {
        targetRental = db
          .prepare(`SELECT ticket_number, rental_number FROM laundry_rentals WHERE tenant_id = ? AND id = ?`)
          .get(params.tenantId, machineRow.current_rental_id)
      }
      if (!targetRental) {
        targetRental = db
          .prepare(`SELECT ticket_number, rental_number FROM laundry_rentals WHERE tenant_id = ? AND machine_id = ? ORDER BY created_at DESC LIMIT 1`)
          .get(params.tenantId, machineRow.id)
      }
      if (targetRental) {
        code = (targetRental.ticket_number || targetRental.rental_number || code).toUpperCase()
      }
    }

    // Si se escaneó un ticket de insumos INS-... vinculado a un ciclo (rental_id) u orden (order_id), resolver al ticket principal para cobrar todo junto
    if (code.startsWith('INS-')) {
      const supplySaleRow = db
        .prepare(`SELECT * FROM laundry_supply_sales WHERE tenant_id = ? AND UPPER(sale_number) = ?`)
        .get(params.tenantId, code) as any
      if (supplySaleRow?.rental_id) {
        const parentRental = db
          .prepare(`SELECT ticket_number, rental_number FROM laundry_rentals WHERE tenant_id = ? AND id = ?`)
          .get(params.tenantId, supplySaleRow.rental_id) as any
        if (parentRental) {
          code = (parentRental.ticket_number || parentRental.rental_number || code).toUpperCase()
        }
      } else if (supplySaleRow?.order_id) {
        const parentOrder = db
          .prepare(`SELECT order_number FROM laundry_orders WHERE tenant_id = ? AND id = ?`)
          .get(params.tenantId, supplySaleRow.order_id) as any
        if (parentOrder) {
          code = (parentOrder.order_number || code).toUpperCase()
        }
      }
    }

    // 1. BUSCAR EN CICLOS DE SALA / RENTAS (INDIVIDUAL O DE GRUPO)
    const rentalRows = db
      .prepare(`
        SELECT
          r.*,
          m.code as machine_code,
          m.brand as machine_brand,
          m.model as machine_model,
          m.machine_type as machine_type,
          m.capacity_kg as machine_capacity_kg,
          m.location_in_store as machine_location
        FROM laundry_rentals r
        JOIN laundry_machines m ON r.machine_id = m.id
        WHERE r.tenant_id = ?
          AND (
            UPPER(COALESCE(r.ticket_number, '')) = ?
            OR UPPER(r.rental_number) = ?
            OR UPPER(r.rental_number) LIKE ?
          )
        ORDER BY r.rental_number ASC
      `)
      .all(params.tenantId, code, code, `${code}-%`) as any[]

    if (rentalRows.length > 0) {
      const first = rentalRows[0]
      const barcode = first.ticket_number || first.rental_number
      const rentalIds = rentalRows.map((r) => r.id)
      const placeholders = rentalIds.map(() => '?').join(',')

      // Obtener todas las ventas de insumos asociadas a cualquiera de las máquinas de este ticket
      const supplySalesRows = db
        .prepare(`
          SELECT s.id as sale_id, s.sale_number, s.created_at,
                 i.id as item_id, i.supply_id, i.description, i.quantity, i.unit_price, i.subtotal
          FROM laundry_supply_sales s
          JOIN laundry_supply_sale_items i ON i.sale_id = s.id
          WHERE s.tenant_id = ? AND s.rental_id IN (${placeholders})
          ORDER BY s.created_at ASC
        `)
        .all(params.tenantId, ...rentalIds) as any[]

      const suppliesList: {
        saleId?: string
        saleNumber?: string
        supplyId: string
        description: string
        quantity: number
        unitPrice: number
        subtotal: number
        createdAt?: string
      }[] = []

      if (supplySalesRows.length > 0) {
        for (const sr of supplySalesRows) {
          suppliesList.push({
            saleId: sr.sale_id,
            saleNumber: sr.sale_number,
            supplyId: sr.supply_id,
            description: sr.description,
            quantity: Number(sr.quantity || 1),
            unitPrice: Number(sr.unit_price || 0),
            subtotal: Number(sr.subtotal || Number(sr.quantity || 1) * Number(sr.unit_price || 0)),
            createdAt: sr.created_at
          })
        }
      } else {
        // Respaldo: leer accessories_json si hubiese registros previos sin fila en laundry_supply_sales
        for (const r of rentalRows) {
          if (r.accessories_json) {
            try {
              const parsed = JSON.parse(r.accessories_json)
              if (Array.isArray(parsed)) {
                for (const it of parsed) {
                  const qty = Number(it.quantity || 1)
                  const price = Number(it.unitPrice || it.unit_price || 0)
                  suppliesList.push({
                    supplyId: it.supplyId || it.supply_id || 'sup',
                    description: it.description || 'Insumo',
                    quantity: qty,
                    unitPrice: price,
                    subtotal: qty * price
                  })
                }
              }
            } catch {
              // ignore
            }
          }
        }
      }

      const rentalsSubtotal = rentalRows.reduce(
        (sum, r) => sum + Number(r.rental_amount || 0) + Number(r.deposit_amount || 0) + Number(r.delivery_fee || 0),
        0
      )
      const suppliesSubtotal = suppliesList.reduce((sum, s) => sum + s.subtotal, 0)
      const totalAmount = rentalsSubtotal + suppliesSubtotal
      const allMarkedPaid = rentalRows.length > 0 && rentalRows.every((r) => r.payment_status === 'paid')
      const rawPaidSum = rentalRows.reduce((sum, r) => sum + Number(r.paid_amount || 0), 0)
      const paidAmount = allMarkedPaid ? totalAmount : Math.min(totalAmount, rawPaidSum)
      const balanceDue = allMarkedPaid ? 0 : Math.max(0, totalAmount - paidAmount)
      const paymentStatus: 'pending' | 'partial' | 'paid' =
        allMarkedPaid || balanceDue <= 0.01 ? 'paid' : paidAmount > 0 ? 'partial' : 'pending'

      const anyActive = rentalRows.some((r) => r.rental_status === 'active')
      const operationalStatus = anyActive ? 'active' : first.rental_status || 'completed'
      const operationalStatusLabel = anyActive
        ? 'En Lavado / Ciclo Activo'
        : first.rental_status === 'cancelled'
        ? 'Cancelado'
        : 'Ciclo Terminado / Ropa Lista'

      return {
        barcode,
        ticketType: (first.service_mode === 'in_store' ? 'cycle' : 'rental') as 'cycle' | 'rental',
        customerName: first.customer_name || 'Cliente en Local',
        customerPhone: first.customer_phone || null,
        createdAt: first.created_at,
        operationalStatus,
        operationalStatusLabel,
        paymentStatus,
        paymentMethod: (first.payment_method || 'cash') as 'cash' | 'card' | 'transfer' | 'other' | 'codi',
        rentalsSubtotal,
        suppliesSubtotal,
        servicesSubtotal: 0,
        totalAmount,
        paidAmount,
        balanceDue,
        machines: rentalRows.map((r) => ({
          rentalId: r.id,
          rentalNumber: r.rental_number,
          machineId: r.machine_id,
          code: r.machine_code,
          brand: r.machine_brand,
          model: r.machine_model,
          machineType: r.machine_type || 'lavadora',
          capacityKg: Number(r.machine_capacity_kg || 16),
          locationInStore: r.machine_location || 'Sala de Lavado',
          durationMinutes: Number(r.cycle_duration_minutes || 45),
          rentalAmount: Number(r.rental_amount || 0),
          rentalStatus: r.rental_status,
          endsAt: r.end_date
        })),
        supplies: suppliesList,
        orderItems: [],
        rawRental: first
      }
    }

    // 2. BUSCAR EN ÓRDENES DE SERVICIO DE LAVANDERÍA (LAV-...)
    const orderRow = db
      .prepare(`SELECT * FROM laundry_orders WHERE tenant_id = ? AND UPPER(order_number) = ?`)
      .get(params.tenantId, code) as any

    if (orderRow) {
      const orderItems = db
        .prepare(`SELECT * FROM laundry_order_items WHERE tenant_id = ? AND order_id = ?`)
        .all(params.tenantId, orderRow.id) as any[]

      const orderSupplyRows = db
        .prepare(`
          SELECT s.id as sale_id, s.sale_number, s.created_at,
                 i.id as item_id, i.supply_id, i.description, i.quantity, i.unit_price, i.subtotal
          FROM laundry_supply_sales s
          JOIN laundry_supply_sale_items i ON i.sale_id = s.id
          WHERE s.tenant_id = ? AND s.order_id = ?
          ORDER BY s.created_at ASC
        `)
        .all(params.tenantId, orderRow.id) as any[]

      const servicesSubtotal = orderItems.reduce((sum, it) => sum + Number(it.subtotal || 0), 0)
      const suppliesSubtotal = orderSupplyRows.reduce((sum, it) => sum + Number(it.subtotal || 0), 0)
      const totalAmount = Math.max(Number(orderRow.total_amount || 0), servicesSubtotal + suppliesSubtotal)
      const isMarkedPaid = orderRow.payment_status === 'paid'
      const paidAmount = isMarkedPaid ? totalAmount : Math.min(totalAmount, Number(orderRow.paid_amount || 0))
      const balanceDue = isMarkedPaid ? 0 : Math.max(0, totalAmount - paidAmount)
      const paymentStatus: 'pending' | 'partial' | 'paid' =
        isMarkedPaid || balanceDue <= 0.01 ? 'paid' : paidAmount > 0 ? 'partial' : 'pending'

      const statusLabels: Record<string, string> = {
        received: 'Recibida en Mostrador',
        washing: 'En Proceso de Lavado',
        ironed: 'Planchado Realizado',
        ready: 'Lista para Entrega',
        delivered: 'Entregada al Cliente',
        cancelled: 'Cancelada'
      }

      return {
        barcode: orderRow.order_number,
        ticketType: 'order' as const,
        customerName: orderRow.customer_name || 'Cliente',
        customerPhone: orderRow.customer_phone || null,
        createdAt: orderRow.created_at,
        operationalStatus: orderRow.status,
        operationalStatusLabel: statusLabels[orderRow.status] || orderRow.status,
        paymentStatus,
        paymentMethod: (orderRow.payment_method || 'cash') as 'cash' | 'card' | 'transfer' | 'other' | 'codi',
        rentalsSubtotal: 0,
        suppliesSubtotal,
        servicesSubtotal,
        totalAmount,
        paidAmount,
        balanceDue,
        machines: [],
        supplies: orderSupplyRows.map((sr) => ({
          saleId: sr.sale_id,
          saleNumber: sr.sale_number,
          supplyId: sr.supply_id,
          description: sr.description,
          quantity: Number(sr.quantity || 1),
          unitPrice: Number(sr.unit_price || 0),
          subtotal: Number(sr.subtotal || 0),
          createdAt: sr.created_at
        })),
        orderItems: orderItems.map((it) => ({
          id: it.id,
          description: it.description,
          quantity: Number(it.quantity || 1),
          unitPrice: Number(it.unit_price || 0),
          subtotal: Number(it.subtotal || 0)
        })),
        rawOrder: { ...orderRow, items: orderItems }
      }
    }

    // 3. BUSCAR EN VENTAS DE INSUMOS DE MOSTRADOR INDEPENDIENTES (INS-...)
    const standaloneSupplySale = db
      .prepare(`SELECT * FROM laundry_supply_sales WHERE tenant_id = ? AND UPPER(sale_number) = ?`)
      .get(params.tenantId, code) as any

    if (standaloneSupplySale) {
      const items = db
        .prepare(`SELECT * FROM laundry_supply_sale_items WHERE tenant_id = ? AND sale_id = ?`)
        .all(params.tenantId, standaloneSupplySale.id) as any[]

      const totalAmount = Number(standaloneSupplySale.total_amount || 0)
      const paidAmount = Number(standaloneSupplySale.paid_amount || 0)
      const balanceDue = Math.max(0, totalAmount - paidAmount)
      const paymentStatus: 'pending' | 'partial' | 'paid' =
        balanceDue <= 0.01 ? 'paid' : paidAmount > 0 ? 'partial' : 'pending'

      return {
        barcode: standaloneSupplySale.sale_number,
        ticketType: 'supply_sale' as const,
        customerName: standaloneSupplySale.customer_name || 'Venta de Mostrador',
        customerPhone: standaloneSupplySale.customer_phone || null,
        createdAt: standaloneSupplySale.created_at,
        operationalStatus: 'completed',
        operationalStatusLabel: 'Venta de Insumos en Mostrador',
        paymentStatus,
        paymentMethod: (standaloneSupplySale.payment_method || 'cash') as 'cash' | 'card' | 'transfer' | 'other' | 'codi',
        rentalsSubtotal: 0,
        suppliesSubtotal: totalAmount,
        servicesSubtotal: 0,
        totalAmount,
        paidAmount,
        balanceDue,
        machines: [],
        supplies: items.map((it) => ({
          saleId: standaloneSupplySale.id,
          saleNumber: standaloneSupplySale.sale_number,
          supplyId: it.supply_id,
          description: it.description,
          quantity: Number(it.quantity || 1),
          unitPrice: Number(it.unit_price || 0),
          subtotal: Number(it.subtotal || 0),
          createdAt: standaloneSupplySale.created_at
        })),
        orderItems: [],
        rawSupplySale: { ...standaloneSupplySale, items }
      }
    }

    return null
  },

  listPayableTickets(params: {
    tenantId: string
    statusFilter?: 'pending_only' | 'all'
    search?: string
    allDates?: boolean
  }) {
    const db = getDb()
    const filter = params.statusFilter || 'pending_only'
    const q = (params.search || '').trim().toLowerCase()
    const todayCond = !params.allDates ? ` AND date(created_at, 'localtime') >= date('now', 'localtime')` : ''

    // 1. Obtener folios únicos de tickets de lavado/renta registrados hoy
    const distinctRentalTickets = db
      .prepare(`
        SELECT COALESCE(ticket_number, rental_number) as code, MAX(created_at) as latest
        FROM laundry_rentals
        WHERE tenant_id = ? ${todayCond}
        GROUP BY COALESCE(ticket_number, rental_number)
        ORDER BY latest DESC
        LIMIT 80
      `)
      .all(params.tenantId) as { code: string }[]

    // 2. Obtener folios de órdenes de lavandería registradas hoy
    const orderCodes = db
      .prepare(`
        SELECT order_number as code
        FROM laundry_orders
        WHERE tenant_id = ? AND status != 'cancelled' ${todayCond}
        ORDER BY created_at DESC
        LIMIT 50
      `)
      .all(params.tenantId) as { code: string }[]

    // 3. Obtener folios de ventas de insumos independientes (sin rental_id ni order_id) registradas hoy
    const supplyCodes = db
      .prepare(`
        SELECT sale_number as code
        FROM laundry_supply_sales
        WHERE tenant_id = ? AND rental_id IS NULL AND order_id IS NULL ${todayCond}
        ORDER BY created_at DESC
        LIMIT 40
      `)
      .all(params.tenantId) as { code: string }[]

    const allCodes = new Set<string>()
    for (const r of distinctRentalTickets) if (r.code) allCodes.add(r.code)
    for (const o of orderCodes) if (o.code) allCodes.add(o.code)
    for (const s of supplyCodes) if (s.code) allCodes.add(s.code)

    const tickets: any[] = []
    for (const code of allCodes) {
      const info = this.lookupTicketByBarcode({ tenantId: params.tenantId, barcode: code })
      if (!info) continue
      if (filter === 'pending_only' && info.paymentStatus === 'paid') continue
      if (q) {
        const matchCode = info.barcode.toLowerCase().includes(q)
        const matchCustomer = (info.customerName || '').toLowerCase().includes(q)
        const matchMachine = info.machines.some((m) => m.code.toLowerCase().includes(q))
        if (!matchCode && !matchCustomer && !matchMachine) continue
      }
      tickets.push(info)
    }

    tickets.sort((a, b) => {
      // Primero los pendientes de pago, luego por fecha más reciente
      if (a.paymentStatus !== 'paid' && b.paymentStatus === 'paid') return -1
      if (a.paymentStatus === 'paid' && b.paymentStatus !== 'paid') return 1
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    })

    return tickets
  },

  payTicketByBarcode(params: {
    tenantId: string
    barcode: string
    paymentMethod: 'cash' | 'card' | 'transfer' | 'other' | 'codi'
    amountPaid?: number
    extraSupplies?: { supplyId: string; description: string; quantity: number; unitPrice: number }[]
  }) {
    const db = getDb()
    const current = this.lookupTicketByBarcode({ tenantId: params.tenantId, barcode: params.barcode })
    if (!current) {
      throw new Error(`No se encontró ningún ticket con el código de barras "${params.barcode}"`)
    }

    const paymentMethod = params.paymentMethod || 'cash'

    const tx = db.transaction(() => {
      // 1. Si se agregaron insumos adicionales en el Área de Cobro antes de liquidar
      let extraTotal = 0
      if (params.extraSupplies && params.extraSupplies.length > 0) {
        for (const it of params.extraSupplies) {
          extraTotal += Number(it.quantity || 1) * Number(it.unitPrice || 0)
        }

        const saleId = `ins-sale-${uuidv4()}`
        const year = new Date().getFullYear()
        const lastRow = db
          .prepare(`SELECT sale_number FROM laundry_supply_sales WHERE tenant_id = ? AND sale_number LIKE ? ORDER BY sale_number DESC LIMIT 1`)
          .get(params.tenantId, `INS-${year}-%`) as { sale_number: string } | undefined

        let seq = 1
        if (lastRow?.sale_number) {
          const parts = lastRow.sale_number.split('-')
          const lastSeq = parseInt(parts[2], 10)
          if (!isNaN(lastSeq)) seq = lastSeq + 1
        }
        const saleNumber = `INS-${year}-${String(seq).padStart(4, '0')}`

        const targetRentalId = current.machines[0]?.rentalId || null
        const targetOrderId = current.rawOrder?.id || null

        db.prepare(`
          INSERT INTO laundry_supply_sales (
            id, tenant_id, sale_number, customer_name, customer_phone,
            total_amount, paid_amount, payment_method, rental_id, order_id, notes,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now','utc'), datetime('now','utc'))
        `).run(
          saleId,
          params.tenantId,
          saleNumber,
          current.customerName,
          current.customerPhone || null,
          extraTotal,
          extraTotal,
          paymentMethod,
          targetRentalId,
          targetOrderId,
          `Insumos agregados en Área de Cobro al liquidar ticket ${current.barcode}`
        )

        for (const it of params.extraSupplies) {
          const qty = Number(it.quantity || 1)
          const price = Number(it.unitPrice || 0)
          const subtotal = qty * price
          db.prepare(`
            INSERT INTO laundry_supply_sale_items (id, tenant_id, sale_id, supply_id, description, quantity, unit_price, subtotal)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `).run(`ins-item-${uuidv4()}`, params.tenantId, saleId, it.supplyId, it.description, qty, price, subtotal)

          db.prepare(`
            UPDATE laundry_supplies
            SET stock = MAX(0, stock - ?), updated_at = datetime('now','utc')
            WHERE tenant_id = ? AND id = ?
          `).run(qty, params.tenantId, it.supplyId)
        }

        if (targetRentalId) {
          db.prepare(`
            UPDATE laundry_rentals
            SET supplies_amount = COALESCE(supplies_amount, 0) + ?,
                total_amount = total_amount + ?,
                updated_at = datetime('now','utc')
            WHERE tenant_id = ? AND id = ?
          `).run(extraTotal, extraTotal, params.tenantId, targetRentalId)
        } else if (targetOrderId) {
          db.prepare(`
            UPDATE laundry_orders
            SET total_amount = total_amount + ?,
                subtotal = subtotal + ?,
                updated_at = datetime('now','utc')
            WHERE tenant_id = ? AND id = ?
          `).run(extraTotal, extraTotal, params.tenantId, targetOrderId)
        }
      }

      // 2. Liquidar el ticket (indistintamente de si el ciclo sigue activo o ya terminó)
      const fullSuppliesTotal = current.suppliesSubtotal + extraTotal
      const fullGrandTotal = current.rentalsSubtotal + current.servicesSubtotal + fullSuppliesTotal

      if (current.ticketType === 'cycle' || current.ticketType === 'rental') {
        const rentalIds = current.machines.map((m) => m.rentalId)
        for (let i = 0; i < rentalIds.length; i++) {
          const rId = rentalIds[i]
          if (i === 0) {
            const firstMachineRental = Number(current.machines[0]?.rentalAmount || 0)
            const firstRowTotal = firstMachineRental + fullSuppliesTotal
            db.prepare(`
              UPDATE laundry_rentals
              SET supplies_amount = ?,
                  total_amount = MAX(total_amount, ?),
                  paid_amount = MAX(total_amount, ?),
                  payment_status = 'paid',
                  payment_method = ?,
                  updated_at = datetime('now','utc'),
                  version = version + 1
              WHERE tenant_id = ? AND id = ?
            `).run(fullSuppliesTotal, firstRowTotal, firstRowTotal, paymentMethod, params.tenantId, rId)
          } else {
            db.prepare(`
              UPDATE laundry_rentals
              SET paid_amount = total_amount,
                  payment_status = 'paid',
                  payment_method = ?,
                  updated_at = datetime('now','utc'),
                  version = version + 1
              WHERE tenant_id = ? AND id = ?
            `).run(paymentMethod, params.tenantId, rId)
          }

          db.prepare(`
            UPDATE laundry_supply_sales
            SET paid_amount = total_amount,
                payment_method = ?,
                updated_at = datetime('now','utc')
            WHERE tenant_id = ? AND rental_id = ?
          `).run(paymentMethod, params.tenantId, rId)
        }
      } else if (current.ticketType === 'order' && current.rawOrder?.id) {
        db.prepare(`
          UPDATE laundry_orders
          SET total_amount = MAX(total_amount, ?),
              paid_amount = MAX(total_amount, ?),
              payment_status = 'paid',
              payment_method = ?,
              updated_at = datetime('now','utc'),
              version = version + 1
          WHERE tenant_id = ? AND id = ?
        `).run(fullGrandTotal, fullGrandTotal, paymentMethod, params.tenantId, current.rawOrder.id)

        db.prepare(`
          UPDATE laundry_supply_sales
          SET paid_amount = total_amount,
              payment_method = ?,
              updated_at = datetime('now','utc')
          WHERE tenant_id = ? AND order_id = ?
        `).run(paymentMethod, params.tenantId, current.rawOrder.id)
      } else if (current.ticketType === 'supply_sale' && current.rawSupplySale?.id) {
        db.prepare(`
          UPDATE laundry_supply_sales
          SET paid_amount = total_amount,
              payment_method = ?,
              updated_at = datetime('now','utc')
          WHERE tenant_id = ? AND id = ?
        `).run(paymentMethod, params.tenantId, current.rawSupplySale.id)
      }
    })

    tx()

    const updatedTicket = this.lookupTicketByBarcode({ tenantId: params.tenantId, barcode: current.barcode })
    if (!updatedTicket) {
      throw new Error('Error al recargar el ticket después del cobro')
    }
    updatedTicket.paymentStatus = 'paid'
    updatedTicket.paidAmount = updatedTicket.totalAmount
    updatedTicket.balanceDue = 0
    return { ok: true, ticket: updatedTicket }
  },

  cancelTicket(params: {
    tenantId: string
    ticketNumber: string
    reason: string
    userId?: string
    adminUser: string
    adminRole?: string
  }): { ok: boolean; message: string; cancelledAmount: number; machinesFreed: string[] } {
    const db = getDb()
    ensureLaundryCancellationsTable(db)
    const code = params.ticketNumber.trim().toUpperCase()
    const workstation = os.hostname()

    // 1. Verificar si es ciclo o renta
    const rentals = db
      .prepare(`SELECT * FROM laundry_rentals WHERE tenant_id = ? AND (UPPER(ticket_number) = ? OR UPPER(rental_number) = ?)`)
      .all(params.tenantId, code, code) as RentalRow[]

    // 2. Verificar si es orden de servicio
    const order = db
      .prepare(`SELECT * FROM laundry_orders WHERE tenant_id = ? AND UPPER(order_number) = ?`)
      .get(params.tenantId, code) as LaundryOrderRow | undefined

    // 3. Verificar si es venta de insumos independiente
    const supplySale = db
      .prepare(`SELECT * FROM laundry_supply_sales WHERE tenant_id = ? AND UPPER(sale_number) = ?`)
      .get(params.tenantId, code) as any

    if (rentals.length === 0 && !order && !supplySale) {
      throw new Error(`No se encontró ningún ticket u orden con el folio "${code}".`)
    }

    let totalCancelledAmount = 0
    const machinesFreed: string[] = []
    let machineCodeStr = ''

    const tx = db.transaction(() => {
      // PROCESAR RENTAS / CICLOS EN SALA
      if (rentals.length > 0) {
        for (const r of rentals) {
          totalCancelledAmount += Number(r.total_amount || 0)
          // Liberar máquina si estaba en uso por esta renta
          const m = db.prepare(`SELECT * FROM laundry_machines WHERE tenant_id = ? AND id = ?`).get(params.tenantId, r.machine_id) as any
          if (m) {
            machinesFreed.push(m.code)
            db.prepare(`
              UPDATE laundry_machines
              SET status = 'available',
                  current_rental_id = NULL,
                  current_cycle_ends_at = NULL,
                  current_customer_name = NULL,
                  updated_at = datetime('now','utc')
              WHERE tenant_id = ? AND id = ?
            `).run(params.tenantId, m.id)
          }
          db.prepare(`
            UPDATE laundry_rentals
            SET rental_status = 'cancelled',
                updated_at = datetime('now','utc')
            WHERE tenant_id = ? AND id = ?
          `).run(params.tenantId, r.id)
        }

        // Revertir inventario de insumos adjuntos a los rentals o ticket
        const rentalIds = rentals.map((r) => r.id)
        const placeholders = rentalIds.map(() => '?').join(',')
        const attachedSales = db
          .prepare(`SELECT id FROM laundry_supply_sales WHERE tenant_id = ? AND (rental_id IN (${placeholders}) OR ticket_number = ?)`)
          .all(params.tenantId, ...rentalIds, code) as { id: string }[]

        for (const s of attachedSales) {
          const items = db
            .prepare(`SELECT * FROM laundry_supply_sale_items WHERE sale_id = ?`)
            .all(s.id) as any[]
          for (const it of items) {
            db.prepare(`
              UPDATE laundry_supplies
              SET stock = stock + ?, updated_at = datetime('now','utc')
              WHERE tenant_id = ? AND id = ?
            `).run(it.quantity, params.tenantId, it.supply_id)
          }
          db.prepare(`DELETE FROM laundry_supply_sales WHERE tenant_id = ? AND id = ?`).run(
            params.tenantId,
            s.id
          )
        }

        machineCodeStr = machinesFreed.length > 0 ? machinesFreed.join(', ') : 'Sala de Máquinas'
      }

      // PROCESAR ORDEN DE LAVANDERÍA
      if (order) {
        totalCancelledAmount += Number(order.total_amount || 0)
        db.prepare(`
          UPDATE laundry_orders
          SET status = 'cancelled',
              updated_at = datetime('now','utc')
          WHERE tenant_id = ? AND id = ?
        `).run(params.tenantId, order.id)
        machineCodeStr = 'Recepción / Mostrador'
      }

      // PROCESAR VENTA DE INSUMOS
      if (supplySale) {
        totalCancelledAmount += Number(supplySale.total_amount || 0)
        const items = db
          .prepare(`SELECT * FROM laundry_supply_sale_items WHERE sale_id = ?`)
          .all(supplySale.id) as any[]
        for (const it of items) {
          db.prepare(`
            UPDATE laundry_supplies
            SET stock = stock + ?, updated_at = datetime('now','utc')
            WHERE tenant_id = ? AND id = ?
          `).run(it.quantity, params.tenantId, it.supply_id)
        }
        db.prepare(`DELETE FROM laundry_supply_sales WHERE tenant_id = ? AND id = ?`).run(
          params.tenantId,
          supplySale.id
        )
        machineCodeStr = 'Caja de Insumos'
      }

      // REGISTRAR EN LAUNDRY_CANCELLATIONS
      const cancelId = uuidv4()
      db.prepare(`
        INSERT INTO laundry_cancellations (
          id, tenant_id, ticket_number, cancellation_type, concept, amount,
          machine_code, workstation_id, user_id, username, reason, created_at
        ) VALUES (?, ?, ?, 'ticket', ?, ?, ?, ?, ?, ?, ?, datetime('now','utc'))
      `).run(
        cancelId,
        params.tenantId,
        code,
        `Cancelación completa de ticket ${code}`,
        totalCancelledAmount,
        machineCodeStr || 'N/A',
        workstation,
        params.userId || null,
        params.adminUser,
        params.reason.trim()
      )

      // REGISTRAR EN SYSTEM_AUDIT_LOGS CON IDENTIFICADOR DEL EQUIPO
      recordAuditLog({
        tenantId: params.tenantId,
        userId: params.userId,
        username: params.adminUser,
        userRole: params.adminRole || 'admin',
        action: 'LAUNDRY_TICKET_CANCELLED',
        module: 'laundry',
        severity: 'WARN',
        entityType: 'laundry_ticket',
        entityId: code,
        description: `Ticket ${code} anulado por administrador ${params.adminUser}. Identificador de equipo: ${machineCodeStr || 'N/A'} (Estación: ${workstation}). Monto anulado: $${totalCancelledAmount.toFixed(2)}. Motivo: ${params.reason.trim()}`,
        details: {
          ticketNumber: code,
          machineCode: machineCodeStr || 'N/A',
          workstation,
          amount: totalCancelledAmount,
          reason: params.reason.trim(),
          machinesFreed
        }
      })
    })

    tx()

    return {
      ok: true,
      message: `Ticket ${code} cancelado exitosamente. Se liberaron las máquinas y quedó registrado para el arqueo.`,
      cancelledAmount: totalCancelledAmount,
      machinesFreed
    }
  },

  cancelTicketItem(params: {
    tenantId: string
    ticketBarcode: string
    itemType: 'order_item' | 'supply_item' | 'machine_item'
    itemId: string
    reason: string
    userId?: string
    adminUser: string
    adminRole?: string
  }): { ok: boolean; message: string; cancelledAmount: number } {
    const db = getDb()
    ensureLaundryCancellationsTable(db)
    const code = params.ticketBarcode.trim().toUpperCase()
    const workstation = os.hostname()

    let cancelledAmount = 0
    let concept = ''
    let machineCodeStr = ''

    const tx = db.transaction(() => {
      if (params.itemType === 'order_item') {
        const item = db
          .prepare(`SELECT * FROM laundry_order_items WHERE tenant_id = ? AND id = ?`)
          .get(params.tenantId, params.itemId) as any
        if (!item) throw new Error('No se encontró el renglón de orden especificado.')

        cancelledAmount = Number(item.subtotal || 0)
        concept = `Eliminación de partida: ${item.description} (${item.quantity}x)`
        machineCodeStr = 'Recepción / Mostrador'

        // Actualizar total de la orden
        db.prepare(`
          UPDATE laundry_orders
          SET subtotal = MAX(0, subtotal - ?),
              total_amount = MAX(0, total_amount - ?),
              updated_at = datetime('now','utc'),
              version = version + 1
          WHERE tenant_id = ? AND id = ?
        `).run(cancelledAmount, cancelledAmount, params.tenantId, item.order_id)

        // Eliminar partida
        db.prepare(`DELETE FROM laundry_order_items WHERE tenant_id = ? AND id = ?`).run(
          params.tenantId,
          params.itemId
        )
      } else if (params.itemType === 'supply_item') {
        const item = db
          .prepare(`SELECT * FROM laundry_supply_sale_items WHERE tenant_id = ? AND id = ?`)
          .get(params.tenantId, params.itemId) as any
        if (!item) throw new Error('No se encontró el insumo en el ticket.')

        cancelledAmount = Number(item.subtotal || 0)
        concept = `Eliminación de insumo: ${item.description} (${item.quantity}x)`

        // Revertir inventario
        db.prepare(`
          UPDATE laundry_supplies
          SET stock = stock + ?, updated_at = datetime('now','utc')
          WHERE tenant_id = ? AND id = ?
        `).run(item.quantity, params.tenantId, item.supply_id)

        // Actualizar venta de insumos
        db.prepare(`
          UPDATE laundry_supply_sales
          SET total_amount = MAX(0, total_amount - ?),
              updated_at = datetime('now','utc')
          WHERE tenant_id = ? AND id = ?
        `).run(cancelledAmount, params.tenantId, item.sale_id)

        // Eliminar partida
        db.prepare(`DELETE FROM laundry_supply_sale_items WHERE tenant_id = ? AND id = ?`).run(
          params.tenantId,
          params.itemId
        )

        // Obtener código de máquina si está asociado a un ticket de ciclo
        const sale = db
          .prepare(`SELECT * FROM laundry_supply_sales WHERE tenant_id = ? AND id = ?`)
          .get(params.tenantId, item.sale_id) as any
        if (sale?.rental_id) {
          const rental = db
            .prepare(`SELECT machine_id FROM laundry_rentals WHERE tenant_id = ? AND id = ?`)
            .get(params.tenantId, sale.rental_id) as any
          if (rental?.machine_id) {
            const m = db
              .prepare(`SELECT code FROM laundry_machines WHERE tenant_id = ? AND id = ?`)
              .get(params.tenantId, rental.machine_id) as any
            machineCodeStr = m?.code || ''
          }
        }
      } else if (params.itemType === 'machine_item') {
        // Remover una máquina de un ticket grupal
        const rental = db
          .prepare(`SELECT * FROM laundry_rentals WHERE tenant_id = ? AND id = ?`)
          .get(params.tenantId, params.itemId) as any
        if (!rental) throw new Error('No se encontró la renta de máquina a retirar.')

        cancelledAmount = Number(rental.total_amount || 0)
        const m = db
          .prepare(`SELECT code FROM laundry_machines WHERE tenant_id = ? AND id = ?`)
          .get(params.tenantId, rental.machine_id) as any
        machineCodeStr = m?.code || ''
        concept = `Retiro de máquina ${machineCodeStr} del ticket ${code}`

        // Liberar máquina
        db.prepare(`
          UPDATE laundry_machines
          SET status = 'available',
              current_rental_id = NULL,
              current_cycle_ends_at = NULL,
              current_customer_name = NULL,
              updated_at = datetime('now','utc')
          WHERE tenant_id = ? AND id = ?
        `).run(params.tenantId, rental.machine_id)

        // Marcar cancelada
        db.prepare(`
          UPDATE laundry_rentals
          SET rental_status = 'cancelled',
              updated_at = datetime('now','utc')
          WHERE tenant_id = ? AND id = ?
        `).run(params.tenantId, rental.id)
      }

      // REGISTRAR EN LAUNDRY_CANCELLATIONS
      const cancelId = uuidv4()
      db.prepare(`
        INSERT INTO laundry_cancellations (
          id, tenant_id, ticket_number, cancellation_type, item_id, concept, amount,
          machine_code, workstation_id, user_id, username, reason, created_at
        ) VALUES (?, ?, ?, 'item', ?, ?, ?, ?, ?, ?, ?, datetime('now','utc'))
      `).run(
        cancelId,
        params.tenantId,
        code,
        params.itemId,
        concept,
        cancelledAmount,
        machineCodeStr || 'N/A',
        workstation,
        params.userId || null,
        params.adminUser,
        params.reason.trim()
      )

      // REGISTRAR EN SYSTEM_AUDIT_LOGS CON IDENTIFICADOR DEL EQUIPO
      recordAuditLog({
        tenantId: params.tenantId,
        userId: params.userId,
        username: params.adminUser,
        userRole: params.adminRole || 'admin',
        action: 'LAUNDRY_ITEM_CANCELLED',
        module: 'laundry',
        severity: 'WARN',
        entityType: 'laundry_item',
        entityId: params.itemId,
        description: `Partida eliminada de ticket ${code} ($${cancelledAmount.toFixed(2)}): ${concept}. Identificador de equipo: ${machineCodeStr || 'N/A'} (Estación: ${workstation}). Motivo: ${params.reason.trim()}`,
        details: {
          ticketNumber: code,
          itemId: params.itemId,
          itemType: params.itemType,
          machineCode: machineCodeStr || 'N/A',
          workstation,
          amount: cancelledAmount,
          concept,
          reason: params.reason.trim()
        }
      })
    })

    tx()

    return {
      ok: true,
      message: `Partida eliminada exitosamente ($${cancelledAmount.toFixed(2)}). Se registró en la auditoría para el arqueo.`,
      cancelledAmount
    }
  },

  listCancellations(params: {
    tenantId: string
    shiftStartIso?: string
    todayOnly?: boolean
  }): any[] {
    const db = getDb()
    ensureLaundryCancellationsTable(db)
    let query = `
      SELECT *
      FROM laundry_cancellations
      WHERE tenant_id = ?
    `
    const args: any[] = [params.tenantId]

    if (params.shiftStartIso) {
      query += ` AND created_at >= ?`
      args.push(params.shiftStartIso)
    } else if (params.todayOnly !== false) {
      query += ` AND date(created_at, 'localtime') >= date('now', 'localtime')`
    }

    query += ` ORDER BY created_at DESC`
    const rows = db.prepare(query).all(...args) as any[]
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      ticketNumber: r.ticket_number,
      cancellationType: r.cancellation_type,
      itemId: r.item_id,
      concept: r.concept,
      amount: Number(r.amount || 0),
      machineId: r.machine_id,
      machineCode: r.machine_code,
      workstationId: r.workstation_id,
      userId: r.user_id,
      username: r.username,
      reason: r.reason,
      createdAt: r.created_at
    }))
  },

  updateTicketPaymentMethod(params: {
    tenantId: string
    ticketBarcode: string
    newPaymentMethod: 'cash' | 'card' | 'transfer' | 'other' | 'codi'
    reason?: string
    userId?: string
    adminUser: string
    adminRole?: string
  }): { ok: boolean; message: string; ticket: any } {
    const db = getDb()
    const code = params.ticketBarcode.trim().toUpperCase()
    const newMethod = params.newPaymentMethod
    const workstation = os.hostname()

    const currentTicket = this.lookupTicketByBarcode({ tenantId: params.tenantId, barcode: code })
    if (!currentTicket) {
      throw new Error(`No se encontró el ticket "${code}".`)
    }

    const prevMethod = currentTicket.paymentMethod || 'cash'
    let machineCodeStr = currentTicket.machines.map((m) => m.code).join(', ')

    const tx = db.transaction(() => {
      // 1. Rentals / Ciclos
      db.prepare(`
        UPDATE laundry_rentals
        SET payment_method = ?, updated_at = datetime('now','utc'), version = version + 1
        WHERE tenant_id = ? AND (UPPER(ticket_number) = ? OR UPPER(rental_number) = ?)
      `).run(newMethod, params.tenantId, code, code)

      // 2. Órdenes
      db.prepare(`
        UPDATE laundry_orders
        SET payment_method = ?, updated_at = datetime('now','utc'), version = version + 1
        WHERE tenant_id = ? AND UPPER(order_number) = ?
      `).run(newMethod, params.tenantId, code)

      // 3. Ventas de insumos asociadas o independientes
      db.prepare(`
        UPDATE laundry_supply_sales
        SET payment_method = ?, updated_at = datetime('now','utc')
        WHERE tenant_id = ? AND (UPPER(sale_number) = ? OR UPPER(ticket_number) = ?)
      `).run(newMethod, params.tenantId, code, code)

      // Si había rentals, actualizar supply sales vinculadas
      if (currentTicket.machines.length > 0) {
        const rentalIds = currentTicket.machines.map((m) => m.rentalId)
        const placeholders = rentalIds.map(() => '?').join(',')
        db.prepare(`
          UPDATE laundry_supply_sales
          SET payment_method = ?, updated_at = datetime('now','utc')
          WHERE tenant_id = ? AND rental_id IN (${placeholders})
        `).run(newMethod, params.tenantId, ...rentalIds)
      }

      // Registro en auditoría con identificador del equipo y estación
      recordAuditLog({
        tenantId: params.tenantId,
        userId: params.userId,
        username: params.adminUser,
        userRole: params.adminRole || 'admin',
        action: 'LAUNDRY_PAYMENT_METHOD_CHANGED',
        module: 'laundry',
        severity: 'INFO',
        entityType: 'laundry_ticket',
        entityId: code,
        description: `Método de pago de ticket ${code} cambiado de ${prevMethod.toUpperCase()} a ${newMethod.toUpperCase()} por admin ${params.adminUser}. Equipo: ${machineCodeStr || 'N/A'} (Estación: ${workstation}). Motivo: ${params.reason || 'Ajuste de caja'}`,
        details: {
          ticketNumber: code,
          previousPaymentMethod: prevMethod,
          newPaymentMethod: newMethod,
          machineCode: machineCodeStr || 'N/A',
          workstation,
          reason: params.reason || 'Ajuste de caja'
        }
      })
    })

    tx()

    const updated = this.lookupTicketByBarcode({ tenantId: params.tenantId, barcode: code })
    if (!updated) throw new Error('Error al recargar el ticket después de actualizar el método de pago.')

    return {
      ok: true,
      message: `Método de pago actualizado a ${newMethod.toUpperCase()} exitosamente.`,
      ticket: updated
    }
  }
}
