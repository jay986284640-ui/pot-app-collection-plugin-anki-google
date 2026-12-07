const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
const collection = vm.runInNewContext(script + ' collection');

function setup({ google, dictionary, config, decks = ['English::Vocabulary'], saveError } = {}) {
    const calls = [];
    const note = () => calls.find(call => call.action === 'addNote')?.params.note;
    const ok = data => ({ ok: true, status: 200, data });
    const run = source => collection(source, 'unrelated translation', {
        config: { deck: 'English::Vocabulary', ...config },
        utils: {
            http: {
                Body: { json: body => body },
                ResponseType: { Text: 2 },
                async fetch(url, options) {
                    if (url.startsWith('http://127.0.0.1:')) {
                        calls.push(options.body);
                        const result = { deckNames: decks, modelFieldNames: ['Front', 'Back', '正面', '背面'], createDeck: 456, addNote: 123 };
                        const error = options.body.action === 'addNote' ? saveError : null;
                        return ok({ result: result[options.body.action], error });
                    }
                    calls.push({ url, options });
                    if (url.startsWith('https://translate.google.com/')) {
                        return google?.status ? google : ok(JSON.stringify(google));
                    }
                    if (url.startsWith('https://api.dictionaryapi.dev/')) return ok(dictionary);
                    throw new Error('Unexpected URL');
                },
            },
        },
    });
    return { run, note, calls };
}

test('single word uses Google dictionary data and one back field', async () => {
    const data = [[['苹果', 'apple'], [null, null, null, 'ˈæpəl']], [['noun', ['苹果'], [['苹果树']]]], 'en'];
    data[13] = [[['A red <b>apple</b>.'], ['An apple & a pear.']]];
    const { run, note, calls } = setup({ google: data });
    assert.equal(await run('apple'), true);
    assert.equal(note().fields.Front, 'apple');
    assert.equal(note().deckName, 'English::Vocabulary');
    assert.match(note().fields.Back, /ˈæpəl.*noun · 苹果、苹果树.*A red apple\..*&amp;/);
    assert.deepEqual(Object.keys(note().fields), ['Front', 'Back']);
    assert.equal(calls.some(call => call.url?.includes('dictionaryapi.dev')), false);
});

test('missing Google IPA stays empty while the dictionary provides examples', async () => {
    const { run, note, calls } = setup({
        google: [[['别', "don't"]], null, 'en'],
        dictionary: [{ phonetic: 'dəʊnt', sourceUrls: ['https://en.wiktionary.org/wiki/dont'], meanings: [{ definitions: [{ example: "Don't worry." }] }] }],
        config: { from: 'auto', front: '正面', back: '背面', model: '基础', apiKey: 'test-key' },
    });
    await run('“don’t”');
    assert.equal(note().fields['正面'], '“don’t”');
    assert.match(note().fields['背面'], /别.*Don&#39;t worry\./);
    assert.doesNotMatch(note().fields['背面'], /音标|dəʊnt/);
    assert.doesNotMatch(note().fields['背面'].replace(/<!--[\s\S]*?-->/g, ''), /词典来源|wiktionary|<a /i);
    assert.match(note().fields['背面'], /<!-- Free Dictionary API · https:\/\/en\.wiktionary\.org\/wiki\/dont -->/);
    assert.equal(note().modelName, '基础');
    assert.equal(calls[0].key, 'test-key');
    assert.equal(calls[2].options.query.q, 'don’t');
    assert.match(calls[3].url, /don't$/);
});

test('sentence requests translation only and escapes original and translation', async () => {
    const { run, note, calls } = setup({ google: [[['我有一个苹果。', 'I have an apple.'], ['<你好>']]] });
    await run('I have an apple.\n<Hi>');
    assert.equal(note().fields.Front, 'I have an apple.<br>&lt;Hi&gt;');
    assert.equal(note().fields.Back, '我有一个苹果。&lt;你好&gt;');
    assert.match(calls[2].url, /\?dt=t$/);
    assert.equal(calls.length, 4);
});

test('dictionary can be disabled and missing enrichment does not block saving', async () => {
    const { run, note, calls } = setup({
        google: [[['苹果', 'apple']], null, 'en'],
        config: { dictionary: 'off' },
    });
    await run('apple');
    assert.equal(note().fields.Back, '<strong>释义</strong><br>苹果');
    assert.equal(calls.length, 4);
});

test('HTTP 429 produces an error without inserting', async () => {
    const throttled = setup({ google: { ok: false, status: 429 } });
    await assert.rejects(throttled.run('apple'), /429/);
    assert.equal(throttled.note(), undefined);

});

test('Anki duplicate error propagates to Pot', async () => {
    const { run, note } = setup({
        google: [[['苹果', 'apple']], null, 'en'],
        config: { dictionary: 'off' },
        saveError: 'cannot create note because it is a duplicate',
    });
    await assert.rejects(run('apple'), /duplicate/);
    assert.equal(note().options.duplicateScope, 'deck');
    assert.equal(note().options.allowDuplicate, false);
});

test('creates the target deck when it is missing, including the Default fallback', async () => {
    for (const [deck, expected] of [['English::Vocabulary', 'English::Vocabulary'], ['', 'Default']]) {
        const { run, note, calls } = setup({ decks: [], config: { deck }, google: [[['你好。']]] });
        await run('How are you?');
        const create = calls.find(call => call.action === 'createDeck');
        assert.equal(create.params.deck, expected);
        assert.equal(note().deckName, expected);
    }
});
