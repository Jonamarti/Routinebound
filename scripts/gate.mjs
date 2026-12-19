import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
function requireGate(condition, message) {
  if (!condition) throw new Error(message);
}
function modules(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? modules(path) : entry.name.endsWith('.mjs') ? [path] : [];
  });
}
function execute(args, options = {}) {
  const result = spawnSync(process.execPath, args, options);
  if (result.error) throw result.error;
  return result;
}

try {
  requireGate(process.versions.node.split('.')[0] === '22', 'Gate requires Node 22');
  const required = ['commands', 'debug', 'engine', 'modules', 'needs', 'economy', 'routines', 'currency', 'inventory', 'ui', 'domestic', 'domestic-commands', 'food', 'provisioning', 'menu', 'menu-auto', 'menu-weekly', 'clock', 'timeline', 'payroll', 'minute-needs', 'minute-engine', 'minute-routine', 'minute-ui', 'game-entry', 'minute-food', 'walking', 'bicycle', 'transport-policy', 'car', 'car-policy', 'fuel-policy', 'bus', 'bus-policy', 'population', 'encounters', 'relationships', 'social-initiative', 'secondary-actions', 'autonomous-secondary', 'npc-social', 'strangers', 'local-npc-matching', 'benchmark-minute', 'profile-minute', 'exact-sleep-spans', 'npc-detail', 'npc-event-horizon', 'procedural-population', 'district', 'district-population', 'soak-minute', 'student-employment', 'district-scale', 'city-population', 'district-validation-performance', 'paired-benchmark', 'npc-draft-scope', 'occupancy-minute', 'district-expansion-plan', 'urban-population', 'event-queue', 'actor-frontier-index', 'npc-execution-diagnostics', 'sleep-deferral-shadow', 'hybrid-simulation', 'compact-routine', 'compact-routine-comparison', 'hybrid-transition-lab', 'compact-learning', 'hybrid-dynamic-detail', 'hybrid-cohort-comparison', 'npc-spatial-index', 'hybrid-indexed-social', 'indexed-social-comparison', 'quiet-compact-sleep', 'hybrid-phase-profile', 'hybrid-owned-drafts', 'scale-district-plan', 'scale-integrated-fixture', 'population-boundary', 'scale-audit', 'hybrid-partial-boundary', 'hybrid-player-encounter', 'hybrid-owned-player-transaction', 'hybrid-canonical-save', 'hybrid-owned-projection', 'hybrid-owned-projection-profile', 'hybrid-local-projection', 'hybrid-observed-commands', 'hybrid-static-validation-cache', 'hybrid-pilot-session', 'monthly-payroll', 'monthly-payroll-integration', 'monthly-payroll-hybrid', 'food-bank', 'food-bank-world', 'npc-food', 'npc-food-aid', 'hybrid-food-bank', 'unemployment-benefit', 'unemployment-claims', 'payroll-contribution-evidence', 'contribution-archive', 'unemployment-archive-claims'].map(name => join('test', name + '.test.mjs'));
  for (const path of required) requireGate(statSync(path).isFile(), 'Missing required test file: ' + path);
  const files = ['server.mjs', ...modules('web'), ...modules('test'), ...modules('scripts')];
  for (const file of files.sort()) {
    requireGate(execute(['--check', file], { stdio: 'inherit' }).status === 0, 'Syntax check failed: ' + file);
  }
  const result = execute(['--test', '--test-reporter=tap'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  process.stdout.write(result.stdout ?? '');
  process.stderr.write(result.stderr ?? '');
  requireGate(result.status === 0, 'Test runner failed: ' + result.status);
  const summary = Object.fromEntries([...result.stdout.matchAll(/^# (tests|pass|fail|cancelled|skipped|todo) (\d+)\r?$/gm)]
    .map(match => [match[1], Number(match[2])]));
  requireGate(summary.tests >= 958 && summary.pass === summary.tests &&
    ['fail', 'cancelled', 'skipped', 'todo'].every(key => summary[key] === 0),
    'Incomplete or invalid test summary: ' + JSON.stringify(summary));
  console.log('Gate passed: ' + summary.tests + ' tests; ' + files.length + ' syntax checks.');
} catch (error) {
  console.error('Gate failed: ' + error.message);
  process.exitCode = 1;
}
