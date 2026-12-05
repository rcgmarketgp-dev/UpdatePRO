/**
 * Phase 0 Dirty Dozen Security Rule Verification Spec
 * Maps each of the 12 adversarial payloads against Firestore rules expectations.
 */
export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Unauthenticated machine read', path: '/machines/rcg_1', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unverified email machine create', path: '/machines/rcg_1', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'OwnerId spoofing on create', path: '/machines/rcg_1', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Shadow field injection (hasOnly guard)', path: '/machines/rcg_1', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Client-forged createdAt timestamp', path: '/customers/cust_1', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Cross-user CRM PII read/list', path: '/customers/cust_1', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Private profile PII read by non-owner', path: '/users/u1/private/profile', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'ID poisoning (>128 chars or invalid chars)', path: '/machines/invalid$id', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Oversized notes string (>4000 chars)', path: '/machines/rcg_1', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Self-escalation on /admins/{uid}', path: '/admins/u1', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Terminal state override on sold/won by non-admin', path: '/customers/cust_won', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Orphaned reminder referencing missing machine', path: '/reminders/rem_1', expected: 'PERMISSION_DENIED' },
] as const;
