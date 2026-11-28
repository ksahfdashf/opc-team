# Preapproval proposal review

The scripts/opc-plan-review.cjs helper records independent proposal review before
user approval. It does not start agents, run project commands, grant approval, or
replace approved-proposal and QA evidence. Build and plan tasks require this gate
when submitting a proposal. Read-only review tasks are exempt.

For plugin execution, resolve `<skill-dir>` from the actual loaded parent
`SKILL.md`, not a global installation directory or a cached version string.
See [plugin-runtime.md](plugin-runtime.md). Reviewer responsibilities are
provided through [roles.md](roles.md) to actual generic subagents; these files
do not register custom agents.

## Evidence and independence

The director records the actual proposal author and delegates separate product,
architect, engineer, and QA perspectives to actual child agents/contexts. Use the
runtime IDs returned by delegation, never role names or fabricated identities.
The author cannot review their own proposal. Every reviewer has distinct agent
and context IDs; one agent/context cannot supply multiple role perspectives.
Standard and light require all four independent perspectives. Light can shorten
reports, not independence. Strict requires two independent reviewers per role.

For every profile, initial review contexts receive only the common requirements,
source facts, and their assigned perspective. When delegation supports
fork_turns, use none. Do not expose early reviewers' conclusions to reviewers
dispatched later. Exchange findings after the independent first round.

The helper validates declared IDs, separation, snapshots, hashes, and history. It
cannot authenticate runtime identity or prove the reasoning is correct. The
director verifies actual delegation and source provenance. Editable local JSON is
an evidence ledger, not a security boundary or a semantic correctness guarantee.
Synthetic fixtures never count as real review evidence. There is no conflict or
finding quota: a supported pass with an empty findings array is valid.

## Initialize and review

The task-local plan-review.json is created lazily and cannot be reinitialized to
discard history or reset budgets. Author context is optional if unavailable;
author agent ID is mandatory. The candidate path remains stable for the ledger
lifetime. An alternative plan file cannot inherit the original source review.

    node scripts/opc-plan-review.cjs init <taskDir> --plan proposal.md --author-agent <actual-author-id> --author-context <actual-context-id>
    node scripts/opc-plan-review.cjs record-review <taskDir> --spec reviews/product-review.json
    node scripts/opc-plan-review.cjs check <taskDir> --plan proposal.md

Example review spec (replace identity placeholders with actual runtime IDs):

    {
      "id": "REVIEW-001",
      "role": "product",
      "agentId": "<actual-child-id>",
      "contextId": "<actual-child-context-id>",
      "verdict": "revise",
      "reportFile": "reviews/product-001.md",
      "summary": "Failure behavior has no observable acceptance condition",
      "basis": ["Compared proposal failure flow with AC-001 and requirements.md"],
      "findings": [{
        "id": "ISSUE-001",
        "severity": "major",
        "ref": "AC-001",
        "evidence": "Success flow exists but no recoverable failure state",
        "requestedChange": "Define failure states and acceptance conditions",
        "owner": "product"
      }]
    }

Verdicts are pass, revise, or block. Nonpassing reviews require actionable
findings. Passing reviews may have no findings or minor findings only. Each
finding requires an immutable unique ISSUE-001 style ID, severity (blocking,
major, minor), concrete AC/source reference, evidence, requestedChange, and owner
(product, architect, engineer, qa; director is supported for migrated delivery
returns). Optional sourceReturnId (RETURN-001) connects
an existing preapproval quality return; the legacy bridge also compares the exact
reference, owner, evidence, and requested change against that return.

Every record snapshots actual candidate Markdown bytes, semantic requirements
from quality.json (sorted AC id, summary, owner), and actual requirements.md bytes
when present. Document absence is bound too: adding it invalidates old evidence.
Later implementation files, check IDs, architecture mappings, and timestamps do
not alter the semantic snapshot. Changing profile cannot downgrade independence.
Every report must be a separate nonempty task-local regular file. Its actual
SHA-256 is recorded. Review/recheck IDs, finding IDs, and report sources are
immutable. Use a new report for every record. Missing or modified historical
reports invalidate the gate, even if a newer report exists.

## Return, revise, and original-reviewer recheck

Route findings to their owner, revise the actual plan/semantic requirements, and
send the revision to the original reviewer in their original context. An owner's
completion statement does not close a finding. Recheck spec:

    {
      "id": "RECHECK-001",
      "issueId": "ISSUE-001",
      "agentId": "<same-original-reviewer-id>",
      "contextId": "<same-original-context-id>",
      "verdict": "resolved",
      "reportFile": "reviews/product-recheck-001.md",
      "summary": "Compared changed failure behavior against the original finding",
      "basis": ["Current proposal defines retry and the AC-001 failure assertion"],
      "rationale": "The revision defines the observable failure state and matching acceptance condition"
    }

    node scripts/opc-plan-review.cjs recheck <taskDir> --spec reviews/recheck-001.json

Recheck verdicts are resolved or open. Resolved requires concrete written
rationale and actual candidate input changes against the original review.
Changed owner notes, report text, file/check mappings, or an unchanged candidate
cannot satisfy this. Wrong reviewer/context, altered original source, and no-op
revision reject closure. A minor finding alone may use disposition accept-minor,
with resolved and a written acceptance rationale from the original reviewer.
This explicitly accepted minor can retain unchanged candidate inputs. Blocking
and major findings can never use the acceptance disposition.

After every candidate edit every participating reviewer provides a fresh full
perspective review with new review ID/report. Old findings persist until separate
rechecks; a later pass with no findings does not erase them. Resolutions are
bound to the recheck's candidate. A later revision makes closure stale until the
original reviewer rechecks the current candidate, even when every role has
already passed it. If the original reviewer is unavailable, escalate rather than
inventing reviewer continuity.

## Bounded corrections and diagnostics

At most three global correction rounds are automatic. One changed candidate
snapshot after findings exist is a round: four parallel findings/rechecks on the
same candidate are not four rounds. Switching back to earlier content is still
a change. The fourth round persistently sets blocked-review. Reinitialization,
reviewer rotation, profile changes, and new report IDs cannot silently reset
history. Escalate for a new explicit decision before additional automatic work.

The read-only API check(taskDir, {plan: 'proposal.md'}) returns passed, string
errors, structured details (code/message and optional role/record/issue),
fingerprint, candidate, profile, correctionRounds, and exempt. Expected missing,
malformed, stale, unresolved, or escalated evidence returns failed diagnostics
rather than throwing. It never creates/updates files. The SHA-256 fingerprint
binds candidate inputs, the raw review ledger, and actual report sources, so an
approval can bind that fingerprint and reject later review-history mutations.

resolvedIssue(taskDir, issueId) returns validated current issue, review, recheck,
and candidate or throws a structured error. CLI failures expose code/message.
Writes use an exclusive .opc-plan-review.lock and atomic rename. Paths stay
inside the real task directory and cannot traverse links/junctions, absolute
paths, or parent traversal. Review specs never execute command properties or
arbitrary code. Cooperative locking does not stop uncooperative local writers;
source freshness and approval fingerprints detect subsequent evidence changes.
