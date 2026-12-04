# Composer Intent Prediction

Domain vocabulary for predicting and gating the user's next message in an empty Antigravity composer.

## Language

**Intent Suggestion**:
A single predicted next user message rendered as inline ghost text in an empty composer, requiring explicit user adoption via `Tab`.
_Avoid_: Autocomplete, completion, recommended reply

**Abstention**:
A deliberate decision to display no Intent Suggestion, limited to Pre-Gate states such as pending approval, interrupted turns, Soft Backoff, or standalone Q&A; a normal outcome, not an error or empty failure.
_Avoid_: Empty result, miss, prediction failure

**Fallback Suggestion**:
A broadly useful Intent Suggestion grounded in the latest reply, such as verifying the result or continuing the stated next step, returned when the model cannot confidently predict the user's exact next message.
_Avoid_: Default reply, generic hint

**Display Precision**:
The proportion of shown Intent Suggestions that the user adopts or considers directly aligned with their intended next message.
_Avoid_: Accuracy, hit rate

**Replay Eval**:
An offline evaluation that replays historical conversation states through baseline and candidate predictors and scores their Intent Suggestions and Abstentions against the user's actual subsequent message.
_Avoid_: Benchmark, A/B test, unit test

## Context Signals

**Session Brief**:
A bounded, structured summary of the current conversation's Session Goal, User Constraints, recent exchanges, Action Digest, and remaining steps used to predict the next user message.
_Avoid_: Context dump, prompt summary, transcript snippet

**Session Goal**:
The user's original objective captured from the opening turn of the conversation, kept as a stable anchor across long threads.
_Avoid_: First message, conversation title

**User Constraint**:
An explicit restriction, correction, or preference stated by the user earlier in the conversation that remains binding across later turns.
_Avoid_: Rule, instruction, prompt memory

**Action Digest**:
A compact record of concrete work performed during recent turns, such as modified targets, executed commands, and pass or fail outcomes, without raw code or logs.
_Avoid_: Tool log, command output, diff

## Gating

**Pre-Gate**:
A local check performed before calling any model that triggers Abstention during low-value states such as interrupted turns, pending approval prompts, or standalone Q&A.
_Avoid_: Pre-filter, debounce

**Soft Backoff**:
A per-conversation reduced-frequency state entered after repeated unaccepted suggestions, suppressing routine turns while still allowing prediction on a Strong Cue.
_Avoid_: Cooldown, mute, circuit breaker

**Strong Cue**:
An explicit, high-confidence signal that a concrete next user action is pending, such as unfinished plan steps, a failed check, or a direct choice posed by the assistant.
_Avoid_: Trigger, heuristic, hint

**Adoption Feedback**:
A session-local user response to a displayed Intent Suggestion, categorized as adopted, dismissed, or ignored.
_Avoid_: Telemetry, usage tracking, click log
