# Security Specification — Novak House Cloud Firestore

## 1. Data Invariants
1. **Default-Deny Catch-All**: Any collection not explicitly matched is denied (`allow read, write: if false`).
2. **Verified Identity**: Every authenticated read/write requires `request.auth != null && request.auth.token.email_verified == true`.
3. **Coordinator Secret Isolation (`/workspace_secrets/house_key`)**: Only active Housing Coordinators can read, view, copy, or rotate the House Key. Unprivileged users and residents can never query or read `/workspace_secrets/*`.
4. **House Key Staff Onboarding Gate**: A newly signed-in user claiming a Staff role in `/uid_roles/{uid}` MUST prove possession of the current House Key via rule-side `get(/databases/$(database)/documents/workspace_secrets/house_key).data.key`, or match a coordinator-issued invite in `/account_invites/{emailLower}`. Residents cannot self-escalate into Staff without the House Key.
5. **Resident Portal Isolation**: Residents can read and act ONLY on records where `resource.data.residentId == myResidentId()` (their own invoices, contracts, welcome letters, meeting lists, saved guests, and visitor requests) and can never list other residents' PII, rent ledgers, or staff accounts.
6. **House Manager Scoping**: House Managers can access ONLY their assigned `houseNumber` on house-scoped collections, cannot view `/accounts`, cannot modify `/workspace_secrets/house_key`, and cannot bypass Coordinator-only administrative actions.
7. **Append-Only Audit Log**: `/audit_log/*` documents are immutable once created (`allow update, delete: if false`).

## 2. Dirty Dozen Adversarial Payloads (Must Return `PERMISSION_DENIED`)
1. Unauthenticated read on `/workspace_secrets/house_key` -> DENIED.
2. Authenticated resident reading `/workspace_secrets/house_key` -> DENIED.
3. Authenticated resident listing `/accounts` or reading another user's `/accounts/{id}` -> DENIED.
4. Resident self-creating `/uid_roles/{uid}` with `role: "Housing coordinator"` and an invalid or missing `houseKeyInput` -> DENIED.
5. Signed-in user creating `/uid_roles/{otherUid}` with another user's `uid` -> DENIED.
6. Signed-in user creating `/uid_roles/{uid}` with spoofed `email` not equal to `request.auth.token.email` -> DENIED.
7. Resident reading `/ledger_months/2026-01` -> DENIED.
8. Resident listing `/invoices` without filtering `residentId == myResidentId()` or reading a different resident's invoice -> DENIED.
9. House Manager for House 1 reading or editing House 4 resident or invoice -> DENIED.
10. Signed-in user modifying or deleting an existing `/audit_log/{id}` entry -> DENIED.
11. Unverified email (`email_verified == false`) attempting to write to `/residents/{id}` -> DENIED.
12. Shadow-field injection on `/uid_roles/{uid}` (extra unexpected keys or >200 char email/key) -> DENIED.
