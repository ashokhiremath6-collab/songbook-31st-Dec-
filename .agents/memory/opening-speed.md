---
name: Opening-speed tradeoff
description: Scope and rationale for startup performance changes.
---
Prefer deferring document/audio code downloads over changing playback preparation or song-data freshness when optimizing opening speed.

**Why:** Backing tracks need to remain ready for use; moving decoding to the Play button would exchange startup delay for playback delay. Persistent song caching also introduces stale-edit risks.

**How to apply:** Keep first-play behavior and mutation freshness intact unless a later request explicitly prioritizes a different tradeoff.

Audio preparation must not await browser playback permission.

**Why:** A suspended AudioContext's resume promise can remain pending without a user gesture. Lazy mounting can expose this browser restriction and prevent the download from even starting.

**How to apply:** Fetch and decode while suspended; resume audio output only on playback. Test preparation with a resume promise that never resolves.

The track should play with one click.

**Why:** The user explicitly requires this behavior.

**How to apply:** A Play press while loading or processing must queue playback, not require another press when ready. Keep mobile gesture unlocking in that first press.