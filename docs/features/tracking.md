# Team tracking

`features/tracking/`

Follows a competitive team as it changes: which version of it was played, and every battle played with
it. The agreed rules and what comes next are in
[#177](https://github.com/jportoh/pokemon-showdown-nx/issues/177); so far battles are recorded, and a
tracked team has a Performance page.

## Words

- **Tracked team**: its player asked for it (+ on the team's page, held to confirm). The server has to
  say the team is valid first. It can't be turned off: only deleting the team ends it.
- **Version**: the exact contents a team was played with. **Playing** makes one, not editing. Species,
  item, ability, moves, nature and stat points count; nicknames, shinies and orders don't
  (`versionKey`). Contents played before are that same version again.
- **Battle record**: one battle, with its log.

## Files

| File | Role |
| --- | --- |
| `models/tracking.ts` | The shapes that are saved |
| `state/battle-recorder.ts` | Listens to the battle rooms and records ours as they end |
| `state/tracking-store.ts` | The tracked teams, their versions and battles, on the device |
| `data/team-version.ts` | What makes a version |
| `data/battle-facts.ts` | What a log says of its battle, and which lines are kept (no chat) |
| `data/request-team.ts` | Which of the teams sent a battle is played with |

| `data/battle-digest.ts` | What the statistics need of a battle, read once from its log |
| `data/team-stats.ts` | The statistics: results, each Pokémon and its moves, matchups |
| `data/standouts.ts` | The facts worth pointing out, and how many battles each needs |
| `data/version-changes.ts`, `data/restore-version.ts` | What changed between two versions, and a team taken back to one |
| `state/team-performance.ts` | Reads a team's battles a few per frame and keeps its statistics |

The questions (track, delete with its history) are the teambuilder's `gl/track-view.ts`, and the
chip `gl/tracking-chip.ts`.

## How a battle is recorded

1. Searches and challenges leave the team they send in `SentTeams`, as it was then: editing it between
   the games of a set changes nothing in the set.
2. A battle of ours is one whose room sends us a `|request|`. The Pokémon in it say which of the teams
   sent it is: a ladder search can find a battle after another team was sent with a challenge.
3. The Pokémon brought come from the first turn's request: the log never shows the ones that stay out.
4. At `|win|` or `|tie|` the record is written. A battle whose end the app doesn't see isn't recorded;
   after a drop the server sends the log again from the start, and the recording starts over.

A battle that ends before turn 1 is kept but doesn't count (`started`).

## The Performance page

+ on a tracked team opens it (`gl/performance-view.ts`, in the teambuilder), in tabs that go from
the answer to the detail: Overview (win rate, last results, what stands out, how often each is brought),
Pokémon (brought, led, won with it, each move) Matchups (their Pokémon, and what they set up) and Versions. X counts
only the version the team is now; Y sorts the matchups by the hardest.

- **Challenges** count for how the team is used, never for the win rate or the matchups.
- **What stays keeps its numbers**: the page shows the team as it is now, and each Pokémon and move counts
  the battles of every version that had it. A new move starts from none.
- **A move's battles** are the ones its Pokémon came out in, not the ones it was brought to.
- **Their Pokémon** are the ones in team preview: which ones they brought isn't always seen.
- **Few battles**: a rate always has its count beside it. A Pokémon, a version or a matchup has one
  from 3 battles on, and just its score before. With under 10 battles in all, a warning beside the tabs says
  they're too few to rely on.
- **What stands out** says facts, not advice, and each needs a minimum of battles: 3 while the team has
  under 10, more after (`standouts.ts`).

### Versions

`gl/versions-view.ts` lists the versions with their results and what each changed from the one before; + goes
back to the one shown, after a question that says what changes in the team. The version's battles then go on
from where they were. Nicknames, shinies, genders and places aren't part of a version, so the Pokémon that
stay keep them. Changes not played yet are in no version: the question says they'll be lost, and + is held.

## Files on the device

`psb.tracking.v1` lists the tracked teams; `psb.tracking.team.<id>.v1` has one's versions and battle
list (and a `.bak` copy, in case the power goes while writing); each battle is
`psb.tracking.battle-….v1`. Statistics are to be worked out from the records, never saved as the only
copy, so new ones cover old battles too.
