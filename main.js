// Pot evaluates this file and resolves the top-level collection function.
async function collection(source, _target, { config = {}, utils } = {}) {
    const text = String(source ?? '').trim();
    if (!text) throw new Error('请选择要收藏的单词或句子。');

    const { fetch, Body, ResponseType } = utils.http;
    const setting = (name, fallback) => String(config[name] ?? '').trim() || fallback;
    const deck = setting('deck', 'Default');
    const model = setting('model', 'Basic');
    const front = setting('front', 'Front');
    const back = setting('back', 'Back');
    const port = Number(setting('port', '8765'));
    const key = setting('apiKey', '');
    const from = setting('from', 'en');
    const to = setting('to', 'zh-CN');

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('请填写有效的 AnkiConnect 端口（1–65535）。');
    }
    if (front === back) throw new Error('Anki 正面和背面必须使用不同字段。');

    async function anki(action, params = {}) {
        const payload = { action, version: 6, params };
        if (key) payload.key = key;
        let response;
        try {
            response = await fetch(`http://127.0.0.1:${port}`, {
                method: 'POST',
                body: Body.json(payload),
                timeout: 5,
            });
        } catch {
            throw new Error(`无法连接 AnkiConnect（127.0.0.1:${port}）。请打开 Anki 桌面版并确认插件和端口设置。`);
        }
        if (!response.ok || !response.data || !('error' in Object(response.data))) {
            throw new Error(`AnkiConnect 返回无效响应（HTTP ${response.status}）。`);
        }
        if (response.data.error) throw new Error(`AnkiConnect：${response.data.error}`);
        return response.data.result;
    }

    const decks = await anki('deckNames');
    if (!Array.isArray(decks) || !decks.includes(deck)) {
        throw new Error(`找不到 Anki 牌组「${deck}」。请在插件设置中填写现有牌组的完整名称。`);
    }
    const fields = await anki('modelFieldNames', { modelName: model });
    if (!Array.isArray(fields) || !fields.includes(front) || !fields.includes(back)) {
        throw new Error(`笔记类型「${model}」缺少字段「${front}」或「${back}」。请检查插件设置。`);
    }

    // Recognize individual Latin-script words, including contractions and compounds.
    const word = text.match(/^[“"‘(]*(\p{Script=Latin}+(?:\p{M}|\p{Script=Latin})*(?:['’\-‐‑]\p{Script=Latin}+(?:\p{M}|\p{Script=Latin})*)*)[”"’).,!?;:]*$/u)?.[1];
    const queryText = word || text;
    const flags = word ? 'dt=t&dt=bd&dt=ex&dt=rm&dt=md' : 'dt=t';
    let google;
    try {
        google = await fetch(`https://translate.google.com/translate_a/single?${flags}`, {
            method: 'GET',
            responseType: ResponseType.Text,
            query: { client: 'gtx', sl: from, tl: to, hl: to, ie: 'UTF-8', oe: 'UTF-8', q: queryText },
            timeout: 10,
        });
    } catch {
        throw new Error('无法连接 Google 翻译，请检查网络和 Pot 的代理设置。');
    }
    if (!google.ok) throw new Error(`Google 翻译请求失败（HTTP ${google.status}）。`);

    let data;
    try {
        data = JSON.parse(google.data);
    } catch {
        throw new Error('Google 翻译返回的内容不是有效的 JSON。');
    }
    const rows = array(data?.[0]);
    const translation = rows.map(row => plain(row?.[0], false)).join('').trim();
    if (!translation) throw new Error('Google 翻译没有返回译文，未写入 Anki。');

    let answer = html(translation);
    if (word) {
        const language = from === 'auto' ? data?.[2] : from;
        const english = /^en(?:-|$)/i.test(language || '');
        const ipa = rows.map(row => plain(row?.[3])).find(isIpa);
        let phonetics = ipa ? [ipa] : [];
        let examples = unique([
            ...array(data?.[13]?.[0]).map(row => plain(row?.[0], true)),
            ...array(data?.[12]).flatMap(group => array(group?.[1]).map(row => plain(row?.[2], true))),
        ], 3);
        let dictionaryExamples = false;
        let dictionaryIpa = false;
        let dictionarySources = [];

        const senses = array(data?.[1]).flatMap(group => {
            const type = plain(group?.[0]);
            const terms = unique([
                ...array(group?.[1]).map(term => plain(term)),
                ...array(group?.[2]).map(term => plain(term?.[0])),
            ], 6);
            return terms.length ? [type ? `${type} · ${terms.join('、')}` : terms.join('、')] : [];
        });

        if (english && setting('dictionary', 'on') !== 'off' && (!phonetics.length || !examples.length)) {
            const extra = await lookupEnglish(fetch, word);
            if (!phonetics.length && extra.phonetics.length) {
                phonetics = extra.phonetics;
                dictionaryIpa = true;
            }
            if (!examples.length && extra.examples.length) {
                examples = extra.examples;
                dictionaryExamples = true;
            }
            if (dictionaryIpa || dictionaryExamples) dictionarySources = extra.sources;
        }

        const sections = [];
        if (phonetics.length) sections.push(section('音标', phonetics));
        sections.push(section('释义', unique([translation, ...senses])));
        if (examples.length) sections.push(section('例句', examples));
        if (dictionaryIpa || dictionaryExamples) {
            const credits = dictionarySources.length
                ? dictionarySources.map(url => `<a href="${html(url)}">${html(url)}</a>`).join(' · ')
                : 'Free Dictionary API';
            sections.push(`<small>补充词典来源 · ${credits}</small>`);
        }
        answer = sections.join('<br><br>');
    }

    const id = await anki('addNote', {
        note: {
            deckName: deck,
            modelName: model,
            fields: { [front]: html(text), [back]: answer },
            options: { allowDuplicate: false, duplicateScope: 'deck' },
            tags: ['pot'],
        },
    });
    if (!Number.isInteger(id) || id <= 0) throw new Error('AnkiConnect 未返回笔记 ID，请在 Anki 中检查收藏结果。');
    return true;
}

function array(value) {
    return Array.isArray(value) ? value : [];
}

function plain(value, stripGoogleMarkup = false) {
    if (typeof value !== 'string') return '';
    return stripGoogleMarkup ? value.replace(/<\/?b>/gi, '').trim() : value;
}

function unique(values, limit) {
    return [...new Set(values.map(value => value.trim()).filter(Boolean))].slice(0, limit);
}

function isIpa(text) {
    const value = text.trim();
    return /^\/[^/]+\/$/u.test(value) || /[\u0250-\u02AFˈˌː]/u.test(value);
}

function html(text) {
    const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return text.replace(/[&<>"']/g, char => entities[char]).replace(/\r\n?|\n/g, '<br>');
}

function section(title, values) {
    return [`<strong>${title}</strong>`, ...values.map(html)].join('<br>');
}

async function lookupEnglish(fetch, word) {
    let entries = [];
    try {
        const response = await fetch(
            `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.toLowerCase().replace(/’/g, "'"))}`,
            { method: 'GET', timeout: 5 }
        );
        if (response.ok) entries = array(response.data);
    } catch {
        // Dictionary enrichment is optional; keep the Google translation.
    }
    return {
        phonetics: unique(entries.flatMap(entry => [
            plain(entry?.phonetic),
            ...array(entry?.phonetics).map(item => plain(item?.text)),
        ]), 3).map(ipa => ipa.startsWith('/') || ipa.startsWith('[') ? ipa : `/${ipa}/`),
        examples: unique(entries.flatMap(entry => array(entry?.meanings).flatMap(meaning =>
            array(meaning?.definitions).map(definition => plain(definition?.example))
        )), 3),
        sources: unique(entries.flatMap(entry => [
            ...array(entry?.sourceUrls),
            entry?.license?.url,
        ]).filter(url => typeof url === 'string' && /^https?:\/\//i.test(url)), 4),
    };
}
