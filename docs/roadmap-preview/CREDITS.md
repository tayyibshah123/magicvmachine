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
