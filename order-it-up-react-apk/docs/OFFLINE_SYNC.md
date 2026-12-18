# Offline Storage & Synchronization

## Connectivity Priority

1. **Cloud API (`CLOUD_API_BASE`)**: Primary backend when `GET /health` succeeds (works over Wi-Fi, broadband, or mobile data/hotspot).
2. **Android Standalone SQLite**: When internet / Cloud API is unreachable, the app automatically switches to offline mode, persists mutations atomically to `order_it_up_android.db` + `sync_outbox`, and auto-syncs to Cloud once connectivity returns.

## Transactional Outbox & Retention

- `enqueueOutboxInTransaction` writes business records and the `sync_outbox` row (with `idempotency_key`) in one SQLite transaction.
- `synchronizeAndroidOutbox` replays due events with `Idempotency-Key` headers, exponential backoff on transient failures, and conflict detection on HTTP 409/422.
- **Data Retention**: Synced business tables (`orders`, `order_items`, `payments`, `categories`, `products`, `tables_cache`, `customers_cache`) are **never** wiped after sync. Only `delivered` rows in `sync_outbox` older than 7 days are pruned.
