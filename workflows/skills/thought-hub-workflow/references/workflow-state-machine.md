# Workflow state machine

`INIT → MCP_PREFLIGHT → SOURCE_DISCOVERY → SOURCE_READ → ANALYSIS → CROSS_SESSION_CONTEXT (optional) → DRAFT_VALIDATION → AUDIT → WRITE_APPROVAL → WRITE → READ_BACK → COMPLETE`.

Failure rules:
- MCP_PREFLIGHT failure: stop before source reads/writes.
- SOURCE_READ incomplete: disclose partial state; never mark complete.
- DRAFT_VALIDATION failure: repair before audit.
- AUDIT critical/major finding: stop write, repair and re-audit.
- WRITE failure: report exact MCP error; do not claim success.
- READ_BACK mismatch: mark incomplete and preserve returned artifact ID for recovery.
