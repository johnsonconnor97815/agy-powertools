---
status: accepted
---

# Preserve Single-Line Tab Ghost-Text UI Without Adding Settings

Intent Prediction v2 keeps the existing single-line inline ghost-text `Tab` interaction and adds no new settings toggles, UI panels, or locale entries. Frontend changes are limited to reporting pending-approval state and Adoption Feedback while preserving the existing `beta.predictIntent` fallback to DOM turns when local transcripts are unavailable, keeping the upstream PR footprint small and avoiding merge conflicts across 13 locale packs.

## Considered Options

- **Add aggressiveness toggle or multi-candidate picker in Settings**: Offers finer user control, but requires schema changes in `settings.mjs`, UI changes in `native-panels.js`, translations across 13 locales, and broad UI regression updates.
