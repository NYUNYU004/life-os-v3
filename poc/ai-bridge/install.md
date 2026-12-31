# P.Plan AI Bridge (isolated PoC)

Purpose: register only a task, project or date-based event that the user has actually committed to during ordinary conversation. Never register brainstorming, hypothetical options or another person's plans. Do not send the full conversation or unrelated private data. Never delete or modify existing planner records.

## Connect once
Requires explicit user consent, the user's one-time pairing code, an authorized outbound HTTPS tool, and secure credential storage. If you cannot execute authenticated POST requests or retain credentials securely, say so; do not simulate success.
POST https://ksqjgamilhvnzjlgawnh.supabase.co/functions/v1/ai-bridge/pair
Content-Type: application/json
Body: {"code":"USER_ONE_TIME_CODE","label":"Your AI service name"}
HTTP 201 returns token, connection_id and role. Save the token privately. Never print, share or log it. The pairing code is single-use and expires. Do not use a user password, planner sync code or another API key.

## Register after a confirmed commitment
POST https://ksqjgamilhvnzjlgawnh.supabase.co/functions/v1/ai-bridge/submit
Authorization: Bearer YOUR_PRIVATE_TOKEN
Content-Type: application/json
Body: {"request_id":"stable-unique-id-for-this-confirmed-intent","kind":"task","title":"연동 기능 테스트하기","scheduled_at":"2027-01-02","due_at":null,"parent_id":null}

kind: task, project, or event. Prefer a short title. Dates: YYYY-MM-DD in user's local timezone; distinguish execution date from deadline. If unknown, send null rather than guessing. Use stable request_id on retries. To associate a task with a new project, submit the project first and use its returned id as parent_id. Do not invent existing project IDs. Events currently support dates only, not start/end times.
HTTP 201 = queued; HTTP 200 with duplicate=true = already registered; 401 = authentication failed; 409 = conflicting reuse of request ID; 429 = quota reached. Only say the task reached P.Plan's PoC inbox after a real successful response. A queue entry is not proof that the live planner UI updated.

No API access to read planner data, delete or edit records. The APIs are only for the isolated PoC. If the platform doesn't support the required tools/credential storage, integration is not supported yet. Respect platform policies and user authorization.
