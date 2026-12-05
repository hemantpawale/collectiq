import { mockDb } from '../data/mockDb.ts';
import { AuthPayload, isAgencyAdminRole, isSuperAdminRole } from '../middleware/auth.ts';
import { normalizeToE164 } from './phone.ts';
import { TelephonyCallRecord } from './types.ts';

/**
 * Enforces multi-tenant RBAC scoping for call logs, calling reports, and call recordings.
 * - Super Admin: full access across all agencies.
 * - Agency Admin (or Admin): scoped strictly to calls matching their own agencyId.
 * - Employee / Agent / FOS / Manager: scoped strictly to their own userId / assigned number.
 */
export function canAccessCallRecord(
  userPayload: AuthPayload | undefined,
  call: TelephonyCallRecord,
): boolean {
  if (!userPayload) return false;
  if (isSuperAdminRole(userPayload.role)) return true;

  const userRecord = mockDb.users.find((u) => u.id === userPayload.sub);
  const userAgencyId = userRecord?.agencyId ?? userPayload.agencyId ?? null;

  if (isAgencyAdminRole(userPayload.role)) {
    if (!userAgencyId) return false;
    if (call.agencyId) {
      return call.agencyId === userAgencyId;
    }
    const callUserId = call.userId || call.agentId;
    if (callUserId) {
      const owner = mockDb.users.find((u) => u.id === callUserId);
      return owner?.agencyId === userAgencyId;
    }
    const agencyNumbers = new Set(
      mockDb.assignedNumbers
        .filter((n) => n.agencyId === userAgencyId)
        .map((n) => normalizeToE164(n.phoneNumber))
        .filter(Boolean),
    );
    const fromNorm = normalizeToE164(call.from);
    const toNorm = normalizeToE164(call.to);
    const matchesAgencyNumber = (num: string | null) => {
      if (!num || !agencyNumbers.has(num)) return false;
      const otherAgencyCount = new Set(
        mockDb.assignedNumbers
          .filter((n) => normalizeToE164(n.phoneNumber) === num && n.status === 'active')
          .map((n) => n.agencyId),
      ).size;
      return otherAgencyCount <= 1;
    };
    return matchesAgencyNumber(fromNorm) || matchesAgencyNumber(toNorm);
  }

  // Employee / Agent / FOS / Manager: strictly own calls
  if (call.agencyId && userAgencyId && call.agencyId !== userAgencyId) {
    return false;
  }
  if (call.userId || call.agentId) {
    return call.userId === userPayload.sub || call.agentId === userPayload.sub;
  }

  const assignedRecord = mockDb.assignedNumbers.find(
    (n) => n.assignedUserId === userPayload.sub && n.status === 'active',
  );
  const assignedNumber = assignedRecord?.phoneNumber
    ? normalizeToE164(assignedRecord.phoneNumber)
    : userRecord?.assignedMobileNumber
      ? normalizeToE164(userRecord.assignedMobileNumber)
      : null;

  if (assignedNumber) {
    const activeAssignees = mockDb.assignedNumbers.filter(
      (n) => normalizeToE164(n.phoneNumber) === assignedNumber && n.status === 'active',
    ).length;
    if (activeAssignees <= 1) {
      const fromNorm = normalizeToE164(call.from);
      const toNorm = normalizeToE164(call.to);
      if (fromNorm === assignedNumber || toNorm === assignedNumber) return true;
    }
  }
  return false;
}
