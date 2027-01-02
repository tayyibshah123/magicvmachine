import { execFileSync } from 'node:child_process';

export const roster = ['tactician','annihilator','bloodstalker','sentinel','arcanist','summoner'];
const faces = ['TAC','ANH','BLD','SEN','ARC','SUM'];

// Match existing cases rather than maintaining a second, easier copy of a journey.
// Each required pattern must still be present in the results after a rename.
export const essentials = [
  '@quick', 'first lesson has one attack .*refresh at 360px', 'a lethal first-attack survives',
  'shield lesson cannot skip', 'native touch cancellation abandons', 'all three early-lethal Starfall',
  'hit audio change on contact when each Starfall', 'a failed module pick retries',
  'touch begun on a transparent reward', 'pending reward cold-resumes',
  'first installation starts training', 'installed game cold-opens offline'
];
const routes = [
  [/services\/perf\.js/, 'mobile canvas fits the display'],
  [/audio|music|sfx|sound/i, 'three zero volume'],
  [/service-worker|manifest|offline|build-www|validate-build|^main\.js/, 'real worker update refreshes'],
  [/save|storage|persistence|progress/i, 'class choice survives reload'],
  [/reward|module|shop|trade|fabricator/i, 'Fabricator trade .*360px'],
  [/fabricator/i, 'Fabricator hack previews'],
  [/fabricator/i, 'Fabricator challenge'],
  [/intel-modal|cipher-practice|restoration\.js|event-rewards/i, 'a rescued operator pays|Restoration opens Intel'],
  [/route-choice/i, 'Sky bridges present'],
  [/enemy|damage|impact|projectile|combat|effect/i, 'hostile laser breaks Shield'],
  [/class-|class\/|player\.js|dice|operator/i, '@classes'],
  [/breakout|first-launch|tutorial/i, 'drone lesson .*360px'],
  [/layout|screen|menu|style\.css|index\.html/i, 'combat phase text .*360px'],
  [/game\.js|constants\.js/i, 'each class settles its signature']
];

export function select(files, lines = '', requested = []) {
  const patterns = new Set(essentials);
  const classes = new Set(requested);
  if (requested.some(id => !roster.includes(id))) throw Error('Unknown class for opening check');
  for (const file of files) {
    if (!/^(src\/(?!__tests__)|music\/|sfx\/|scripts\/(build-www|validate-build)|[^/]+\.(css|html|js|json)$)/.test(file)) continue;
    for (const [match, title] of routes) if (match.test(file)) patterns.add(title);
  }
  const changes = files.filter(x => /^src\/(?!__tests__)/.test(x)).join('\n') + '\n' + lines;
  for (const [i,id] of roster.entries()) {
    if (new RegExp('\\b' + id + '\\b|\\b' + faces[i] + '_', 'i').test(changes)) classes.add(id);
  }
  // A change to the shared widget can sit inside a class method without
  // mentioning the class name in the changed lines. Exercise all openings
  // when it cannot be narrowed down from the affected lines.
  if (!classes.size && files.some(file => /src\/(ui|services)\/class-(ability|progress|vfx|emblems)\.js$/.test(file))) {
    for (const id of roster) classes.add(id);
  }
  if (classes.size) patterns.add('@classes');
  return { files, patterns: [...patterns], classes: [...classes] };
}

export function quickSelection(root, base, requested) {
  const git = (...args) => execFileSync('git', ['-c','core.safecrlf=false',...args], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const files = (...args) => git(...args).split('\0').filter(Boolean);
  const untracked = files('ls-files','--others','--exclude-standard','-z');
  const dirty = files('diff','--name-only','-z','HEAD');
  const ref = base || (dirty.length || untracked.length ? 'HEAD' : 'HEAD^');
  if (ref.startsWith('-')) throw Error('Expected a comparison revision');
  const changed = [...new Set([...files('diff','--name-only','-z',ref,'--'), ...untracked])];
  const lines = git('diff','-U2',ref,'--','src','style.css','index.html',':!src/__tests__')
    .split('\n').filter(s => /^[ +-][^+-]/.test(s) || s.startsWith('@@')).join('\n');
  return { base: ref, ...select(changed, lines, requested) };
}

export function missingScenarios(patterns, cases) {
  return patterns.filter(pattern => !cases.some(c => new RegExp(pattern,'i').test(c.name)));
}
