import { MState, mtgCard, makeState, readyCreature, act, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Fanatic of Rhonas', () => {
    it('plain {T}: Add {G}', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('fr', 'fanatic_of_rhonas')], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'fr', abilityKey: 'g' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('G');
    });

    it('Ferocious ability adds GGGG only while controlling a power-4+ creature', () => {
        const noBig = makeState({ battlefield: { player_1: [readyCreature('fr', 'fanatic_of_rhonas')], player_2: [] } });
        expect(act(noBig, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'fr', abilityKey: 'ferocious' }).error).toBeDefined();

        const withBig = makeState({ battlefield: {
            player_1: [readyCreature('fr', 'fanatic_of_rhonas'), readyCreature('big', 'worldspine_wurm')], player_2: [],
        } });
        const res = act(withBig, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'fr', abilityKey: 'ferocious' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('GGGG');
    });

    it('Eternalize {2}{G}{G} from the graveyard mints a 4/4 black Zombie Snake Druid token with no mana cost', () => {
        let s = makeState({
            floating: { player_1: 'CCGG' },
            graveyard: { player_1: [mtgCard('fr', 'fanatic_of_rhonas')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fr', abilityKey: 'eternalize' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.exile.player_1!.some(c => c.id === 'fr')).toBe(true); // exiled as the eternalize cost
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        const token = s.fields.battlefield.player_1!.find(c => c.entityId === 'fanatic_of_rhonas' && c.id !== 'fr');
        expect(token).toBeDefined();
        expect(calculatePower(s, token!)).toBe(4);
        expect(calculateToughness(s, token!)).toBe(4);
        expect((token as unknown as { colors?: string[] }).colors).toEqual(['B']);
        expect((token as unknown as { subtypes?: string[] }).subtypes).toEqual(['Zombie', 'Snake', 'Druid']);
    });
});
