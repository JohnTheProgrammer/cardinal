// Per-card oracle test for Wasteland — "{T}: Add {C}. {T}, Sacrifice this
// land: Destroy target nonbasic land." Destruction routes through
// destroyPermanent (→ graveyard), and the target restriction rejects basics.
import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

const untappedLand = (id: string, tpl: string) => ({ ...mtgCard(id, tpl), counters: { tapped: false } });

describe('Wasteland — mana + destroy target nonbasic land', () => {
    it('taps for {C}', () => {
        const s = makeState({ battlefield: { player_1: [untappedLand('w', 'wasteland')], player_2: [] } });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'w', abilityKey: 'c' });
        expect(r.error).toBeUndefined();
        expect(r.state.counters.floating_mana.player_1).toBe('C');
    });

    it('sacrifices itself and destroys a targeted nonbasic land (→ its owner\'s graveyard)', () => {
        let s = makeState({
            battlefield: {
                player_1: [untappedLand('w', 'wasteland')],
                player_2: [untappedLand('tomb', 'ancient_tomb')], // a nonbasic land
            },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w', abilityKey: 'waste', targets: ['tomb'] });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        // Sacrificed as a cost at activation.
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'w')).toBe(true);
        // Resolve the ability off the stack.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'tomb')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'tomb')).toBe(true);
    });

    it('cannot target a basic land (an Island is a basic)', () => {
        const s = makeState({
            battlefield: {
                player_1: [untappedLand('w', 'wasteland')],
                player_2: [untappedLand('isl', 'island')],
            },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w', abilityKey: 'waste', targets: ['isl'] });
        expect(r.error).toBeDefined();
    });
});
