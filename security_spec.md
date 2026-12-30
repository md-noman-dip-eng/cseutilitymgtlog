# SUMS – Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Verified Identity Gate**: Every protected collection requires `request.auth != null && request.auth.token.email_verified == true`.
2. **Invite-Only Registration**: Only the bootstrapped Admin (`muhammadnoman1844@gmail.com`, verified email) or a verified user with an active, unclaimed `invites/{inviteId}` matching their exact lowercase email can create a `users/{uid}` profile. Users cannot self-assign `admin` or `operator` roles.
3. **Atomic Invite Claiming**: Creating a non-bootstrap `users/{uid}` document requires `getAfter(/databases/$(database)/documents/invites/$(inviteId)).data.claimedBy == request.auth.uid` and `claimed == true`, preventing invite replay.
4. **Role-Tiered Enforcement**:
   - `viewer`: read-only access to `substations`, `utility_records`, `generator_logs`, and their own `users/{uid}` document.
   - `operator`: viewer access plus `create` and `update` on `substations`, `utility_records`, and `generator_logs` (no `delete`, no access to `invites`, `users` list, or `audit_logs`).
   - `admin`: full access across all collections, including deleting records, managing invites/roles/status, approving/rejecting access requests, and reading `audit_logs`.
5. **Orphan Prevention**: Every `utility_records` and `generator_logs` creation must pass `exists(/databases/$(database)/documents/substations/$(incoming().substationId))`.
6. **PII Isolation**: Only `admin` may `list` `users` or `access_requests` (non-admins can only `get` their own document).
7. **Immutable Audit Trail**: `audit_logs` allows `create` by active staff for their own `actorUid`, `read` by `admin` only, and denies all `update`/`delete`.
8. **Strict Timestamps & Schema**: All `createdAt` / `updatedAt` fields must equal `request.time`; all strings carry explicit `.size()` bounds; all writes enforce exact allowed/required keys and `affectedKeys().hasOnly(...)` on update.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unverified Admin Spoof**: `{ token: { email: "muhammadnoman1844@gmail.com", email_verified: false } }` reading `/utility_records`.
2. **Self-Assigned Admin Registration**: New user creating `/users/{uid}` with `{ role: "admin", inviteId: "fake-id" }` without a matching invite.
3. **Role Escalation via Profile Update**: Active `viewer` updating `/users/{uid}` with `{ role: "admin" }`.
4. **Invite Replay Attack**: Second user attempting to claim `/invites/{inviteId}` where `claimed == true` or `active == false`.
5. **Viewer Writing Utility Record**: Active `viewer` creating a document in `/utility_records`.
6. **Operator Deleting Generator Log**: Active `operator` deleting `/generator_logs/{logId}`.
7. **Shadow Field Injection**: `operator` creating `/utility_records/{id}` with extra field `{ isApproved: true }`.
8. **Orphaned Utility Record**: `operator` creating `/utility_records/{id}` with non-existent `substationId: "ghost-sub-999"`.
9. **Identity Spoofing on Record Create**: `operator` creating `/generator_logs/{id}` with `operatorUid: "another-user-uid"`.
10. **Client Timestamp Forgery**: `operator` creating `/utility_records/{id}` with hardcoded past `createdAt`.
11. **Value Poisoning / Out-of-Range Telemetry**: `operator` updating `/utility_records/{id}` with `powerFactor: 99` or 20KB `notes`.
12. **PII Directory Scraping**: Active `operator` or `viewer` running `list` on `/users` or `/audit_logs`.
