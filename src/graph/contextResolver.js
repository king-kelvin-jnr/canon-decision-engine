import api, { route } from '@forge/api';

const TEAMWORK_GRAPH_BLAST_RADIUS_QUERY = `
  query canon_getIssueBlastRadius($issueAri: ID!, $first: Int!, $after: String) {
    graphStore {
      cypherQuery(
        query: "MATCH (issue:JiraIssue {id: $issueAri})-[rel]-(connected) RETURN connected.id AS id, labels(connected) AS types, type(rel) AS relationship"
        params: { issueAri: $issueAri }
      ) {
        edges {
          cursor
          node {
            columns {
              key
              value
            }
          }
        }
        pageInfo {
          hasNextPage
          endCursor
        }
      }
    }
  }
`;

export function buildIssueAri(cloudId, issueId) {
  if (!cloudId || !issueId) return null;
  return `ari:cloud:jira:${cloudId}:issue/${issueId}`;
}

export async function resolveIssueBlastRadius({ issueKey, issueId, cloudId }) {
  const issueAri = buildIssueAri(cloudId, issueId);

  if (issueAri) {
    try {
      const graphResponse = await api.asApp().requestGraph(TEAMWORK_GRAPH_BLAST_RADIUS_QUERY, {
        issueAri,
        first: 25,
        after: null
      });

      if (graphResponse.ok) {
        const body = await graphResponse.json();
        const edges = body?.data?.graphStore?.cypherQuery?.edges || [];
        const hasNextPage = Boolean(body?.data?.graphStore?.cypherQuery?.pageInfo?.hasNextPage);

        if (!body.errors && edges.length > 0) {
          const dependentItems = edges.map((edge, idx) => {
            const cols = edge?.node?.columns || [];
            const idCol = cols.find((c) => c.key === 'id')?.value || `node-${idx + 1}`;
            const relCol = cols.find((c) => c.key === 'relationship')?.value || 'RELATED_TO';
            const typeCol = cols.find((c) => c.key === 'types')?.value || ['AtlassianEntity'];
            return {
              id: String(idCol),
              title: String(idCol).split('/').pop(),
              type: Array.isArray(typeCol) ? typeCol.join(', ') : String(typeCol),
              relationship: String(relCol)
            };
          });

          const rawScore = Math.min(100, 20 + dependentItems.length * 16 + (hasNextPage ? 15 : 0));
          return {
            source: 'TEAMWORK_GRAPH',
            issueAri,
            blastRadiusScore: rawScore,
            riskTier: rawScore >= 70 ? 'HIGH' : rawScore >= 40 ? 'MEDIUM' : 'LOW',
            dependentCount: dependentItems.length,
            hasMorePages: hasNextPage,
            dependentItems: dependentItems.slice(0, 8)
          };
        }
      }
    } catch (_graphErr) {
      // Fall through cleanly to Jira/Confluence REST fallback on fresh sandboxes
    }
  }

  return await resolveViaRestFallback(issueKey);
}

async function resolveViaRestFallback(issueKey) {
  if (!issueKey) {
    return {
      source: 'REST_FALLBACK',
      issueAri: null,
      blastRadiusScore: 15,
      riskTier: 'LOW',
      dependentCount: 0,
      hasMorePages: false,
      dependentItems: []
    };
  }

  const dependentItems = [];
  let projectKey = issueKey.split('-')[0] || 'PROJ';

  try {
    const issueRes = await api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${issueKey}?fields=issuelinks,subtasks,parent,project,priority`);

    if (issueRes.ok) {
      const issueData = await issueRes.json();
      const fields = issueData.fields || {};
      projectKey = fields.project?.key || projectKey;

      if (fields.parent) {
        dependentItems.push({
          id: fields.parent.key,
          title: `${fields.parent.key}: ${fields.parent.fields?.summary || 'Parent Epic'}`,
          type: 'JiraParentEpic',
          relationship: 'CHILD_OF'
        });
      }

      for (const sub of fields.subtasks || []) {
        dependentItems.push({
          id: sub.key,
          title: `${sub.key}: ${sub.fields?.summary || 'Subtask'}`,
          type: 'JiraSubtask',
          relationship: 'PARENT_OF'
        });
      }

      for (const link of fields.issuelinks || []) {
        const target = link.outwardIssue || link.inwardIssue;
        if (target) {
          dependentItems.push({
            id: target.key,
            title: `${target.key}: ${target.fields?.summary || 'Linked Issue'}`,
            type: 'JiraIssue',
            relationship: link.type?.outward || link.type?.name || 'LINKS_TO'
          });
        }
      }
    }

    const remoteRes = await api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`);

    if (remoteRes.ok) {
      const remoteLinks = await remoteRes.json();
      for (const rl of remoteLinks || []) {
        dependentItems.push({
          id: String(rl.id),
          title: rl.object?.title || rl.object?.url || 'Confluence Page Link',
          type: 'ConfluencePage',
          relationship: 'DOCUMENTS'
        });
      }
    }
  } catch (_restErr) {
    // Keep baseline metrics if sandbox has minimal permissions or fresh state
  }

  const computedScore = Math.min(100, 25 + dependentItems.length * 15);
  return {
    source: 'REST_FALLBACK',
    issueAri: null,
    projectKey,
    blastRadiusScore: computedScore,
    riskTier: computedScore >= 70 ? 'HIGH' : computedScore >= 40 ? 'MEDIUM' : 'LOW',
    dependentCount: dependentItems.length,
    hasMorePages: false,
    dependentItems: dependentItems.slice(0, 8)
  };
}