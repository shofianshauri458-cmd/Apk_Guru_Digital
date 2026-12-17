# Security Specification — GURU ADMIN PRO

## 1. Data Invariants
1. Every document ID must match `^[a-zA-Z0-9_\\-]+$` and have length `<= 128`.
2. Unauthenticated or unverified (`email_verified != true`) requests cannot read or write any school records.
3. Users cannot self-assign `role: 'admin'` or `status: 'active'` on creation; only an authenticated Admin can approve pending users or assign roles.
4. Every mutable document includes `ownerId == request.auth.uid` on creation (unless created by Admin), and `ownerId` and `createdAt` are immutable on update.
5. All string fields enforce explicit `.size()` bounds; no unbounded arrays or shadow fields are permitted (`hasOnly`).
6. List queries enforce `resource.data.ownerId == request.auth.uid` or `isAdmin()` or verified active teacher scope via `isActiveTeacher()`.
7. Timestamps (`createdAt`, `updatedAt`) on Firestore writes must equal `request.time`.

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read on `/students/{id}`.
2. Unverified email (`email_verified: false`) attempting write on `/attendance/{id}`.
3. Self-escalation: User creating `/users/{uid}` with `role: 'admin'`.
4. Shadow field injection: Writing `{ ..., isVerified: true }` on `/teachers/{id}`.
5. ID poisoning: Writing document ID with > 128 characters or invalid characters (`../hack`).
6. Oversized string DoS: Writing 50KB string into `student.fullName`.
7. Ownership spoofing: Creating a `/lessonDocuments/{id}` with `ownerId: 'other-uid'`.
8. Immutable hijack: Updating `ownerId` or `createdAt` on an existing `/grades/{id}`.
9. Non-admin updating `/schools/{id}` identity or grading formula.
10. Non-admin deleting `/students/{id}` or `/teachers/{id}`.
11. Timestamp spoofing: Setting `updatedAt` to a past/future client timestamp instead of `request.time`.
12. Blanket list scraping of `/users` by a non-admin user.
