# Team tracking

`features/tracking/`

Follows a competitive team as it changes: which version of it was played, and every battle played with
it. The agreed rules and what comes next are in
[#177](https://github.com/jportoh/pokemon-showdown-nx/issues/177); so far battles are recorded, and the
Teambuilder shows a tracked team's version and battle count.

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

## Files on the device

`psb.tracking.v1` lists the tracked teams; `psb.tracking.team.<id>.v1` has one's versions and battle
list (and a `.bak` copy, in case the power goes while writing); each battle is
`psb.tracking.battle-….v1`. Statistics are to be worked out from the records, never saved as the only
copy, so new ones cover old battles too.
