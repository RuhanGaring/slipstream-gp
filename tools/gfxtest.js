// The graphics settings, without a browser: whatever differs between two graphics levels has a row of its own in the menu
// that offers each level's value, and a setting saved before the detail settings existed (js/gfx-detail.js) keeps its meaning.
//   node tools/gfxtest.js
const fs = require('fs'), path = require('path'), assert = require('assert');
const F1 = require('./load')(['gfx-detail.js']);
const Detail = F1.GfxDetail;
const source = file => fs.readFileSync(path.join(__dirname, '../js', file), 'utf8').replace(/\r/g, '');
const same = (a, b) => assert.deepStrictEqual(a, b);

// the part of a file from one text up to the next, run as code; it fails when a text is gone from the file
function evaluate(file, from, upTo, result, names = {}) {
  const text = source(file), start = text.indexOf(from), end = text.indexOf(upTo, start);
  assert(start >= 0 && end >= 0, `js/${file} no longer has "${from}" up to "${upTo}"`);
  return new Function(...Object.keys(names), `${text.slice(start, end)}\nreturn ${result};`)(...Object.values(names));
}
function presets(coarse) {
  const matchMedia = () => ({ matches: coarse });
  return evaluate('game.js', '  const COARSE =', '  Game.GFX_ADV = ADV;', 'GFX_PRESETS', { F1, Game: {}, matchMedia });
}
const allRows = evaluate('ui.js', '  const pctF = ', '  // the first group of the second column', 'ADV_ROWS', { F1 });
const rows = allRows.filter(row => row.length > 1); // (a row of one word is a heading)
const valuesOf = Object.fromEntries(rows.map(([key, , , values]) => [key, values]));

// scenery is a shorthand in the settings page for trees, treeDist, boards and backdrop, which have rows
const SHORTHANDS = ['scenery'];
// What the levels said of themselves in the last release without the detail settings (10d3f5c)
const OLD_LEVELS = {
  rock: { potato: true, rock: true, lite: true, ssao: false, shadows: 'off' },
  potato: { potato: true, rock: false, lite: true, ssao: false, shadows: 'off' },
  low: { potato: false, rock: false, lite: true, ssao: false, shadows: 'low' },
  medium: { potato: false, rock: false, lite: false, ssao: false, shadows: 'medium' },
  high: { potato: false, rock: false, lite: false, ssao: true, shadows: 'high' },
  ultra: { potato: false, rock: false, lite: false, ssao: true, shadows: 'ultra' },
};
const OLD_SWITCHES = ['lite', 'potato', 'rock', 'boot'];
const detailOf = settings => Object.fromEntries(Detail.KEYS.map(key => [key, settings[key]]));
function completed(saved) {
  const settings = { ...saved };
  Detail.complete(settings);
  return settings;
}

const CHECKS = {
  'every difference between two levels has a row that offers it'() {
    for (const coarse of [false, true]) {
      const levels = presets(coarse), keys = new Set(Object.values(levels).flatMap(Object.keys));
      for (const key of keys) {
        const given = [...new Set(Object.values(levels).map(level => level[key]))];
        assert(!given.includes(undefined), `${key} is missing from a level`);
        if (given.length === 1 || SHORTHANDS.includes(key)) continue;
        assert(valuesOf[key], `${key} differs between levels and has no row`);
        for (const value of given) assert(valuesOf[key].includes(value), `the row of ${key} does not offer ${value}`);
      }
    }
  },
  'every detail setting has a row with all its values'() {
    for (const key of Detail.KEYS) same(valuesOf[key], Detail.VALUES[key]);
  },
  'the light materials have one slice of shadow at every shadow setting'() {
    const slices = evaluate('r3-shadow.js', '  const ONE_SLICE = {', '  // depth bias', 'ONE_SLICE', { Q: { low: { n: 1 } } });
    same(Object.keys(slices), valuesOf.shadows.filter(value => value !== 'off'));
    for (const level of Object.values(slices)) same(level.n, 1);
  },
  'no code asks for the level by its name'() {
    const asks = /\b(GFX|gfx|gx)\.(lite|potato|rock|boot|preset\s*===?)/;
    const files = fs.readdirSync(path.join(__dirname, '../js')).filter(name => name.endsWith('.js') && name !== 'gfx-detail.js');
    for (const file of files) assert(!asks.test(source(file)), `js/${file}: ${source(file).match(asks)}`);
  },
  'an old save of each level is that level'() {
    for (const [preset, old] of Object.entries(OLD_LEVELS)) {
      const boot = old.potato ? preset : '', now = completed({ preset, boot, ...old });
      same(detailOf(now), Detail.PRESETS[preset]);
      for (const name of OLD_SWITCHES) assert(!(name in now), `${name} is still in the save`);
      same(Detail.savedDepth({ preset, boot, ...old }, false), Detail.PRESETS[preset].depthMode);
    }
  },
  'an old mix of the player keeps what it drew'() {
    const fromLow = completed({ preset: 'custom', ...OLD_LEVELS.low, boot: '', shadows: 'high' });
    same(detailOf(fromLow), { ...Detail.PRESETS.low, crowdDist: 90, trackCache: 700 });
    const fromHigh = completed({ preset: 'custom', ...OLD_LEVELS.high, boot: '', shadows: 'ultra' });
    same(detailOf(fromHigh), { ...Detail.PRESETS.high, crowdDist: 120, skySize: 2048 });
    const noOcclusion = completed({ preset: 'custom', ...OLD_LEVELS.high, boot: '', ssao: false });
    same([noOcclusion.cityDetail, noOcclusion.forests], ['medium', 'medium']);
    const fromPotato = completed({ preset: 'custom', ...OLD_LEVELS.potato, boot: 'potato', roadShade: true });
    same(detailOf(fromPotato), Detail.PRESETS.potato);
    same(fromPotato.roadShade, false);
    same(Detail.nearestLevel({ preset: 'custom', ...OLD_LEVELS.potato }), 'potato');
    same(Detail.nearestLevel({ preset: 'custom', ...OLD_LEVELS.low }), 'low');
  },
  'a new save stays as it is, a false value is replaced'() {
    const mine = { preset: 'custom', ...presets(false).high, materials: 'simple', water: 'simple', depthMode: 'plain' };
    same(completed(mine), mine);
    same(completed({ ...mine, preset: 'high', water: 'wet' }).water, 'full');
  },
  'a first start has the depth buffer of its level'() {
    same([Detail.savedDepth(undefined, true), Detail.savedDepth(undefined, false)], ['plain', 'fine']);
  },
};

let failed = 0;
for (const [name, check] of Object.entries(CHECKS)) {
  try {
    check();
    console.log('ok    ' + name);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}: ${error.message}`);
  }
}
process.exit(failed ? 1 : 0);
