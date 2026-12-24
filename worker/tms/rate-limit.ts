import { reservationValidityMs, type Reservation } from './transport'

export const providerLimit = 30
export const defaultLimit = 27
const windowMs = 60_000

export function rateLimit(value: string | undefined) {
  if (value === undefined) return defaultLimit
  if (!/^[1-9][0-9]?$/.test(value) || Number(value) > providerLimit) {
    throw new Error('Invalid TMS rate configuration')
  }
  return Number(value)
}

export function sqliteRateBudget(storage: DurableObjectStorage, limit: number, clock = Date.now) {
  if (!Number.isInteger(limit) || limit < 1 || limit > providerLimit) throw new Error('Invalid TMS rate configuration')
  const sql = storage.sql
  return {
    reserve: (): Reservation => storage.transactionSync(() => {
      const now = clock()
      // Keep timestamps at the inclusive boundary conservatively.
      sql.exec('DELETE FROM tms_attempts WHERE reserved_at < ?', now - windowMs)
      const cooldown = sql.exec<{ until_ms: number }>('SELECT until_ms FROM tms_cooldown WHERE id = 1').toArray()[0]?.until_ms ?? 0
      if (cooldown <= now) sql.exec('DELETE FROM tms_cooldown WHERE id = 1')
      const { total } = sql.exec<{ total: number }>('SELECT COUNT(*) AS total FROM tms_attempts').one()
      const boundary = total >= limit
        ? sql.exec<{ reserved_at: number }>(
          'SELECT reserved_at FROM tms_attempts ORDER BY reserved_at, id LIMIT 1 OFFSET ?', total - limit,
        ).one().reserved_at + windowMs + 1
        : 0
      const retryAt = Math.max(cooldown, boundary)
      if (retryAt > now) return { allowed: false, retryAt }
      const { id } = sql.exec<{ id: number }>('INSERT INTO tms_attempts (reserved_at) VALUES (?) RETURNING id', now).one()
      let used = false
      return { allowed: true, consume: () => {
        if (used) return false
        used = true
        return storage.transactionSync(() => {
          const at = clock()
          if (at < now || at - now > reservationValidityMs) return false
          const hold = sql.exec<{ until_ms: number }>('SELECT until_ms FROM tms_cooldown WHERE id=1').toArray()[0]
          if (hold && hold.until_ms > at) return false
          // Charge the actual egress time. Unconsumed reservations remain charged conservatively.
          return sql.exec<{ id: number }>('UPDATE tms_attempts SET reserved_at=? WHERE id=? AND reserved_at=? RETURNING id', at, id, now).toArray().length === 1
        })
      } }
    }),
    deferUntil: (retryAt: number) => {
      if (!Number.isSafeInteger(retryAt) || retryAt < 0) throw new Error('Invalid TMS cooldown')
      sql.exec(`
        INSERT INTO tms_cooldown (id, until_ms) VALUES (1, ?)
        ON CONFLICT(id) DO UPDATE SET until_ms = MAX(until_ms, excluded.until_ms)
      `, retryAt)
    },
  }
}
