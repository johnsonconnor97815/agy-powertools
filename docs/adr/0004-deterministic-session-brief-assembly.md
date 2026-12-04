---
status: accepted
---

# Assemble Session Brief Deterministically Without Background LLM Summarization

The Session Brief is built deterministically on the sidecar from local transcript and progress records using fixed priority sections (Session Goal, User Constraints, remaining task steps, Action Digest, and recent turns) within a bounded character budget, rather than running a secondary background LLM summarizer. This keeps pre-request assembly to a few milliseconds with zero extra API calls, makes prompt construction fully testable with deterministic unit tests, and matches upstream simplicity requirements.

## Considered Options

- **Background rolling LLM summary**: Could capture implicit preferences lacking explicit constraint wording, but adds extra token cost, asynchronous cache-coherence complexity, and higher upstream review friction.
