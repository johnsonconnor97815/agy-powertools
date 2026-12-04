---
status: accepted
---

# Use Per-Conversation Soft Backoff With Strong-Cue Bypass

After three consecutive ignored Intent Suggestions within the same conversation (typed over or dismissed via `Escape`), the predictor enters Soft Backoff instead of hard-muting the session. During Soft Backoff, routine turns abstain locally to save latency and API cost, while turns carrying a Strong Cue (unfinished plan steps, a failing command or test, or an explicit option prompt) still invoke prediction; accepting any suggestion or switching conversations resets the state immediately.

## Considered Options

- **No backoff (stateless per-turn gating only)**: Simpler, but continues issuing external API requests throughout long exploratory or brainstorming chats where the user ignores every suggestion.
- **Hard mute after repeated ignores**: Cuts API calls further, but makes the feature appear broken when an obvious workflow boundary later arrives.
