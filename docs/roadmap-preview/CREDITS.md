# Sound and effects preview credits

This local preview is part of the Magic v Machine roadmap. The author
listings and the licences included in the three Kenney archives identify the
assets as [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
Artist credits are included here and should accompany the assets when used.

## Audio files

The game now uses four of the five preview cues. The timing success cue
remains here as a sample from the original preview. The playable build
has no timed combat prompts and omits both versions of that cue.

| Preview | Original | Edit | Duration |
| --- | --- | --- | --- |
| `ui-confirm` | `confirmation_003.ogg`, Kenney Interface Sounds | Trim to the opening, add a 20ms fade and lower by 13 dB | 0.11 to 0.12s |
| `timing-success` | `confirmation_001.ogg`, Kenney Interface Sounds | Lower by 8 dB | 0.30s |
| `guard-break` | `impactMetal_002.ogg`, Kenney Sci-fi Sounds | Lower by 5 dB | 0.48s |
| `ambush` | `doorOpen_000.ogg`, Kenney Sci-fi Sounds | Lower by 9 dB | 0.55s |
| `recap` | `forceField_000.ogg`, Kenney Sci-fi Sounds | Lower pitch by playing at 85% of source rate and lower by 10 dB | 1.13s |
| `loaben-menu` | *Loaben*, James Gargette (cinameng) | Use the first 35.8s, overlap the edges by 0.8s and raise by 8.3 dB | 35.0s |
| `pondering-sector-5` | *Pondering the Cosmos*, Ruskerdax | Use 21.5s to 113.5s, overlap the edges by 1.5s and lower by 4 dB | 90.5s |

Each cue is mono at 48 kHz. Each music edit is stereo at 48 kHz. Vorbis and
AAC use the same source edit. Five cues total about 58 KiB across both
formats. The two music edits total about 1.32 MiB for Vorbis or 1.96 MiB
for AAC. Loaben measures -22.2 LUFS in both formats. Pondering the Cosmos
measures -21.5 LUFS in Vorbis and -21.4 LUFS in AAC. Loop playback still needs
to be auditioned in the game and on physical phones, where the media
player can introduce a gap.

- [Kenney Interface Sounds](https://kenney.nl/assets/interface-sounds) and [Kenney's original archive listing](https://opengameart.org/content/interface-sounds).
- [Kenney Sci-fi Sounds](https://kenney.nl/assets/sci-fi-sounds) and [Kenney's original archive listing](https://opengameart.org/content/sci-fi-sounds).
- [Loaben by James Gargette](https://opengameart.org/content/loaben).
- [Pondering the Cosmos by Ruskerdax](https://opengameart.org/content/pondering-the-cosmos).

## Playback and asset record for v1.15

The game ships seven music tracks and 30 effects. Each has an Ogg Vorbis
and an AAC M4A version for browser playback. Native packages use AAC. The
worker installs both small effect formats. Music streams on demand, with
an optional in-game cache for one codec. This is for offline gameplay only.
There is no standalone music export, link to a raw recording, soundtrack
sale or Content ID claim.

### Music by Karl Casey @ White Bat Audio

The retained project masters `music/synth1.ogg`, `music/synth2.ogg`,
`music/synth3.ogg` and `music/synth4.ogg` are the four local parts of
*2 Hour Synthwave MIX - L.A. Sunset // Royalty Free Copyright Safe Music*
(White Bat Audio, 2024, as identified in their embedded tags). They
remain unchanged, including the existing AAC compatibility encodes.
The game uses them as background music for Sectors 1 to 4. Settings
credits the artist using the wording above. See the [licence agreement](https://whitebataudio.com/pages/license-agreement)
and [game distribution guidance](https://whitebataudio.com/pages/faq).
Contact the artist before a major release. No recording was used as
input to a music model. No new third-party recordings were downloaded.

### Original music and effects for Magic v Machine

Downtown Afterglow replaces the prior Lofi recording. The saved selector
key stays `lofi`. The project created the following original audio with
OpenAI Sound for this game. Use of generated output is covered by the
account's [OpenAI terms](https://openai.com/policies/terms-of-use/).
The in-game credit names the track and tool. The source WAVs and generation
state stay outside the public bundle.

* `music/downtown-afterglow` uses the first 16 seconds of the original
  `downtown-afterglow.wav` study at -3.6 dB and its original continuation
  `music-159s-2054a0d081f7.wav` at -1.6 dB. Join with a 1.9 second
  crossfade, then overlap the ends by four seconds for the loop. The
  resulting track is 169.1 seconds, 48 kHz stereo, Vorbis quality 4 or
  128 kbps AAC.
* The four Kenney cues, menu music and Sector 5 music retain the CC0
  edits and credits above. The following 26 effects replace all remaining
  legacy samples because their individual source licences could not be
  verified. No [Sonniss bundle](https://sonniss.com/gdc-bundle-license/)
  recordings are included in this bank.

The original source reels were M (`mvm-impact-study.wav`),
E (`music-18s-0379d726cab1.wav`), F (`music-18s-aee9194241b1.wav`),
W (`music-16s-a3d0c2e898c3.wav`) and S (`music-14s-7866c4c8f847.wav`).
Each `sfx/` edit uses the source range and playback rate below, a 45 Hz
high-pass, a 15,800 Hz low-pass, 2 ms fade-in, the listed fade-out and
peak normalisation before encoding. All are 48 kHz mono, Vorbis quality 5
or 96 kbps AAC.

| Effect | Reel | Seconds | Rate | Peak dBFS | Fade ms |
| --- | --- | --- | --- | --- | --- |
| `attack` | M | 1.54 to 1.993 | 1.32 | -15 | 80 |
| `beam` | E | 3.973 to 4.85 | 0.86 | -13 | 185 |
| `buy` | F | 1.996 to 2.19 | 0.87 | -15 | 39 |
| `chains` | F | 7.995 to 8.51 | 0.81 | -13 | 88 |
| `click` | M | 0.119 to 0.217 | 1 | -16 | 23 |
| `dart` | E | 0.01 to 0.22 | 1.01 | -13 | 32 |
| `defend` | F | 5.995 to 6.35 | 0.72 | -15 | 114 |
| `digital_sever` | E | 15.88 to 16.27 | 0.89 | -12 | 64 |
| `earthquake` | W | 6.07 to 7.57 | 0.98 | -10 | 155 |
| `explosion` | W | 1.984 to 2.86 | 0.96 | -10 | 190 |
| `glitch_attack` | E | 5.995 to 6.69 | 1.46 | -14 | 84 |
| `grid_fracture` | W | 3.985 to 4.38 | 0.61 | -12 | 96 |
| `heartbeat` | S | 2.016 to 2.56 | 0.98 | -10 | 110 |
| `hex_barrier` | S | 5.61 to 6.88 | 1.52 | -15 | 140 |
| `hit` | M | 2.015 to 2.365 | 0.94 | -9 | 110 |
| `laser` | E | 2 to 2.55 | 1.21 | -15 | 124 |
| `mana` | S | 11.983 to 12.49 | 1.12 | -13 | 122 |
| `meteor` | W | 9.985 to 10.85 | 0.64 | -10 | 180 |
| `orbital_strike` | W | 9.985 to 10.97 | 0.97 | -12 | 160 |
| `overclock` | E | 9.967 to 11.26 | 1.29 | -16 | 121 |
| `print` | E | 13.997 to 14.46 | 0.97 | -13 | 68 |
| `siren` | S | 0 to 0.59 | 0.85 | -16 | 65 |
| `snap` | F | 3.99 to 4.2 | 1.12 | -14 | 36 |
| `ticking` | F | 14.05 to 14.17 | 1.24 | -17 | 29 |
| `upgrade` | M | 6.42 to 7.9 | 1.47 | -14 | 211 |
| `zap` | E | 6.17 to 6.7 | 0.8 | -12 | 137 |

### Boss music

These seven original OpenAI Sound recordings were made for Magic v Machine.
The [OpenAI terms](https://openai.com/policies/terms-of-use/) above apply.
The files in `music/` use the approved Nightfall stereo loop masters at
32 kHz and -18 LUFS. Each edit aligns complete bars, blends the splice and
keeps neighbouring samples at the wrap. Both the Vorbis quality 5 and the
128 kbps AAC copies were encoded directly from each WAV master.

| File | Encounter | Original recording | Start (s) | Blend (s) | Frames |
|---|---|---|---:|---:|---:|
| boss-1 | Sunwatch | music-80s-2e09ed3a78f5.wav | 1.926531 | 0.65 | 1791989 |
| boss-2 | Siphon Queen | music-80s-c4505eaa8051.wav | 5.922531 | 3 | 1536000 |
| boss-3 | Blast Giant | music-80s-22e5262c6ca3.wav | 6.623687 | 1.083344 | 1706660 |
| boss-4 | Needle Queen | music-80s-da0323614933.wav | 4.744719 | 0.52 | 1638400 |
| boss-5 | Fourth Fold | music-80s-c6a1fc35839d.wav | 1.746125 | 0.590906 | 1861800 |
| boss-6 | Paper Reaper | music-80s-7c4dbb01d475.wav | 3.672844 | 2.5 | 1800000 |
| boss-7 | Watch Tower | music-80s-b02bf36b40ce.wav | 6.476063 | 2.181812 | 1675640 |

## Visual files

| Preview | Original | Suggested use |
| --- | --- | --- |
| `impact-glint.png` | `star_04.png` | Short glint at a shield break |
| `weak-point-flare.png` | `star_08.png` | Mark an exposed target |
| `alert-ring.png` | `circle_02.png` | Mark the source of a forecast ambush |

All three come from the Kenney Particle Pack. The preview uses 128px
white RGBA masks, with source brightness converted to alpha so the shapes
can be tinted without a black background. The files total about 15 KiB.
Use the existing particle pool, cap decorative bursts at the current
effects tier and pair all actionable indicators with text. [Kenney Particle Pack](https://kenney.nl/assets/particle-pack) and [Kenney's original archive listing](https://opengameart.org/content/particle-pack-80-sprites).

## Campaign artwork in v1.13.0

The six landscapes in `src/assets/sectors.png` are original images generated
for the Magic v Machine design preview with OpenAI image generation. The game
uses the same 1536 by 1024 image for the Prison and five sectors. It selects
one panel at a time and crops the view to fit the map or battlefield. The
operator portraits, boss shapes and signature effects are original drawing
code in `src/effects/facets.js`. These visuals use no third-party art packs.
