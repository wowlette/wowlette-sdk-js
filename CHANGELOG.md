# Changelog

## 0.1.0

First release.

- `Wowlette` client with `sms`, `loyalty` and `wallet` resources covering every endpoint of the three public APIs.
- Typed requests and responses generated from the published OpenAPI documents.
- Retries with backoff for GET requests and idempotent sends; automatic `Idempotency-Key` on SMS sends.
- `WowletteError` with a stable `code`, `field`, `requestId` and `retryAfterMs`, whichever API the error came from.
- `countSegments`, `toPlainCharacters` and `canBecomePlain`: the SMS part counter the API bills with.
- ESM and CommonJS builds, Node 18+.
