#!/usr/bin/env node
/**
 * ingest-scryfall.mjs — fetch cards from Scryfall and scaffold them into the
 * JSON card-data layer (see src/cardData.ts).
 *
 * For every card not already in the pool it creates cards/<id>/ with an
 * oracle.json (per-card source of truth, same shape as the existing files),
 * then triages:
 *
 *   AUTO   — the card is fully expressible as data today (vanilla /
 *            french-vanilla: every oracle-text line is a list of mappable
 *            keywords). card.json is written complete and the card is wired
 *            into cards/index.ts. Playable immediately.
 *   DRAFT  — everything else. A card.draft.json skeleton is written with all
 *            derivable fields filled and a `todo` field quoting the
 *            unhandled oracle text. NOT registered (the registry ignores
 *            drafts); finish it by hand → rename to card.json → rerun with
 *            --wire (or any ingest run) to regenerate the index block.
 *
 * The AUTO template library is intended to GROW (etb-draw, cycling-only,
 * ward riders, …): each new template converts a class of future cards from
 * DRAFT to AUTO. Keep templates conservative — a wrong DRAFT costs a human
 * a look; a wrong AUTO ships a rules bug.
 *
 * Usage:
 *   node scripts/ingest-scryfall.mjs --set=fdn [--dry-run]
 *   node scripts/ingest-scryfall.mjs --names=path/to/list.txt   (one name/line)
 *   node scripts/ingest-scryfall.mjs --wire   (just regenerate the index block)
 *
 * Scryfall etiquette: UA header, ~7 req/s, retry on 429. Oracle text © WotC,
 * served by Scryfall — local development reference only.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { regenJsonCardsBlock } from './lib/json-cards-block.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CARDS_DIR = join(__dirname, '../src/cards');
const INDEX = join(CARDS_DIR, 'index.ts');
const OUT_DIR = join(__dirname, '../reports');

const args = process.argv.slice(2);
const SET = args.find(a => a.startsWith('--set='))?.split('=')[1];
const NAMES_FILE = args.find(a => a.startsWith('--names='))?.split('=')[1];
const DRY = args.includes('--dry-run');
const WIRE_ONLY = args.includes('--wire');

const HEADERS = { 'User-Agent': 'cardinal-engine-dev/0.1 (local development)', Accept: 'application/json' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function scry(url) {
    for (let attempt = 0; attempt < 7; attempt++) {
        const res = await fetch(url, { headers: HEADERS });
        if (res.status === 429) { await sleep(2000 * 2 ** attempt); continue; } // exponential backoff
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`Scryfall ${res.status} for ${url}`);
        await sleep(250);
        return res.json();
    }
    throw new Error(`Scryfall kept 429ing: ${url}`);
}

/** Existing-card slug convention: agathas_soul_cauldron, emrakul_the_aeons_torn. */
function slugify(name) {
    return name.toLowerCase()
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/['".,!?:()—]/g, '')
        .replace(/[-\s/]+/g, '_')
        .replace(/[^a-z0-9_]/g, '')
        .replace(/_+/g, '_').replace(/^_|_$/g, '');
}

/** Scryfall brace cost → the DSL's compact grammar (uppercase pips, digits,
 *  X, lowercase phyrexian). Hybrid/other symbols → null (draft). */
function compactManaCost(braces) {
    if (!braces) return null; // lands / no cost
    const out = [];
    for (const m of braces.matchAll(/\{([^}]+)\}/g)) {
        const sym = m[1];
        if (/^\d+$/.test(sym)) out.push(sym);
        else if (/^[WUBRGC]$/.test(sym)) out.push(sym);
        else if (sym === 'X') out.push('X');
        else if (/^[WUBRG]\/P$/.test(sym)) out.push(sym[0].toLowerCase());
        else return null; // hybrid, snow, 2/W, … — not expressible yet
    }
    return out.join('');
}

/** Keyword-flag map: Scryfall keyword → MtgCardDef flag. Only keywords the
 *  engine actually implements — anything else keeps the card in DRAFT. */
const KEYWORD_FLAGS = {
    'flying': 'flying', 'haste': 'haste', 'trample': 'trample', 'hexproof': 'hexproof',
    'first strike': 'firstStrike', 'double strike': 'doubleStrike', 'deathtouch': 'deathtouch',
    'lifelink': 'lifelink', 'vigilance': 'vigilance', 'reach': 'reach', 'menace': 'menace',
    'defender': 'defender', 'indestructible': 'indestructible', 'shroud': 'shroud', 'shadow': 'shadow',
};

const SUPERTYPES = new Set(['Legendary', 'Basic', 'Snow', 'World']);
const KNOWN_TYPES = new Set(['creature', 'artifact', 'enchantment', 'instant', 'sorcery', 'land', 'planeswalker']);

const stripReminder = t => t.replace(/\s*\([^)]*\)/g, '');

// ─── existing-pool index: by dir slug AND by exact card name ─────────────────
// Some pool cards live under shortened ids (adeline, sheoldred), so a slug
// check alone re-ingests them. The def's `name` is the identity that matters.
import { readdirSync } from 'node:fs';
const poolNames = new Set();
for (const d of readdirSync(CARDS_DIR, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    for (const f of ['card.json', 'oracle.json']) {
        const fp = join(CARDS_DIR, d.name, f);
        if (existsSync(fp)) {
            try { const j = JSON.parse(readFileSync(fp, 'utf8')); if (j.name) { poolNames.add(j.name); break; } } catch { /* draft dirs etc. */ }
        }
    }
}

/** Try to fully express the card as data. Returns {fields} or {todo}. */
function deriveBehavior(card, types) {
    const text = stripReminder(card.oracle_text ?? '').trim();
    if (!types.includes('creature')) {
        return text === '' && (types.includes('artifact') || types.includes('enchantment'))
            ? { fields: {} } : { todo: text || `${card.type_line}: non-creature needs behavior` };
    }
    const fields = {};
    for (const line of text.split('\n').filter(Boolean)) {
        for (const part of line.split(/,\s*/)) {
            const kw = part.trim().toLowerCase();
            if (KEYWORD_FLAGS[kw]) { fields[KEYWORD_FLAGS[kw]] = true; continue; }
            const ward = /^ward \{(\d+)\}$/.exec(kw);
            if (ward) { fields.ward = Number(ward[1]); continue; }
            return { todo: text };
        }
    }
    return { fields };
}

function scaffold(card) {
    const id = slugify(card.name);
    if (existsSync(join(CARDS_DIR, id))) return { id, status: 'exists' };
    if (poolNames.has(card.name)) return { id, status: 'exists' }; // shortened-id pool card
    if (card.layout !== 'normal') return { id, status: 'draft', reason: `layout ${card.layout}` };

    const [typePart, subtypePart] = card.type_line.split('—').map(s => s.trim());
    const words = typePart.split(/\s+/);
    const supertypes = words.filter(w => SUPERTYPES.has(w));
    const types = words.filter(w => !SUPERTYPES.has(w)).map(w => w.toLowerCase());
    if (types.some(t => !KNOWN_TYPES.has(t))) return { id, status: 'draft', reason: `type_line ${card.type_line}` };

    const data = { id, name: card.name, types };
    if (supertypes.length) data.supertypes = supertypes;
    if (subtypePart) data.subtypes = subtypePart.split(/\s+/);
    const mana = compactManaCost(card.mana_cost);
    if (card.mana_cost && mana === null) return { id, status: 'draft', reason: `mana cost ${card.mana_cost}`, data };
    if (mana) data.manaCost = mana;
    if (card.oracle_text) data.text = card.oracle_text;
    if (card.power !== undefined) {
        if (!/^\d+$/.test(card.power) || !/^\d+$/.test(card.toughness)) {
            return { id, status: 'draft', reason: `P/T ${card.power}/${card.toughness}`, data };
        }
        data.power = Number(card.power);
        data.toughness = Number(card.toughness);
    }

    const behavior = deriveBehavior(card, types);
    if (behavior.todo !== undefined) return { id, status: 'draft', reason: behavior.todo, data };
    Object.assign(data, behavior.fields);
    return { id, status: 'auto', data };
}

function writeOracle(id, card) {
    const keep = ['name', 'mana_cost', 'type_line', 'oracle_text', 'power', 'toughness',
        'cmc', 'colors', 'color_identity', 'layout', 'keywords', 'produced_mana', 'loyalty'];
    const o = { id, source: 'scryfall' };
    for (const k of keep) if (card[k] !== undefined) o[k] = card[k];
    writeFileSync(join(CARDS_DIR, id, 'oracle.json'), JSON.stringify(o, null, 2) + '\n');
}

// ---------------------------------------------------------------- run
if (!WIRE_ONLY && !SET && !NAMES_FILE) {
    console.error('Usage: ingest-scryfall.mjs --set=<code> | --names=<file> | --wire [--dry-run]');
    process.exit(1);
}

const cards = [];
if (SET) {
    let url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`e:${SET} -t:basic game:paper`)}&unique=cards&order=name`;
    while (url) {
        const page = await scry(url);
        if (!page) throw new Error(`Set '${SET}' not found on Scryfall`);
        cards.push(...page.data);
        url = page.has_more ? page.next_page : null;
        console.log(`fetched ${cards.length}${page.has_more ? '…' : ' cards'}`);
    }
} else if (NAMES_FILE) {
    for (const name of readFileSync(NAMES_FILE, 'utf8').split('\n').map(s => s.trim()).filter(Boolean)) {
        const card = await scry(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}`);
        if (!card) { console.warn(`NOT FOUND on Scryfall: ${name}`); continue; }
        cards.push(card);
    }
}

const results = { auto: [], draft: [], exists: [] };
for (const card of cards) {
    const r = scaffold(card);
    results[r.status].push(r);
    if (DRY || r.status === 'exists') continue;
    mkdirSync(join(CARDS_DIR, r.id), { recursive: true });
    writeOracle(r.id, card);
    if (r.status === 'auto') {
        writeFileSync(join(CARDS_DIR, r.id, 'card.json'), JSON.stringify(r.data, null, 4) + '\n');
    } else {
        const draft = { ...(r.data ?? { id: r.id, name: card.name }), todo: r.reason };
        writeFileSync(join(CARDS_DIR, r.id, 'card.draft.json'), JSON.stringify(draft, null, 4) + '\n');
    }
}

if (!DRY && (results.auto.length || WIRE_ONLY)) {
    const wired = regenJsonCardsBlock(CARDS_DIR, INDEX, results.auto.map(r => r.id));
    console.log(`index block regenerated (${wired} JSON cards total).`);
}

if (cards.length) {
    const label = SET ?? 'names';
    mkdirSync(OUT_DIR, { recursive: true });
    const md = `# Scryfall ingest: ${label}${DRY ? ' (dry-run)' : ''}\n\n`
        + `- fetched: ${cards.length} · AUTO ${results.auto.length} · DRAFT ${results.draft.length} · already in pool ${results.exists.length}\n\n`
        + `## Drafts (finish by hand: edit card.draft.json → rename card.json → \`--wire\`)\n\n`
        + results.draft.map(r => `- **${r.id}** — ${String(r.reason).split('\n')[0].slice(0, 120)}`).join('\n') + '\n';
    writeFileSync(join(OUT_DIR, `ingest-${label}.md`), md);
    console.log(`AUTO ${results.auto.length} · DRAFT ${results.draft.length} · exists ${results.exists.length} → reports/ingest-${label}.md`);
}
