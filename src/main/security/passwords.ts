import { randomBytes, scryptSync, timingSafeEqual } from 'crypto'

const KEY_LENGTH = 64
const PARAMS = { N: 16384, r: 8, p: 1 }

export function hashPassword(plain: string): string {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(plain, salt, KEY_LENGTH, PARAMS).toString('hex')
  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${salt}$${hash}`
}

export function verifyPassword(plain: string, stored: string): boolean {
  try {
    const [scheme, n, r, p, salt, hash] = String(stored || '').split('$')
    if (scheme !== 'scrypt' || !salt || !hash) return false
    const expected = Buffer.from(hash, 'hex')
    if (expected.length !== KEY_LENGTH) return false
    const actual = scryptSync(plain, salt, expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p)
    })
    return timingSafeEqual(expected, actual)
  } catch {
    return false
  }
}
