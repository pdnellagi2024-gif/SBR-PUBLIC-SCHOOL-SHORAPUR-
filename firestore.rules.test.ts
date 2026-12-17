/**
 * Phase 0 Security Test Specification for SBR Public School Firestore Rules.
 * Verifies all 12 "Dirty Dozen" adversarial payloads against firestore.rules.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  actor: 'unauthenticated' | 'nonAdmin' | 'unverifiedAdmin' | 'admin';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_SECURITY_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated PII read on schoolSnapshots',
    actor: 'unauthenticated',
    operation: 'get',
    path: '/schoolSnapshots/students_0',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Non-admin authenticated read on feePayments',
    actor: 'nonAdmin',
    operation: 'get',
    path: '/feePayments/TXN-001',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Email spoofing with email_verified=false',
    actor: 'unverifiedAdmin',
    operation: 'get',
    path: '/schoolSnapshots/meta',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Non-admin self-escalation to /admins',
    actor: 'nonAdmin',
    operation: 'create',
    path: '/admins/attacker_uid',
    payload: { uid: 'attacker_uid', email: 'attacker@example.com', role: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow field injection on FeeAccount',
    actor: 'admin',
    operation: 'create',
    path: '/feeAccounts/1_2026-2027',
    payload: {
      studentId: 1,
      studentCode: 'SBR-C1-01',
      studentName: 'Test Student',
      className: 'Class 1-A',
      academicYear: '2026-2027',
      totalAnnualFee: 15000,
      totalPaid: 0,
      pendingBalance: 15000,
      feeStatus: 'Pending',
      ownerUid: 'admin_uid',
      isVerified: true, // Ghost shadow field
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Negative amount poisoning on FeePayment',
    actor: 'admin',
    operation: 'create',
    path: '/feePayments/TXN-NEG',
    payload: {
      paymentId: 1,
      transactionUid: 'TXN-NEG',
      receiptNo: 'SBR-RCP-2026-0001',
      studentId: 1,
      studentCode: 'SBR-C1-01',
      studentName: 'Test Student',
      classId: 1,
      academicYear: '2026-2027',
      feeCategory: 'Tuition Fee',
      amount: -5000,
      paymentDate: '2026-12-08',
      paymentMode: 'Cash',
      ownerUid: 'admin_uid',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Historical FeePayment tampering via update',
    actor: 'admin',
    operation: 'update',
    path: '/feePayments/TXN-001',
    payload: { amount: 1 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Client-forged createdAt timestamp',
    actor: 'admin',
    operation: 'create',
    path: '/publicSchoolMeta/config',
    payload: {
      schoolName: 'SBR PUBLIC SCHOOL',
      revision: 1,
      ownerUid: 'admin_uid',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Path ID poisoning (>128 chars)',
    actor: 'admin',
    operation: 'create',
    path: `/schoolSnapshots/${'a'.repeat(160)}`,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Unbounded records array (>80 items) in schoolSnapshots',
    actor: 'admin',
    operation: 'create',
    path: '/schoolSnapshots/students_0',
    payload: {
      tableName: 'students',
      chunkIndex: 0,
      totalChunks: 1,
      revision: 1,
      recordCount: 100,
      records: Array.from({ length: 100 }, (_, i) => ({ id: i + 1 })),
      checksum: 'abc',
      ownerUid: 'admin_uid',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Immutable studentId/createdAt overwrite on FeeAccount update',
    actor: 'admin',
    operation: 'update',
    path: '/feeAccounts/1_2026-2027',
    payload: { studentId: 999 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Owner UID spoofing on SchoolSnapshotChunk',
    actor: 'admin',
    operation: 'create',
    path: '/schoolSnapshots/meta',
    payload: {
      tableName: 'meta',
      chunkIndex: 0,
      totalChunks: 1,
      revision: 1,
      recordCount: 1,
      records: [{ revision: 1 }],
      checksum: 'abc',
      ownerUid: 'other_user_uid',
    },
    expected: 'PERMISSION_DENIED',
  },
];
