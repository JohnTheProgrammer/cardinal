// Per-card oracle test for Emblem — Chandra. Oracle:
//   "Whenever you cast a spell, this emblem deals 5 damage to any target."
// The emblem lives in its owner's command zone (minted by Chandra's −7). Its
// pyre trigger fires on ITS OWNER's spell casts only, minting a targeted blaze
// ability + an `aim` choice for the 5-damage target.
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const emblem = (id: string, owner: string) =>
    ({ ...mtgCard(id, 'chandra_emblem'), owner }) as MtgCardInstance;
const pyreRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'chandra_emblem', kind: 'trigger', key: 'pyre', order: 0 });

describe('Emblem — Chandra', () => {
    it('fires on its owner casting a spell and burns the chosen target for 5', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
        });
        s = { ...s, fields: { ...s.fields, command: { player_1: [emblem('emb', 'player_1')], player_2: [] } }, effects: [pyreRow('e0', 'emb')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        // The emblem's aim choice is posted; direct its 5 at player_2.
        const aim = s.fields.pending_choices.find(c => c.entityId === 'chandra_emblem_aim');
        expect(aim).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'player_2' } }).state;
        // blaze sits above the Shock (LIFO); resolve everything.
        s = drainStack(s);
        // 5 (emblem) + 2 (Shock) = 7 off player_2.
        expect(s.counters.health.player_2).toBe(13);
    });

    it("does not fire on an OPPONENT's spell (only its own controller's casts)", () => {
        let s = makeState({
            floating: { player_1: '', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('shk', 'shock')] },
        });
        s = { ...s, fields: { ...s.fields, command: { player_1: [emblem('emb', 'player_1')], player_2: [] } }, effects: [pyreRow('e0', 'emb')] } as MState;
        // Hand priority to player_2 and let them cast their Shock at player_1.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['player_1'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        // No aim choice — the emblem's owner (player_1) didn't cast.
        expect(s.fields.pending_choices.some(c => c.entityId === 'chandra_emblem_aim')).toBe(false);
        s = drainStack(s);
        expect(s.counters.health.player_1).toBe(18); // just Shock's 2, no emblem burn
    });

    it('can aim its 5 at a creature (any target)', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...mtgCard('bear', 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0 } } as MtgCardInstance] },
        });
        s = { ...s, fields: { ...s.fields, command: { player_1: [emblem('emb', 'player_1')], player_2: [] } }, effects: [pyreRow('e0', 'emb')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] }).state;
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bear' } });
        expect(done.error).toBeUndefined();
        s = drainStack(done.state);
        // The 2/2 bear took 5 → dead (in graveyard).
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(true);
    });

    // BATCHED: TWO Chandra emblems, one spell cast. Both pyre triggers fire in
    // the SAME SPELL_CAST batch — each must mint its own blaze with a distinct
    // id and pose its own aim choice (no id collision, no lost firing).
    it('BATCHED: two emblems both fire on one spell cast — 10 total damage', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            health: { player_1: 20, player_2: 40 },
        });
        s = { ...s, fields: { ...s.fields, command: { player_1: [emblem('embA', 'player_1'), emblem('embB', 'player_1')], player_2: [] } },
            effects: [pyreRow('eA', 'embA'), pyreRow('eB', 'embB')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] }).state;
        // Answer each aim choice as it surfaces (bounded), both at player_2.
        // drainStack auto-answers the order_triggers choice for the two firings.
        for (let i = 0; i < 6; i++) {
            s = drainStack(s);
            const aim = s.fields.pending_choices.find(c => c.entityId === 'chandra_emblem_aim');
            if (!aim) break;
            const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'player_2' } });
            expect(r.error).toBeUndefined();
            s = r.state;
        }
        // 5 + 5 (two emblems) + 2 (Shock) = 12 off player_2.
        expect(s.counters.health.player_2).toBe(28);
    });
});
