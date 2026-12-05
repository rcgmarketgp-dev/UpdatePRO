# Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. Every document in `/machines`, `/machines/{machineId}/photos`, `/customers`, `/reminders`, `/baleSubscribers`, `/baleMessages`, `/baleSendHistory`, and `/activityLogs` MUST store `ownerId == request.auth.uid` on creation, and `ownerId` and `createdAt` are immutable thereafter.
2. Only email-verified authenticated users (`request.auth != null && request.auth.token.email_verified == true`) may read or write any workspace document.
3. User PII (`email`, `contactPhone`, `contactAddress`) is isolated inside `/users/{userId}/private/profile`, and custom workspace metadata (`fields`, `presets`, `statuses`, `cardDisplayConfig`, `customLogoDataUrl`) is isolated inside `/users/{userId}/private/workspace`, strictly restricted to `request.auth.uid == userId`.
4. All document IDs (`machineId`, `photoId`, `customerId`, `reminderId`, `subscriberId`, `messageId`, `historyId`, `logId`, `userId`) must match `^[a-zA-Z0-9_\-]+$` with length `1..128`.
5. Timestamps (`createdAt`, `updatedAt`) MUST equal `request.time` (server timestamps).
6. CRM customer leads (`won`, `lost`) and `sold` machines enforce terminal-state locking for non-admin updates.
7. Every `create` validates exact required and allowed keys (`hasAll` + `hasOnly`), and every `update` starts with `isValid[Entity](incoming())` and explicit action-based `affectedKeys().hasOnly(...)` gates.
8. Every `allow list` validates `resource.data.ownerId == request.auth.uid` (no blanket `isSignedIn()` reads).
9. Send history arrays (`machines` <= 20, `recipients` <= 50) and machine photo blobs (`dataUrl` <= 900,000 bytes) enforce strict bounds and map-element checks (Total Array Guarding) plus PII scoping.

## 2. "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Machine Read**: Unauthenticated `getDoc(/machines/rcg_1)` -> DENIED.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` creating `/machines/rcg_1` -> DENIED.
3. **OwnerId Spoofing on Create**: User A sets `ownerId: "user_B"` in `/machines/rcg_1` -> DENIED.
4. **Shadow Ghost Field Injection**: User A creates `/machines/rcg_1` with extra `isAdmin: true` -> DENIED (`hasOnly`).
5. **Client-Forged Timestamp**: User A creates `/customers/cust_1` with client Date instead of `request.time` -> DENIED.
6. **Cross-User CRM PII Read/List**: User B calls `getDocs(/customers)` or `getDoc(/customers/cust_owned_by_A)` -> DENIED.
7. **PII Leak on `/users/{userId}`**: User A attempts to write `email` or `phone` into public `/users/userA` or User B attempts to read `/users/userA/private/profile` -> DENIED.
8. **ID Poisoning**: Creating `/machines/bad$id..with..chars` or >128 char ID -> DENIED (`isValidId`).
9. **Resource Exhaustion / Giant String**: Updating `/machines/rcg_1` with `notes` of 10,000 chars (>4000 limit) -> DENIED.
10. **Role Self-Escalation**: User A writes `role: "admin"` on `/users/userA` or writes `/admins/userA` -> DENIED.
11. **Terminal State Mutation**: Non-admin user attempts to revert a `sold` machine back to `overhauling` or a `won` customer back to `new` -> DENIED.
12. **Orphaned Reminder**: Creating `/reminders/rem_1` referencing a non-existent `machineId` (`missing_machine`) -> DENIED (`exists(...)`).
