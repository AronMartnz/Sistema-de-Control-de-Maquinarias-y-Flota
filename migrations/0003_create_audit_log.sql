CREATE TABLE IF NOT EXISTS corssen_audit_log (
    id TEXT PRIMARY KEY,
    actor TEXT NOT NULL,
    actor_name TEXT,
    role TEXT,
    module_key TEXT NOT NULL,
    module_name TEXT NOT NULL,
    record_id TEXT NOT NULL,
    action TEXT NOT NULL,
    changed_fields_json TEXT NOT NULL,
    before_json TEXT,
    after_json TEXT,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_corssen_audit_created ON corssen_audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_corssen_audit_module ON corssen_audit_log(module_key, record_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_corssen_audit_role ON corssen_audit_log(role, created_at DESC);
