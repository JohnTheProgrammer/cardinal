// Phase-2 migration engine: move card entries out of dsls/mtg/cards.ts into
// per-card modules (cards/<id>/card.ts), precisely importing only the symbols
// each card references, then regenerate the cards/index.ts assembler.
//
// Uses the TypeScript compiler API for a robust parse (mana symbols like {R}
// live inside string literals — naive brace-matching would break). Behavior-
// preserving: it relocates each entry's exact source text, nothing more.
//
//   node scripts/split-cards.mjs [BATCH]   # BATCH = max entries to move (default: all)
//
// Idempotent-ish: re-run to move the next BATCH; cards/index.ts is regenerated
// from whatever card dirs exist.

import ts from 'typescript';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const mtgDir = join(here, '..', 'src', 'dsls', 'mtg');
const cardsPath = join(mtgDir, 'cards.ts');
const cardsDir = join(mtgDir, 'cards');
const BATCH = process.argv[2] ? parseInt(process.argv[2], 10) : Infinity;

const source = readFileSync(cardsPath, 'utf8');
const sf = ts.createSourceFile('cards.ts', source, ts.ScriptTarget.Latest, /*setParentNodes*/ true);

// ── symbol → (rerooted) source module, from cards.ts's own imports ───────────
function reroot(spec) {
    if (spec.startsWith('./cards/shared/')) return '../shared/' + spec.slice('./cards/shared/'.length);
    if (spec.startsWith('./')) return '../../' + spec.slice(2);
    if (spec.startsWith('../../')) return '../../../../' + spec.slice('../../'.length);
    if (spec.startsWith('../')) return '../../../' + spec.slice('../'.length);
    return spec;
}
const symbolSource = new Map(); // local name -> (rerooted) module specifier
const symbolImport = new Map(); // local name -> import clause text ("orig as local" when aliased)
for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && st.importClause?.namedBindings && ts.isNamedImports(st.importClause.namedBindings)) {
        const spec = reroot(st.moduleSpecifier.text);
        for (const el of st.importClause.namedBindings.elements) {
            const local = el.name.text;
            symbolSource.set(local, spec);
            symbolImport.set(local, el.propertyName ? `${el.propertyName.text} as ${local}` : local);
        }
    }
}

// ── locate `export const mtgCards = { ... }` ─────────────────────────────────
let objLit = null;
for (const st of sf.statements) {
    if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) {
            if (d.name.getText(sf) === 'mtgCards' && d.initializer && ts.isObjectLiteralExpression(d.initializer)) objLit = d.initializer;
        }
    }
}
if (!objLit) throw new Error('could not find mtgCards object literal');

// ── collect free identifiers in a node that match an imported symbol ─────────
function referencedSymbols(node) {
    const found = new Set();
    (function walk(n) {
        // skip the property NAME side of `foo.bar` and `{ bar: ... }`
        if (ts.isPropertyAccessExpression(n)) { walk(n.expression); return; }
        if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name)) { walk(n.initializer); return; }
        if (ts.isShorthandPropertyAssignment(n)) { /* name IS a value ref */ }
        if (ts.isIdentifier(n) && symbolSource.has(n.text)) found.add(n.text);
        n.forEachChild(walk);
    })(node);
    return found;
}

// ── plan the moves ───────────────────────────────────────────────────────────
const moves = [];
for (const prop of objLit.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const name = prop.name.getText(sf).replace(/['"]/g, '');
    const valueNode = prop.initializer;
    const valueText = valueNode.getText(sf);
    const isObjectLiteral = ts.isObjectLiteralExpression(valueNode);
    // leading doc comment (block comment immediately above the entry)
    const lead = source.slice(prop.getFullStart(), prop.getStart(sf));
    const commentMatch = lead.match(/\/\*\*[\s\S]*?\*\/\s*$/);
    const doc = commentMatch ? commentMatch[0].trim() + '\n' : '';
    // removal span: full start (with leading trivia) through the trailing comma
    let end = prop.getEnd();
    const after = source.slice(end);
    const comma = after.match(/^\s*,/);
    if (comma) end += comma[0].length;
    moves.push({ name, valueText, isObjectLiteral, doc, start: prop.getFullStart(), end, refs: referencedSymbols(valueNode) });
}

const batch = moves.slice(0, BATCH === Infinity ? moves.length : BATCH);
console.log(`${moves.length} entries in cards.ts; moving ${batch.length} this run.`);

// ── emit per-card modules ────────────────────────────────────────────────────
for (const m of batch) {
    const bySource = new Map();
    for (const s of m.refs) {
        const src = symbolSource.get(s);
        if (!bySource.has(src)) bySource.set(src, []);
        bySource.get(src).push(symbolImport.get(s));
    }
    if (m.isObjectLiteral) {
        const typesSrc = '../../types.js';
        if (!bySource.has(typesSrc)) bySource.set(typesSrc, []);
        if (!bySource.get(typesSrc).includes('MtgCardDef')) bySource.get(typesSrc).push('MtgCardDef');
    }
    const imports = [...bySource.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([src, syms]) => `import { ${[...new Set(syms)].sort().join(', ')} } from '${src}';`)
        .join('\n');
    const body = m.isObjectLiteral ? `${m.valueText} satisfies MtgCardDef` : m.valueText;
    const mod = `${imports}\n\n${m.doc}export const ${m.name} = ${body};\n`;
    const dir = join(cardsDir, m.name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'card.ts'), mod);
}

// ── splice moved entries out of cards.ts (descending, to keep offsets valid) ──
let out = source;
for (const m of [...batch].sort((a, b) => b.start - a.start)) {
    out = out.slice(0, m.start) + out.slice(m.end);
}
writeFileSync(cardsPath, out);

// ── regenerate cards/index.ts from ALL card dirs ─────────────────────────────
const dirs = readdirSync(cardsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'shared' && existsSync(join(cardsDir, d.name, 'card.ts')))
    .map((d) => d.name)
    .sort();
const idxImports = dirs.map((d) => `import { ${d} } from './${d}/card.js';`).join('\n');
const idxSpread = dirs.map((d) => `    ${d},`).join('\n');
const index = `// Hand-written MTG registry assembler (regenerated by scripts/split-cards.mjs
// during the Phase-2 migration; a plain committed file you can hand-edit after).
// Each card lives in cards/<id>/card.ts; the coverage test fails if a dir is
// present but missing here.

import { MtgDsl } from '../dsl-ref.js';
import { mtgCards as monolith, mtgCardTypes } from '../cards.js';

${idxImports}

export { mtgCardTypes };

export const mtgCards: NonNullable<MtgDsl['cards']> = {
    ...monolith,
${idxSpread}
};
`;
writeFileSync(join(cardsDir, 'index.ts'), index);

console.log(`wrote ${batch.length} modules; cards/index.ts now assembles ${dirs.length} card dirs.`);
