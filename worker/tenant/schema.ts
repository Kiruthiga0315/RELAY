export const workflows = [
  'NEW', 'CONTACTED', 'COLLECTING', 'AWAITING_CONFIRMATION', 'COMMITTING',
  'VERIFIED_RESOLVED', 'NEEDS_HUMAN', 'WRITE_UNCERTAIN', 'CLOSED_NO_REPLY',
  'CLOSED_REFUSAL', 'CLOSED_ABUSE', 'HUMAN_OWNED',
] as const

export type Workflow = typeof workflows[number]
export const schemaVersion = 2

export function initializeSchema(storage: DurableObjectStorage) {
  storage.transactionSync(() => {
    const sql = storage.sql
    sql.exec('CREATE TABLE IF NOT EXISTS schema_version (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)')
    const current = sql.exec<{ version: number }>('SELECT version FROM schema_version WHERE id = 1').toArray()[0]
    if (current?.version === schemaVersion) return
    if (current && current.version !== 1) throw new Error('Unsupported tenant schema version')

    if (!current) {
      sql.exec(`
      CREATE TABLE tenant (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        identity TEXT NOT NULL UNIQUE,
        credential_envelope TEXT NOT NULL
      );
      CREATE TABLE shipments (
        awb TEXT PRIMARY KEY NOT NULL,
        contact TEXT NOT NULL DEFAULT 'ALLOWED' CHECK (contact IN ('ALLOWED', 'SUPPRESSED')),
        voice TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (voice IN ('UNKNOWN', 'ALLOWED', 'SUPPRESSED')),
        appointment TEXT
      );
      CREATE TABLE conversations (
        id TEXT PRIMARY KEY NOT NULL,
        awb TEXT NOT NULL REFERENCES shipments(awb),
        workflow TEXT NOT NULL DEFAULT 'NEW' CHECK (workflow IN (${workflows.map((state) => `'${state}'`).join(', ')})),
        version INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX conversations_by_awb ON conversations(awb);
      CREATE TABLE jobs (
        id TEXT PRIMARY KEY NOT NULL,
        dedupe_key TEXT NOT NULL UNIQUE,
        kind TEXT NOT NULL CHECK (kind = 'synthetic'),
        due_at INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
        attempts INTEGER NOT NULL DEFAULT 0,
        lease_until INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        error_category TEXT
      );
      CREATE INDEX jobs_queued_due ON jobs(due_at, id) WHERE status = 'queued';
      CREATE INDEX jobs_running_lease ON jobs(lease_until, id) WHERE status = 'running';
      CREATE TABLE events (
        id INTEGER PRIMARY KEY,
        kind TEXT NOT NULL,
        conversation_id TEXT REFERENCES conversations(id),
        job_id TEXT UNIQUE REFERENCES jobs(id),
        version INTEGER,
        created_at INTEGER NOT NULL
      );
    `)
      sql.exec('INSERT INTO schema_version (id, version) VALUES (1, 1)')
    }
    sql.exec(`
      CREATE TABLE tms_attempts (
        id INTEGER PRIMARY KEY,
        reserved_at INTEGER NOT NULL
      );
      CREATE INDEX tms_attempts_by_time ON tms_attempts(reserved_at, id);
      CREATE TABLE tms_cooldown (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        until_ms INTEGER NOT NULL
      );
    `)
    sql.exec('UPDATE schema_version SET version = ? WHERE id = 1', schemaVersion)
  })
}
