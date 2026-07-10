// Per-card oracle test for Glimmer Lens. Oracle:
//   For Mirrodin! (When this Equipment enters, create a 2/2 red Rebel creature
//     token, then attach this to it.)
//   Whenever equipped creature and at least one other creature attack, draw a card.
//   Equip {1}{W}
import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, drainStack, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const focusRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'glimmer_lens', key: 'focus', kind: 'trigger' as const, order: 0 });

describe('Glimmer Lens — For Mirrodin! + attack-draw', () => {
    it('For Mirrodin!: entering creates a Rebel token and attaches to it', () => {
        let s = makeState({
            floating: { player_1: '1W', player_2: '' },
            hand: { player_1: [mtgCard('gl', 'glimmer_lens')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gl' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB
        s = drainStack(s);
        const rebel = s.fields.battlefield.player_1!.find(c => c.entityId === 'rebel_token');
        const lens = s.fields.battlefield.player_1!.find(c => c.id === 'gl');
        expect(rebel).toBeDefined();
        expect(lens!.counters!.attachedTo).toBe(rebel!.id); // attached to the freshly-made token
    });

    it('draws when equipped creature AND another creature attack', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [
                onField('gl', 'glimmer_lens', { attachedTo: 'host' }),
                readyCreature('host', 'grizzly_bears'), readyCreature('other', 'grizzly_bears'),
            ], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = { ...s, effects: [focusRow('f', 'gl')] } as MState;
        s = declareAttackers(s, 'player_1', ['host', 'other']).state;
        s = drainStack(s);
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(1);
    });

    it('does not draw if only the equipped creature attacks (needs at least one OTHER)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [
                onField('gl', 'glimmer_lens', { attachedTo: 'host' }), readyCreature('host', 'grizzly_bears'),
            ], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = { ...s, effects: [focusRow('f', 'gl')] } as MState;
        s = declareAttackers(s, 'player_1', ['host']).state;
        s = drainStack(s);
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(0);
    });

    it('does not draw if the equipped creature is NOT among the attackers', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [
                onField('gl', 'glimmer_lens', { attachedTo: 'host' }),
                readyCreature('host', 'grizzly_bears'), readyCreature('other', 'grizzly_bears'),
            ], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = { ...s, effects: [focusRow('f', 'gl')] } as MState;
        s = declareAttackers(s, 'player_1', ['other']).state; // host stays home
        s = drainStack(s);
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(0);
    });

    it('equip {1}{W} moves the attachment to a chosen creature', () => {
        let s = makeState({
            floating: { player_1: '1W', player_2: '' },
            battlefield: { player_1: [
                onField('gl', 'glimmer_lens', { attachedTo: 'old', source: 'gl' }),
                readyCreature('old', 'grizzly_bears'), readyCreature('new', 'grizzly_bears'),
            ], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'gl', abilityKey: 'equip', targets: ['new'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'gl')!.counters!.attachedTo).toBe('new');
    });

    // BATCHED: two Lenses, each attached to a distinct creature also attacking
    // with another, both `focus` triggers fire off ONE DECLARE_ATTACKERS → two
    // draws in one batch (DRAW_CARD continuation, no stale-read undercount).
    it('two Lenses both draw off one attack declaration', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [
                onField('gl1', 'glimmer_lens', { attachedTo: 'h1' }), onField('gl2', 'glimmer_lens', { attachedTo: 'h2' }),
                readyCreature('h1', 'grizzly_bears'), readyCreature('h2', 'grizzly_bears'), readyCreature('x', 'grizzly_bears'),
            ], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
        });
        s = { ...s, effects: [focusRow('f1', 'gl1'), focusRow('f2', 'gl2')] } as MState;
        s = declareAttackers(s, 'player_1', ['h1', 'h2', 'x']).state;
        s = drainStack(s);
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(2);
    });
});
