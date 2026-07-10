// Per-card oracle test for the (black-and-green, vanilla) Insect token. Minted
// by Grist, the Hunger Tide's +1: "Create a 1/1 black and green Insect
// creature token, then mill a card. If an Insect card was milled this way,
// put a loyalty counter on Grist and repeat this process."
import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, declareBlockers, calculatePower, calculateToughness, instanceColors, currentTypes, currentSubtypes, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

describe('Insect token (minted by Grist, the Hunger Tide)', () => {
    const walker = (id: string, loyalty: number) =>
        ({ ...mtgCard(id, 'grist_the_hunger_tide'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
    const pwRow = () => ({ instanceId: 'pw_only_grist', sourceInstanceId: 'grist', sourceTemplateId: 'grist_the_hunger_tide',
                           kind: 'modifier' as const, key: 'pw_only', order: 0, targetId: 'grist' });
    const resolve = (s: MState) => {
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        return act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
    };

    it('+1 mints a 1/1 black-and-green Insect with no keywords', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('m1', 'island'), mtgCard('m2', 'island')], player_2: [] },
            battlefield: { player_1: [walker('grist', 3)], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), pwRow()] } as MState;
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'grist', abilityKey: 'swarm' }).state);

        const bug = s.fields.battlefield.player_1!.find(c => c.entityId === 'insect_token')! as MtgCardInstance;
        expect(bug).toBeDefined();
        expect(currentTypes(s, bug)).toEqual(['creature']);
        expect(currentSubtypes(s, bug)).toEqual(['Insect']);
        expect(calculatePower(s, bug)).toBe(1);
        expect(calculateToughness(s, bug)).toBe(1);
        expect(instanceColors(bug).sort()).toEqual(['B', 'G']);
    });

    // Contrast with insect_flying_token (also minted in this pool): this
    // ground-only Insect has NO flying, so a vanilla ground creature blocks it
    // cleanly — unlike Overlord of the Mistmoors' flying Insects.
    it('has no flying — a ground creature can legally block it', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('bug', 'insect_token')],
                player_2: [readyCreature('blocker', 'grizzly_bears')],
            },
        });
        expect(hasKeyword(s, s.fields.battlefield.player_1![0]!, 'flying')).toBe(false);
        s = declareAttackers(s, 'player_1', ['bug']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // -> declare blockers
        const block = declareBlockers(s, 'player_2', [{ blockerId: 'blocker', attackerId: 'bug' }]);
        expect(block.error).toBeUndefined(); // no evasion — a ground creature blocks it fine
        s = block.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // combat damage
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bug')).toBe(false); // 1/1 dies to 2/2 Bear
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'blocker')).toBe(true); // Bear survives
    });
});
