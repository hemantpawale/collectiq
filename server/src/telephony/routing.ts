import { mockDb } from '../data/mockDb.ts';
import { normalizeToE164 } from './phone.ts';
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
  accountId?: string;
  agentId?: string;
  agentStatus?: string;
  sipRegistered?: boolean;
  micGranted?: boolean;
  now?: Date;
}

export function runPreCallChecks(input: PreCallCheckInput): { allowed: boolean; reason?: string; e164?: string } {
  if (telephonyStore.compliance.outboundKillSwitch) {
    return { allowed: false, reason: 'Outbound calling is currently disabled by Admin Kill Switch.' };
  }

  if (telephonyStore.walletBalanceInr < telephonyStore.compliance.minWalletBalanceInr) {
    return {
      allowed: false,
      reason: `Wallet balance (₹${telephonyStore.walletBalanceInr.toFixed(2)}) is below minimum ₹${telephonyStore.compliance.minWalletBalanceInr}. Add funds in Vobiz Console.`,
    };
  }

  const activeCount = telephonyStore.calls.filter((c) =>
    ['initiating', 'ringing', 'in-progress', 'on-hold'].includes(c.status),
  ).length;
  if (activeCount >= telephonyStore.compliance.maxConcurrency) {
    return {
      allowed: false,
      reason: `Concurrency limit (${telephonyStore.compliance.maxConcurrency} simultaneous calls) reached. Please wait.`,
    };
  }

  const nowMs = (input.now || new Date()).getTime();
  telephonyStore.recentCallTimestamps = telephonyStore.recentCallTimestamps.filter((t) => nowMs - t < 1000);
  if (telephonyStore.recentCallTimestamps.length >= telephonyStore.compliance.maxCps) {
    return {
      allowed: false,
      reason: `CPS rate limit (${telephonyStore.compliance.maxCps} calls/sec) reached. Retrying shortly.`,
    };
  }

  const todayPrefix = new Date(nowMs).toISOString().slice(0, 10);
  const orgCallsToday = telephonyStore.calls.filter(
    (c) => c.direction === 'outbound' && c.startedAt.slice(0, 10) === todayPrefix,
  ).length;
  if (orgCallsToday >= telephonyStore.compliance.dailyOrgCallCap) {
    return {
      allowed: false,
      reason: `Organization daily outbound cap (${telephonyStore.compliance.dailyOrgCallCap} calls) reached.`,
    };
  }

  if (input.agentId) {
    const agentMinToday =
      telephonyStore.calls
        .filter(
          (c) =>
            c.agentId === input.agentId &&
            c.direction === 'outbound' &&
            c.startedAt.slice(0, 10) === todayPrefix,
        )
        .reduce((s, c) => s + c.durationSec, 0) / 60;
    if (agentMinToday >= telephonyStore.compliance.perAgentDailyMinuteCap) {
      return {
        allowed: false,
        reason: `Agent daily minute cap (${telephonyStore.compliance.perAgentDailyMinuteCap}m) reached.`,
      };
    }
  }

  const e164 = normalizeToE164(input.phone);
  if (!e164) {
    return { allowed: false, reason: 'Invalid phone number format. Enter a valid 10-digit or E.164 number.' };
  }

  if (
    process.env.TELEPHONY_PROVIDER === 'vobiz' &&
    telephonyStore.compliance.dialAllowListOnly &&
    !telephonyStore.compliance.dialAllowList.includes(e164)
  ) {
    return {
      allowed: false,
      reason: 'Vobiz Dial Guard is ON: only TEST_PHONE numbers in the allow-list can be dialed.',
    };
  }

  if (input.agentStatus && input.agentStatus !== 'Available') {
    return { allowed: false, reason: `Agent status is "${input.agentStatus}". Switch to Available to dial.` };
  }

  if (input.sipRegistered === false) {
    return { allowed: false, reason: 'Softphone SIP registration is not active. Reconnecting...' };
  }

  if (input.micGranted === false) {
    return { allowed: false, reason: 'Microphone permission denied. Allow microphone access in browser settings.' };
  }

  if (telephonyStore.compliance.enforceDnd && telephonyStore.dndList.has(e164)) {
    return { allowed: false, reason: 'Number is on the DND / NDNC Do-Not-Call list.' };
  }

  const hoursCheck = isWithinCallingHours(telephonyStore.compliance, input.now);
  if (!hoursCheck.ok) {
    return { allowed: false, reason: hoursCheck.reason };
  }

  if (input.accountId) {
    const todayPrefix = new Date(input.now || Date.now()).toISOString().slice(0, 10);
    const attemptsToday = telephonyStore.calls.filter(
      (c) =>
        c.accountId === input.accountId &&
        c.direction === 'outbound' &&
        c.startedAt.slice(0, 10) === todayPrefix,
    ).length;
    if (attemptsToday >= telephonyStore.compliance.maxDailyAttemptsPerAccount) {
      return {
        allowed: false,
        reason: `Daily attempt limit (${telephonyStore.compliance.maxDailyAttemptsPerAccount}) reached for this account.`,
      };
    }
  }

  return { allowed: true, e164 };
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
