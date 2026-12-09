---
title: Known issues
type: news
pinned: true
draft: true
date: 2026-12-09 17:00
summary: Some players see the race stutter. What to try now, and what the next update changes.
link: https://github.com/Stormy1701/GT-Enhanced/issues
---

Some players have reported problems with 0.9.3. This post explains what to do about them until the next update is out, and it stays at the top of the news until then.

## Stutter on the track

On some PCs the race stutters while the menus stay smooth. The cause isn't known yet. It isn't the HD textures loading, because they all finish before the race starts. That leaves two likely causes: the graphics card running out of power at the default resolution, or the game's frame rate not lining up with the monitor's refresh rate.

Until the update, try these:

- **Lower the resolution.** In Options > Display > Resolution, pick 1080p or 720p, then restart the game. The default, 1440p, is a lot of work for laptop and older graphics cards.
- **Switch the display mode.** In Options > Display > Display Mode, try Borderless if you play in a window, or Window if you play borderless. F11 also switches.
- **Watch the fps in the window title.** In Window mode, the title bar shows the frame rate during a race. Around 59.8 is normal, even though the race itself runs at 30. If the number drops when the stutter happens, your PC is falling behind, and a lower resolution should help. If it stays at 59.8, the cause is timing against your monitor, and lowering the resolution won't help.

## What the next update changes

The next update doesn't fix the stutter yet. It makes the cause possible to find. gtrecomp.log, next to gtrecomp.exe, will record your graphics card and driver, your monitor's refresh rate, the resolution you play at and how long each frame took while you drive. None of that was in the reports so far, and it's the part needed to fix this.

## Reporting it

Open an issue on GitHub and include:

- your graphics card and your monitor's refresh rate
- the fps in the window title when it stutters
- whether 1080p or 720p made it better
- gtrecomp.log from a session where it stuttered

Thanks to the players who reported it.
