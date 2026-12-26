const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');

test('More lists Cirque and Hexa without a self-reference', () => {
    const games = html.match(/<div id="gamesTab"[\s\S]*?<\/div>\s*<\/div>/)[0];
    const tiles = [...games.matchAll(/<a\b([^>]+)>([\s\S]*?)<\/a>/g)];
    assert.deepEqual(tiles.map(([, attributes, content]) => {
        assert.match(attributes, /target="_blank"/);
        assert.match(attributes, /rel="noopener noreferrer"/);
        assert.match(content, /(?:alt=""|aria-hidden="true")/);
        assert.match(content, /class="app-tile-icon game-tile-icon-wrap/);
        return [attributes.match(/href="([^"]+)"/)[1], content.match(/class="app-tile-name game-tile-name">([^<]+)</)[1]];
    }), [
        ['https://cirque.alaug.com', 'Cirque'],
        ['https://hexa.alaug.com', 'Hexa']
    ]);
    assert.doesNotMatch(games, /squared\.alaug\.com|>Squared</);
    assert.match(tiles[0][2], /src="https:\/\/cirque\.alaug\.com\/apple-touch-icon\.png"/);
});

test('the app tiles match Hexa layout and icon size', () => {
    const rule = selector => css.match(new RegExp(selector + ' \\{([^}]+)\\}'))[1];
    assert.match(rule('\\.games-grid'), /display: flex; flex-wrap: wrap; gap: 24px; padding: 12px 0/);
    assert.match(rule('\\.app-tile'), /gap: 8px; width: 80px/);
    assert.match(rule('\\.app-tile-icon'), /width: 72px; height: 72px; border-radius: 16px/);
    assert.match(rule('\\.app-tile-image'), /width: 100%; height: 100%/);
    assert.match(rule('\\.app-tile-name'), /font-size: 14px; font-weight: 500;[^}]*text-align: center/);
});

test('the Hexa SVG is smaller than its tile and centered', () => {
    const rule = selector => css.match(new RegExp(selector + ' \\{([^}]+)\\}'))[1];
    assert.match(rule('\\.app-tile-hexa'), /display: flex; align-items: center; justify-content: center/);
    assert.match(rule('\\.app-tile-hexa \\.app-tile-image'), /width: 56px; height: 56px/);
});
