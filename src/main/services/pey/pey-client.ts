/**
 * Cliente de la API de pey (CoDi) — proceso main de Electron (Node `fetch`).
 *
 * Esquemas verificados contra la spec oficial CoDi API v2026-10-20
 * (`https://docs.pey.mx/openapi.json`, consultada 2026-12-09/10):
 *  - `POST /codi/qr` → 201 `{id, qrString, qrImage}`
 *  - `GET /transaction/codi/qr/{id}` → 200 `{items: [...], nextToken}`
 *  - `GET /transaction/{id}` → 200 `{id, status, amount, amountBreakdown,
 *    currency, paymentMethod, payableType, payableId, description, datePaid, metadata}`
 *
 * Sin API key no hay cliente real: el modo demo usa `MockPeyClient` (ver abajo),
 * que simula la creación del QR y el pago para poder demostrar el flujo
 * completo sin llave. NUNCA se escribe una llave real en el código.
 */

export const PEY_BASE_URL = 'https://api.pey.mx'
/** Expiración del QR CoDi en segundos (mínimo permitido por la spec: 360). */
export const PEY_QR_EXPIRATION_SECONDS = 600

export interface PeyCreateQrInput {
  amount: number
  concept: string
  expiration?: number
  numRef?: string
  generateImage?: boolean
  bankAccountId?: string | null
  metadata?: Record<string, string | number | boolean | null>
}

export interface PeyCreateQrResult {
  /** IDC del QR asignado por Banxico. */
  id: string
  qrString: string
  /** PNG base64 (sin prefijo data:); null si pey no lo generó. */
  qrImage: string | null
}

export type PeyTransactionStatus = 'PENDING' | 'PAID'

export interface PeyQrTransaction {
  id: string
  status: PeyTransactionStatus
  amount: number
  amountBreakdown: { base: number; tip?: number; fee?: number }
  currency: string
  paymentMethod: 'CODI'
  description: string
  dateCreated: number
  datePaid?: number
  metadata?: Record<string, unknown>
}

export interface PeyTransaction {
  id: string
  status: PeyTransactionStatus
  amount: number
  amountBreakdown: { base: number; tip?: number; fee?: number }
  currency: string
  paymentMethod: 'CARD' | 'CODI'
  payableType: 'PAYMENT_LINK' | 'API_CODI_QR' | 'API_CODI_PN'
  payableId: string
  description: string
  dateCreated: number
  datePaid?: number
  metadata?: Record<string, unknown>
}

export class PeyApiError extends Error {
  readonly status: number
  readonly errorType: string
  readonly requestId: string | null
  /** true en 429/503: reintentar con backoff solo en GETs. */
  readonly retryable: boolean

  constructor(message: string, status: number, errorType: string, requestId: string | null) {
    super(message)
    this.name = 'PeyApiError'
    this.status = status
    this.errorType = errorType
    this.requestId = requestId
    this.retryable = status === 429 || status === 503
  }
}

export interface PeyClientPort {
  createQr(input: PeyCreateQrInput): Promise<PeyCreateQrResult>
  listQrTransactions(codiQrId: string): Promise<PeyQrTransaction[]>
  getTransaction(transactionId: string): Promise<PeyTransaction>
}

function parsePeyError(status: number, body: unknown): PeyApiError {
  const err = (body as { error?: { message?: string; type?: string; requestId?: string } })
    ?.error
  return new PeyApiError(
    err?.message || `La API de pey respondió con HTTP ${status}`,
    status,
    err?.type || 'UNKNOWN',
    err?.requestId || null
  )
}

/** Cliente real contra `https://api.pey.mx` (solo producción; no hay sandbox). */
export class RealPeyClient implements PeyClientPort {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string = PEY_BASE_URL
  ) {}

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(init?.headers || {})
        },
        signal: AbortSignal.timeout(15000)
      })
    } catch (err: unknown) {
      throw new PeyApiError(
        `No se pudo contactar a la API de pey: ${err instanceof Error ? err.message : String(err)}`,
        0,
        'NETWORK_ERROR',
        null
      )
    }
    const body: unknown = await res.json().catch(() => null)
    if (!res.ok) throw parsePeyError(res.status, body)
    return body as T
  }

  async createQr(input: PeyCreateQrInput): Promise<PeyCreateQrResult> {
    const body = await this.request<PeyCreateQrResult>('/codi/qr', {
      method: 'POST',
      body: JSON.stringify({
        amount: input.amount,
        concept: input.concept,
        expiration: input.expiration ?? PEY_QR_EXPIRATION_SECONDS,
        numRef: input.numRef ?? '0',
        generateImage: input.generateImage ?? true,
        ...(input.bankAccountId ? { bankAccountId: input.bankAccountId } : {}),
        ...(input.metadata ? { metadata: input.metadata } : {})
      })
    })
    if (!body?.id || !body?.qrString) {
      throw new PeyApiError('La API de pey devolvió un QR incompleto', 200, 'INVALID_RESPONSE', null)
    }
    return { id: body.id, qrString: body.qrString, qrImage: body.qrImage ?? null }
  }

  async listQrTransactions(codiQrId: string): Promise<PeyQrTransaction[]> {
    const body = await this.request<{ items?: PeyQrTransaction[] }>(
      `/transaction/codi/qr/${encodeURIComponent(codiQrId)}`
    )
    return Array.isArray(body?.items) ? body.items : []
  }

  async getTransaction(transactionId: string): Promise<PeyTransaction> {
    return this.request<PeyTransaction>(`/transaction/${encodeURIComponent(transactionId)}`)
  }
}

/**
 * Cliente simulado (modo demo, sin API key). Genera un QR ficticio con IDC
 * `MOCK-XXXXXXXX` y permite simular pagos con `simulatePayment()`. No mueve
 * dinero real ni contacta a pey. Los pagos simulados viven en memoria del
 * proceso main (basta para la demo; el estado del cobro persiste en SQLite).
 */
export class MockPeyClient implements PeyClientPort {
  private readonly transactions = new Map<string, PeyQrTransaction[]>()
  private counter = 0

  async createQr(_input: PeyCreateQrInput): Promise<PeyCreateQrResult> {
    this.counter += 1
    const id = `MOCK-${String(this.counter).padStart(4, '0')}-${Math.random()
      .toString(16)
      .slice(2, 10)
      .toUpperCase()}`
    const qrString = JSON.stringify({ TYP: 1, v: '01', ic: 0, IDC: id, DEMO: true })
    this.transactions.set(id, [])
    return { id, qrString, qrImage: null }
  }

  async listQrTransactions(codiQrId: string): Promise<PeyQrTransaction[]> {
    return [...(this.transactions.get(codiQrId) ?? [])].sort(
      (a, b) => (b.dateCreated || 0) - (a.dateCreated || 0)
    )
  }

  async getTransaction(transactionId: string): Promise<PeyTransaction> {
    for (const [qrId, list] of this.transactions) {
      const found = list.find((t) => t.id === transactionId)
      if (found) {
        return {
          ...found,
          payableType: 'API_CODI_QR',
          payableId: qrId
        }
      }
    }
    throw new PeyApiError(`Transacción simulada no encontrada: ${transactionId}`, 404, 'NOT_FOUND', null)
  }

  /** Simula que el cliente pagó el QR con su app bancaria. Cada llamada crea una transacción nueva (sirve para probar el doble pago). */
  simulatePayment(codiQrId: string, amount: number): PeyQrTransaction {
    const list = this.transactions.get(codiQrId)
    if (!list) {
      throw new PeyApiError(`QR simulado no encontrado: ${codiQrId}`, 404, 'NOT_FOUND', null)
    }
    const now = Math.floor(Date.now() / 1000)
    const txn: PeyQrTransaction = {
      id: `01MOCKTXN${String(++this.counter).padStart(8, '0')}${Math.random()
        .toString(16)
        .slice(2, 8)
        .toUpperCase()}`,
      status: 'PAID',
      amount,
      amountBreakdown: { base: amount, tip: 0, fee: 0 },
      currency: 'MXN',
      paymentMethod: 'CODI',
      description: 'Pago simulado (modo demo)',
      dateCreated: now,
      datePaid: now,
      metadata: { externalMetadata: { source: 'cobrodirecto-demo' } }
    }
    list.push(txn)
    return txn
  }
}

/** Instancia única del cliente simulado (persiste entre llamadas IPC del proceso main). */
export const mockPeyClient = new MockPeyClient()
