// Saves a public Showdown replay as a battle log fixture for the unit tests (src/testing/battle-logs/).
//
//   node scripts/add-battle-fixture.mjs <replay id or URL> <name>
//   node scripts/add-battle-fixture.mjs gen9randombattle-2725533658 illusion
//
// The log keeps the battle's protocol lines only: chat, joins, leaves and the server's HTML go, and
// the players' names become Player1 and Player2, so no one's name or words end up in the repository.

import { writeFileSync } from 'node:fs';

const [source, name] = process.argv.slice(2);
if (!source || !name || !/^[a-z0-9-]+$/.test(name)) {
  console.error(
    'Usage: node scripts/add-battle-fixture.mjs <replay id or URL> <name, like vgc-mega-hospitality>',
  );
  process.exit(1);
}
const id = source
  .replace(/^https?:\/\/replay\.pokemonshowdown\.com\//, '')
  .replace(/\.(json|log)$/, '')
  .replace(/\?.*$/, '');

const response = await fetch(`https://replay.pokemonshowdown.com/${id}.json`, {
  headers: { 'User-Agent': 'battle-log-fixtures' },
});
if (!response.ok) {
  console.error(`Replay ${id}: HTTP ${response.status}`);
  process.exit(1);
}
const replay = await response.json();

const DROPPED = new Set([
  '',
  'c',
  'c:',
  'chat',
  'j',
  'J',
  'l',
  'L',
  'n',
  'N',
  'raw',
  'html',
  'uhtml',
  'uhtmlchange',
  'inactive',
  'inactiveoff',
  'title',
  'debug',
  't:',
  'tempnotify',
  'tempnotifyoff',
  'badge',
  'bigerror',
]);
const lines = replay.log
  .split('\n')
  .filter((line) => line.startsWith('|') && !DROPPED.has(line.slice(1).split('|')[0]));

const players = new Map();
for (const line of lines) {
  const [, command, side, player] = line.split('|');
  if (command === 'player' && player && /^p[12]$/.test(side))
    players.set(player, `Player${side[1]}`);
}
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const anonymize = (line) =>
  [...players].reduce(
    (text, [real, fake]) => text.replace(new RegExp(escapeRegExp(real), 'g'), fake),
    line,
  );
// `|player|p1|Name|avatar|rating`: the avatar and rating go too.
const cleaned = lines.map((line) =>
  line.startsWith('|player|') ? anonymize(line).split('|').slice(0, 4).join('|') : anonymize(line),
);

const file = `src/testing/battle-logs/${name}.ts`;
writeFileSync(
  file,
  `// ${replay.format}, from https://replay.pokemonshowdown.com/${id}
// (added with scripts/add-battle-fixture.mjs: protocol lines only, players renamed).
export default [
${cleaned.map((line) => `  ${JSON.stringify(line)},`).join('\n')}
].join('\\n');
`,
);
console.log(`${file}: ${cleaned.length} lines (${replay.format})`);
