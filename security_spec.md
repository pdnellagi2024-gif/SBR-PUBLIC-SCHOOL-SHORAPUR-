# SBR Public School — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Master Admin Gate & PII Isolation**: All student, staff, attendance, exam, result, and fee collections (`/schoolSnapshots`, `/feeAccounts`, `/feePayments`, `/admins`) contain sensitive school PII and financial records. Reads (`get`, `list`) and writes (`create`, `update`, `delete`) are strictly restricted to verified School Administrators (`request.auth != null && request.auth.token.email_verified == true` and either bootstrapped admin `pdnellagi2024@gmail.com` or an existing `/admins/{uid}` record).
2. **Immutable Fee Ledger**: `/feePayments/{paymentId}` records are append-only financial transactions (`amount > 0`, valid `paymentMode`, valid `transactionUid` & `receiptNo`). Client updates to historical payments are strictly forbidden (`allow update: if false;`) to prevent tampering; only an admin may delete an erroneous entry (which triggers atomic recalculation).
3. **Strict Schema & No Shadow Fields**: Every collection enforces `.keys().hasAll(...)` and `.keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update, explicit `.size()` limits on every string and array, non-negative bounds on financial numbers, and `createdAt == request.time` / `updatedAt == request.time`.
4. **Path ID Hardening**: Every single-document operation (`get`, `create`, `update`, `delete`) validates document IDs via `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
5. **Default Deny**: Any path not explicitly matched is denied by `match /{document=**} { allow read, write: if false; }`.

## 2. The "Dirty Dozen" Attack Payloads (All MUST Return PERMISSION_DENIED)
1. **Unauthenticated PII Read**: Unauthenticated `get`/`list` on `/schoolSnapshots/students_0` or `/feeAccounts/1_2026-2027`.
2. **Non-Admin Authenticated PII Read**: Signed-in non-admin user attempts `get` on `/feePayments/TXN-001`.
3. **Email Spoofing Attack**: Token with `email: "pdnellagi2024@gmail.com"` but `email_verified: false` attempts read/write.
4. **Privilege Escalation (Self-Admin Registration)**: Non-admin user attempts `create` on `/admins/{ownUid}` with `{ role: "admin" }`.
5. **Shadow Field Injection on FeeAccount**: Admin sends valid `FeeAccount` payload plus ghost field `{ isVerified: true }`.
6. **Negative Financial Amount Poisoning**: Admin attempts `create` on `/feePayments/TXN-BAD` with `{ amount: -5000 }`.
7. **Historical Payment Mutation**: Admin attempts `update` on `/feePayments/TXN-001` to alter `amount` after receipt issuance.
8. **Client-Forged Timestamp**: Admin sends `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
9. **ID Poisoning Attack**: Attempt `create` at `/schoolSnapshots/${"a".repeat(200)}` or `/feeAccounts/../../etc`.
10. **Unbounded Array / Denial-of-Wallet**: Admin writes `/schoolSnapshots/students_0` with `records.size() > 80`.
11. **Immutable Field Overwrite**: Admin updates `/feeAccounts/1_2026-2027` trying to alter `createdAt` or `studentId` or `ownerUid`.
12. **Owner UID Spoofing**: Admin creates `/schoolSnapshots/meta` with `ownerUid: "someone-else-uid"` instead of `request.auth.uid`.
