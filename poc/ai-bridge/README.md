# AI Bridge — PoC only
Isolated Supabase project in P.Plan organization. Production daily-memo, main branch, current UI and sync code remain unchanged. Backend stores append-only structured intent records; it never overwrites the existing last-write-wins state document.

- schema.sql: private tenant/workspace, one-time hashed pair codes, role-scoped hashed tokens, inbox and request idempotency; deny direct anonymous/authenticated RPC access.
- edge.ts: public HTTPS health/install plus authenticated API, deployed with JWT verification off because custom bearer auth is inside the function; service key stays server side.
- install.md: external assistants' instructions.
- import.mjs: isolated proof of mapping inbox items to current store.js, using deterministic IDs and existing item, node and parent-child functions.
- test.sql: SQL integration test inside rolled-back transaction; live-test.mjs: real HTTPS test plus existing store tests. Before running live-test, an administrator must create separate test workspaces and four random single-use pair codes (agent, agent2, planner, other), with SHA-256 hashes and short expiry; use /tmp/pplan-poc-codes.json with mode 0600. Revoke test connections afterward. No actual tokens are included.

## Limitations / next
This is not yet connected to the deployed P.Plan UI. No account login, no production workspaces, no existing project lookup, no time-of-day or recurring schedule fields, no update/delete API, no MCP transport yet. Exact normalized kind/title/dates/parent are deduped indefinitely for this PoC, even across agents; intentional duplicate and undone/deleted tasks need a tombstone/receipt model for production. Current adapter is a synthetic single-writer test: production needs durable receipt/cursor persistence tied to successful state save, coordination of multiple tabs/devices, and explicit account mapping. Never use existing sync links as pairing codes. Add origin-restricted CORS before a separate-origin browser client. Actual external Pickle/Muse/ChatGPT/Claude connection must be tested in that service; a simulated HTTP client is not proof of conversation-triggered integration. 
