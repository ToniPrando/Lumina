# Security Specification & Invariants

## 1. Data Invariants
1. **Strict Ownership**: Every document in `users`, `schools`, `classrooms`, `students`, and `transactions` belongs exclusively to the authenticated, email-verified user matching `ownerId == request.auth.uid`.
2. **Relational Integrity (Parent Existence)**:
   - A `Classroom` cannot be created without an existing `School` whose `ownerId == request.auth.uid`.
   - A `Student` cannot be created without an existing `School` and `Classroom` whose `ownerId == request.auth.uid` and `classroom.schoolId == student.schoolId`.
   - When a `Transaction` includes a non-empty `schoolId`, that `School` must exist and belong to `request.auth.uid`.
3. **Immutable Ownership & Timestamps**:
   - `ownerId` and `createdAt` can never be changed after creation.
   - `schoolId` on `Classroom` and `Student` cannot be reassigned to another school after creation.
   - `createdAt` must equal `request.time` on creation; `updatedAt` must equal `request.time` on creation and update.
4. **Strict Payload Boundaries**:
   - All document IDs match `^[a-zA-Z0-9_-]+$` and length `<= 128`.
   - Every string field enforces explicit `.size()` bounds; every enum field restricts values to the blueprint allowlist.
   - Extra/shadow fields are rejected via `keys().hasAll(...)` + `keys().hasOnly(...)` and action-scoped `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on School Create**: Creating a school with `ownerId: "victim_uid"` while authenticated as `"attacker_uid"` -> `PERMISSION_DENIED`.
2. **Unverified Email Bypass**: Attempting any read or write with `email_verified: false` -> `PERMISSION_DENIED`.
3. **Shadow Field Injection**: Creating a student with an extra `{ isAdmin: true }` or `{ discountOverride: 999 }` field -> `PERMISSION_DENIED`.
4. **Orphan Classroom Creation**: Creating a classroom pointing to a non-existent `schoolId: "missing_school"` -> `PERMISSION_DENIED`.
5. **Cross-Tenant Classroom Hijack**: Creating a classroom pointing to another user's `schoolId` -> `PERMISSION_DENIED`.
6. **Cross-School Student Mismatch**: Creating a student with `schoolId: "school_A"` and `classroomId: "class_in_school_B"` -> `PERMISSION_DENIED`.
7. **ID Poisoning**: Creating a document with a 300-character ID or invalid characters (`../hack`) -> `PERMISSION_DENIED`.
8. **Blanket List Scraping**: Listing `students` without filtering by `where('ownerId', '==', uid)` -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Creating a transaction with `createdAt: "2020-01-01T00:00:00Z"` instead of server timestamp -> `PERMISSION_DENIED`.
10. **Owner Reassignment on Update**: Updating an existing school to change `ownerId` -> `PERMISSION_DENIED`.
11. **Negative / Overflow Amount**: Creating a transaction with `amount: -500` or `amount: 0` -> `PERMISSION_DENIED`.
12. **Invalid Enum Value**: Setting student `packageType: "vip_unlimited"` or `paymentStatus: "free"` -> `PERMISSION_DENIED`.
