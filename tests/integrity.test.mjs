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

test('wszystkie akcje data-action / data-change-action / data-input-action / data-backdrop-close mają obsługę w mapach akcji', async () => {
  const allMarkupSources = [readRepoFile('index.html'), ...jsFiles.map(readRepoFile)].join('\n');
  const { mergeActionMaps } = await import('../js/utils.js');
  const startUi = await import('../js/ui-start.js');
  const labUi = await import('../js/ui-lab.js');
  const settingsUi = await import('../js/ui-settings.js');

  // app.js dotyka DOM przy starcie, więc jego własne akcje (nawigacja) czytamy z tekstu źródła.
  const appSrc = readRepoFile('js/app.js');
  const appBlock = appSrc.match(/const appClickActions = \{([\s\S]*?)\n\};/);
  assert.ok(appBlock, 'Brak appClickActions w js/app.js');
  const appClickActions = Object.fromEntries([...appBlock[1].matchAll(/^\s*'([^']+)'\s*:/gm)].map(m => [m[1], () => {}]));

  // mergeActionMaps rzuca wyjątkiem przy zdublowanej nazwie — tak samo jak w aplikacji.
  const maps = {
    'data-action': mergeActionMaps(appClickActions, startUi.clickActions, labUi.clickActions, settingsUi.clickActions),
    'data-change-action': mergeActionMaps(startUi.changeActions, settingsUi.changeActions),
    'data-input-action': mergeActionMaps(startUi.inputActions),
    'data-backdrop-close': mergeActionMaps(startUi.backdropActions, settingsUi.backdropActions)
  };

  for (const [attr, handlers] of Object.entries(maps)) {
    const used = new Set([...allMarkupSources.matchAll(new RegExp(`${attr}="([^"$]+)"`, 'g'))].map(m => m[1]));
    assert.ok(used.size > 0, `Nie znaleziono żadnego ${attr} w źródłach`);
    for (const name of used) {
      assert.equal(typeof handlers[name], 'function', `Brak obsługi ${attr}="${name}"`);
    }
    for (const name of Object.keys(handlers)) {
      assert.equal(used.has(name), true, `Martwa akcja ${attr}="${name}" — nigdzie nieużywana`);
    }
  }
});

test('mergeActionMaps zgłasza zdublowaną nazwę akcji', async () => {
  const { mergeActionMaps } = await import('../js/utils.js');
  assert.throws(() => mergeActionMaps({ a: () => {} }, { a: () => {} }), /Zdublowana akcja: a/);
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

test('czcionki są lokalne: brak zapytań do zewnętrznych serwerów, pliki z @font-face są w pre-cache Service Workera', () => {
  const html = readRepoFile('index.html');
  const css = readRepoFile('styles.css');
  assert.doesNotMatch(html + css, /https?:\/\//, 'index.html i styles.css nie mogą odwoływać się do zewnętrznych adresów (aplikacja w 100% lokalna)');

  const swSrc = readRepoFile('sw.js');
  const fontUrls = [...css.matchAll(/url\('\.\/(fonts\/[^']+)'\)/g)].map(m => m[1]);
  assert.ok(fontUrls.length > 0, 'Brak lokalnych @font-face w styles.css');
  for (const rel of fontUrls) {
    assert.equal(fs.existsSync(path.join(rootDir, rel)), true, `Brak pliku czcionki: ${rel}`);
    assert.ok(swSrc.includes(`'./${rel}'`), `Brak ./${rel} w ASSETS Service Workera`);
  }
  assert.equal(fs.existsSync(path.join(rootDir, 'fonts/OFL.txt')), true, 'Brak licencji czcionki fonts/OFL.txt');
});

test('wygląd przez klasy CSS: w style="..." zostają tylko display:none (przełączane z JS), wartości liczone w kodzie i drobne odstępy', () => {
  // Kolory, rozmiary tekstu, grubości itp. mają klasy pomocnicze na końcu styles.css (.c-*, .fs-*, .fw-*, .mt-* …).
  const allowed = /^(display:\s*none|padding(-\w+)?:[^;]+|margin(-\w+)?:[^;]+)$/;
  for (const file of ['index.html', ...jsFiles]) {
    const src = readRepoFile(file);
    for (const m of src.matchAll(/style="([^"]*)"/g)) {
      if (m[1].includes('${')) continue;
      for (const decl of m[1].split(';').map(d => d.trim()).filter(Boolean)) {
        assert.match(decl, allowed, `Styl w kodzie (${file}): „${decl}” — użyj klasy z styles.css`);
      }
    }
  }
});
