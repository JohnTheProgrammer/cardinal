#!/usr/bin/env node
/**
 * analyze-card-corpus.mjs — phase-1 corpus inventory over src/cards/.
 *
 * Statically parses every card.ts (TypeScript compiler API, no execution) and
 * extracts the vocabulary the corpus actually uses:
 *   - which MtgCardDef fields each card sets, classified by value kind
 *     (flag / structure / hook function)
 *   - which helpers it imports AND references, grouped by source module
 *   - which GameAction `type:` strings its logic emits
 *   - trigger events listened to, inline choice hooks authored
 *   - bespoke-logic mass (statements inside function bodies)
 *
 * The frequency distribution over these is the raw material for DSL design:
 * the head of the signature curve is what a declarative schema must express,
 * the tail is the escape hatch.
 *
 * Output (gitignored — regenerate on demand):
 *   reports/card-corpus.json       full per-card dataset
 *   reports/card-corpus-report.md  human summary with coverage curves
 *
 * Usage: node scripts/analyze-card-corpus.mjs   (from engine/)
 */
import ts from 'typescript';
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CARDS_DIR = join(__dirname, '../src/cards');
const OUT_DIR = join(__dirname, '../reports');

/** Presentation/identity fields — excluded from behavior signatures. */
const PRESENTATION = new Set([
    'id', 'name', 'text', 'art', 'types', 'supertypes', 'subtypes',
    'manaCost', 'colors', 'power', 'toughness', 'loyalty',
]);

/** Classify a property initializer into the altitude the DSL cares about. */
function classifyValue(node) {
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return 'hook';
    if (ts.isObjectLiteralExpression(node)) {
        // A structure is a hook-carrier if any leaf is a function.
        let hasFn = false;
        const walk = n => {
            if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) { hasFn = true; return; }
            n.forEachChild(walk);
        };
        node.forEachChild(walk);
        return hasFn ? 'structure+hooks' : 'structure';
    }
    if (ts.isArrayLiteralExpression(node)) return 'structure';
    // A bare identifier / call / property access = the field is satisfied by
    // naming a shared helper (`validateTargets: targetCreature`) — declarative
    // composition, the most DSL-ready kind.
    if (ts.isIdentifier(node) || ts.isCallExpression(node) || ts.isPropertyAccessExpression(node)) return 'ref';
    return 'flag'; // literal true/number/string
}

function moduleGroup(specifier) {
    if (specifier.includes('/engine/')) return 'engine';
    if (specifier.endsWith('/utils.js')) return 'mtg/utils';
    if (specifier.endsWith('/writes.js')) return 'mtg/writes';
    if (specifier.endsWith('/types.js')) return 'mtg/types';
    if (specifier.endsWith('/actions.js')) return 'mtg/actions';
    if (specifier.endsWith('/dsl-ref.js')) return 'mtg/dsl-ref';
    return specifier;
}

function analyzeCard(cardId, filePath) {
    const sourceText = readFileSync(filePath, 'utf8');
    const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.ES2022, true);

    // ---- imports: specifier -> [names], and reference counts per name ----
    const importedNames = new Map(); // name -> module group
    for (const stmt of sf.statements) {
        if (!ts.isImportDeclaration(stmt) || !stmt.importClause?.namedBindings) continue;
        const spec = stmt.moduleSpecifier.text;
        const bindings = stmt.importClause.namedBindings;
        if (ts.isNamedImports(bindings)) {
            for (const el of bindings.elements) importedNames.set(el.name.text, moduleGroup(spec));
        }
    }
    const refCounts = new Map(); // imported name -> uses outside the import decl
    const countRefs = node => {
        if (ts.isIdentifier(node) && importedNames.has(node.text)
            && !ts.isImportSpecifier(node.parent)) {
            refCounts.set(node.text, (refCounts.get(node.text) || 0) + 1);
        }
        node.forEachChild(countRefs);
    };
    for (const stmt of sf.statements) if (!ts.isImportDeclaration(stmt)) countRefs(stmt);

    // ---- locate card-def object literals (`satisfies MtgCardDef`) ----
    const defs = [];
    const findDefs = node => {
        if (ts.isSatisfiesExpression?.(node)
            && node.type.getText(sf).includes('MtgCardDef')
            && ts.isObjectLiteralExpression(node.expression)) {
            defs.push(node.expression);
        }
        node.forEachChild(findDefs);
    };
    findDefs(sf);

    // ---- factory-built cards: exported `const x = someImportedFactory(...)`.
    // These are the proto-DSL — the def is entirely a parameterized call.
    const factories = [];
    for (const stmt of sf.statements) {
        if (!ts.isVariableStatement(stmt)) continue;
        if (!stmt.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
        for (const decl of stmt.declarationList.declarations) {
            let init = decl.initializer;
            if (init && ts.isSatisfiesExpression?.(init)) init = init.expression;
            if (init && ts.isCallExpression(init) && ts.isIdentifier(init.expression)
                && importedNames.has(init.expression.text)) {
                factories.push({
                    factory: init.expression.text,
                    module: importedNames.get(init.expression.text),
                });
            }
        }
    }

    const factoryCards = factories.map(f => ({
        fields: {}, signature: `factory:${f.factory}`, triggerEvents: [],
        choiceCount: 0, choiceHooks: [], actionTypes: [],
        hookCount: 0, statementCount: 0, factory: f.factory,
    }));

    const cards = defs.map(def => {
        const fields = {};      // fieldName -> kind
        const triggerEvents = [];
        const choiceHooks = new Set();
        let choiceCount = 0;

        for (const prop of def.properties) {
            if (!ts.isPropertyAssignment(prop) || !prop.name) continue;
            const key = prop.name.getText(sf).replace(/['"]/g, '');
            fields[key] = classifyValue(prop.initializer);

            if (key === 'triggers' && ts.isObjectLiteralExpression(prop.initializer)) {
                for (const t of prop.initializer.properties) {
                    if (!ts.isPropertyAssignment(t) || !ts.isObjectLiteralExpression(t.initializer)) continue;
                    for (const tp of t.initializer.properties) {
                        if (ts.isPropertyAssignment(tp) && tp.name.getText(sf) === 'on'
                            && ts.isStringLiteral(tp.initializer)) {
                            triggerEvents.push(tp.initializer.text);
                        }
                    }
                }
            }
            if (key === 'choices' && ts.isObjectLiteralExpression(prop.initializer)) {
                for (const c of prop.initializer.properties) {
                    if (!ts.isPropertyAssignment(c) || !ts.isObjectLiteralExpression(c.initializer)) continue;
                    choiceCount++;
                    for (const cp of c.initializer.properties) {
                        if (ts.isPropertyAssignment(cp)) {
                            const k = cp.name.getText(sf);
                            if (classifyValue(cp.initializer) === 'hook') choiceHooks.add(k);
                        }
                    }
                }
            }
        }

        // ---- GameAction types emitted: `type: 'SCREAMING_SNAKE'` literals ----
        const actionTypes = new Set();
        const findActions = node => {
            if (ts.isPropertyAssignment(node)
                && node.name.getText(sf) === 'type'
                && ts.isStringLiteral(node.initializer)
                && /^[A-Z][A-Z0-9_]+$/.test(node.initializer.text)) {
                actionTypes.add(node.initializer.text);
            }
            node.forEachChild(findActions);
        };
        findActions(def);

        // ---- bespoke-logic mass: statements inside function bodies ----
        let hookCount = 0, statementCount = 0;
        const countLogic = node => {
            if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
                hookCount++;
                if (node.body && ts.isBlock(node.body)) {
                    const countStmts = n => {
                        if (ts.isStatement(n) && !ts.isBlock(n)) statementCount++;
                        n.forEachChild(countStmts);
                    };
                    countStmts(node.body);
                } else if (node.body) {
                    statementCount++; // expression-bodied arrow = 1
                }
            }
            node.forEachChild(countLogic);
        };
        countLogic(def);

        // ---- behavior signature: sorted non-presentation structure/hook fields.
        // Flags collapse into a single 'flags' token (trivially declarative).
        const sigParts = new Set();
        for (const [k, kind] of Object.entries(fields)) {
            if (PRESENTATION.has(k)) continue;
            if (kind === 'flag') sigParts.add('flags');
            else sigParts.add(k);
        }
        const signature = [...sigParts].sort().join('+') || 'vanilla';

        return {
            fields, signature, triggerEvents,
            choiceCount, choiceHooks: [...choiceHooks].sort(),
            actionTypes: [...actionTypes].sort(),
            hookCount, statementCount,
        };
    });

    const helpers = {};
    for (const [name, count] of refCounts) helpers[name] = { module: importedNames.get(name), uses: count };

    const allDefs = [...cards, ...factoryCards];
    return {
        cardId,
        file: `src/cards/${cardId}/card.ts`,
        loc: sourceText.split('\n').length,
        defCount: allDefs.length,
        helpers,
        hasCoLocatedTest: existsSync(join(dirname(filePath), 'card.test.ts')),
        defs: allDefs,
    };
}

/** Statement/hook mass of a hooks.ts file (bare function exports, no card def). */
function countHooksLogic(filePath) {
    const sf = ts.createSourceFile(filePath, readFileSync(filePath, 'utf8'), ts.ScriptTarget.ES2022, true);
    let hookCount = 0, statementCount = 0;
    const walk = node => {
        if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node)) {
            hookCount++;
            if (node.body && ts.isBlock(node.body)) {
                const countStmts = n => {
                    if (ts.isStatement(n) && !ts.isBlock(n)) statementCount++;
                    n.forEachChild(countStmts);
                };
                countStmts(node.body);
            } else if (node.body) statementCount++;
        }
        node.forEachChild(walk);
    };
    walk(sf);
    return { hookCount, statementCount };
}

// ---------------------------------------------------------------- run
const cardDirs = readdirSync(CARDS_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory() && d.name !== 'shared') // shared/ = factory modules, not a card
    .map(d => d.name).sort();

const dataset = [];
const failures = [];
for (const dir of cardDirs) {
    // JSON card-data layer (card.json [+ hooks.ts]) — already-migrated cards.
    const jsonFile = join(CARDS_DIR, dir, 'card.json');
    if (existsSync(jsonFile)) {
        const data = JSON.parse(readFileSync(jsonFile, 'utf8'));
        const hooksFile = join(CARDS_DIR, dir, 'hooks.ts');
        const hooks = existsSync(hooksFile)
            ? { ...countHooksLogic(hooksFile), helpers: analyzeCard(dir, hooksFile).helpers }
            : null;
        const refFields = Object.entries(data)
            .filter(([, v]) => typeof v === 'object' && v !== null && !Array.isArray(v) && '$' in v);
        dataset.push({
            cardId: dir,
            file: `src/cards/${dir}/card.json`,
            loc: readFileSync(jsonFile, 'utf8').split('\n').length,
            defCount: 1,
            helpers: hooks?.helpers ?? {},
            hasCoLocatedTest: existsSync(join(CARDS_DIR, dir, 'card.test.ts')),
            migratedToJson: true,
            defs: [{
                fields: Object.fromEntries(Object.entries(data).map(([k, v]) =>
                    [k, typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? 'flag' : 'structure'])),
                signature: hooks ? 'json+hooks' : (refFields.length ? 'json+refs' : 'json'),
                triggerEvents: [], choiceCount: 0, choiceHooks: [], actionTypes: [],
                hookCount: hooks?.hookCount ?? 0,
                statementCount: hooks?.statementCount ?? 0,
            }],
        });
        continue;
    }
    if (existsSync(join(CARDS_DIR, dir, 'card.draft.json'))) continue; // unfinished ingest draft
    const file = join(CARDS_DIR, dir, 'card.ts');
    if (!existsSync(file)) { failures.push({ dir, reason: 'no card.ts' }); continue; }
    try {
        const entry = analyzeCard(dir, file);
        if (entry.defCount === 0) failures.push({ dir, reason: 'no `satisfies MtgCardDef` object found' });
        dataset.push(entry);
    } catch (e) {
        failures.push({ dir, reason: String(e) });
    }
}

// ---------------------------------------------------------------- aggregate
const tally = map => [...map.entries()].sort((a, b) => b[1] - a[1]);
const inc = (map, key, by = 1) => map.set(key, (map.get(key) || 0) + by);

const sigFreq = new Map(), fieldFreq = new Map(), helperFreq = new Map(),
    actionFreq = new Map(), eventFreq = new Map(), moduleFreq = new Map();
let totalDefs = 0;

for (const entry of dataset) {
    for (const def of entry.defs) {
        totalDefs++;
        inc(sigFreq, def.signature);
        for (const [k, kind] of Object.entries(def.fields)) {
            if (!PRESENTATION.has(k)) inc(fieldFreq, `${k} (${kind})`);
        }
        for (const t of def.triggerEvents) inc(eventFreq, t);
        for (const a of def.actionTypes) inc(actionFreq, a);
    }
    for (const [name, info] of Object.entries(entry.helpers)) {
        inc(helperFreq, `${name}  [${info.module}]`);
        inc(moduleFreq, info.module);
    }
}

// Coverage curve over signatures.
const sigSorted = tally(sigFreq);
let cum = 0;
const curve = sigSorted.map(([sig, n], i) => {
    cum += n;
    return { rank: i + 1, signature: sig, cards: n, cumulativePct: +(100 * cum / totalDefs).toFixed(1) };
});
const pctAt = n => curve[Math.min(n, curve.length) - 1]?.cumulativePct ?? 100;

// Bespoke league table (per top-level def, attributed to its card dir).
const bespoke = dataset
    .flatMap(e => e.defs.map(d => ({ cardId: e.cardId, statements: d.statementCount, hooks: d.hookCount, signature: d.signature })))
    .sort((a, b) => b.statements - a.statements);

const median = arr => arr.length ? arr[Math.floor(arr.length / 2)] : 0;
const stmtsSorted = bespoke.map(b => b.statements).sort((a, b) => a - b);

// ---------------------------------------------------------------- write
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(join(OUT_DIR, 'card-corpus.json'), JSON.stringify({
    generatedFrom: 'scripts/analyze-card-corpus.mjs',
    cardDirs: cardDirs.length, defs: totalDefs, failures, dataset,
}, null, 1));

const fmtTable = (rows, limit = rows.length) =>
    rows.slice(0, limit).map(([k, n]) => `| ${k} | ${n} |`).join('\n');

// ── hook-promotion queue: cluster hooks.ts files by shape ──────────────────
const hookClusters = new Map();
for (const e of dataset) {
    if (!e.migratedToJson || e.defs[0].signature !== 'json+hooks') continue;
    const helperNames = Object.keys(e.helpers).filter(h => e.helpers[h].module?.includes('utils')).sort();
    const fields = Object.keys(e.defs[0].fields).length ? Object.keys(e.defs[0].fields).sort() : [];
    void fields;
    const shape = `${helperNames.join('+') || '(no utils helpers)'}`;
    if (!hookClusters.has(shape)) hookClusters.set(shape, []);
    hookClusters.get(shape).push(e.cardId);
}
const promotionQueue = [...hookClusters.entries()]
    .filter(([, ids]) => ids.length >= 3)
    .sort((a, b) => b[1].length - a[1].length);

const md = `# MTG card-corpus inventory (phase 1)

Generated by \`scripts/analyze-card-corpus.mjs\` — regenerate at will; do not edit.

- **Card directories**: ${cardDirs.length} (${failures.length} unparsed — see end)
- **Card defs found**: ${totalDefs} (some dirs export several: tokens, faces)
- **Distinct behavior signatures**: ${sigFreq.size}
- **Bespoke logic**: median ${median(stmtsSorted)} statements/def, max ${stmtsSorted[stmtsSorted.length - 1] ?? 0}
- **Co-located tests**: ${dataset.filter(e => e.hasCoLocatedTest).length}/${cardDirs.length} card dirs carry a card.test.ts

## Signature coverage curve

How much of the corpus the top-N behavior signatures cover (a signature is the
sorted set of non-presentation structure/hook fields; all pure data flags
collapse to \`flags\`):

- top 1: **${pctAt(1)}%** · top 5: **${pctAt(5)}%** · top 10: **${pctAt(10)}%** · top 20: **${pctAt(20)}%** · top 40: **${pctAt(40)}%**

| # | signature | cards | cumulative % |
|---|-----------|-------|--------------|
${curve.slice(0, 25).map(r => `| ${r.rank} | \`${r.signature}\` | ${r.cards} | ${r.cumulativePct}% |`).join('\n')}

## Field usage (non-presentation)

| field (kind) | cards |
|--------------|-------|
${fmtTable(tally(fieldFreq), 40)}

## Helper frequency (imported AND referenced)

| helper [module] | cards using |
|-----------------|-------------|
${fmtTable(tally(helperFreq), 50)}

Per-module totals: ${tally(moduleFreq).map(([m, n]) => `\`${m}\` ${n}`).join(' · ')}

## GameAction types emitted from card logic

| action type | cards |
|-------------|-------|
${fmtTable(tally(actionFreq), 40)}

## Trigger events listened to

| event | trigger count |
|-------|---------------|
${fmtTable(tally(eventFreq), 40)}

## Most bespoke cards (statements inside hook bodies)

These are the DSL escape-hatch candidates — and the first place to look for
hand-rolled logic that should be a shared helper.

| card | statements | hooks | signature |
|------|-----------|-------|-----------|
${bespoke.slice(0, 25).map(b => `| ${b.cardId} | ${b.statements} | ${b.hooks} | \`${b.signature}\` |`).join('\n')}

## Hook-promotion queue (3+ hooks.ts sharing a utils-helper shape)

The audit ritual's worklist: each row is a candidate registry primitive —
promote, convert the cards to refs, delete their hooks (see CLAUDE.md).

| cards | shared helper shape | members (sample) |
|------:|---------------------|------------------|
${promotionQueue.slice(0, 15).map(([shape, ids]) => `| ${ids.length} | \`${shape}\` | ${ids.slice(0, 6).join(', ')}${ids.length > 6 ? ' …' : ''} |`).join('\n') || '| — | (queue empty) | |'}

## Zero-logic cards (fully declarative today)

${bespoke.filter(b => b.statements === 0).length} defs have **no hook logic at all** — already pure data.

${failures.length ? `## Unparsed directories\n\n${failures.map(f => `- \`${f.dir}\`: ${f.reason}`).join('\n')}` : ''}
`;
writeFileSync(join(OUT_DIR, 'card-corpus-report.md'), md);

console.log(`Analyzed ${cardDirs.length} card dirs → ${totalDefs} defs (${failures.length} failures).`);
console.log(`Wrote reports/card-corpus.json and reports/card-corpus-report.md`);
console.log(`Signature coverage: top 5 = ${pctAt(5)}%, top 10 = ${pctAt(10)}%, top 20 = ${pctAt(20)}%`);
