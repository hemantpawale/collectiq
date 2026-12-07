import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { mockDb } from '../data/mockDb.ts';
import { Role, SafeUser, User } from '../types.ts';

export const JWT_SECRET = process.env.JWT_SECRET || 'collectiq-dev-secret-change-in-prod';
export const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '8h';

export interface AuthPayload {
  sub: string;
  email: string;
  role: Role;
  name: string;
  agencyId?: string | null;
  credAt?: string | null;
}

export function isSuperAdminRole(role?: Role): boolean {
  return role === 'Super Admin';
}

export function isAgencyAdminRole(role?: Role): boolean {
  return role === 'Agency Admin' || role === 'Admin';
}

export function getScopedAgencyId(req: AuthedRequest): string | null {
  return req.user?.role === 'Super Admin' ? null : (req.user?.agencyId || 'ag-1');
}

export function canUserUploadOrDelete(user?: User | null): boolean {
  if (!user) return false;
  if (
    user.role === 'Super Admin' ||
    user.role === 'Agency Admin' ||
    user.role === 'Admin' ||
    user.role === 'Manager'
  ) {
    return true;
  }
  return user.canUploadAndDelete !== false;
}

export interface AuthedRequest extends Request {
  user?: AuthPayload;
}

export function resolveAgencySubscriptionStatus(agencyId?: string | null): 'pending' | 'active' | 'suspended' {
  if (!agencyId) return 'active';
  const agency = mockDb.agencies.find((a) => a.id === agencyId);
  if (!agency) return 'pending';
  if (agency.subscriptionStatus) return agency.subscriptionStatus;
  const sub = mockDb.agencySubscriptions.find((s) => s.agencyId === agencyId);
  if (!sub) return 'pending';
  return sub.subscriptionStatus === 'suspended' ? 'suspended' : 'active';
}

export function toSafeUser(user: User): SafeUser {
  const { passwordHash: _, ...rest } = user;
  const safe: SafeUser = { ...rest };
  if (user.role !== 'Super Admin') {
    const activeDid = mockDb.assignedNumbers.find(
      (n) =>
        n.assignedUserId === user.id &&
        n.agencyId === user.agencyId &&
        n.status === 'active',
    );
    safe.assignedMobileNumber = activeDid?.phoneNumber;
    safe.subscriptionStatus = resolveAgencySubscriptionStatus(user.agencyId);
  } else {
    safe.subscriptionStatus = 'active';
  }
  safe.toursDisabled = Boolean(user.toursDisabled);
  safe.canUploadAndDelete = canUserUploadOrDelete(user);
  return safe;
}

export function sanitizeString(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[<>]/g, '').trim();
}

export function authenticate(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = authHeader.slice(7);
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as AuthPayload;
    const user = mockDb.users.find((u) => u.id === decoded.sub);
    if (!user || !user.active) {
      res.status(401).json({ error: 'Account is inactive or not found' });
      return;
    }
    if (user.credentialsUpdatedAt && decoded.credAt !== user.credentialsUpdatedAt) {
      res.status(401).json({ error: 'Session invalidated after credential update. Please sign in again.' });
      return;
    }
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requireActiveSubscription(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.user.role === 'Super Admin' || !req.user.agencyId) {
    next();
    return;
  }
  const status = resolveAgencySubscriptionStatus(req.user.agencyId);
  if (status !== 'active') {
    res.status(403).json({
      error: 'Active subscription required before accessing workspace endpoints.',
      code: 'SUBSCRIPTION_REQUIRED',
      subscriptionStatus: status,
    });
    return;
  }
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const effectiveMatch =
      roles.includes(req.user.role) ||
      (req.user.role === 'Agency Admin' && roles.includes('Admin'));
    if (req.user.role !== 'Super Admin' && !effectiveMatch) {
      res.status(403).json({ error: `Requires role: ${roles.join(' or ')}` });
      return;
    }
    next();
  };
}
