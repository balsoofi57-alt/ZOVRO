# ZOVRO passwordless staging checklist
This patch is inert in the running application. It does not configure Twilio, enable routes, or send SMS.
1. Use an isolated ZOVRO staging service and database, not an existing production service or Slotly.
2. Configure a dedicated Twilio Verify service for ZOVRO login with six-digit codes and scoped API credentials in the staging secret store only.
3. Connect the HTTP routes, Verify adapter, and session factory through the included SQLite staging challenge store on a dedicated persistent volume (single instance). Bind an opaque challenge to the Verify SID, eligible account ID, normalized phone, login purpose, and expiry. Atomically claim attempts and consume successful checks, including under concurrent requests. Do not accept client-supplied verification receipts.
4. Apply bounded per-phone and trusted-IP rate limits and a staging recipient allowlist. Use only consented synthetic accounts with approved test phones. Do not return account eligibility or provider debug details.
5. Run one authorized delivery on a test handset, verify the existing account and role, confirm that re-use fails, and test legacy login before considering activation. Provider API acceptance is not proof of handset delivery.

## Run the local preview
From this review branch with Node.js 22.13 or later:
```sh
node scripts/passwordless-preview.js
node --test scripts/passwordless-*.test.js
```
The preview opens a loopback-only HTTP server on an ephemeral port, uses in-memory stores and a synthetic provider, tests one successful session plus wrong-code and reuse rejection, and exits. It cannot send SMS or connect to customer data. Optional `--serve` keeps only the same local fixture running for manual testing. It is not a deployable handset test or a production server.
