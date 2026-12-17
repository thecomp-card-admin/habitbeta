# Identity note (proposal, 2026-12-17)

Status: proposal for VP. Only the rank ladder is built (branch `feat/ranks`). The name, icon and palette below change nothing until VP picks.

## Name
- **Proposed: Reps.** Short enough for a home-screen label, says "small things done again and again", and ties the app to the gym side (CBE, Lift credit, Strength) without being a gym app. Tagline: "Every rep counts."
- Runner-up: **Questline** (tasks are quests, habits are daily quests). Stronger RPG feel, weaker on a home screen (truncates on some phones).
- Keep "Habits" if VP prefers plain. Renaming touches the manifest, `<title>`, the apple title and backup file names, so it ships as its own branch after a yes.

## Mark
- Today's mark: the in-app Habits glyph (loop + check), white on orange, beta badge (branch `fix/pwa-offline`, which also fixes the missing icons).
- With a new name: keep the loop + check (it already reads as "repeat and finish"); stable build on a deep indigo field so beta (orange) and stable never look alike on one phone.

## Palette
- Keep the iOS system colors the app already uses for lists and skills (users pick them; they work in light and dark).
- Brand accents only: indigo `#5856D6` (stable app, level bar), orange `#FF9500` (beta, streak fire), gold gradient `#FFD60A → #FF9F0A` (level-up), purple-to-orange `#BF5AF2 → #FF9F0A` (new rank). No new background colors: the Reminders look stays.

## Voice
- Coach in the dugout, not a hype man. Short, plain, specific: "Logged for Monday." "3 left today." "Grinder at level 10."
- Praise is two words max ("Clean.", "Let's go!": the existing PRAISE list fits). No exclamation stacks, no guilt copy for missed days, no emoji in sentences (emoji live in icons and chips).
- Numbers do the talking: XP, streak, level, rank.

## Progression (built in feat/ranks)
- Ranks by overall level, sports-career ladder: Rookie (1), Regular (5), Grinder (10), Pro (15), All-Star (20), Veteran (30), MVP (40), Hall of Famer (50), Legend (75), GOAT (100). Spacing follows the XP curve: early ranks come within weeks, GOAT is years.
- Shown on Skills (rank + "next rank at level N"); level-up banners name the rank; crossing a rank gets its own "New rank" banner (longer, purple-orange) and a short vibration where the device supports it (Android/desktop; iPhone web apps can't vibrate).
- Display only: nothing stored, no sync or backup change; every existing account just gets its rank.

## Why
- VP's long-term goal is a tool for "tracking your whole day" that could serve other people; a name and a progression arc are what make a habit app feel like a game you return to, and the sports ladder matches his world (Yankees, fantasy leagues, The Comp).
