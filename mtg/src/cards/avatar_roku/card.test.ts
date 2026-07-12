import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, drainStack, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Avatar Roku — firebending 4 on attack, {8}: make a firebending Dragon', () => {
    const row = (iid: string, src: string, tpl: string, key: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, kind: 'trigger', key, order: 0 });

    it('is a 4/4 Legendary Avatar', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('roku', 'avatar_roku')], player_2: [] } });
        const roku = s.fields.battlefield.player_1!.find(c => c.id === 'roku')!;
        expect(calculatePower(s, roku)).toBe(4);
        expect(calculateToughness(s, roku)).toBe(4);
    });

    it('attacking adds {R}{R}{R}{R} to the floating pool', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('roku', 'avatar_roku')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), row('roku_t', 'roku', 'avatar_roku', 'firebend')] } as MState;
        const res = declareAttackers(s, 'player_1', ['roku']);
        expect(res.error).toBeUndefined();
        s = res.state;
        s = drainStack(s); // the firebending trigger resolves off the stack (CR 603.3)
        expect(s.counters.floating_mana.player_1).toBe('RRRR');
    });

    it('{8}: creates a 4/4 flying red Dragon token with firebending 4', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCCCC', player_2: '' },
            battlefield: { player_1: [readyCreature('roku', 'avatar_roku')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'roku', abilityKey: 'summon_dragon' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        const dragon = s.fields.battlefield.player_1!.find(c => c.entityId === 'dragon_token')!;
        expect(dragon).toBeDefined();
        expect(calculatePower(s, dragon)).toBe(4);
        expect(calculateToughness(s, dragon)).toBe(4);
        expect(hasKeyword(s, dragon, 'flying')).toBe(true);
    });
});
