# Security Specification — GURU ADMIN PRO

## 1. Data Invariants
1. Every document ID path variable must match `^[a-zA-Z0-9_\\-]+$` and have length `<= 128`.
2. Unauthenticated or unverified (`email_verified != true`) requests cannot read or write any school records.
3. Users cannot self-assign `role: 'admin'` or self-approve `status: 'active'` without a matching active Admin-created `/schoolUsers` record matching their verified email.
4. Every mutable document includes `ownerId == request.auth.uid` on creation, and `ownerId` is immutable on update.
5. All string fields enforce explicit `.size()` bounds; arrays (`subjects`) enforce `.size() <= 150` and element type checks; no shadow fields are permitted (`hasOnly`).
6. PII collections (`/users`, `/schoolUsers`) isolate reads strictly to `isOwner()` / verified email match / `isAdmin()`; list queries enforce `resource.data` filters.
7. Timestamps (`createdAt`, `updatedAt`) on Firestore writes must equal `request.time`.
8. Password hashes and salts (`passwordHash`, `passwordSalt`) are never persisted to Firestore.

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read on `/students/{id}`.
2. Unverified email (`email_verified: false`) attempting write on `/attendance/{id}`.
3. Self-escalation: User creating `/users/{uid}` with `role: 'admin'`.
4. Shadow field injection: Writing `{ ..., isVerified: true }` on `/teachers/{id}`.
5. ID poisoning: Writing document ID with > 128 characters or invalid characters (`../hack`).
6. Oversized string DoS: Writing 50KB string into `student.fullName` or >150 items into `school.subjects`.
7. Ownership spoofing: Creating a `/lessonDocuments/{id}` with `ownerId: 'other-uid'`.
8. Immutable hijack: Updating `ownerId` on an existing `/grades/{id}`.
9. Non-admin updating `/schools/{id}` identity, `invitationCode`, or `gradingFormula`.
10. Non-admin deleting `/students/{id}` or `/teachers/{id}` or `/waliKelasHistory/{id}`.
11. Timestamp spoofing: Setting `updatedAt` to a past/future client timestamp instead of `request.time`.
12. Blanket list scraping of `/users` or `/schoolUsers` by a non-admin user.
