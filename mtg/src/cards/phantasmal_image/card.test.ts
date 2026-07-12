// Per-card oracle test for Phantasmal Image. Shared driver + toolkit come from
// the MTG test harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, calculatePower, calculateToughness, currentSubtypes, availableActions, mtgDsl } from '../../tests/harness.js';

// A seeded dynamic skittish row (the copy's printed exception, normally added
// by the mirror choice; hand-built boards register it manually).
const skittishRow = (copyId: string) =>
    ({ instanceId: `skittish_${copyId}`, sourceInstanceId: copyId, sourceTemplateId: 'phantasmal_image', kind: 'trigger', key: 'skittish', order: 0 });

describe('Phantasmal Image — enter as a copy, the Illusion mark, and the skittish sacrifice', () => {
    const copyBoard = () => makeState({
        floating: { player_1: 'UU' },
        hand: { player_1: [mtgCard('img', 'phantasmal_image')] },
        battlefield: { player_1: [readyCreature('elf', 'llanowar_elves')], player_2: [] },
    });

    it('enters as a copy of a chosen creature; gains the Illusion subtype', () => {
        let s = copyBoard();
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'img' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state); // resolve the spell + enter trigger → mirror choice pends
        const choice = s.fields.pending_choices.find(c => c.entityId.includes('mirror'))!;
        expect(choice).toBeDefined();
        const ans = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'elf' } });
        expect(ans.error).toBeUndefined();
        s = drainStack(ans.state);
        const img = s.fields.battlefield.player_1!.find(c => c.id === 'img')!;
        expect(img).toBeDefined();
        expect(calculatePower(s, img)).toBe(1);   // copied Llanowar Elves' 1/1
        expect(calculateToughness(s, img)).toBe(1);
        expect(currentSubtypes(s, img)).toContain('Illusion');
        // The skittish exception rode on as a dynamic trigger row.
        expect((s.effects ?? []).some(e => e.key === 'skittish' && e.sourceInstanceId === 'img')).toBe(true);
    });

    it('declining the copy leaves a 0/0 that dies as a state-based action', () => {
        let s = copyBoard();
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'img' }).state);
        const ans = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } });
        expect(ans.error).toBeUndefined();
        s = drainStack(ans.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'img')).toBe(false); // 0/0 died
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'img')).toBe(true);
    });

    it('the 0/0 shell SURVIVES while the mirror choice pends (no premature SBA death)', () => {
        // Dogfood batch 3: the settle after entry used to emit CREATURE_DIED for
        // the 0/0 shell before the copy decision was answered — a phantom death
        // narration and spurious death triggers. In paper the copy choice is a
        // REPLACEMENT (CR 614.13); the shell is SBA-exempt while it pends.
        let s = copyBoard();
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'img' }).state);
        expect(s.fields.pending_choices.some(c => c.entityId.includes('mirror'))).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'img')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'img')).toBe(false);
    });

    it('RE-ENTRY: a bounced-and-recast Image gets a FRESH copy choice with the SBA exemption intact', () => {
        // CR 400.7 — a re-entering card is a NEW OBJECT: enterBattlefieldReset
        // must clear `asEntersResolved`, or the second mirror choice loses the
        // SBA exemption and the premature-death bug returns on the blink/
        // reanimate path (user-flagged loose end, 2026-07-11).
        // The Image arrives in hand STILL CARRYING the resolved stamp from a
        // previous life (what a bounce/blink/reanimate leaves behind). The
        // real cast below runs the entry chokepoint: enterBattlefieldReset
        // must clear the stamp so the fresh mirror choice regains the SBA
        // exemption — the mirror pends and the 0/0 shell SURVIVES it.
        let s = makeState({
            floating: { player_1: 'UU' },
            hand: { player_1: [{ ...mtgCard('img', 'phantasmal_image'), counters: { asEntersResolved: true } }] },
            battlefield: { player_1: [readyCreature('elf', 'llanowar_elves')], player_2: [] },
        });
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'img' }).state);
        expect(s.fields.pending_choices.some(c => c.entityId.includes('mirror'))).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'img')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'img')).toBe(false);
    });

    it('enumerated answers are ONLY real copy targets + the decline (no soup pseudo-answers)', () => {
        // Dogfood batch 3: without authored enumerateAnswers the generic soup's
        // {card:…}/{keep:…} pseudo-answers all validated as DECLINES — the client
        // rendered fake targets whose pick silently declined ("it just dies").
        let s = copyBoard();
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'img' }).state);
        const answers = availableActions(mtgDsl, s, 'player_1')
            .filter(a => a.type === 'SUBMIT_CHOICE')
            .map(a => (a.payload as { answer: Record<string, unknown> }).answer);
        expect(answers).toEqual(expect.arrayContaining([{ target: 'elf' }, { target: null }]));
        for (const a of answers) expect(Object.keys(a)).toEqual(['target']);
    });

    it('mirror choice rejects copying itself and a non-creature target', () => {
        let s = copyBoard();
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'img' }).state);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'img' } }).error).toMatch(/itself/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'nope' } }).error).toBeDefined();
    });

    it('skittish: becoming the target of a spell sacrifices the copy', () => {
        // A copy already resolved (Llanowar form) carrying its dynamic skittish row.
        let s = makeState({
            floating: { player_2: 'R' },
            battlefield: { player_1: [readyCreature('img', 'llanowar_elves')], player_2: [] },
            hand: { player_2: [mtgCard('sh', 'shock')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), skittishRow('img')] } as MState;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // hand priority to p2
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh', targets: ['img'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'img')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'img')).toBe(true); // sacrificed
    });

    it('BATCHED: two copies, one targeting spell — only the targeted copy sacrifices', () => {
        // Two live skittish rows under one SPELL_CAST event; only the copy that
        // actually became a target may fire (no spurious sibling sacrifice).
        let s = makeState({
            floating: { player_2: 'R' },
            battlefield: { player_1: [readyCreature('imgA', 'llanowar_elves'), readyCreature('imgB', 'llanowar_elves')], player_2: [] },
            hand: { player_2: [mtgCard('sh', 'shock')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), skittishRow('imgA'), skittishRow('imgB')] } as MState;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh', targets: ['imgA'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'imgA')).toBe(true);   // targeted → sacrificed
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'imgB')).toBe(true); // untargeted → survives
    });
});
