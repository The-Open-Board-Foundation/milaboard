# Persistence

The SQLite schema is created directly from `src/backend/database/schema.js`. This early-development project intentionally has no migration or legacy backfill layer.

The backend separates transport, service, and repository responsibilities. Board item ordering is stored explicitly. Ownership is always scoped by user id, and account deletion relies on foreign-key cascades.

Frontend saves are debounced, serialized, and coalesced by board id. Failed snapshots may be retried only if a newer snapshot for the same board has not already been queued.
