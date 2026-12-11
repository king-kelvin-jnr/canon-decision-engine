
# CANON — Decision Decay & Contradiction Engine

**Ambient organizational memory that catches Jira contradictions against ratified Confluence decisions before bad architecture ships.**

Built on **Atlassian Forge** (`nodejs22.x`) for **Codegeist 2026**.

---

## Core Capabilities

- **Confluence Decision Ratification (`confluence:contentBylineItem` + Triggers):** Extracts Architecture Decision Records (ADRs), RFCs, and policy mandates into structured **Decision Atoms** (`DEC-101`, `DEC-102`, `DEC-103`, etc.) stored in Forge Storage.
- **Real-Time Jira Decision Guardrail (`jira:issuePanel` + Triggers):** Audits Jira issues automatically on creation/update and on demand, surfacing contradiction severity, confidence score, decision owner, and concrete remediation steps.
- **Teamwork Graph Blast Radius (`api.asApp().requestGraph`):** Evaluates downstream dependency risk across connected Jira issues, parent epics, subtasks, and Confluence pages (with automatic Jira REST API fallback).
- **One-Click Resolution Workflows:** Engineers can **Align Ticket Scope**, **Propose an Amendment**, or **Log an Immutable Compliance Exception** directly onto the Jira issue activity feed.
- **Rovo Agent & MCP Server (`rovo:agent` + `rovo:mcp`):** Exposes `check-decision-conflicts` and `list-active-decisions` to both the **Canon Decision Arbiter** Rovo agent and external MCP-compatible AI coding tools.

---

## Project Structure

```text
├── manifest.yml                 # Forge modules, scopes, Rovo Agent, MCP Server & triggers
├── package.json                 # Forge backend dependencies
├── src/
│   ├── index.js                 # Forge UI resolvers, Jira/Confluence triggers & Rovo actions
│   ├── engine/
│   │   └── contradiction.js     # Deterministic + optional LLM contradiction & extraction engine
│   ├── graph/
│   │   └── contextResolver.js   # Teamwork Graph Cypher blast radius resolver + REST fallback
│   └── storage/
│       └── decisionStore.js     # Forge Storage persistence for Decision Atoms & audit logs
└── static/
    └── canon-panel/             # React Custom UI for Jira Issue Panel & Confluence Byline
