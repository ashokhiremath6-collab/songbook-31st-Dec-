---
name: Opening-speed tradeoff
description: Scope and rationale for startup performance changes.
---
Prefer deferring document/audio code downloads over changing playback preparation or song-data freshness when optimizing opening speed.

**Why:** Backing tracks need to remain ready for use; moving decoding to the Play button would exchange startup delay for playback delay. Persistent song caching also introduces stale-edit risks.

**How to apply:** Keep first-play behavior and mutation freshness intact unless a later request explicitly prioritizes a different tradeoff.