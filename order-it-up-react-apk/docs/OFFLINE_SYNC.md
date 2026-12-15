# Offline Storage & Synchronization

## Connectivity Priority

1. **Cloud API (`CLOUD_API_BASE`)**: Primary backend when `GET /health` succeeds.
2. **Paired Desktop LAN Gateway**: When Cloud is unreachable, checks the Keystore-configured Desktop POS gateway (`GET <gatewayUrl>/api/health`, port `3001`).
3. **Android Standalone SQLite**: When both Cloud and LAN gateway are unreachable, mutations are persisted atomically to `order_it_up_android.db` and queued in `sync_outbox`.

## Transactional Outbox & Retention

- `enqueueOutboxInTransaction` writes business records and the `sync_outbox` row (with `idempotency_key`) in one SQLite transaction.
- `synchronizeAndroidOutbox` replays due events with `Idempotency-Key` headers, exponential backoff on transient failures, and conflict detection on HTTP 409/422.
- **Data Retention**: Synced business tables (`orders`, `order_items`, `payments`, `categories`, `products`, `tables_cache`, `customers_cache`) are **never** wiped after sync. Only `delivered` rows in `sync_outbox` older than 7 days are pruned.
