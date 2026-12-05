import { mockDb } from '../data/mockDb.ts';
import { AuthPayload } from '../middleware/auth.ts';
import { normalizeToE164 } from './phone.ts';
import { TelephonyCallRecord } from './types.ts';

/**
 * Enforces RBAC scoping for call logs, calling reports, and call recordings.
 * Super Admin can access all calls; other roles (including Admin) can only access
 * calls associated with their own user account or their Super Admin-assigned mobile number.
 */
export function canAccessCallRecord(
  userPayload: AuthPayload | undefined,
  call: TelephonyCallRecord,
): boolean {
  if (!userPayload) return false;
  if (userPayload.role === 'Super Admin') return true;

  if (call.agentId && call.agentId === userPayload.sub) return true;

  const userRecord = mockDb.users.find((u) => u.id === userPayload.sub);
  const assignedNumber = userRecord?.assignedMobileNumber
    ? normalizeToE164(userRecord.assignedMobileNumber)
    : null;
  if (assignedNumber) {
    const fromNorm = normalizeToE164(call.from);
    const toNorm = normalizeToE164(call.to);
    if (fromNorm === assignedNumber || toNorm === assignedNumber) return true;
  }
  return false;
}
