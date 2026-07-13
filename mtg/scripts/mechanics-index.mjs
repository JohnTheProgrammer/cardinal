#!/usr/bin/env node
/**
 * mechanics-index.mjs — the anti-"is this novel?" index.
 *
 * Generates reports/mechanics-index.md: ONE greppable file listing every
 * mechanism the DSL already has, each with its one-line doc —
 *   · every MtgCardDef field (def flags/structures/hooks) from types.ts JSDoc
 *   · every exported helper in utils.ts / writes.ts / cards/shared/*
 *   · every MTG_REPLACEMENTS key with its comment
 *   · every counter definition (index.ts counter list)
 *   · every declared answerShape (answerShapes.ts)
 *
 * THE TWO-SEARCH RULE (mtg/CLAUDE.md): before authoring any hook or def flag,
 * (1) run find-precedent.mjs on the card's oracle text, (2) grep THIS file
 * for the concept nouns. Both lookups exist because "already implemented"
 * has bitten repeatedly (damage prevention, transform sagas, backFace).
 *
 * Generated — never hand-edit; rerun per batch: node scripts/mechanics-index.mjs
 */
import ts from 'typescript';
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC = join(__dirname, '../src');
const OUT = join(__dirname, '../reports');

const sf = (p) => ts.createSourceFile(p, readFileSync(p, 'utf8'), ts.ScriptTarget.ES2022, true);

/** First sentence-ish of a node's leading JSDoc/comment, flattened. */
function docOf(node, source) {
    const ranges = ts.getLeadingCommentRanges(source.text, node.getFullStart()) ?? [];
    if (ranges.length === 0) return '';
    const raw = source.text.slice(ranges[ranges.length - 1].pos, ranges[ranges.length - 1].end);
    const clean = raw.replace(/\/\*+|\*+\/|^\s*\*\s?/gm, ' ').replace(/^\s*\/\/\s?/gm, ' ').replace(/\s+/g, ' ').trim();
    return clean.length > 240 ? clean.slice(0, 237) + '…' : clean;
}

const lines = [];
const section = (title) => lines.push('', `## ${title}`, '');

// ── MtgCardDef fields ────────────────────────────────────────────────────────
{
    const source = sf(join(SRC, 'types.ts'));
    section('MtgCardDef fields (def data, flags, hooks) — types.ts');
    const visit = (node) => {
        if (ts.isInterfaceDeclaration(node) && node.name.text === 'MtgCardDef') {
            for (const m of node.members) {
                if (ts.isPropertySignature(m) && m.name) {
                    lines.push(`- **${m.name.getText(source)}** — ${docOf(m, source) || '(undocumented)'}`);
                }
            }
        }
        node.forEachChild(visit);
    };
    visit(source);
}

// ── exported helpers ─────────────────────────────────────────────────────────
for (const rel of ['utils.ts', 'writes.ts', 'cardData.ts', 'cards/shared/lands.ts', 'cards/shared/builders.ts']) {
    const source = sf(join(SRC, rel));
    section(`Exported helpers — ${rel}`);
    for (const stmt of source.statements) {
        const exported = ts.canHaveModifiers(stmt) && ts.getModifiers(stmt)?.some(m => m.kind === ts.SyntaxKind.ExportKeyword);
        if (!exported) continue;
        if (ts.isFunctionDeclaration(stmt) && stmt.name) {
            lines.push(`- **${stmt.name.text}()** — ${docOf(stmt, source) || '(undocumented)'}`);
        } else if (ts.isVariableStatement(stmt)) {
            for (const d of stmt.declarationList.declarations) {
                lines.push(`- **${d.name.getText(source)}** — ${docOf(stmt, source) || '(undocumented)'}`);
            }
        }
    }
}

// ── MTG_REPLACEMENTS keys ────────────────────────────────────────────────────
{
    const source = sf(join(SRC, 'utils.ts'));
    section('Replacement behaviors — MTG_REPLACEMENTS (utils.ts)');
    const visit = (node) => {
        if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'MTG_REPLACEMENTS'
            && node.initializer && ts.isObjectLiteralExpression(node.initializer)) {
            for (const p of node.initializer.properties) {
                if (ts.isPropertyAssignment(p)) {
                    lines.push(`- **${p.name.getText(source)}** — ${docOf(p, source) || '(undocumented)'}`);
                }
            }
        }
        node.forEachChild(visit);
    };
    visit(source);
}

// ── counters ─────────────────────────────────────────────────────────────────
{
    const text = readFileSync(join(SRC, 'index.ts'), 'utf8');
    section('Counters (game state) — index.ts');
    for (const m of text.matchAll(/\{ id: '(\w+)', name: "?'?([^,"']+)"?'?,[^}]*type: '(\w+)'[^}]*?(perPlayer: (true|false))?[^}]*\}/g)) {
        lines.push(`- **${m[1]}** (${m[3]}${m[4]?.includes('true') ? ', per-player' : ''}) — ${m[2]}`);
    }
}

// ── answer shapes ────────────────────────────────────────────────────────────
{
    const text = readFileSync(join(SRC, 'answerShapes.ts'), 'utf8');
    section('Declared answerShapes — answerShapes.ts (templates absent here default to enumerable)');
    for (const m of text.matchAll(/^\s{2}(\w+):\s*(\w+)\(/gm)) {
        lines.push(`- **${m[1]}** — ${m[2]}`);
    }
}

// ── hooks corpus (what bespoke logic exists, per card) ───────────────────────
{
    section('Cards with bespoke hooks.ts (grep the file itself for details)');
    const cardsDir = join(SRC, 'cards');
    const withHooks = readdirSync(cardsDir, { withFileTypes: true })
        .filter(d => d.isDirectory())
        .filter(d => { try { readFileSync(join(cardsDir, d.name, 'hooks.ts')); return true; } catch { return false; } })
        .map(d => d.name);
    lines.push(withHooks.join(' · '));
}

mkdirSync(OUT, { recursive: true });
const header = `# MTG mechanics index\n\nGenerated by scripts/mechanics-index.mjs — regenerate per batch, never edit.\nTHE TWO-SEARCH RULE: grep here + run find-precedent.mjs BEFORE authoring a hook or def flag.\n`;
writeFileSync(join(OUT, 'mechanics-index.md'), header + lines.join('\n') + '\n');
console.log(`mechanics-index.md: ${lines.filter(l => l.startsWith('- ')).length} entries → reports/mechanics-index.md`);
