import React, { useEffect, useState, useCallback } from 'react';
import { invoke, view } from '@forge/bridge';

const STYLES = {
  container: {
    padding: '16px',
    color: '#172B4D',
    fontSize: '13px',
    lineHeight: '1.45',
    maxWidth: '880px'
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottom: '1px solid #DFE1E6',
    paddingBottom: '12px',
    marginBottom: '14px',
    flexWrap: 'wrap',
    gap: '8px'
  },
  titleGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px'
  },
  badge: (status) => {
    const map = {
      CONFLICT_DETECTED: { bg: '#FFEBE6', color: '#BF2600', border: '#FFBDAD' },
      NEEDS_REVIEW: { bg: '#FFFAE6', color: '#FF8B00', border: '#FFE380' },
      ALIGNED: { bg: '#E3FCEF', color: '#006644', border: '#ABF5D1' }
    };
    const theme = map[status] || map.ALIGNED;
    return {
      backgroundColor: theme.bg,
      color: theme.color,
      border: `1px solid ${theme.border}`,
      borderRadius: '4px',
      padding: '3px 8px',
      fontWeight: 700,
      fontSize: '11px',
      letterSpacing: '0.4px'
    };
  },
  pill: (isGraph) => ({
    backgroundColor: isGraph ? '#EAE6FF' : '#F4F5F7',
    color: isGraph ? '#403294' : '#42526E',
    border: `1px solid ${isGraph ? '#C0B6F2' : '#DFE1E6'}`,
    borderRadius: '12px',
    padding: '2px 9px',
    fontSize: '11px',
    fontWeight: 600
  }),
  metricsRow: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
    gap: '10px',
    marginBottom: '16px'
  },
  metricCard: {
    backgroundColor: '#FAFBFC',
    border: '1px solid #DFE1E6',
    borderRadius: '6px',
    padding: '10px 12px'
  },
  metricLabel: {
    fontSize: '11px',
    color: '#6B778C',
    textTransform: 'uppercase',
    fontWeight: 600
  },
  metricValue: {
    fontSize: '18px',
    fontWeight: 700,
    color: '#172B4D',
    marginTop: '2px'
  },
  conflictCard: {
    border: '1px solid #FFBDAD',
    backgroundColor: '#FFF8F6',
    borderRadius: '6px',
    padding: '14px',
    marginBottom: '12px'
  },
  decisionCard: {
    border: '1px solid #DFE1E6',
    backgroundColor: '#FFFFFF',
    borderRadius: '6px',
    padding: '12px',
    marginBottom: '10px'
  },
  buttonRow: {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap',
    marginTop: '12px'
  },
  btnPrimary: {
    backgroundColor: '#0052CC',
    color: '#FFFFFF',
    border: 'none',
    borderRadius: '4px',
    padding: '7px 12px',
    fontWeight: 600,
    fontSize: '12px',
    cursor: 'pointer'
  },
  btnSecondary: {
    backgroundColor: '#F4F5F7',
    color: '#172B4D',
    border: '1px solid #DFE1E6',
    borderRadius: '4px',
    padding: '7px 12px',
    fontWeight: 600,
    fontSize: '12px',
    cursor: 'pointer'
  },
  btnWarning: {
    backgroundColor: '#FFFAE6',
    color: '#974F0C',
    border: '1px solid #FFE380',
    borderRadius: '4px',
    padding: '7px 12px',
    fontWeight: 600,
    fontSize: '12px',
    cursor: 'pointer'
  },
  input: {
    width: '100%',
    boxSizing: 'border-box',
    padding: '7px 10px',
    borderRadius: '4px',
    border: '1px solid #DFE1E6',
    fontSize: '13px',
    marginTop: '4px',
    marginBottom: '10px'
  },
  banner: (type) => ({
    padding: '9px 12px',
    borderRadius: '4px',
    marginBottom: '12px',
    fontSize: '12px',
    fontWeight: 500,
    backgroundColor: type === 'error' ? '#FFEBE6' : '#E3FCEF',
    color: type === 'error' ? '#BF2600' : '#006644',
    border: `1px solid ${type === 'error' ? '#FFBDAD' : '#ABF5D1'}`
  })
};

export default function App() {
  const [contextType, setContextType] = useState('LOADING');
  const [extensionContext, setExtensionContext] = useState(null);
  const [auditData, setAuditData] = useState(null);
  const [decisions, setDecisions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState('');
  const [banner, setBanner] = useState(null);

  const [showExceptionInput, setShowExceptionInput] = useState(false);
  const [exceptionReason, setExceptionReason] = useState('');

  const [ratifyTitle, setRatifyTitle] = useState('');
  const [ratifyStatement, setRatifyStatement] = useState('');
  const [ratifyRationale, setRatifyRationale] = useState('');
  const [ratifyOwner, setRatifyOwner] = useState('');
  const [ratifyTags, setRatifyTags] = useState('');

  const loadJiraAudit = useCallback(async (issueKey) => {
    setLoading(true);
    setBanner(null);
    try {
      const [auditRes, decRes] = await Promise.all([
        invoke('evaluateIssue', { issueKey }),
        invoke('getDecisions')
      ]);
      setAuditData(auditRes);
      setDecisions(decRes?.decisions || []);
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to evaluate Jira issue.' });
    } finally {
      setLoading(false);
    }
  }, []);

  const loadConfluenceContext = useCallback(async () => {
    setLoading(true);
    setBanner(null);
    try {
      const decRes = await invoke('getDecisions');
      setDecisions(decRes?.decisions || []);
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to load Canon Decisions.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    async function init() {
      const ctx = await view.getContext();
      setExtensionContext(ctx);

      const moduleKey = ctx?.moduleKey || '';
      const issueKey = ctx?.extension?.issue?.key;

      if (moduleKey.includes('confluence') || ctx?.extension?.content?.id) {
        setContextType('CONFLUENCE');
        await loadConfluenceContext();
      } else {
        setContextType('JIRA');
        await loadJiraAudit(issueKey);
      }
    }
    init();
  }, [loadJiraAudit, loadConfluenceContext]);

  const handleSeedReset = async () => {
    setBusyAction('SEED');
    setBanner(null);
    try {
      const res = await invoke('seedDemoData', { forceReset: true });
      setDecisions(res?.decisions || []);
      if (contextType === 'JIRA' && extensionContext?.extension?.issue?.key) {
        await loadJiraAudit(extensionContext.extension.issue.key);
      }
      setBanner({
        type: 'success',
        text: `Workspace seeded with ${res?.count || 3} canonical enterprise Decision Atoms (DEC-101, DEC-102, DEC-103).`
      });
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Seed reset failed.' });
    } finally {
      setBusyAction('');
    }
  };

  const handleResolutionComment = async (actionType, conflict) => {
    const issueKey = extensionContext?.extension?.issue?.key;
    setBusyAction(`${actionType}_${conflict.decisionId}`);
    setBanner(null);
    try {
      const res = await invoke('postResolutionComment', {
        issueKey,
        actionType,
        conflict
      });
      setBanner({
        type: 'success',
        text:
          actionType === 'ALIGN_SCOPE'
            ? `Aligned ticket scope! Posted compliance directive comment (#${res.commentId}) to ${issueKey}.`
            : `Amendment request posted (#${res.commentId}) tagging ${conflict.ownerName}.`
      });
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to post Jira resolution comment.' });
    } finally {
      setBusyAction('');
    }
  };

  const handleLogException = async () => {
    const issueKey = extensionContext?.extension?.issue?.key;
    const conflictIds = (auditData?.conflicts || []).map((c) => c.decisionId);
    setBusyAction('LOG_EXCEPTION');
    setBanner(null);
    try {
      const res = await invoke('logException', {
        issueKey,
        decisionIds: conflictIds,
        justification:
          exceptionReason.trim() ||
          'Time-boxed architectural exception approved during sprint triage.'
      });
      setAuditData((prev) => ({
        ...prev,
        exceptions: res.exceptions || prev?.exceptions || []
      }));
      setShowExceptionInput(false);
      setExceptionReason('');
      setBanner({
        type: 'success',
        text: `Immutable exception audit (${res.auditRecord?.auditId}) recorded in Forge Storage and Jira.`
      });
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to log exception.' });
    } finally {
      setBusyAction('');
    }
  };

  const handleRatifyConfluencePage = async (e) => {
    e.preventDefault();
    const pageId = extensionContext?.extension?.content?.id;
    setBusyAction('RATIFY_PAGE');
    setBanner(null);
    try {
      const customTags = ratifyTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const res = await invoke('ratifyConfluencePage', {
        pageId,
        customTitle: ratifyTitle.trim() || undefined,
        customStatement: ratifyStatement.trim() || undefined,
        customRationale: ratifyRationale.trim() || undefined,
        ownerName: ratifyOwner.trim() || undefined,
        customTags
      });

      await loadConfluenceContext();
      setBanner({
        type: 'success',
        text: `Ratified "${res.decision?.title}" (${res.decision?.decisionId}) into active Canon organizational memory!`
      });
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to ratify Confluence page.' });
    } finally {
      setBusyAction('');
    }
  };

  if (loading) {
    return (
      <div style={STYLES.container}>
        <strong>CANON</strong> — Auditing organizational memory &amp; Teamwork Graph context...
      </div>
    );
  }

  if (contextType === 'CONFLUENCE') {
    return (
      <div style={STYLES.container}>
        <div style={STYLES.header}>
          <div style={STYLES.titleGroup}>
            <strong style={{ fontSize: '15px' }}>CANON — Decision Ratification</strong>
            <span style={STYLES.pill(true)}>{decisions.length} Active Decisions</span>
          </div>
          <button
            style={STYLES.btnSecondary}
            onClick={handleSeedReset}
            disabled={busyAction === 'SEED'}
          >
            {busyAction === 'SEED' ? 'Seeding...' : 'Reset / Seed Demo Decisions'}
          </button>
        </div>

        {banner && <div style={STYLES.banner(banner.type)}>{banner.text}</div>}

        <form onSubmit={handleRatifyConfluencePage} style={STYLES.decisionCard}>
          <div style={{ fontWeight: 700, marginBottom: '8px' }}>
            Promote This Confluence Page into an Active Jira Guardrail
          </div>
          <label>
            Decision Title (optional — defaults to Confluence page title)
            <input
              style={STYLES.input}
              placeholder="e.g., Enforce Idempotency Keys on All Mutation Endpoints"
              value={ratifyTitle}
              onChange={(e) => setRatifyTitle(e.target.value)}
            />
          </label>
          <label>
            Binding Architectural / Policy Statement (optional — auto-extracted from page body)
            <input
              style={STYLES.input}
              placeholder="e.g., Public write APIs must never process retries without an Idempotency-Key header."
              value={ratifyStatement}
              onChange={(e) => setRatifyStatement(e.target.value)}
            />
          </label>
          <label>
            Rationale
            <input
              style={STYLES.input}
              placeholder="e.g., Prevents duplicate billing charges during mobile client retries."
              value={ratifyRationale}
              onChange={(e) => setRatifyRationale(e.target.value)}
            />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <label>
              Decision Owner
              <input
                style={STYLES.input}
                placeholder="e.g., Alex Rivera (Staff Architect)"
                value={ratifyOwner}
                onChange={(e) => setRatifyOwner(e.target.value)}
              />
            </label>
            <label>
              Scope Tags (comma-separated)
              <input
                style={STYLES.input}
                placeholder="e.g., api, payment, idempotency, retry"
                value={ratifyTags}
                onChange={(e) => setRatifyTags(e.target.value)}
              />
            </label>
          </div>
          <button type="submit" style={STYLES.btnPrimary} disabled={busyAction === 'RATIFY_PAGE'}>
            {busyAction === 'RATIFY_PAGE'
              ? 'Ratifying Decision Atom...'
              : 'Ratify as Active Canon Decision'}
          </button>
        </form>

        <div style={{ fontWeight: 700, margin: '14px 0 8px' }}>
          Active Workspace Decision Atoms ({decisions.length})
        </div>
        {decisions.map((d) => (
          <div key={d.decisionId} style={STYLES.decisionCard}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
              <strong>
                {d.decisionId}: {d.title}
              </strong>
              <span style={STYLES.badge('ALIGNED')}>{d.status}</span>
            </div>
            <div style={{ marginBottom: '4px' }}>{d.statement}</div>
            <div style={{ fontSize: '11px', color: '#5E6C84' }}>
              Owner: {d.ownerName} • Tags: {(d.scopeTags || []).join(', ')}
            </div>
          </div>
        ))}
      </div>
    );
  }

  const status = auditData?.status || 'ALIGNED';
  const conflicts = auditData?.conflicts || [];
  const blast = auditData?.blastRadius || {};
  const isGraphSource = blast.source === 'TEAMWORK_GRAPH';

  return (
    <div style={STYLES.container}>
      <div style={STYLES.header}>
        <div style={STYLES.titleGroup}>
          <strong style={{ fontSize: '15px' }}>CANON Guardrail</strong>
          <span style={STYLES.badge(status)}>{status.replace('_', ' ')}</span>
          <span style={STYLES.pill(isGraphSource)}>
            {isGraphSource ? 'Teamwork Graph Active' : 'REST Graph Fallback'}
          </span>
        </div>

        <div style={{ display: 'flex', gap: '6px' }}>
          <button
            style={STYLES.btnSecondary}
            onClick={() => loadJiraAudit(extensionContext?.extension?.issue?.key)}
          >
            Re-Audit
          </button>
          <button
            style={STYLES.btnSecondary}
            onClick={handleSeedReset}
            disabled={busyAction === 'SEED'}
          >
            {busyAction === 'SEED' ? 'Seeding...' : 'Seed Demo'}
          </button>
        </div>
      </div>

      {banner && <div style={STYLES.banner(banner.type)}>{banner.text}</div>}

      <div style={STYLES.metricsRow}>
        <div style={STYLES.metricCard}>
          <div style={STYLES.metricLabel}>Confidence</div>
          <div style={STYLES.metricValue}>{Math.round((auditData?.confidence || 0.9) * 100)}%</div>
        </div>
        <div style={STYLES.metricCard}>
          <div style={STYLES.metricLabel}>Blast Radius Score</div>
          <div style={STYLES.metricValue}>
            {blast.blastRadiusScore ?? 25}/100 ({blast.riskTier || 'LOW'})
          </div>
        </div>
        <div style={STYLES.metricCard}>
          <div style={STYLES.metricLabel}>Active Decisions</div>
          <div style={STYLES.metricValue}>{auditData?.activeDecisionCount || decisions.length}</div>
        </div>
      </div>

      <div style={{ marginBottom: '12px', color: '#42526E' }}>{auditData?.summary}</div>

      {conflicts.length === 0 ? (
        <div style={STYLES.decisionCard}>
          <strong>Aligned with Organizational Memory</strong>
          <p style={{ margin: '6px 0 0', color: '#5E6C84' }}>
            This ticket complies with all {auditData?.activeDecisionCount || decisions.length}{' '}
            ratified Confluence decisions ({decisions.map((d) => d.decisionId).join(', ')}).
          </p>
        </div>
      ) : (
        <div>
          {conflicts.map((conflict) => (
            <div key={conflict.decisionId} style={STYLES.conflictCard}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '6px'
                }}
              >
                <strong style={{ color: '#BF2600', fontSize: '13px' }}>
                  {conflict.decisionId} — {conflict.decisionTitle}
                </strong>
                <span style={STYLES.badge('CONFLICT_DETECTED')}>{conflict.severity}</span>
              </div>

              <div style={{ marginBottom: '6px' }}>
                <strong>Contradiction:</strong> {conflict.explanation}
              </div>
              <div style={{ marginBottom: '6px' }}>
                <strong>Required Remediation:</strong> {conflict.remediation}
              </div>
              <div style={{ fontSize: '11px', color: '#5E6C84' }}>
                Owner: <strong>{conflict.ownerName}</strong> • Source: {conflict.sourceTitle}
              </div>

              <div style={STYLES.buttonRow}>
                <button
                  style={STYLES.btnPrimary}
                  disabled={busyAction === `ALIGN_SCOPE_${conflict.decisionId}`}
                  onClick={() => handleResolutionComment('ALIGN_SCOPE', conflict)}
                >
                  {busyAction === `ALIGN_SCOPE_${conflict.decisionId}`
                    ? 'Posting...'
                    : 'Align Ticket Scope'}
                </button>
                <button
                  style={STYLES.btnSecondary}
                  disabled={busyAction === `PROPOSE_AMENDMENT_${conflict.decisionId}`}
                  onClick={() => handleResolutionComment('PROPOSE_AMENDMENT', conflict)}
                >
                  {busyAction === `PROPOSE_AMENDMENT_${conflict.decisionId}`
                    ? 'Requesting...'
                    : 'Propose Amendment'}
                </button>
                <button
                  style={STYLES.btnWarning}
                  onClick={() => setShowExceptionInput((prev) => !prev)}
                >
                  Log Exception
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {showExceptionInput && (
        <div style={STYLES.decisionCard}>
          <strong>Log Immutable Governance Exception</strong>
          <input
            style={STYLES.input}
            placeholder="Enter architectural justification & expiry target (e.g., Temporary canary until v2.4)..."
            value={exceptionReason}
            onChange={(e) => setExceptionReason(e.target.value)}
          />
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              style={STYLES.btnWarning}
              disabled={busyAction === 'LOG_EXCEPTION'}
              onClick={handleLogException}
            >
              {busyAction === 'LOG_EXCEPTION' ? 'Recording Audit...' : 'Confirm & Record Exception'}
            </button>
            <button style={STYLES.btnSecondary} onClick={() => setShowExceptionInput(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {(auditData?.exceptions || []).length > 0 && (
        <div style={{ marginTop: '12px' }}>
          <div style={{ fontWeight: 700, fontSize: '12px', marginBottom: '6px' }}>
            Recorded Exceptions ({auditData.exceptions.length})
          </div>
          {auditData.exceptions.map((ex) => (
            <div key={ex.auditId} style={{ ...STYLES.decisionCard, padding: '8px 10px' }}>
              <strong>{ex.auditId}</strong> ({(ex.decisionIds || []).join(', ')}) —{' '}
              {ex.justification}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
