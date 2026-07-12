#!/usr/bin/env node
/**
 * migrate-cards-to-json.mjs — tiered ts→json codemod for the MTG card-data
 * layer (see src/dsls/mtg/cardData.ts for the laws of that layer).
 *
 * Tiers (each strictly widens eligibility; run A before B before C):
 *   A  card.ts is a single `export const <id> = { …literals only… }` def →
 *      pure card.json.
 *   B  card.ts is a single `export const <id> = factory(…literal args…)` call
 *      (shared/lands.js, shared/builders.js) → `{"$card": "factory", args}`.
 *      Requires the factory to be registered in cardData.ts.
 *   C  like A, but REF_FIELDS may hold an imported utils helper (identifier →
 *      "name" ref) or a helper call with literal args (→ {"$": name, args}).
 *      Requires those helpers to be registered in cardData.ts.
 *   D  the hooks SPLIT: literal/ref fields → card.json, every remaining
 *      (function-bearing) field → a generated hooks.ts export typed
 *      `NonNullable<MtgCardDef['<field>']>`, with the card.ts imports filtered
 *      to identifiers the extracted code actually uses. Unregistered helpers
 *      fall back to hooks extraction instead of failing.
 *
 * Ineligible always (left as card.ts for later tiers / hooks split):
 *   - any other top-level statement or extra export,
 *   - non-literal values outside the tier's allowance,
 *   - the module is imported anywhere other than cards/index.ts
 *     (cross-card imports like surveil_bin → surveil),
 *   - a helper/factory name not yet registered in cardData.ts (reported).
 *
 * Comments in the source file are preserved as an `implNotes` string field.
 *
 * The `=== JSON CARDS ===` block in cards/index.ts is REGENERATED each run
 * from a directory scan (card.json [+ hooks.ts]); old `…/card.js` import
 * lines for migrated ids are removed. NOTE: scripts/split-cards.mjs predates
 * this block and would clobber it — don't rerun it.
 *
 * Usage: node scripts/migrate-cards-to-json.mjs --tier=A [--dry-run] [--ids=a,b]
 */
import ts from 'typescript';
import { readFileSync, readdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC_DIR = join(__dirname, '../src');
const CARDS_DIR = join(SRC_DIR, 'dsls/mtg/cards');
const CARD_DATA = join(SRC_DIR, 'dsls/mtg/cardData.ts');
const INDEX = join(CARDS_DIR, 'index.ts');

const args = process.argv.slice(2);
const TIER = (args.find(a => a.startsWith('--tier='))?.split('=')[1] ?? 'A').toUpperCase();
const DRY = args.includes('--dry-run');
const ONLY = args.find(a => a.startsWith('--ids='))?.split('=')[1]?.split(',');

/** Must mirror REF_FIELDS in cardData.ts. */
const REF_FIELDS = new Set([
    'validateCast', 'validateTargets', 'validateOptions',
    'resolveEffect', 'resolveSpell', 'handleDeath',
]);

// ---- registered helper names: parsed out of cardData.ts's register calls ----
const registered = new Set(
    [...readFileSync(CARD_DATA, 'utf8').matchAll(/registerMtgHelpers\(\{([\s\S]*?)\}\)/g)]
        .flatMap(m => m[1].split(',').map(s => s.split(':')[0].trim()).filter(s => /^\w+$/.test(s)))
);

// ---- which card modules are imported outside cards/index.ts ----
const externallyImported = new Set();
const walkDir = dir => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) { if (e.name !== 'node_modules') walkDir(p); continue; }
        if (!e.name.endsWith('.ts') || p === INDEX) continue;
        const src = readFileSync(p, 'utf8');
        for (const m of src.matchAll(/from\s+'[^']*\/cards\/([\w-]+)\/card\.js'/g)) externallyImported.add(m[1]);
        for (const m of src.matchAll(/from\s+'\.\.\/([\w-]+)\/card\.js'/g)) {
            if (dirname(p).startsWith(CARDS_DIR)) externallyImported.add(m[1]);
        }
    }
};
walkDir(SRC_DIR);

// ---------------------------------------------------------------- per-card
/** AST literal → JSON value, or throw Ineligible. */
class Ineligible extends Error { }
function literalToJson(node, sf) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
    if (ts.isNumericLiteral(node)) return Number(node.text);
    if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (node.kind === ts.SyntaxKind.NullKeyword) return null;
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken
        && ts.isNumericLiteral(node.operand)) return -Number(node.operand.text);
    if (ts.isArrayLiteralExpression(node)) return node.elements.map(e => literalToJson(e, sf));
    if (ts.isObjectLiteralExpression(node)) {
        const out = {};
        for (const p of node.properties) {
            if (!ts.isPropertyAssignment(p)) throw new Ineligible(`non-plain property '${p.getText(sf).slice(0, 40)}'`);
            const key = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)
                ? p.name.text : null;
            if (key === null) throw new Ineligible(`computed key '${p.name.getText(sf)}'`);
            out[key] = literalToJson(p.initializer, sf);
        }
        return out;
    }
    throw new Ineligible(`non-literal '${node.getText(sf).slice(0, 60)}'`);
}

function unwrap(node) {
    while (node && (ts.isSatisfiesExpression?.(node) || ts.isAsExpression(node) || ts.isParenthesizedExpression(node))) {
        node = node.expression;
    }
    return node;
}

function commentNotes(source) {
    const withoutImports = source.split('\n').filter(l => !/^\s*import\s/.test(l)).join('\n');
    const notes = [...withoutImports.matchAll(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g)]
        .map(m => m[0].replace(/^\/\*+|\*+\/$/g, '').replace(/^\s*\/\/\s?/gm, '').replace(/^\s*\*\s?/gm, '').trim())
        .filter(Boolean);
    return notes.length ? notes.join(' ').replace(/\s+/g, ' ') : null;
}

function tryMigrate(id) {
    const file = join(CARDS_DIR, id, 'card.ts');
    const source = readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, source, ts.ScriptTarget.ES2022, true);

    if (externallyImported.has(id)) throw new Ineligible('module imported outside cards/index.ts');

    // imports → local name → { spec, source name } (for ref/factory attribution
    // and alias-preserving reconstruction: `import { orig as local }`)
    const imported = new Map();
    const body = [];
    for (const stmt of sf.statements) {
        if (ts.isImportDeclaration(stmt)) {
            const spec = stmt.moduleSpecifier.text;
            const nb = stmt.importClause?.namedBindings;
            if (nb && ts.isNamedImports(nb)) {
                for (const el of nb.elements) {
                    imported.set(el.name.text, { spec, source: el.propertyName?.text ?? el.name.text });
                }
            }
            continue;
        }
        body.push(stmt);
    }
    const importSpec = name => imported.get(name)?.spec;
    if (body.length !== 1 || !ts.isVariableStatement(body[0])) throw new Ineligible('extra top-level statements');
    const stmtNode = body[0];
    if (!stmtNode.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) throw new Ineligible('def not exported');
    const decls = stmtNode.declarationList.declarations;
    if (decls.length !== 1 || decls[0].name.getText(sf) !== id) throw new Ineligible('export name != dir id');
    const init = unwrap(decls[0].initializer);
    if (!init) throw new Ineligible('no initializer');

    const usedHelpers = new Set();

    // ---- tier B: whole-card factory call ----
    if (ts.isCallExpression(init)) {
        if (TIER !== 'B') throw new Ineligible('factory call (tier B)');
        if (!ts.isIdentifier(init.expression)) throw new Ineligible('non-identifier callee');
        const local = init.expression.text;
        if (!imported.has(local)) throw new Ineligible(`callee '${local}' not an import`);
        const fname = imported.get(local).source; // registry uses the real export name
        if (!registered.has(fname)) throw new Ineligible(`NEEDS-REGISTRATION: ${fname}`);
        const jsonArgs = init.arguments.map(a => literalToJson(a, sf));
        const data = { $card: fname, args: jsonArgs };
        const notes = commentNotes(source);
        if (notes) data.implNotes = notes;
        return { data, helpers: [fname] };
    }

    if (!ts.isObjectLiteralExpression(init)) throw new Ineligible('def is not an object literal');

    // ---- tiers A / C / D: object literal, per-field ----
    const data = {};
    const hookProps = []; // tier D: { key, code (leading trivia + initializer text) }
    for (const prop of init.properties) {
        if (!ts.isPropertyAssignment(prop)) throw new Ineligible(`non-plain property '${prop.getText(sf).slice(0, 40)}'`);
        const key = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : null;
        if (key === null) throw new Ineligible('computed key');
        const value = prop.initializer;

        if (REF_FIELDS.has(key) && (TIER === 'C' || TIER === 'D')) {
            if (ts.isIdentifier(value) && importSpec(value.text)?.endsWith('/utils.js')
                && registered.has(imported.get(value.text).source)) {
                data[key] = imported.get(value.text).source;
                usedHelpers.add(imported.get(value.text).source);
                continue;
            }
            if (ts.isCallExpression(value) && ts.isIdentifier(value.expression)
                && importSpec(value.expression.text)?.endsWith('/utils.js')
                && registered.has(imported.get(value.expression.text).source)) {
                try {
                    const jsonArgs = value.arguments.map(a => literalToJson(a, sf));
                    data[key] = { $: imported.get(value.expression.text).source, args: jsonArgs };
                    usedHelpers.add(imported.get(value.expression.text).source);
                    continue;
                } catch { /* non-literal args → fall through (hooks in tier D) */ }
            }
            if (TIER === 'C') {
                const name = ts.isIdentifier(value) ? value.text
                    : ts.isCallExpression(value) && ts.isIdentifier(value.expression) ? value.expression.text : null;
                if (name && importSpec(name)?.endsWith('/utils.js') && !registered.has(imported.get(name).source)) {
                    throw new Ineligible(`NEEDS-REGISTRATION: ${imported.get(name).source}`);
                }
            }
        }

        // A JSON card's id is DATA, full stop — a computed id keeps the card TS.
        if (key === 'id' && !ts.isStringLiteral(value)) {
            throw new Ineligible('non-literal id (system shell) — stays TS');
        }

        try {
            data[key] = literalToJson(value, sf); // throws Ineligible on anything non-literal
        } catch (e) {
            if (TIER !== 'D') throw e;
            // tier D: extract the field into hooks.ts, leading comments included.
            const fullText = prop.getFullText(sf);
            const leading = fullText.slice(0, prop.getStart(sf) - prop.getFullStart()).replace(/^\s*\n/, '');
            hookProps.push({ key, node: value, code: `${leading.trimEnd() ? leading.trimEnd() + '\n' : ''}export const ${key}: NonNullable<MtgCardDef['${key}']> = ${value.getText(sf)};` });
        }
    }

    let hooksSource = null;
    if (hookProps.length) {
        // Which imported names does the extracted code reference?
        const usedIds = new Set(['MtgCardDef']);
        const collect = n => { if (ts.isIdentifier(n)) usedIds.add(n.text); n.forEachChild(collect); };
        for (const p of hookProps) collect(p.node);
        const importLines = [];
        const bySpec = new Map();
        for (const [local, { spec, source }] of imported) {
            if (!usedIds.has(local)) continue;
            if (!bySpec.has(spec)) bySpec.set(spec, []);
            bySpec.get(spec).push(source === local ? local : `${source} as ${local}`);
        }
        if (!bySpec.get('../../types.js')?.includes('MtgCardDef')) {
            bySpec.set('../../types.js', [...(bySpec.get('../../types.js') ?? []), 'MtgCardDef']);
        }
        for (const [spec, names] of [...bySpec].sort()) {
            importLines.push(`import { ${names.sort().join(', ')} } from '${spec}';`);
        }
        hooksSource = `/** Bespoke hooks for ${id} — split from card.ts by migrate-cards-to-json.mjs\n`
            + ` *  (tier D; data half in card.json). Recurring shapes here are the queue for\n`
            + ` *  registry-helper promotion (3+ cards with the same hook → new primitive). */\n`
            + importLines.join('\n') + '\n\n'
            + hookProps.map(p => p.code).join('\n\n') + '\n';
    }

    const notes = commentNotes(source);
    if (notes && !hookProps.length) data.implNotes = notes;
    return { data, helpers: [...usedHelpers], hooksSource };
}

// ---------------------------------------------------------------- run
const dirs = readdirSync(CARDS_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory() && d.name !== 'shared').map(d => d.name).sort()
    .filter(id => existsSync(join(CARDS_DIR, id, 'card.ts')))
    .filter(id => !ONLY || ONLY.includes(id));

const migrated = [], skipped = [], needsRegistration = new Map();
for (const id of dirs) {
    try {
        const { data, hooksSource } = tryMigrate(id);
        migrated.push(id);
        if (!DRY) {
            writeFileSync(join(CARDS_DIR, id, 'card.json'), JSON.stringify(data, null, 4) + '\n');
            if (hooksSource) writeFileSync(join(CARDS_DIR, id, 'hooks.ts'), hooksSource);
            rmSync(join(CARDS_DIR, id, 'card.ts'));
        }
    } catch (e) {
        if (!(e instanceof Ineligible)) throw new Error(`${id}: ${e.stack}`);
        const m = /^NEEDS-REGISTRATION: (\w+)$/.exec(e.message);
        if (m) needsRegistration.set(m[1], (needsRegistration.get(m[1]) || 0) + 1);
        skipped.push({ id, reason: e.message });
    }
}

// ---- regenerate the JSON CARDS block in index.ts from a directory scan ----
if (!DRY && migrated.length) {
    let index = readFileSync(INDEX, 'utf8');
    const jsonIds = readdirSync(CARDS_DIR, { withFileTypes: true })
        .filter(d => d.isDirectory() && existsSync(join(CARDS_DIR, d.name, 'card.json')))
        .map(d => d.name).sort();
    for (const id of jsonIds) { // drop the old card.ts import line, if present
        index = index.replace(new RegExp(`^import \\{ ${id} \\} from '\\./${id}/card\\.js';\\n`, 'm'), '');
    }
    const importLines = jsonIds.flatMap(id => [
        `import ${id}_data from './${id}/card.json' with { type: 'json' };`,
        ...(existsSync(join(CARDS_DIR, id, 'hooks.ts')) ? [`import * as ${id}_hooks from './${id}/hooks.js';`] : []),
    ]);
    const constLines = jsonIds.map(id =>
        `const ${id} = loadMtgCard(${id}_data${existsSync(join(CARDS_DIR, id, 'hooks.ts')) ? `, ${id}_hooks` : ''});`);
    const block = `// === JSON CARDS (regenerated by scripts/migrate-cards-to-json.mjs; keep sorted) ===\n`
        + importLines.join('\n') + '\n' + constLines.join('\n')
        + `\n// === END JSON CARDS ===`;
    const re = /\/\/ === JSON CARDS[\s\S]*?\/\/ === END JSON CARDS ===/;
    if (!re.test(index)) throw new Error('JSON CARDS block markers not found in cards/index.ts');
    writeFileSync(INDEX, index.replace(re, block));
}

console.log(`Tier ${TIER}${DRY ? ' (dry-run)' : ''}: ${migrated.length} migrated, ${skipped.length} skipped of ${dirs.length} card.ts dirs.`);
if (migrated.length) console.log(`migrated: ${migrated.slice(0, 12).join(', ')}${migrated.length > 12 ? ` … +${migrated.length - 12}` : ''}`);
if (needsRegistration.size) {
    console.log('\nHelpers/factories used but NOT registered in cardData.ts (add + rerun):');
    for (const [name, n] of [...needsRegistration].sort((a, b) => b[1] - a[1])) console.log(`  ${name}  (${n} cards)`);
}
const interesting = skipped.filter(s => !/tier B|non-literal|extra top-level|NEEDS-REG/.test(s.reason));
if (interesting.length) {
    console.log('\nSkips outside the expected classes:');
    for (const s of interesting.slice(0, 15)) console.log(`  ${s.id}: ${s.reason}`);
}
