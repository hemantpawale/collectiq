import { mockDb } from '../data/mockDb.ts';
import { detectEmergencyOrShortCode, normalizeToE164 } from './phone.ts';
import { telephonyStore } from './store.ts';
import { TelephonyComplianceConfig } from './types.ts';

export function isWithinCallingHours(
  config: TelephonyComplianceConfig,
  now = new Date(),
): { ok: boolean; reason?: string } {
  // Convert to configured timezone (default Asia/Kolkata)
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone || 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  const dateStr = `${get('year')}-${get('month')}-${get('day')}`;
  const timeStr = `${get('hour')}:${get('minute')}`;

  if (config.holidays.includes(dateStr)) {
    return { ok: false, reason: `Today (${dateStr}) is configured as a calling holiday.` };
  }
  if (timeStr < config.callingHoursStart || timeStr > config.callingHoursEnd) {
    return {
      ok: false,
      reason: `Outside allowed calling hours (${config.callingHoursStart}–${config.callingHoursEnd} ${config.timezone}).`,
    };
  }
  return { ok: true };
}

export interface PreCallCheckInput {
  phone: string;
  from?: string;
  accountId?: string;
  agentId?: string;
  agentName?: string;
  userRole?: string;
  agentStatus?: string;
  sipRegistered?: boolean;
  micGranted?: boolean;
  dncOverrideReason?: string;
  dryRun?: boolean;
  now?: Date;
}

export type PreCallCheckCode =
  | 'KILL_SWITCH'
  | 'INVALID_NUMBER'
  | 'EMERGENCY_NUMBER'
  | 'TEST_MODE_BLOCKED'
  | 'ROLE_PERMISSION_DENIED'
  | 'ALLOCATION_REQUIRED'
  | 'AGENT_STATUS'
  | 'MIC_DENIED'
  | 'DNC_WARNING'
  | 'CALLING_HOURS'
  | 'DAILY_ACCOUNT_CAP'
  | 'INSUFFICIENT_BALANCE'
  | 'CONCURRENCY_LIMIT'
  | 'RATE_LIMIT'
  | 'DAILY_ORG_CAP'
  | 'DAILY_AGENT_CAP'
  | 'CALLER_ID_REQUIRED'
  | 'CALLER_ID_INACTIVE'
  | 'SIP_NOT_REGISTERED';

export interface PreCallStepCheck {
  name: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface PreCallCheckResult {
  allowed: boolean;
  reason?: string;
  code?: PreCallCheckCode;
  canOverride?: boolean;
  dncOverridden?: boolean;
  e164?: string;
  checks: PreCallStepCheck[];
}

function getRoleDialPolicy(userRole?: string): { canDial: boolean; freeDial: boolean; isSuperAdmin: boolean } {
  if (!userRole || userRole === 'Super Admin') {
    return { canDial: true, freeDial: true, isSuperAdmin: userRole === 'Super Admin' };
  }
  const configured = telephonyStore.compliance.roleDialPolicy?.[userRole];
  if (configured) {
    return { canDial: configured.canDial, freeDial: configured.freeDial, isSuperAdmin: false };
  }
  if (['Admin', 'Manager', 'Agency Admin', 'Supervisor'].includes(userRole)) {
    return { canDial: true, freeDial: true, isSuperAdmin: false };
  }
  return { canDial: true, freeDial: false, isSuperAdmin: false };
}

export function runPreCallChecks(input: PreCallCheckInput): PreCallCheckResult {
  const checks: PreCallStepCheck[] = [];
  const fail = (
    code: PreCallCheckCode,
    reason: string,
    extra: Partial<PreCallCheckResult> = {},
  ): PreCallCheckResult => ({
    allowed: false,
    code,
    reason,
    checks,
    ...extra,
  });

  if (telephonyStore.compliance.outboundKillSwitch) {
    checks.push({ name: 'Kill Switch', status: 'fail', detail: 'Outbound Kill Switch is enabled by Admin.' });
    return fail('KILL_SWITCH', 'Outbound calling is currently disabled by Admin Kill Switch.');
  }
  checks.push({ name: 'Kill Switch', status: 'pass', detail: 'Outbound calling enabled' });

  // 1. Emergency / short code guard & E.164 normalization
  const emergencyCode = detectEmergencyOrShortCode(input.phone);
  if (emergencyCode) {
    checks.push({ name: 'Number & Safety Check', status: 'fail', detail: `Blocked emergency/short code (${emergencyCode})` });
    return fail(
      'EMERGENCY_NUMBER',
      `Emergency and short service codes (${emergencyCode}) cannot be dialed from Solvance Softphone.`,
    );
  }

  const e164 = normalizeToE164(input.phone);
  if (!e164) {
    checks.push({ name: 'Number & Safety Check', status: 'fail', detail: `Invalid format: "${input.phone}"` });
    return fail(
      'INVALID_NUMBER',
      'Invalid phone number format. Enter a valid 10-digit Indian mobile/landline, 0-prefix, or +91 E.164 number.',
    );
  }
  checks.push({ name: 'Number & Safety Check', status: 'pass', detail: `Normalized to ${e164}` });

  // 2. Dial Mode policy (LIVE allows any valid number; TEST restricts to testAllowList)
  if (telephonyStore.compliance.dialMode === 'test') {
    if (!telephonyStore.compliance.testAllowList.includes(e164)) {
      checks.push({ name: 'Dial Mode Policy', status: 'fail', detail: `TEST mode active and ${e164} is not allow-listed.` });
      return fail(
        'TEST_MODE_BLOCKED',
        'Test Mode is ON: only numbers in the Admin Test Allow-List can be dialed. Switch Telephony Settings to LIVE mode for open dialing.',
        { e164 },
      );
    }
    checks.push({ name: 'Dial Mode Policy', status: 'warn', detail: `TEST mode active (${e164} allowed via testAllowList)` });
  } else {
    checks.push({ name: 'Dial Mode Policy', status: 'pass', detail: 'LIVE mode active (unrestricted valid numbers)' });
  }

  // 3. Role permissions & allocated account check (Super Admin always has free dial)
  const rolePolicy = getRoleDialPolicy(input.userRole);
  if (!rolePolicy.canDial) {
    checks.push({ name: 'Role Dial Permission', status: 'fail', detail: `Role "${input.userRole}" does not have canDial enabled.` });
    return fail('ROLE_PERMISSION_DENIED', 'Your role is not authorized for outbound calling. Contact your Admin.', { e164 });
  }
  if (!rolePolicy.isSuperAdmin && !rolePolicy.freeDial) {
    const allocatedMatch = mockDb.accounts.some((acc) => {
      const assignedToAgent =
        (input.agentId && (acc.agentId === input.agentId || acc.fosId === input.agentId)) ||
        (input.agentName && (acc.agentName === input.agentName || acc.fosName === input.agentName));
      if (!assignedToAgent) return false;
      const phoneMatches = normalizeToE164(acc.phone) === e164 || normalizeToE164(acc.altPhone || '') === e164;
      const accountMatches = Boolean(input.accountId && (acc.id === input.accountId || acc.accountNumber === input.accountId));
      return phoneMatches || accountMatches;
    });
    if (!allocatedMatch) {
      checks.push({
        name: 'Role Dial Permission',
        status: 'fail',
        detail: `Role "${input.userRole}" requires allocated account; ${e164} is not in agent queue.`,
      });
      return fail(
        'ALLOCATION_REQUIRED',
        'This number is not assigned to your queue. Ask your Admin to allocate the account or enable Free Dial for your role.',
        { e164 },
      );
    }
    checks.push({ name: 'Role Dial Permission', status: 'pass', detail: `Allocated account verified for ${input.userRole}` });
  } else {
    checks.push({ name: 'Role Dial Permission', status: 'pass', detail: `${input.userRole || 'Super Admin'} free-dial authorized` });
  }

  // 4. DND check with Admin / Super Admin override + audit support
  let dncOverridden = false;
  if (telephonyStore.compliance.enforceDnd && telephonyStore.dndList.has(e164)) {
    const canOverride = ['Super Admin', 'Admin', 'Manager'].includes(input.userRole || 'Super Admin');
    const reasonTrimmed = (input.dncOverrideReason || '').trim();
    if (canOverride && reasonTrimmed.length >= 3) {
      dncOverridden = true;
      checks.push({ name: 'DND / Do-Not-Call', status: 'warn', detail: `DND overridden by ${input.userRole}: "${reasonTrimmed}"` });
    } else {
      checks.push({ name: 'DND / Do-Not-Call', status: 'fail', detail: `${e164} is listed in DND registry.` });
      return fail(
        'DNC_WARNING',
        canOverride
          ? 'Number is on the Do-Not-Call (DND) list. Enter an override reason to proceed.'
          : 'Number is on the DND / NDNC Do-Not-Call list.',
        { e164, canOverride },
      );
    }
  } else {
    checks.push({ name: 'DND / Do-Not-Call', status: 'pass', detail: 'Number is not on DND list' });
  }

  // 5. Optional calling hours (off by default unless Admin enables)
  if (telephonyStore.compliance.enforceCallingHours) {
    const hoursCheck = isWithinCallingHours(telephonyStore.compliance, input.now);
    if (!hoursCheck.ok) {
      checks.push({ name: 'Calling Hours Window', status: 'fail', detail: hoursCheck.reason || 'Outside calling hours' });
      return fail('CALLING_HOURS', hoursCheck.reason || 'Outside allowed calling hours.', { e164 });
    }
    checks.push({ name: 'Calling Hours Window', status: 'pass', detail: `${telephonyStore.compliance.callingHoursStart}–${telephonyStore.compliance.callingHoursEnd} IST` });
  } else {
    checks.push({ name: 'Calling Hours Window', status: 'pass', detail: '24x7 open dialing (hours restriction disabled)' });
  }

  // 6. VOBIZ wallet balance, concurrency & rate caps
  if (telephonyStore.walletBalanceInr < telephonyStore.compliance.minWalletBalanceInr) {
    checks.push({
      name: 'VOBIZ Wallet Balance',
      status: 'fail',
      detail: `Balance ₹${telephonyStore.walletBalanceInr.toFixed(2)} below minimum ₹${telephonyStore.compliance.minWalletBalanceInr}`,
    });
    return fail(
      'INSUFFICIENT_BALANCE',
      `Insufficient VOBIZ wallet balance (₹${telephonyStore.walletBalanceInr.toFixed(2)} < ₹${telephonyStore.compliance.minWalletBalanceInr}). Recharge in Vobiz Console.`,
      { e164 },
    );
  }
  checks.push({ name: 'VOBIZ Wallet Balance', status: 'pass', detail: `₹${telephonyStore.walletBalanceInr.toFixed(2)} available` });

  const activeCount = telephonyStore.calls.filter((c) =>
    ['initiating', 'dialing', 'ringing', 'in-progress', 'on-hold'].includes(c.status),
  ).length;
  if (activeCount >= telephonyStore.compliance.maxConcurrency) {
    checks.push({ name: 'Concurrency & Rate Limits', status: 'fail', detail: `${activeCount}/${telephonyStore.compliance.maxConcurrency} simultaneous calls active` });
    return fail(
      'CONCURRENCY_LIMIT',
      `Concurrency limit (${telephonyStore.compliance.maxConcurrency} simultaneous calls) reached. Please wait.`,
      { e164 },
    );
  }

  const nowMs = (input.now || new Date()).getTime();
  const recentSecCalls = telephonyStore.recentCallTimestamps.filter((t) => nowMs - t < 1000);
  if (!input.dryRun) {
    telephonyStore.recentCallTimestamps = telephonyStore.recentCallTimestamps.filter((t) => nowMs - t < 60_000);
  }
  if (recentSecCalls.length >= telephonyStore.compliance.maxCps) {
    checks.push({ name: 'Concurrency & Rate Limits', status: 'fail', detail: `CPS limit (${telephonyStore.compliance.maxCps}/s) reached` });
    return fail(
      'RATE_LIMIT',
      `Call rate limit (${telephonyStore.compliance.maxCps} calls/sec) reached. Retrying shortly.`,
      { e164 },
    );
  }
  const recentMinCalls = telephonyStore.recentCallTimestamps.filter((t) => nowMs - t < 60_000);
  if (recentMinCalls.length >= (telephonyStore.compliance.rateLimitPerMinute || 30)) {
    checks.push({ name: 'Concurrency & Rate Limits', status: 'fail', detail: `Per-minute rate limit (${telephonyStore.compliance.rateLimitPerMinute}/min) reached` });
    return fail(
      'RATE_LIMIT',
      `Dial rate limit (${telephonyStore.compliance.rateLimitPerMinute} calls/min) reached. Please wait a few seconds.`,
      { e164 },
    );
  }
  checks.push({ name: 'Concurrency & Rate Limits', status: 'pass', detail: `${activeCount}/${telephonyStore.compliance.maxConcurrency} active calls` });

  const todayPrefix = new Date(nowMs).toISOString().slice(0, 10);
  const orgCallsToday = telephonyStore.calls.filter(
    (c) => c.direction === 'outbound' && c.startedAt.slice(0, 10) === todayPrefix,
  ).length;
  if (orgCallsToday >= telephonyStore.compliance.dailyOrgCallCap) {
    checks.push({ name: 'Daily Volume Caps', status: 'fail', detail: `Org cap (${telephonyStore.compliance.dailyOrgCallCap}) reached` });
    return fail('DAILY_ORG_CAP', `Organization daily outbound cap (${telephonyStore.compliance.dailyOrgCallCap} calls) reached.`, { e164 });
  }

  if (input.agentId) {
    const agentTodayCalls = telephonyStore.calls.filter(
      (c) => c.agentId === input.agentId && c.direction === 'outbound' && c.startedAt.slice(0, 10) === todayPrefix,
    );
    if (agentTodayCalls.length >= (telephonyStore.compliance.perAgentDailyCallCap || 500)) {
      checks.push({ name: 'Daily Volume Caps', status: 'fail', detail: `Agent daily call cap (${telephonyStore.compliance.perAgentDailyCallCap}) reached` });
      return fail('DAILY_AGENT_CAP', `Agent daily call limit (${telephonyStore.compliance.perAgentDailyCallCap} calls) reached.`, { e164 });
    }
    const agentMinToday = agentTodayCalls.reduce((s, c) => s + c.durationSec, 0) / 60;
    if (agentMinToday >= telephonyStore.compliance.perAgentDailyMinuteCap) {
      checks.push({ name: 'Daily Volume Caps', status: 'fail', detail: `Agent minute cap (${telephonyStore.compliance.perAgentDailyMinuteCap}m) reached` });
      return fail('DAILY_AGENT_CAP', `Agent daily minute cap (${telephonyStore.compliance.perAgentDailyMinuteCap}m) reached.`, { e164 });
    }
  }
  checks.push({ name: 'Daily Volume Caps', status: 'pass', detail: `${orgCallsToday}/${telephonyStore.compliance.dailyOrgCallCap} org calls today` });

  if (input.accountId) {
    const attemptsToday = telephonyStore.calls.filter(
      (c) => c.accountId === input.accountId && c.direction === 'outbound' && c.startedAt.slice(0, 10) === todayPrefix,
    ).length;
    if (attemptsToday >= telephonyStore.compliance.maxDailyAttemptsPerAccount) {
      checks.push({ name: 'Account Attempt Cap', status: 'fail', detail: `${attemptsToday}/${telephonyStore.compliance.maxDailyAttemptsPerAccount} today` });
      return fail(
        'DAILY_ACCOUNT_CAP',
        `Daily attempt limit (${telephonyStore.compliance.maxDailyAttemptsPerAccount}) reached for this account.`,
        { e164 },
      );
    }
  }

  // 7. Agent status, mic & Caller ID readiness
  if (input.agentStatus && input.agentStatus !== 'Available') {
    checks.push({ name: 'Agent Availability', status: 'fail', detail: `Status is "${input.agentStatus}"` });
    return fail('AGENT_STATUS', `Agent status is "${input.agentStatus}". Switch to Available to dial.`, { e164 });
  }
  if (input.micGranted === false) {
    checks.push({ name: 'Microphone Permission', status: 'fail', detail: 'Microphone permission denied' });
    return fail('MIC_DENIED', 'Microphone permission denied. Allow microphone access in browser settings.', { e164 });
  }
  if (input.dryRun && input.sipRegistered === false) {
    checks.push({ name: 'SIP WebRTC Registration', status: 'warn', detail: 'No browser softphone currently marked Registered' });
  } else {
    checks.push({ name: 'SIP & Agent Readiness', status: 'pass', detail: 'Agent Available & Softphone Ready' });
  }

  if (input.from) {
    const callerE164 = normalizeToE164(input.from);
    if (!callerE164) {
      checks.push({ name: 'Caller ID DID', status: 'fail', detail: `Invalid Caller ID "${input.from}"` });
      return fail('CALLER_ID_REQUIRED', 'Select a valid VOBIZ Caller ID before placing a call.', { e164 });
    }
    const did = telephonyStore.numbers.find((n) => n.number === callerE164);
    if (telephonyStore.numbers.length > 0 && did && (!did.active || did.isActiveInApp === false)) {
      checks.push({ name: 'Caller ID DID', status: 'fail', detail: `DID ${callerE164} is inactive/unverified` });
      return fail('CALLER_ID_INACTIVE', `Caller ID ${callerE164} is inactive or pending VOBIZ verification.`, { e164 });
    }
    if (did && did.attachedToApp === false) {
      checks.push({
        name: 'Caller ID DID',
        status: 'warn',
        detail: `${callerE164} is active but not yet attached to Solvance-Voice-App (click Attach in Phone Numbers).`,
      });
    } else {
      checks.push({ name: 'Caller ID DID', status: 'pass', detail: `${callerE164} active and attached` });
    }
  }

  return { allowed: true, dncOverridden, e164, checks };
}

export function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildInboundAnswerXml(params: {
  from: string;
  to: string;
  callUuid: string;
  now?: Date;
}): { xml: string; routedTo: string; accountId?: string; agentId?: string } {
  const hours = isWithinCallingHours(telephonyStore.compliance, params.now);
  if (!hours.ok) {
    return {
      routedTo: 'after-hours-voicemail',
      xml: `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Speak>${escapeXml(telephonyStore.compliance.afterHoursMessage)}</Speak>
  <Record maxLength="60" playBeep="true" />
</Response>`,
    };
  }

  const normalizedFrom = normalizeToE164(params.from) || params.from;
  const account = mockDb.accounts.find(
    (a) => normalizeToE164(a.phone) === normalizedFrom || a.phone === params.from,
  );

  const consentXml = telephonyStore.compliance.recordingEnabled
    ? `<Speak>${escapeXml(telephonyStore.compliance.consentPrompt)}</Speak>`
    : '';

  if (account) {
    const endpoint = telephonyStore.endpoints.find(
      (ep) => (ep.agentId === account.agentId || ep.agentName === account.agentName) && ep.registered,
    );
    if (endpoint) {
      return {
        routedTo: endpoint.sipUri,
        accountId: account.id,
        agentId: endpoint.agentId,
        xml: `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  ${consentXml}
  <Dial timeout="20" callerId="${escapeXml(params.to)}">
    <User>${escapeXml(endpoint.sipUri)}</User>
  </Dial>
  <Speak>The assigned relationship manager is unavailable. Leaving a voicemail after the tone.</Speak>
  <Record maxLength="60" playBeep="true" />
</Response>`,
      };
    }
  }

  // Fallback to team ring group (registered endpoints) -> queue/voicemail
  const fallbackEndpoints = telephonyStore.endpoints.filter((ep) => ep.registered).slice(0, 3);
  if (fallbackEndpoints.length > 0) {
    const usersXml = fallbackEndpoints
      .map((ep) => `    <User>${escapeXml(ep.sipUri)}</User>`)
      .join('\n');
    return {
      routedTo: 'team-ring-group',
      accountId: account?.id,
      xml: `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  ${consentXml}
  <Dial timeout="20" callerId="${escapeXml(params.to)}">
${usersXml}
  </Dial>
  <Speak>All agents are currently busy. Please leave your name and account number after the tone.</Speak>
  <Record maxLength="60" playBeep="true" />
</Response>`,
    };
  }

  return {
    routedTo: 'voicemail',
    accountId: account?.id,
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  ${consentXml}
  <Speak>All agents are currently unavailable. Please leave a message after the tone.</Speak>
  <Record maxLength="60" playBeep="true" />
</Response>`,
  };
}
