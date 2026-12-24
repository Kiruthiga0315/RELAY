import { workflows } from '../commands/policy'
export type { Workflow } from '../commands/policy'

export const schemaVersion = 6
export const recoveryWindowMs = 7 * 60_000

export function initializeSchema(storage: DurableObjectStorage) {
  storage.transactionSync(() => {
    const sql = storage.sql
    sql.exec('CREATE TABLE IF NOT EXISTS schema_version (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)')
    const current = sql.exec<{ version: number }>('SELECT version FROM schema_version WHERE id = 1').toArray()[0]
    if (current?.version === schemaVersion) return
    if (current && current.version !== 1 && current.version !== 2 && current.version !== 3 && current.version !== 4 && current.version !== 5) {
      throw new Error('Unsupported tenant schema version')
    }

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
    if (!current || current.version === 1) sql.exec(`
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
    if (!current || current.version < 3) sql.exec(`
      CREATE TABLE tms_quarantine (awb TEXT PRIMARY KEY NOT NULL);
      CREATE TABLE tms_ndr_identity (id TEXT PRIMARY KEY NOT NULL, awb TEXT NOT NULL, reason TEXT);
      CREATE TABLE optout_intents (
        awb TEXT PRIMARY KEY REFERENCES shipments(awb),
        conversation_id TEXT NOT NULL REFERENCES conversations(id),
        next_at INTEGER,
        attempts INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE action_proposals (
        id TEXT PRIMARY KEY NOT NULL,
        conversation_id TEXT NOT NULL REFERENCES conversations(id),
        awb TEXT NOT NULL REFERENCES shipments(awb),
        kind TEXT NOT NULL CHECK (kind IN ('reattempt','address','paymentMode','rto')),
        revision INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('ACTIVE','SUPERSEDED','CONSUMED')),
        envelope TEXT NOT NULL,
        UNIQUE(conversation_id, revision)
      );
      CREATE UNIQUE INDEX active_proposal ON action_proposals(conversation_id) WHERE status = 'ACTIVE';
      CREATE TABLE mutation_commands (
        id TEXT PRIMARY KEY NOT NULL,
        logical_id TEXT NOT NULL UNIQUE,
        conversation_id TEXT NOT NULL REFERENCES conversations(id),
        awb TEXT NOT NULL REFERENCES shipments(awb),
        proposal_id TEXT UNIQUE REFERENCES action_proposals(id),
        kind TEXT NOT NULL CHECK (kind IN ('reattempt','address','paymentMode','rto','optOut')),
        authorized_version INTEGER NOT NULL,
        envelope TEXT NOT NULL,
        baseline TEXT,
        status TEXT NOT NULL CHECK (status IN ('READY','DISPATCHING','RESPONSE_UNVERIFIED',
          'WRITE_UNCERTAIN','OBSERVED','VERIFIED','NEEDS_HUMAN','CANCELLED_BEFORE_DISPATCH')),
        attempts INTEGER NOT NULL DEFAULT 0,
        checks INTEGER NOT NULL DEFAULT 0,
        fence INTEGER NOT NULL DEFAULT 0,
        next_at INTEGER,
        evidence TEXT,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX ordinary_shipment_command ON mutation_commands(awb)
        WHERE kind <> 'optOut' AND status NOT IN ('VERIFIED','CANCELLED_BEFORE_DISPATCH');
      CREATE INDEX due_mutation_command ON mutation_commands(next_at) WHERE next_at IS NOT NULL;
    `)
    if (!current || current.version < 4) sql.exec(`
      ALTER TABLE mutation_commands ADD COLUMN workflow_version INTEGER;
      UPDATE mutation_commands SET workflow_version=(
        SELECT CASE WHEN s.contact='SUPPRESSED' AND c.version=mutation_commands.authorized_version+1 THEN c.version
                    ELSE mutation_commands.authorized_version END
        FROM conversations c JOIN shipments s ON s.awb=c.awb WHERE c.id=mutation_commands.conversation_id
      );
    `)
    if (!current || current.version < 5) sql.exec(`
      CREATE TABLE recovery_windows (
        awb TEXT PRIMARY KEY REFERENCES shipments(awb),
        admitted_at INTEGER NOT NULL,
        deadline INTEGER NOT NULL CHECK(deadline=admitted_at+${recoveryWindowMs})
      );
      INSERT INTO recovery_windows (awb,admitted_at,deadline)
      SELECT s.awb, COALESCE(MIN(e.created_at),0), COALESCE(MIN(e.created_at),0)+${recoveryWindowMs}
      FROM shipments s LEFT JOIN conversations c ON c.awb=s.awb
      LEFT JOIN events e ON e.conversation_id=c.id AND e.kind='case_created' GROUP BY s.awb;
      ALTER TABLE mutation_commands ADD COLUMN reconcile_until INTEGER;
      UPDATE mutation_commands SET reconcile_until=created_at+${recoveryWindowMs} WHERE attempts>0;
      ALTER TABLE mutation_commands ADD COLUMN lock_released INTEGER NOT NULL DEFAULT 0 CHECK(lock_released IN (0,1));
      DROP INDEX ordinary_shipment_command;
      CREATE UNIQUE INDEX ordinary_shipment_command ON mutation_commands(awb)
        WHERE kind <> 'optOut' AND status NOT IN ('VERIFIED','CANCELLED_BEFORE_DISPATCH') AND lock_released=0;
      CREATE TABLE observed_reviews (
        id TEXT PRIMARY KEY, command_id TEXT NOT NULL REFERENCES mutation_commands(id),
        actor TEXT NOT NULL, case_version INTEGER NOT NULL, command_fence INTEGER NOT NULL,
        created_at INTEGER NOT NULL, evidence TEXT NOT NULL, envelope TEXT NOT NULL
      );
      CREATE TABLE observed_resolutions (
        id TEXT PRIMARY KEY, command_id TEXT NOT NULL REFERENCES mutation_commands(id),
        actor TEXT NOT NULL, case_version INTEGER NOT NULL, command_fence INTEGER NOT NULL,
        created_at INTEGER NOT NULL, disposition TEXT NOT NULL CHECK(disposition IN ('ACKNOWLEDGE_AND_RETAIN_LOCK','AUTHORIZE_LOCK_RELEASE')),
        evidence_ref TEXT NOT NULL, reason_envelope TEXT NOT NULL, UNIQUE(command_id, disposition)
      );
      CREATE TRIGGER observed_lock_release_guard BEFORE UPDATE OF lock_released ON mutation_commands
        WHEN NEW.lock_released=1 AND (OLD.lock_released=1 OR NEW.status<>'OBSERVED' OR NOT EXISTS (
          SELECT 1 FROM observed_resolutions WHERE command_id=NEW.id AND disposition='AUTHORIZE_LOCK_RELEASE'))
        BEGIN SELECT RAISE(ABORT, 'Observed release requires audit'); END;
    `)
    sql.exec(`
      CREATE TABLE recovery_conversations (
        id TEXT PRIMARY KEY NOT NULL REFERENCES conversations(id),
        awb TEXT NOT NULL UNIQUE REFERENCES shipments(awb),
        reason TEXT NOT NULL,
        locale TEXT NOT NULL,
        script TEXT NOT NULL DEFAULT 'unknown',
        revision INTEGER NOT NULL DEFAULT 0,
        draft TEXT NOT NULL DEFAULT '{}',
        proposal_id TEXT REFERENCES action_proposals(id),
        command_id TEXT REFERENCES mutation_commands(id),
        reminder_at INTEGER,
        close_at INTEGER,
        escalation TEXT,
        unclear_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX recovery_reminders_due ON recovery_conversations(reminder_at) WHERE reminder_at IS NOT NULL;
      CREATE INDEX recovery_closures_due ON recovery_conversations(close_at) WHERE close_at IS NOT NULL;
      CREATE TABLE recovery_turns (
        conversation_id TEXT NOT NULL REFERENCES recovery_conversations(id),
        message_id TEXT NOT NULL,
        locale TEXT NOT NULL,
        reply TEXT,
        proposal_id TEXT REFERENCES action_proposals(id),
        created_at INTEGER NOT NULL,
        PRIMARY KEY(conversation_id,message_id)
      );
    `)
    sql.exec('UPDATE schema_version SET version = ? WHERE id = 1', schemaVersion)
  })
}
