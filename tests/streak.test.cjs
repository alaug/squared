const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function createGame(savedStats) {
    const elements = new Map();
    let nextId = 0, now = 0;
    const timers = new Map(), timeouts = new Map(), storage = new Map();
    if (savedStats !== undefined) storage.set('squaredStats', savedStats);

    function element() {
        return {
            children: [], style: { setProperty() {} }, dataset: {}, textContent: '',
            classList: {
                values: new Set(),
                add(...names) { names.forEach(name => this.values.add(name)); },
                remove(...names) { names.forEach(name => this.values.delete(name)); },
                contains(name) { return this.values.has(name); },
                toggle(name, force) { if (force) this.add(name); else this.remove(name); }
            },
            set innerHTML(value) { this.children = []; },
            appendChild(child) { this.children.push(child); },
            addEventListener() {}, removeEventListener() {}, matches() { return false; }
        };
    }
    function get(id) {
        if (!elements.has(id)) elements.set(id, element());
        return elements.get(id);
    }
    const document = {
        getElementById: get,
        createElement: element,
        querySelectorAll(selector) { return selector === '.square' ? get('grid').children : []; },
        querySelector(selector) {
            const index = selector.match(/data-index="(\d+)"/);
            return index ? get('grid').children[Number(index[1])] : null;
        },
        addEventListener() {}
    };
    const context = vm.createContext({
        document, window: { addEventListener() {} }, navigator: {}, console,
        localStorage: {
            getItem(key) { return storage.get(key) ?? null; },
            setItem(key, value) { storage.set(key, value); }
        },
        setInterval(callback) { const id = ++nextId; timers.set(id, callback); return id; },
        clearInterval(id) { timers.delete(id); },
        setTimeout(callback, delay) { const id = ++nextId; timeouts.set(id, { callback, at: now + delay }); return id; }
    });
    vm.runInContext(script, context);

    return {
        run(code) { return vm.runInContext(code, context); },
        get,
        text(id) { return String(get(id).textContent); },
        advance(ms) {
            const end = now + ms;
            while (true) {
                const next = [...timeouts].filter(([, timeout]) => timeout.at <= end)
                    .sort((a, b) => a[1].at - b[1].at)[0];
                if (!next) break;
                now = next[1].at;
                timeouts.delete(next[0]);
                next[1].callback();
            }
            now = end;
        },
        tick() { for (const callback of timers.values()) callback(); },
        hit() {
            const coords = this.run('currentSolutionCoords.slice()');
            coords.forEach(index => this.run(`selectSquare(${index})`));
            this.advance(600);
        },
        miss() {
            const [tile, patternTile] = this.run('[grid[0], pattern[0]]');
            this.run("grid[0] = '#wrong'; pattern[0] = '#target';");
            [0, 1, 2, 3].forEach(index => this.run(`selectSquare(${index})`));
            this.advance(450);
            this.run(`grid[0] = '${tile}'; pattern[0] = '${patternTile}';`);
        }
    };
}

test('each threshold applies to its own hit and the cap stays at 3x', () => {
    const game = createGame();
    game.run('startGame()');
    assert.equal(game.text('streak'), '0');
    assert.equal(game.text('multiplier'), '1×');

    const expected = [
        [1, '1×', 4, '+4 points'], [2, '1×', 8, '+4 points'], [3, '2×', 16, '+8 points'],
        [4, '2×', 24, '+8 points'], [5, '2×', 32, '+8 points'], [6, '3×', 44, '+12 points'],
        [7, '3×', 56, '+12 points']
    ];
    for (const [streak, multiplier, score, reward] of expected) {
        game.hit();
        assert.equal(game.text('streak'), String(streak));
        assert.equal(game.text('multiplier'), multiplier);
        assert.equal(game.text('score'), String(score));
        assert.equal(game.text('reward'), reward);
    }

    game.run('gameOver()');
    assert.equal(game.text('bestStreak'), '7');
    assert.equal(game.run('getStats().highScore'), 56);
});

test('an incorrect selection resets only the current streak and multiplier', () => {
    const game = createGame();
    game.run('startGame()');
    for (let i = 0; i < 6; i++) game.hit();
    game.miss();
    assert.equal(game.text('streak'), '0');
    assert.equal(game.text('multiplier'), '1×');
    assert.equal(game.text('score'), '44');
    assert.equal(game.text('reward'), '');
    game.hit();
    assert.equal(game.text('streak'), '1');
    assert.equal(game.text('score'), '48');
    assert.equal(game.text('reward'), '+4 points');
    game.run('gameOver()');
    assert.equal(game.text('bestStreak'), '6');
});

test('an incorrect shape also resets, but deselecting a square does not', () => {
    const game = createGame();
    game.run('startGame()');
    game.hit();
    game.run('selectSquare(0); selectSquare(0)');
    assert.equal(game.text('streak'), '1');
    game.run("grid[0] = grid[1] = grid[2] = grid[3] = '#same'; pattern = Array(4).fill('#same');");
    [0, 1, 2, 3].forEach(index => game.run(`selectSquare(${index})`));
    assert.equal(game.text('streak'), '0');
    assert.equal(game.text('multiplier'), '1×');
    assert.equal(game.text('score'), '4');
});

test('skipping a pattern or running out the timer does not reset the streak', () => {
    const game = createGame();
    game.run('startGame()');
    game.hit();
    game.hit();
    game.run("usePowerUp('skips')");
    assert.equal(game.text('streak'), '2');
    assert.equal(game.text('multiplier'), '1×');
    game.hit();
    assert.equal(game.text('score'), '16');
    assert.equal(game.text('multiplier'), '2×');
    game.run('timeLeft = 1');
    game.tick();
    assert.equal(game.text('streak'), '3');
    assert.equal(game.text('multiplier'), '2×');
    assert.equal(game.text('bestStreak'), '3');
    assert.equal(game.get('gameOverScreen').style.display, 'block');
});

test('Skips preserves the remaining time and keeps the same countdown running', () => {
    const game = createGame();
    game.run('startGame()');
    assert.equal(game.text('timer'), '45');
    game.tick();
    game.tick();
    game.run("usePowerUp('timePlus')");
    assert.equal(game.text('timer'), '53');
    const timer = game.run('timer');
    game.run("usePowerUp('skips')");
    assert.equal(game.text('timer'), '53');
    assert.equal(game.text('skipsCount'), '4');
    assert.equal(game.run('timer'), timer);
    game.tick();
    assert.equal(game.text('timer'), '52');
    game.run("timeLeft = 1; usePowerUp('skips')");
    assert.equal(game.text('timer'), '1');
    assert.equal(game.run('timer'), timer);
    game.tick();
    assert.equal(game.get('gameOverScreen').style.display, 'block');
    assert.equal(game.text('timer'), '0');
});

test('only a new run resets the countdown to 45', () => {
    const game = createGame();
    game.run('startGame()');
    game.tick();
    const timer = game.run('timer');
    game.run('startGame()');
    assert.equal(game.text('timer'), '45');
    assert.notEqual(game.run('timer'), timer);
    game.tick();
    assert.equal(game.text('timer'), '44');
});

test('a new run resets the streak, best streak and multiplier', () => {
    const game = createGame();
    game.run('startGame()');
    for (let i = 0; i < 3; i++) game.hit();
    game.run('gameOver(); startGame()');
    assert.equal(game.text('streak'), '0');
    assert.equal(game.text('multiplier'), '1×');
    assert.equal(game.text('score'), '0');
    assert.equal(game.text('reward'), '');
    assert.equal(game.run('bestStreak'), 0);
    game.run('gameOver()');
    assert.equal(game.text('bestStreak'), '0');
    assert.equal(game.run('getStats().highScore'), 16);
});

test('the HUD and game over include the streak values', () => {
    assert.match(html, /Score<\/span>[\s\S]*?id="streak">0<\/span>[\s\S]*?id="multiplier">1×<\/span>/);
    assert.match(html, /Best Streak: <span id="bestStreak">0<\/span>/);
    assert.match(html, /id="reward" aria-live="polite"/);
});

test('Stats displays the highest streak and preserves it across lower-scoring runs', () => {
    const game = createGame();
    game.run('loadStats()');
    assert.equal(game.text('statHighestStreak'), '0');
    assert.equal(game.run('getStats().highestStreak'), 0);
    game.run('startGame()');
    for (let i = 0; i < 3; i++) game.hit();
    game.miss();
    game.run('gameOver(); loadStats()');
    assert.equal(game.text('statHighestStreak'), '3');
    assert.equal(game.text('bestStreak'), '3');

    const saved = game.run("localStorage.getItem('squaredStats')");
    const reloaded = createGame(saved);
    reloaded.run('loadStats()');
    assert.equal(reloaded.text('statHighestStreak'), '3');
    reloaded.run('startGame()');
    reloaded.hit();
    reloaded.run('gameOver(); loadStats()');
    assert.equal(reloaded.text('bestStreak'), '1');
    assert.equal(reloaded.text('statHighestStreak'), '3');
    assert.equal(reloaded.run('getStats().highestStreak'), 3);
    reloaded.run('startGame()');
    for (let i = 0; i < 4; i++) reloaded.hit();
    reloaded.run('gameOver(); loadStats()');
    assert.equal(reloaded.text('statHighestStreak'), '4');
    assert.match(html, /id="statHighestStreak">0<\/div><div class="stat-label">Highest Streak<\/div>/);
});

test('Stats defaults the highest streak for existing saves without it', () => {
    const game = createGame(JSON.stringify({ gamesPlayed: 8, highScore: 50 }));
    game.run('loadStats()');
    assert.equal(game.text('statHighestStreak'), '0');
    assert.equal(game.text('statHighScore'), '50');
    game.run('startGame(); gameOver()');
    assert.equal(game.run('getStats().highestStreak'), 0);
    assert.equal(game.run('getStats().gamesPlayed'), 9);
});
