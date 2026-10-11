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

For iPhone playback, call the real media element's play method within the tap whenever the original or processed track is already available; do not first await a silent clip or buffering event.

**Why:** The user reported the published iPhone app ignoring repeated Play presses and starting when exiting. Prior Chromium mobile-emulation checks passed and did not establish physical Safari behavior. The silent unlock file also had zero audio samples.

**How to apply:** Preserve synchronous playback requests for ready tracks, use actual audio samples for any preparation unlock, bound waits, and invalidate pending playback on song exit. Never report mobile emulation as verification on an actual iPhone.