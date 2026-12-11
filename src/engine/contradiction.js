const DOMAIN_AUDIT_RULES = [
  {
    decisionId: 'DEC-101',
    domainTerms: ['checkout', 'payment', 'billing', 'cart', 'order authorization'],
    violationTerms: [
      'synchronous',
      'sync call',
      'cross-region',
      'cross region',
      'blocking http',
      'blocking rpc',
      'multi-region sync'
    ],
    explanation:
      'Proposed work introduces synchronous cross-region network calls in the checkout/payment critical path, directly violating regional isolation and p99 < 180ms latency bounds.',
    remediation:
      'Replace synchronous cross-region RPC/HTTP calls with region-local payment processing and asynchronous event replication via outbox/queue.'
  },
  {
    decisionId: 'DEC-102',
    domainTerms: ['eu', 'europe', 'gdpr', 'pii', 'customer data', 'user profile', 'telemetry'],
    violationTerms: [
      'us warehouse',
      'us-east',
      'us-west',
      'global analytics',
      'export to us',
      'snowflake us',
      'bigquery us',
      'cross-border export'
    ],
    explanation:
      'Proposed pipeline transfers or queries EU customer PII inside US-hosted analytics infrastructure, violating GDPR Article 44 data residency boundaries.',
    remediation:
      'Keep raw PII inside the EU-Central (Frankfurt) cluster and emit only anonymized, k-anonymous aggregates before cross-region analytics ingestion.'
  },
  {
    decisionId: 'DEC-103',
    domainTerms: ['webhook', 'partner callback', 'external event', 'outbound hook', 'partner integration'],
    violationTerms: [
      'xml',
      'soap',
      'unsigned',
      'plain http',
      'no signature',
      'disable hmac',
      'unauthenticated webhook'
    ],
    explanation:
      'Proposed partner webhook uses legacy XML/SOAP or omits HMAC-SHA256 payload signatures, violating external integration security standards.',
    remediation:
      'Serialize webhook payloads strictly as UTF-8 JSON and attach X-Canon-Signature-256 HMAC-SHA256 headers with timestamp replay protection.'
  }
];

const NEGATION_TOKENS = [
  'bypass',
  'override',
  'disable',
  'skip',
  'ignore',
  'without',
  'remove',
  'allow',
  'enable',
  'legacy',
  'direct',
  'unencrypted',
  'unsigned',
  'synchronous',
  'global'
];

function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function runDeterministicAudit(proposalText, activeDecisions) {
  const norm = normalizeText(proposalText);
  const conflicts = [];
  const matchedDecisionIds = new Set();

  for (const rule of DOMAIN_AUDIT_RULES) {
    const decision = activeDecisions.find(
      (d) => d.decisionId === rule.decisionId && d.status === 'ACTIVE'
    );
    if (!decision) continue;

    const matchedDomain = rule.domainTerms.filter((term) => norm.includes(term));
    const matchedViolation = rule.violationTerms.filter((term) => norm.includes(term));

    if (matchedDomain.length > 0 && matchedViolation.length > 0) {
      matchedDecisionIds.add(decision.decisionId);
      conflicts.push({
        decisionId: decision.decisionId,
        decisionTitle: decision.title,
        ownerName: decision.ownerName,
        sourceTitle: decision.sourceTitle,
        sourceUrl: decision.sourceUrl,
        severity: 'CRITICAL',
        confidence: Math.min(0.98, 0.84 + matchedViolation.length * 0.05),
        matchedSignals: [...matchedDomain, ...matchedViolation],
        explanation: rule.explanation,
        remediation: rule.remediation
      });
    }
  }

  for (const decision of activeDecisions) {
    if (decision.status !== 'ACTIVE' || matchedDecisionIds.has(decision.decisionId)) {
      continue;
    }

    const tags = (decision.scopeTags || []).map((t) => normalizeText(t)).filter((t) => t.length > 2);
    const overlappingTags = tags.filter((tag) => norm.includes(tag));
    const negationHits = NEGATION_TOKENS.filter((neg) => norm.includes(neg));

    const statementNorm = normalizeText(decision.statement);
    const hasProhibitionInDecision =
      statementNorm.includes('never') ||
      statementNorm.includes('must not') ||
      statementNorm.includes('prohibited') ||
      statementNorm.includes('only');

    if (overlappingTags.length >= 2 && (negationHits.length > 0 || hasProhibitionInDecision)) {
      matchedDecisionIds.add(decision.decisionId);
      conflicts.push({
        decisionId: decision.decisionId,
        decisionTitle: decision.title,
        ownerName: decision.ownerName,
        sourceTitle: decision.sourceTitle,
        sourceUrl: decision.sourceUrl,
        severity: negationHits.length > 0 ? 'HIGH' : 'MODERATE',
        confidence: Math.min(0.89, 0.68 + overlappingTags.length * 0.05),
        matchedSignals: [...overlappingTags, ...negationHits],
        explanation: `Work overlaps with ratified decision "${decision.title}" (${overlappingTags.join(', ')}) and introduces potential policy drift (${negationHits.join(', ') || 'scope overlap'}).`,
        remediation: `Verify implementation strictly adheres to: "${decision.statement}" or request formal sign-off from ${decision.ownerName}.`
      });
    }
  }

  if (conflicts.length > 0) {
    const hasCritical = conflicts.some((c) => c.severity === 'CRITICAL' || c.severity === 'HIGH');
    const topConfidence = Math.max(...conflicts.map((c) => c.confidence));
    return {
      status: hasCritical ? 'CONFLICT_DETECTED' : 'NEEDS_REVIEW',
      confidence: Number(topConfidence.toFixed(2)),
      engineMode: 'DETERMINISTIC_RULES',
      conflicts,
      summary: hasCritical
        ? `${conflicts.length} ratified architectural/policy contradiction(s) detected.`
        : `${conflicts.length} potential decision drift warning(s) require owner review.`
    };
  }

  return {
    status: 'ALIGNED',
    confidence: 0.92,
    engineMode: 'DETERMINISTIC_RULES',
    conflicts: [],
    summary: 'No contradictions detected against active Canon Decision Atoms.'
  };
}

async function runOptionalLlmAudit(proposalText, activeDecisions) {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey || !proposalText?.trim()) return null;

  try {
    const systemPrompt = [
      'You are Canon, an enterprise architecture contradiction detector.',
      'Compare the Jira ticket/proposal against the provided active Decisions JSON.',
      'Respond strictly in JSON: {"status":"CONFLICT_DETECTED|NEEDS_REVIEW|ALIGNED","confidence":0.0-1.0,"summary":"...","conflicts":[{"decisionId":"...","severity":"CRITICAL|HIGH|MODERATE","explanation":"...","remediation":"..."}]}'
    ].join(' ');

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: JSON.stringify({
              proposalText,
              decisions: activeDecisions.map((d) => ({
                decisionId: d.decisionId,
                title: d.title,
                statement: d.statement,
                rationale: d.rationale,
                scopeTags: d.scopeTags
              }))
            })
          }
        ]
      })
    });

    if (!response.ok) return null;
    const data = await response.json();
    const rawContent = data?.choices?.[0]?.message?.content;
    if (!rawContent) return null;

    const parsed = JSON.parse(rawContent);
    if (!parsed.status || !Array.isArray(parsed.conflicts)) return null;

    const enrichedConflicts = parsed.conflicts.map((c) => {
      const meta = activeDecisions.find((d) => d.decisionId === c.decisionId) || {};
      return {
        decisionId: c.decisionId,
        decisionTitle: meta.title || c.decisionId,
        ownerName: meta.ownerName || 'Architecture Council',
        sourceTitle: meta.sourceTitle || 'Confluence Decision Record',
        sourceUrl: meta.sourceUrl || '/wiki',
        severity: c.severity || 'HIGH',
        confidence: Number(parsed.confidence || 0.88),
        matchedSignals: ['LLM_SEMANTIC_AUDIT'],
        explanation: c.explanation,
        remediation: c.remediation
      };
    });

    return {
      status: parsed.status,
      confidence: Number(parsed.confidence || 0.88),
      engineMode: 'HYBRID_LLM_CLASSIFIER',
      conflicts: enrichedConflicts,
      summary: parsed.summary || 'Hybrid LLM semantic contradiction audit completed.'
    };
  } catch (_err) {
    return null;
  }
}

export async function evaluateAgainstDecisions(proposalText, activeDecisions) {
  const deterministicResult = runDeterministicAudit(proposalText, activeDecisions);

  if (deterministicResult.status === 'CONFLICT_DETECTED') {
    return deterministicResult;
  }

  const llmResult = await runOptionalLlmAudit(proposalText, activeDecisions);
  if (llmResult && llmResult.conflicts.length > 0) {
    return llmResult;
  }

  return deterministicResult;
}

export function extractDecisionFromConfluenceHtml({
  pageId,
  title,
  htmlBody,
  spaceKey,
  ownerName,
  forceRatify = false
}) {
  const plainText = String(htmlBody || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

  const lowerTitle = String(title || '').toLowerCase();
  const lowerBody = plainText.toLowerCase();

  const isDecisionDoc =
    forceRatify ||
    lowerTitle.includes('adr') ||
    lowerTitle.includes('rfc') ||
    lowerTitle.includes('decision') ||
    lowerBody.includes('decision:') ||
    lowerBody.includes('must never') ||
    lowerBody.includes('ratified');

  if (!isDecisionDoc) {
    return null;
  }

  const decisionMatch = plainText.match(/decision\s*:\s*([^.?!]+[.?!])/i);
  const rationaleMatch = plainText.match(/rationale\s*:\s*([^.?!]+[.?!])/i);

  const sentences = plainText
    .split(/(?<=[.?!])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 20);

  const statement =
    (decisionMatch && decisionMatch[1].trim()) ||
    sentences[0] ||
    `All implementations must comply with ${title}.`;

  const rationale =
    (rationaleMatch && rationaleMatch[1].trim()) ||
    sentences[1] ||
    `Ratified architectural and operational standard documented in ${title}.`;

  const stopWords = new Set([
    'the',
    'and',
    'for',
    'with',
    'must',
    'never',
    'all',
    'that',
    'this',
    'from',
    'into',
    'have',
    'will',
    'are',
    'not',
    'use',
    'using',
    'page',
    'notes',
    'decision',
    'ratified'
  ]);

  const candidateWords = `${title} ${statement}`
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));

  const scopeTags = Array.from(new Set(candidateWords)).slice(0, 8);
  const cleanIdSuffix = String(pageId || Date.now()).slice(-4);

  return {
    decisionId: `DEC-${cleanIdSuffix}`,
    title: title || `Confluence Decision #${cleanIdSuffix}`,
    statement,
    rationale,
    scopeTags: scopeTags.length > 0 ? scopeTags : ['architecture', 'policy'],
    status: 'ACTIVE',
    ownerName: ownerName || 'Workspace Decision Owner',
    sourceTitle: title || `Page ${pageId}`,
    sourceUrl: spaceKey ? `/wiki/spaces/${spaceKey}/pages/${pageId}` : `/wiki/pages/${pageId}`
  };
}