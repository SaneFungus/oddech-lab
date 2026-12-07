import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(rootDir, relPath), 'utf8');
}

const jsFiles = fs.readdirSync(path.join(rootDir, 'js'))
  .filter(f => f.endsWith('.js'))
  .map(f => `js/${f}`);

test('Service Worker (sw.js) zawiera wszystkie istniejące pliki CSS i moduły JS w pre-cache ASSETS', () => {
  const swSrc = readRepoFile('sw.js');
  const match = swSrc.match(/const ASSETS\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(match, 'Brak tablicy ASSETS w sw.js');

  const assets = [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map(m => m[1]);
  for (const asset of assets) {
    if (asset === './') continue;
    const cleanRel = asset.replace(/^\.\//, '');
    assert.equal(
      fs.existsSync(path.join(rootDir, cleanRel)),
      true,
      `Plik z ASSETS nie istnieje na dysku: ${cleanRel}`
    );
  }

  assert.equal(assets.includes('./styles.css'), true, 'Brak ./styles.css w ASSETS');
  for (const jf of jsFiles) {
    assert.equal(assets.includes(`./${jf}`), true, `Brak ./${jf} w ASSETS Service Workera`);
  }
});

test('brak atrybutów inline on* oraz zakazanych blokad zoomu w index.html (zasady 70+)', () => {
  const html = readRepoFile('index.html');
  assert.equal(/\bon(click|change|input|toggle|submit)\s*=/i.test(html), false, 'W index.html pozostały atrybuty inline on*');
  assert.equal(/maximum-scale/i.test(html), false, 'Zakazane maximum-scale w viewport');
  assert.equal(/user-scalable\s*=\s*no/i.test(html), false, 'Zakazane user-scalable=no w viewport');

  for (const jf of jsFiles) {
    const src = readRepoFile(jf);
    assert.equal(/\bon(click|change|input|toggle|submit)\s*=/i.test(src), false, `W ${jf} pozostały atrybuty inline on*`);
  }
});

test('wszystkie akcje data-action / data-change-action / data-input-action / data-backdrop-close są obsłużone w app.js', () => {
  const allMarkupSources = [readRepoFile('index.html'), ...jsFiles.map(readRepoFile)].join('\n');
  const appSrc = readRepoFile('js/app.js');

  const usedClickActions = new Set([...allMarkupSources.matchAll(/data-action="([^"]+)"/g)].map(m => m[1]));
  const usedChangeActions = new Set([...allMarkupSources.matchAll(/data-change-action="([^"]+)"/g)].map(m => m[1]));
  const usedInputActions = new Set([...allMarkupSources.matchAll(/data-input-action="([^"]+)"/g)].map(m => m[1]));
  const usedBackdrops = new Set([...allMarkupSources.matchAll(/data-backdrop-close="([^"]+)"/g)].map(m => m[1]));

  const appCases = new Set([...appSrc.matchAll(/case\s+'([^']+)'\s*:/g)].map(m => m[1]));
  const appEquals = new Set([...appSrc.matchAll(/===\s*'([^']+)'/g)].map(m => m[1]));

  for (const act of usedClickActions) {
    assert.equal(appCases.has(act), true, `Brak obsługi data-action="${act}" w js/app.js`);
  }
  for (const act of usedChangeActions) {
    assert.equal(appCases.has(act), true, `Brak obsługi data-change-action="${act}" w js/app.js`);
  }
  for (const act of usedInputActions) {
    assert.equal(appCases.has(act) || appEquals.has(act), true, `Brak obsługi data-input-action="${act}" w js/app.js`);
  }
  for (const bd of usedBackdrops) {
    assert.equal(appCases.has(bd), true, `Brak obsługi data-backdrop-close="${bd}" w js/app.js`);
  }
});

test('każde statyczne wywołanie document.getElementById(...) ma odpowiadający element id="..." w HTML lub szablonach', () => {
  const allMarkupSources = [readRepoFile('index.html'), ...jsFiles.map(readRepoFile)].join('\n');
  const declaredIds = new Set([...allMarkupSources.matchAll(/\bid="([^"$]+)"/g)].map(m => m[1]));

  for (const jf of jsFiles) {
    const src = readRepoFile(jf);
    const queriedIds = [...src.matchAll(/getElementById\('([^']+)'\)/g)].map(m => m[1]);
    for (const id of queriedIds) {
      assert.equal(declaredIds.has(id), true, `Nieznane ID "${id}" wywołane w ${jf}`);
    }
  }
});

test('karty Laboratorium escapują tytuł i opis w jednym miejscu (renderLabDetails), bez podwójnego escapowania', () => {
  // Opis karty bywa zbudowany z nazw wyzwalaczy/zamienników, które mogą pochodzić z importu JSON.
  const src = readRepoFile('js/ui-lab.js');
  const fn = src.match(/function renderLabDetails\([\s\S]*?\n\}/);
  assert.ok(fn, 'Brak funkcji renderLabDetails w js/ui-lab.js');
  assert.match(fn[0], /\$\{escapeHtml\(title\)\}/, 'renderLabDetails musi escapować title');
  assert.match(fn[0], /\$\{escapeHtml\(metaText\)\}/, 'renderLabDetails musi escapować metaText');

  const calls = [...src.matchAll(/renderLabDetails\(([^;]*?)\);/g)].map(m => m[1]);
  assert.ok(calls.length > 5, 'Nie znaleziono wywołań renderLabDetails');
  for (const args of calls) {
    const [, , meta] = args.split(/,(?![^(]*\))/).map(a => a.trim());
    assert.doesNotMatch(meta || '', /escapeHtml\(/, `Podwójne escapowanie w renderLabDetails(${args.slice(0, 60)}…)`);
  }
});
