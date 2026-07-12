// Already exhaustively covered centrally in
// cube-wave-9-planeswalkers-rule-changing-statics.test.ts (Brainstorm chain);
// this co-located test exercises the core swap + draw-step exemption via
// Spectral Sailor's plain "{3}{U}: Draw a card." ability (no extra choices).
import { MState, mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

const row = (key: string, sourceId: string, templateId: string) =>
    ({ instanceId: `${key}_${sourceId}`, sourceInstanceId: sourceId, sourceTemplateId: templateId,
       kind: 'replacement' as const, key, order: 0 });
const withReplacement = (s: MState, sourceId: string): MState =>
    ({ ...s, effects: [...(s.effects ?? []), row('hullbreach', sourceId, 'hullbreacher')] } as MState);

describe('Hullbreacher', () => {
    it("an opponent's draw OUTSIDE their draw step becomes a Treasure for the Hullbreacher's controller", () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main1', priority: 'player_2',
            floating: { player_2: 'CCCU' },
            battlefield: { player_1: [readyCreature('breacher', 'hullbreacher')], player_2: [readyCreature('sail', 'spectral_sailor')] },
            deck: { player_1: [], player_2: [mtgCard('d1', 'island')] },
            hand: { player_1: [], player_2: [] },
        });
        s = withReplacement(s, 'breacher');
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'sail', abilityKey: 'draw' });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // ability resolves
        expect(s.fields.hand.player_2).toHaveLength(0); // NOT drawn
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'treasure_token')).toHaveLength(1);
    });

    it("the FIRST draw of the opponent's own draw step is exempt (drawn normally)", () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'draw', priority: 'player_2',
            floating: { player_2: 'CCCU' },
            battlefield: { player_1: [readyCreature('breacher', 'hullbreacher')], player_2: [readyCreature('sail', 'spectral_sailor')] },
            deck: { player_1: [], player_2: [mtgCard('d1', 'island')] },
            hand: { player_1: [], player_2: [] },
        });
        s = withReplacement(s, 'breacher');
        // cards_drawn_this_turn.player_2 is 0, so the draw counts as the
        // draw step's own "first" draw and is exempt.
        s = act(s, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'sail', abilityKey: 'draw' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(s.fields.hand.player_2!.some(c => c.id === 'd1')).toBe(true); // drawn normally
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'treasure_token')).toBe(false);
    });

    it("the controller's OWN draws are never replaced", () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1', priority: 'player_1',
            floating: { player_1: 'CCCU' },
            battlefield: { player_1: [readyCreature('breacher', 'hullbreacher'), readyCreature('sail', 'spectral_sailor')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [], player_2: [] },
        });
        s = withReplacement(s, 'breacher');
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sail', abilityKey: 'draw' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true);
    });
});
