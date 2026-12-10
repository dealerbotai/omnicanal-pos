/**
 * Repositorio SQLite de CobroDirecto (acceso directo con better-sqlite3,
 * como `audit.repo.ts`). TODA consulta filtra por `tenant_id` (AGENTS.md §3.1).
 * La llave de pey NO se guarda aquí en claro para devolvérsela a nadie: solo
 * se lee/escribe en `tenants.settings` y `getConfig` nunca la expone.
 */
import { v4 as uuidv4 } from 'uuid'
import { getDb } from '../client'
import type { CodiChargeStatus, CodiMode } from '../../../shared/types/contracts/codi.contract'

export interface CodiChargeRow {
  id: string
  tenant_id: string
  sale_id: string | null
  /** Orden de servicio de lavandería (LAV-...) que liquida este cobro; null en el POS. */
  laundry_order_id: string | null
  codi_qr_id: string
  qr_string: string
  qr_image_base64: string | null
  amount: number
  concept: string
  num_ref: string
  status: CodiChargeStatus
  mode: CodiMode
  transaction_id: string | null
  sale_claim: string | null
  date_paid: number | null
  error_message: string | null
  expires_at: string
  created_at: string
  updated_at: string
}

export interface CodiChargePaymentRow {
  id: string
  tenant_id: string
  charge_id: string
  transaction_id: string
  amount: number
  base_amount: number | null
  date_paid: number | null
  is_primary: number
  created_at: string
}

export interface InsertChargeInput {
  tenantId: string
  codiQrId: string
  qrString: string
  qrImageBase64: string | null
  amount: number
  concept: string
  numRef: string
  mode: CodiMode
  expiresAtIso: string
  /** Orden de servicio de lavandería (LAV-...) que liquidará este cobro. */
  laundryOrderId?: string | null
}

export function insertCharge(input: InsertChargeInput): CodiChargeRow {
  const db = getDb()
  const id = uuidv4()
  db.prepare(
    `INSERT INTO codi_charges
       (id, tenant_id, sale_id, laundry_order_id, codi_qr_id, qr_string, qr_image_base64, amount, concept, num_ref,
        status, mode, transaction_id, sale_claim, date_paid, error_message, expires_at,
        created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,'CREATED',?,NULL,NULL,NULL,NULL,?,datetime('now','utc'),datetime('now','utc'))`
  ).run(
    id,
    input.tenantId,
    null,
    input.laundryOrderId || null,
    input.codiQrId,
    input.qrString,
    input.qrImageBase64,
    input.amount,
    input.concept,
    input.numRef,
    input.mode,
    input.expiresAtIso
  )
  return getChargeById(input.tenantId, id) as CodiChargeRow
}

export function getChargeById(tenantId: string, id: string): CodiChargeRow | null {
  const row = getDb()
    .prepare(`SELECT * FROM codi_charges WHERE tenant_id=? AND id=?`)
    .get(tenantId, id) as CodiChargeRow | undefined
  return row ?? null
}

export function getChargeByQrId(tenantId: string, codiQrId: string): CodiChargeRow | null {
  const row = getDb()
    .prepare(`SELECT * FROM codi_charges WHERE tenant_id=? AND codi_qr_id=?`)
    .get(tenantId, codiQrId) as CodiChargeRow | undefined
  return row ?? null
}

export function markChargePaid(
  tenantId: string,
  chargeId: string,
  transactionId: string,
  datePaid: number
): void {
  getDb()
    .prepare(
      `UPDATE codi_charges
       SET status='PAID', transaction_id=?, date_paid=?, updated_at=datetime('now','utc')
       WHERE tenant_id=? AND id=? AND status='CREATED'`
    )
    .run(transactionId, datePaid, tenantId, chargeId)
}

export function markChargeExpired(tenantId: string, chargeId: string): void {
  getDb()
    .prepare(
      `UPDATE codi_charges
       SET status='EXPIRED', updated_at=datetime('now','utc')
       WHERE tenant_id=? AND id=? AND status='CREATED'`
    )
    .run(tenantId, chargeId)
}

export function markChargeError(tenantId: string, chargeId: string, message: string): void {
  getDb()
    .prepare(
      `UPDATE codi_charges
       SET status='ERROR', error_message=?, updated_at=datetime('now','utc')
       WHERE tenant_id=? AND id=? AND status='CREATED'`
    )
    .run(message, tenantId, chargeId)
}

/**
 * Reserva atómica del cobro para registrar la venta (idempotencia).
 * Devuelve true solo si esta llamada ganó la reserva; si otro proceso ya
 * reservó o vinculó el cobro, devuelve false.
 */
export function claimChargeForSale(tenantId: string, chargeId: string, claimToken: string): boolean {
  const info = getDb()
    .prepare(
      `UPDATE codi_charges SET sale_claim=?
       WHERE tenant_id=? AND id=? AND sale_id IS NULL AND sale_claim IS NULL`
    )
    .run(claimToken, tenantId, chargeId)
  return info.changes === 1
}

export function releaseChargeClaim(tenantId: string, chargeId: string, claimToken: string): void {
  getDb()
    .prepare(
      `UPDATE codi_charges SET sale_claim=NULL
       WHERE tenant_id=? AND id=? AND sale_claim=?`
    )
    .run(tenantId, chargeId, claimToken)
}

export function linkChargeToSale(tenantId: string, chargeId: string, saleId: string): void {
  getDb()
    .prepare(
      `UPDATE codi_charges
       SET sale_id=?, sale_claim=NULL, updated_at=datetime('now','utc')
       WHERE tenant_id=? AND id=?`
    )
    .run(saleId, tenantId, chargeId)
}

/** Cobro vivo (CREATED/PAID) de una orden de lavandería, si existe. */
export function getChargeByLaundryOrder(tenantId: string, orderId: string): CodiChargeRow | null {
  const row = getDb()
    .prepare(
      `SELECT * FROM codi_charges
       WHERE tenant_id=? AND laundry_order_id=? AND status IN ('CREATED','PAID')
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(tenantId, orderId) as CodiChargeRow | undefined
  return row ?? null
}

/**
 * Reserva atómica del cobro para liquidar una orden de lavandería
 * (idempotencia). Devuelve true solo si esta llamada ganó la reserva; el
 * cobro no debe estar vinculado a una venta ni a otra orden.
 */
export function claimChargeForLaundryOrder(
  tenantId: string,
  chargeId: string,
  orderId: string,
  claimToken: string
): boolean {
  // La orden ya puede estar vinculada desde la creación del cobro
  // (createCharge con laundryOrderId); el reclamo atómico es por sale_claim.
  const info = getDb()
    .prepare(
      `UPDATE codi_charges SET sale_claim=?
       WHERE tenant_id=? AND id=? AND sale_id IS NULL AND sale_claim IS NULL
         AND (laundry_order_id IS NULL OR laundry_order_id=?)`
    )
    .run(claimToken, tenantId, chargeId, orderId)
  return info.changes === 1
}

export function linkChargeToLaundryOrder(tenantId: string, chargeId: string, orderId: string): void {
  getDb()
    .prepare(
      `UPDATE codi_charges
       SET laundry_order_id=?, sale_claim=NULL, updated_at=datetime('now','utc')
       WHERE tenant_id=? AND id=?`
    )
    .run(orderId, tenantId, chargeId)
}

/** Registra un pago del QR; si el transaction_id ya existe, no duplica (devuelve false). */
export function insertChargePayment(input: {
  tenantId: string
  chargeId: string
  transactionId: string
  amount: number
  baseAmount: number | null
  datePaid: number | null
  isPrimary: boolean
}): boolean {
  const info = getDb()
    .prepare(
      `INSERT OR IGNORE INTO codi_charge_payments
         (id, tenant_id, charge_id, transaction_id, amount, base_amount, date_paid, is_primary, created_at)
       VALUES (?,?,?,?,?,?,?,?,datetime('now','utc'))`
    )
    .run(
      uuidv4(),
      input.tenantId,
      input.chargeId,
      input.transactionId,
      input.amount,
      input.baseAmount,
      input.datePaid,
      input.isPrimary ? 1 : 0
    )
  return info.changes === 1
}

export function listChargePayments(tenantId: string, chargeId: string): CodiChargePaymentRow[] {
  return getDb()
    .prepare(
      `SELECT * FROM codi_charge_payments
       WHERE tenant_id=? AND charge_id=? ORDER BY created_at ASC`
    )
    .all(tenantId, chargeId) as CodiChargePaymentRow[]
}

/** Guarda un evento de webhook crudo; false si ese webhook-id ya se procesó (fase 2). */
export function insertWebhookEvent(input: {
  tenantId: string
  webhookId: string
  type: string
  payload: string
  transactionId?: string | null
}): boolean {
  const info = getDb()
    .prepare(
      `INSERT OR IGNORE INTO codi_webhook_events
         (id, tenant_id, webhook_id, type, payload, processed, transaction_id, received_at)
       VALUES (?,?,?,?,?,?,?,datetime('now','utc'))`
    )
    .run(uuidv4(), input.tenantId, input.webhookId, input.type, input.payload, 0, input.transactionId ?? null)
  return info.changes === 1
}

/* ------------------------------------------------------------------ */
/* Configuración de pey (llave y cuenta)                               */
/* ------------------------------------------------------------------ */

/** Lee `tenants.settings` (JSON) del tenant, igual que el asistente. */
export function readTenantSettings(tenantId: string): Record<string, unknown> {
  const row = getDb().prepare('SELECT settings FROM tenants WHERE id=?').get(tenantId) as
    | { settings: string | null }
    | undefined
  if (!row?.settings) return {}
  try {
    const parsed = JSON.parse(row.settings) as Record<string, unknown>
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeTenantSettings(tenantId: string, settings: Record<string, unknown>): void {
  getDb()
    .prepare(
      `UPDATE tenants SET settings=?, updated_at=datetime('now','utc') WHERE id=?`
    )
    .run(JSON.stringify(settings), tenantId)
}

export interface PeyStoredSettings {
  apiKey: string
  bankAccountId: string
}

export function readPeyStoredSettings(tenantId: string): PeyStoredSettings {
  const settings = readTenantSettings(tenantId)
  return {
    apiKey: String(settings.peyApiKey || '').trim(),
    bankAccountId: String(settings.peyBankAccountId || '').trim()
  }
}

/**
 * Guarda la llave/cuenta en ajustes del tenant. `apiKey: ''` borra la llave
 * guardada (no toca la variable de entorno). Nunca se devuelve la llave.
 */
export function savePeyStoredSettings(
  tenantId: string,
  input: { apiKey?: string | null; bankAccountId?: string | null }
): PeyStoredSettings {
  const settings = readTenantSettings(tenantId)
  if (input.apiKey !== undefined) {
    const next = (input.apiKey || '').trim()
    if (next) settings.peyApiKey = next
    else delete settings.peyApiKey
  }
  if (input.bankAccountId !== undefined) {
    const next = (input.bankAccountId || '').trim()
    if (next) settings.peyBankAccountId = next
    else delete settings.peyBankAccountId
  }
  writeTenantSettings(tenantId, settings)
  return readPeyStoredSettings(tenantId)
}
