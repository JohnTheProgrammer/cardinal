// Per-card oracle test for Uro, Titan of Nature's Wrath. Shared driver + toolkit
// come from the MTG test harness barrel (src/dsls/mtg/tests/harness.ts).
//   When Uro enters, sacrifice it unless it escaped.
//   Whenever Uro enters or attacks, you gain 3 life and draw a card, then you
//   may put a land card from your hand onto the battlefield.
//   Escape—{G}{G}{U}{U}, Exile five other cards from your graveyard.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, declareAttackers, MtgCardInstance } from '../../tests/harness.js';

const giftRow = (id: string) =>
    ({ instanceId: `gift_${id}`, sourceInstanceId: id, sourceTemplateId: 'uro', kind: 'trigger', key: 'titan_gift', order: 0 });

// drainStack rider: answer Uro's landfall "put a land?" choice — decline by
// default, or drop `land` when supplied.
const answerLand = (land: string | null) => (s: MState, pc: MtgCardInstance): MState | null => {
    if (!pc.entityId!.includes('landfall')) return null;
    const res = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { land } });
    if (res.error) throw new Error(res.error);
    return res.state;
};

describe("Uro, Titan of Nature's Wrath", () => {
    it('BATCHED entry (hardcast): one entry fires BOTH the gift and the sacrifice — gains 3, draws, then sacrifices', () => {
        let s = makeState({
            floating: { player_1: 'CGU' }, // {1}{G}{U}
            hand: { player_1: [mtgCard('uro', 'uro')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'uro' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, answerLand(null)); // decline the land drop
        expect(s.counters.health.player_1).toBe(23);  // gained 3
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true); // drew a card
        // Not escaped → sacrificed on entry.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'uro')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'uro')).toBe(true);
    });

    it('hardcast with a land in hand: the gift may put a land onto the battlefield', () => {
        let s = makeState({
            floating: { player_1: 'CGU' },
            hand: { player_1: [mtgCard('uro', 'uro'), mtgCard('extra', 'forest')] },
            deck: { player_1: [mtgCard('d1', 'island')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'uro' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, answerLand('extra'));
        expect(s.counters.health.player_1).toBe(23);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'extra')).toBe(true); // land dropped
        expect(s.fields.hand.player_1!.some(c => c.id === 'extra')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'uro')).toBe(true); // still sacrificed
    });

    it('escaped from the graveyard: it survives (no sacrifice), gains 3 and draws', () => {
        let s = makeState({
            floating: { player_1: 'GGUU' },
            hand: { player_1: [] },
            deck: { player_1: [mtgCard('d1', 'island')] },
            graveyard: { player_1: [mtgCard('uro', 'uro'), ...Array.from({ length: 5 }, (_, i) => mtgCard(`f${i}`, 'island'))] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'uro', method: 'escape',
            payment: { exileFromGraveyard: ['f0', 'f1', 'f2', 'f3', 'f4'] },
        });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.exile.player_1!).toHaveLength(5); // five others exiled as the escape cost
        s = drainStack(s, answerLand(null));
        expect(s.counters.health.player_1).toBe(23);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'uro')).toBe(true); // escaped → stays
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'uro')).toBe(false);
    });

    it('escape needs five OTHER cards in the graveyard to exile', () => {
        const s = makeState({
            floating: { player_1: 'GGUU' },
            deck: { player_1: [mtgCard('d1', 'island')] },
            graveyard: { player_1: [mtgCard('uro', 'uro'), mtgCard('f0', 'island'), mtgCard('f1', 'island')] }, // only two others
        });
        const bad = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'uro', method: 'escape', payment: { exileFromGraveyard: ['f0', 'f1'] },
        });
        expect(bad.error).toBeTruthy();
    });

    it('attack trigger: attacking (a permanent already on the battlefield) gains 3 and draws, no sacrifice', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('d1', 'island')] },
            battlefield: { player_1: [readyCreature('uro', 'uro')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), giftRow('uro')] } as MState;
        const dec = declareAttackers(s, 'player_1', ['uro']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state, answerLand(null));
        expect(s.counters.health.player_1).toBe(23); // +3 from the attack trigger
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true); // drew
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'uro')).toBe(true); // no sacrifice from an attack
    });

    it('the landfall choice rejects a non-land / not-in-hand answer but always allows declining (totality)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            hand: { player_1: [mtgCard('spell', 'lightning_bolt')] }, // a non-land in hand
            deck: { player_1: [mtgCard('d1', 'island')] },
            battlefield: { player_1: [readyCreature('uro', 'uro')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), giftRow('uro')] } as MState;
        s = declareAttackers(s, 'player_1', ['uro']).state;
        // Resolve up to the landfall choice without answering (bounded).
        for (let i = 0; i < 20 && !s.fields.pending_choices.some(c => c.entityId!.includes('landfall')); i++) {
            const pc = s.fields.pending_choices[0];
            if (pc?.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                continue;
            }
            if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
            break;
        }
        const landfall = s.fields.pending_choices.find(c => c.entityId!.includes('landfall'))!;
        expect(landfall).toBeDefined();
        const chooser = landfall.counters!.chooser as string;
        expect(act(s, 'SUBMIT_CHOICE', chooser, { answer: { land: 'spell' } }).error).toBeTruthy(); // not a land
        expect(act(s, 'SUBMIT_CHOICE', chooser, { answer: { land: 'nope' } }).error).toBeTruthy();   // not in hand
        expect(act(s, 'SUBMIT_CHOICE', chooser, { answer: { land: null } }).error).toBeUndefined();   // decline always legal
    });
});
