import { storage } from '@forge/api';

const DECISIONS_INDEX_KEY = 'canon:decisions:all';
const AUDIT_LOG_KEY = 'canon:audit:exceptions';
const EVAL_KEY_PREFIX = 'canon:eval:';

const SEED_DECISIONS = [
  {
    decisionId: 'DEC-101',
    title: 'Zero Synchronous Cross-Region Calls in Checkout Path',
    statement:
      'Checkout and payment authorization services must never invoke synchronous cross-region HTTP/RPC calls.',
    rationale:
      'Eliminates cascading regional failover outages and keeps checkout p99 latency under 180ms.',
    scopeTags: ['checkout', 'payment', 'billing', 'latency', 'synchronous', 'region'],
    status: 'ACTIVE',
    ownerName: 'Elena Rostova (Principal Architect)',
    sourceTitle: 'ADR-042: Checkout Latency & Regional Isolation',
    sourceUrl: '/wiki/spaces/ARCH/pages/ADR-042',
    updatedAt: '2026-11-14T10:00:00.000Z'
  },
  {
    decisionId: 'DEC-102',
    title: 'Strict EU GDPR PII Residency in Frankfurt Cluster',
    statement:
      'EU customer PII and telemetry events must never be replicated, exported, or queried in US analytics warehouses.',
    rationale:
      'Enforces GDPR Article 44 cross-border transfer compliance and prevents regulatory fines.',
    scopeTags: ['eu', 'gdpr', 'pii', 'residency', 'privacy', 'analytics', 'warehouse', 'us'],
    status: 'ACTIVE',
    ownerName: 'Marcus Vance (Data Protection Officer)',
    sourceTitle: 'SEC-019: EU Customer Data Residency Mandate',
    sourceUrl: '/wiki/spaces/SEC/pages/SEC-019',
    updatedAt: '2026-11-22T14:30:00.000Z'
  },
  {
    decisionId: 'DEC-103',
    title: 'HMAC-SHA256 Signed JSON-Only Partner Webhooks',
    statement:
      'All external partner webhook endpoints must emit UTF-8 JSON payloads signed with HMAC-SHA256 headers; XML, SOAP, and unsigned callbacks are prohibited.',
    rationale:
      'Prevents XXE injection vulnerabilities, replay attacks, and legacy parser maintenance overhead.',
    scopeTags: ['webhook', 'partner', 'json', 'hmac', 'signed', 'api', 'integration'],
    status: 'ACTIVE',
    ownerName: 'Priya Nair (Staff Security Engineer)',
    sourceTitle: 'RFC-088: External Webhook Security Standard',
    sourceUrl: '/wiki/spaces/ARCH/pages/RFC-088',
    updatedAt: '2026-12-01T09:15:00.000Z'
  }
];

export async function getAllDecisions() {
  const existing = await storage.get(DECISIONS_INDEX_KEY);
  if (!existing || !Array.isArray(existing) || existing.length === 0) {
    return await seedEnterpriseWorkspace(false);
  }
  return existing;
}

export async function seedEnterpriseWorkspace(forceReset = false) {
  const current = await storage.get(DECISIONS_INDEX_KEY);
  if (!forceReset && Array.isArray(current) && current.length > 0) {
    return current;
  }

  let nextList = [...SEED_DECISIONS];
  if (!forceReset && Array.isArray(current)) {
    const seedIds = new Set(SEED_DECISIONS.map((d) => d.decisionId));
    const customDecisions = current.filter((d) => !seedIds.has(d.decisionId));
    nextList = [...SEED_DECISIONS, ...customDecisions];
  }

  await storage.set(DECISIONS_INDEX_KEY, nextList);
  return nextList;
}

export async function upsertDecision(decisionAtom) {
  const decisions = await getAllDecisions();
  const normalized = {
    ...decisionAtom,
    status: decisionAtom.status || 'ACTIVE',
    scopeTags: Array.isArray(decisionAtom.scopeTags)
      ? decisionAtom.scopeTags.map((t) => String(t).toLowerCase().trim()).filter(Boolean)
      : [],
    updatedAt: new Date().toISOString()
  };

  const idx = decisions.findIndex((d) => d.decisionId === normalized.decisionId);
  if (idx >= 0) {
    decisions[idx] = { ...decisions[idx], ...normalized };
  } else {
    decisions.unshift(normalized);
  }

  await storage.set(DECISIONS_INDEX_KEY, decisions);
  return normalized;
}

export async function saveEvaluation(issueKey, evaluationPayload) {
  if (!issueKey) return evaluationPayload;
  const record = {
    ...evaluationPayload,
    issueKey,
    evaluatedAt: new Date().toISOString()
  };
  await storage.set(`${EVAL_KEY_PREFIX}${issueKey}`, record);
  return record;
}

export async function getEvaluation(issueKey) {
  if (!issueKey) return null;
  return (await storage.get(`${EVAL_KEY_PREFIX}${issueKey}`)) || null;
}

export async function logExceptionAudit(entry) {
  const existingLogs = (await storage.get(AUDIT_LOG_KEY)) || [];
  const immutableRecord = {
    auditId: `EXC-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
    issueKey: entry.issueKey,
    decisionIds: entry.decisionIds || [],
    justification: entry.justification || 'Temporary architectural exception logged via Canon Guardrail.',
    actorAccountId: entry.actorAccountId || 'unknown',
    status: 'EXCEPTION_LOGGED',
    recordedAt: new Date().toISOString()
  };

  const updatedLogs = [immutableRecord, ...existingLogs].slice(0, 200);
  await storage.set(AUDIT_LOG_KEY, updatedLogs);
  return immutableRecord;
}

export async function getExceptionAuditsForIssue(issueKey) {
  const existingLogs = (await storage.get(AUDIT_LOG_KEY)) || [];
  return existingLogs.filter((log) => log.issueKey === issueKey);
}