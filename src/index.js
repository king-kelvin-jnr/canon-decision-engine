import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import {
  getAllDecisions,
  upsertDecision,
  saveEvaluation,
  getEvaluation,
  logExceptionAudit,
  getExceptionAuditsForIssue,
  seedEnterpriseWorkspace
} from './storage/decisionStore';
import { resolveIssueBlastRadius } from './graph/contextResolver';
import {
  evaluateAgainstDecisions,
  extractDecisionFromConfluenceHtml
} from './engine/contradiction';

const resolver = new Resolver();

function extractPlainTextFromAdf(adfNode) {
  if (!adfNode) return '';
  if (typeof adfNode === 'string') return adfNode;
  if (Array.isArray(adfNode)) return adfNode.map(extractPlainTextFromAdf).join(' ');
  let acc = adfNode.text ? `${adfNode.text} ` : '';
  if (Array.isArray(adfNode.content)) {
    acc += adfNode.content.map(extractPlainTextFromAdf).join(' ');
  }
  return acc.trim();
}

function buildAdfComment(title, sections) {
  const contentBlocks = [
    {
      type: 'heading',
      attrs: { level: 3 },
      content: [{ type: 'text', text: title }]
    }
  ];

  for (const sec of sections) {
    contentBlocks.push({
      type: 'paragraph',
      content: [
        { type: 'text', text: `${sec.label}: `, marks: [{ type: 'strong' }] },
        { type: 'text', text: sec.value }
      ]
    });
  }

  return {
    body: {
      type: 'doc',
      version: 1,
      content: contentBlocks
    }
  };
}

async function fetchJiraIssueDetails(issueKey) {
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description,labels,issuetype,priority`);

  if (!res.ok) {
    throw new Error(`Failed to fetch Jira issue ${issueKey}: HTTP ${res.status}`);
  }

  const data = await res.json();
  const fields = data.fields || {};
  const summary = fields.summary || '';
  const descriptionText = extractPlainTextFromAdf(fields.description);
  const labels = Array.isArray(fields.labels) ? fields.labels.join(', ') : '';

  return {
    issueId: data.id,
    issueKey: data.key || issueKey,
    summary,
    descriptionText,
    combinedText: `${summary}\n${descriptionText}\n${labels}`.trim()
  };
}

async function runFullIssueAudit({ issueKey, cloudId, overrideText }) {
  const activeDecisions = await getAllDecisions();
  let issueMeta = { issueId: null, issueKey, summary: '', combinedText: overrideText || '' };

  if (issueKey && !overrideText) {
    issueMeta = await fetchJiraIssueDetails(issueKey);
  } else if (issueKey && overrideText) {
    try {
      const fetched = await fetchJiraIssueDetails(issueKey);
      issueMeta = { ...fetched, combinedText: overrideText };
    } catch (_err) {
      // Proceed with overrideText if issue fetch fails
    }
  }

  const [evaluation, blastRadius, exceptions] = await Promise.all([
    evaluateAgainstDecisions(issueMeta.combinedText, activeDecisions),
    resolveIssueBlastRadius({
      issueKey: issueMeta.issueKey,
      issueId: issueMeta.issueId,
      cloudId
    }),
    issueKey ? getExceptionAuditsForIssue(issueKey) : Promise.resolve([])
  ]);

  const result = {
    issueKey: issueMeta.issueKey,
    summary: issueMeta.summary,
    ...evaluation,
    blastRadius,
    exceptions,
    activeDecisionCount: activeDecisions.length
  };

  if (issueKey) {
    await saveEvaluation(issueKey, result);
  }

  return result;
}

resolver.define('evaluateIssue', async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  const cloudId = context?.cloudId;
  if (!issueKey) {
    throw new Error('Missing issueKey in evaluateIssue request.');
  }
  return await runFullIssueAudit({
    issueKey,
    cloudId,
    overrideText: payload?.overrideText
  });
});

resolver.define('getDecisions', async () => {
  const decisions = await getAllDecisions();
  return { decisions };
});

resolver.define('seedDemoData', async ({ payload }) => {
  const decisions = await seedEnterpriseWorkspace(Boolean(payload?.forceReset));
  return {
    seeded: true,
    count: decisions.length,
    decisions
  };
});

resolver.define('ratifyConfluencePage', async ({ payload, context }) => {
  const pageId = payload?.pageId || context?.extension?.content?.id;
  if (!pageId) {
    throw new Error('Missing Confluence pageId to ratify.');
  }

  const pageRes = await api
    .asApp()
    .requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`);

  if (!pageRes.ok) {
    throw new Error(`Failed to read Confluence page ${pageId}: HTTP ${pageRes.status}`);
  }

  const pageData = await pageRes.json();
  const htmlBody = pageData?.body?.storage?.value || '';
  const title = payload?.customTitle || pageData?.title || `Confluence Decision ${pageId}`;
  const spaceId = pageData?.spaceId || 'ARCH';

  const extracted = extractDecisionFromConfluenceHtml({
    pageId,
    title,
    htmlBody,
    spaceKey: spaceId,
    ownerName: payload?.ownerName || 'Workspace Architect',
    forceRatify: true
  });

  if (payload?.customStatement) {
    extracted.statement = payload.customStatement;
  }
  if (payload?.customRationale) {
    extracted.rationale = payload.customRationale;
  }
  if (Array.isArray(payload?.customTags) && payload.customTags.length > 0) {
    extracted.scopeTags = payload.customTags;
  }

  const savedDecision = await upsertDecision(extracted);
  const allDecisions = await getAllDecisions();

  return {
    ratified: true,
    decision: savedDecision,
    totalDecisions: allDecisions.length
  };
});

resolver.define('postResolutionComment', async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  const actionType = payload?.actionType;
  const conflict = payload?.conflict || {};

  if (!issueKey) {
    throw new Error('Missing issueKey for Jira resolution comment.');
  }

  const isAmendment = actionType === 'PROPOSE_AMENDMENT';
  const commentTitle = isAmendment
    ? `CANON GOVERNANCE — Formal Decision Amendment Request (${conflict.decisionId || 'DEC-REVIEW'})`
    : `CANON GUARDRAIL — Ticket Scope Aligned to ${conflict.decisionId || 'Ratified Decision'}`;

  const sections = isAmendment
    ? [
        {
          label: 'Target Decision',
          value: `${conflict.decisionId || 'N/A'} — ${conflict.decisionTitle || 'Ratified Standard'}`
        },
        {
          label: 'Decision Owner',
          value: conflict.ownerName || 'Architecture Council'
        },
        {
          label: 'Amendment Justification',
          value:
            payload?.notes ||
            'Engineering team requests a formal scope review/amendment for this deliverable.'
        },
        {
          label: 'Detected Contradiction',
          value: conflict.explanation || 'Scope diverges from ratified architectural invariant.'
        }
      ]
    : [
        {
          label: 'Enforced Decision',
          value: `${conflict.decisionId || 'N/A'} — ${conflict.decisionTitle || 'Ratified Standard'}`
        },
        {
          label: 'Required Remediation Directive',
          value:
            conflict.remediation ||
            'Update implementation design to strictly conform to the ratified decision statement.'
        },
        {
          label: 'Source Reference',
          value: `${conflict.sourceTitle || 'Confluence ADR'} (${conflict.sourceUrl || '/wiki'})`
        },
        {
          label: 'Guardrail Action',
          value: 'Ticket scope updated with mandatory compliance directive prior to implementation.'
        }
      ];

  const adfPayload = buildAdfComment(commentTitle, sections);
  const commentRes = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(adfPayload)
    });

  if (!commentRes.ok) {
    const errText = await commentRes.text();
    throw new Error(`Failed to post Jira comment: HTTP ${commentRes.status} — ${errText}`);
  }

  const createdComment = await commentRes.json();
  return {
    posted: true,
    actionType,
    commentId: createdComment.id,
    issueKey
  };
});

resolver.define('logException', async ({ payload, context }) => {
  const issueKey = payload?.issueKey || context?.extension?.issue?.key;
  if (!issueKey) {
    throw new Error('Missing issueKey when logging exception.');
  }

  const auditRecord = await logExceptionAudit({
    issueKey,
    decisionIds: payload?.decisionIds || [],
    justification: payload?.justification,
    actorAccountId: context?.accountId || 'jira-user'
  });

  const adfPayload = buildAdfComment(
    `CANON AUDIT TRAIL — Architectural Exception Logged (${auditRecord.auditId})`,
    [
      {
        label: 'Impacted Decisions',
        value: (auditRecord.decisionIds || []).join(', ') || 'General Governance'
      },
      {
        label: 'Recorded Justification',
        value: auditRecord.justification
      },
      {
        label: 'Immutable Audit ID',
        value: `${auditRecord.auditId} @ ${auditRecord.recordedAt}`
      }
    ]
  );

  await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(adfPayload)
  });

  const exceptions = await getExceptionAuditsForIssue(issueKey);
  return {
    logged: true,
    auditRecord,
    exceptions
  };
});

export const handler = resolver.getDefinitions();

export async function onJiraIssueChange(event, context) {
  const issueKey = event?.issue?.key;
  if (!issueKey) return;

  try {
    await runFullIssueAudit({
      issueKey,
      cloudId: context?.cloudId
    });
  } catch (err) {
    console.error(`[CANON] onJiraIssueChange failed for ${issueKey}:`, err);
  }
}

export async function onConfluencePageChange(event, context) {
  const pageId = event?.content?.id;
  if (!pageId) return;

  try {
    const pageRes = await api
      .asApp()
      .requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`);

    if (!pageRes.ok) return;
    const pageData = await pageRes.json();

    const atom = extractDecisionFromConfluenceHtml({
      pageId,
      title: pageData?.title || '',
      htmlBody: pageData?.body?.storage?.value || '',
      spaceKey: pageData?.spaceId || 'ARCH',
      ownerName: event?.atlassianId || 'Confluence Author',
      forceRatify: false
    });

    if (atom) {
      await upsertDecision(atom);
    }
  } catch (err) {
    console.error(`[CANON] onConfluencePageChange failed for page ${pageId}:`, err);
  }
}

export async function rovoCheckConflicts(payload, context) {
  const proposalText = payload?.proposalText || '';
  const issueKey = payload?.issueKey || '';
  const cloudId = context?.cloudId;

  const activeDecisions = await getAllDecisions();

  if (issueKey) {
    const existing = await getEvaluation(issueKey);
    const freshAudit = await runFullIssueAudit({
      issueKey,
      cloudId,
      overrideText: proposalText || undefined
    });

    return {
      source: 'CANON_ENGINE',
      mode: 'ISSUE_AUDIT',
      issueKey,
      cachedPriorEvaluation: Boolean(existing),
      conflictStatus: freshAudit.status,
      confidence: freshAudit.confidence,
      summary: freshAudit.summary,
      matchingDecisions: freshAudit.conflicts.map((c) => ({
        decisionId: c.decisionId,
        title: c.decisionTitle,
        owner: c.ownerName,
        severity: c.severity,
        explanation: c.explanation,
        remediation: c.remediation,
        sourceUrl: c.sourceUrl
      })),
      blastRadius: freshAudit.blastRadius
    };
  }

  const evaluation = await evaluateAgainstDecisions(proposalText, activeDecisions);
  const blastRadius = await resolveIssueBlastRadius({ issueKey: null, issueId: null, cloudId });

  return {
    source: 'CANON_ENGINE',
    mode: 'PROPOSAL_AUDIT',
    proposalText,
    conflictStatus: evaluation.status,
    confidence: evaluation.confidence,
    summary: evaluation.summary,
    matchingDecisions: evaluation.conflicts.map((c) => ({
      decisionId: c.decisionId,
      title: c.decisionTitle,
      owner: c.ownerName,
      severity: c.severity,
      explanation: c.explanation,
      remediation: c.remediation,
      sourceUrl: c.sourceUrl
    })),
    blastRadius
  };
}

export async function rovoListDecisions() {
  const decisions = await getAllDecisions();
  return {
    source: 'CANON_ENGINE',
    totalActiveDecisions: decisions.length,
    decisions: decisions.map((d) => ({
      decisionId: d.decisionId,
      title: d.title,
      statement: d.statement,
      rationale: d.rationale,
      owner: d.ownerName,
      scopeTags: d.scopeTags,
      sourceTitle: d.sourceTitle,
      sourceUrl: d.sourceUrl
    }))
  };
}