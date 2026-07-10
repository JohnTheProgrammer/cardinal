// Per-card oracle test for Sedgemoor Witch (co-located with card.ts).
// Oracle: Menace; Ward—Pay 3 life; Magecraft — whenever you cast or copy an
// instant or sorcery, create a 1/1 B/G Pest. Driver + toolkit from the harness.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, declareAttackers, declareBlockers } from '../../tests/harness.js';

// Seed a trigger row the way registerPrintedAbilities would (hand-built boards
// never run it): magecraft is a printed trigger keyed to the Witch instance.
const row = (iid: string, src: string, key: string, order: number) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'sedgemoor_witch', kind: 'trigger', key, order });

describe('Sedgemoor Witch — magecraft, life-ransom ward, menace', () => {
    it('magecraft: casting one instant with one Witch mints exactly one Pest', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [readyCreature('w1', 'sedgemoor_witch')], player_2: [] },
        });
        s = { ...s, effects: [row('m1', 'w1', 'magecraft', 0)] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'pest_token')).toHaveLength(1);
    });

    it('BATCHED magecraft: two Witches see one instant → two Pests (no entity_seq collision)', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [readyCreature('w1', 'sedgemoor_witch'), readyCreature('w2', 'sedgemoor_witch')], player_2: [] },
        });
        s = { ...s, effects: [row('m1', 'w1', 'magecraft', 0), row('m2', 'w2', 'magecraft', 1)] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        // Two distinct Pest tokens — the stacked mints must not collide on ids.
        const pests = s.fields.battlefield.player_1!.filter(c => c.entityId === 'pest_token');
        expect(pests).toHaveLength(2);
        expect(new Set(pests.map(c => c.id)).size).toBe(2);
    });

    it("magecraft is silent for an opponent's spell and for your own creature spell", () => {
        // (a) Opponent's instant does not mint the Witch controller a Pest.
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_2: [mtgCard('bolt', 'lightning_bolt')], player_1: [] },
            battlefield: { player_1: [readyCreature('w1', 'sedgemoor_witch')], player_2: [] },
        });
        s = { ...s, effects: [row('m1', 'w1', 'magecraft', 0)] } as MState;
        s = drainStack(act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).state);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'pest_token')).toBe(false);

        // (b) Your own CREATURE spell is not an instant/sorcery → no Pest.
        let c = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('sail', 'spectral_sailor')], player_2: [] },
            battlefield: { player_1: [readyCreature('w1', 'sedgemoor_witch')], player_2: [] },
        });
        c = { ...c, effects: [row('m1', 'w1', 'magecraft', 0)] } as MState;
        const cast = act(c, 'CAST_SPELL', 'player_1', { cardId: 'sail' });
        expect(cast.error).toBeUndefined();
        c = drainStack(cast.state);
        expect(c.fields.battlefield.player_1!.some(x => x.entityId === 'pest_token')).toBe(false);
    });

    it('Ward—Pay 3 life: the opponent pays and the spell lands, or declines and it is countered', () => {
        const base = () => {
            const s = makeState({
                activePlayerId: 'player_2', priority: 'player_2',
                floating: { player_1: '', player_2: 'R' },
                hand: { player_2: [mtgCard('shk', 'shock')], player_1: [] },
                battlefield: { player_1: [readyCreature('w1', 'sedgemoor_witch')], player_2: [] },
            });
            return act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['w1'] });
        };
        // Pays the ransom: 3 life gone, Shock resolves and kills the 3/2 (2 dmg ≥ 2 toughness).
        let paid = base();
        expect(paid.error).toBeUndefined();
        let p = drainStack(paid.state, (st, pc) => pc.entityId === 'ward_ransom'
            ? act(st, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: true } }).state : null);
        expect(p.counters.health.player_2).toBe(17);
        expect(p.fields.battlefield.player_1!.some(c => c.id === 'w1')).toBe(false);

        // Declines: Shock is countered by ward, no life lost, Witch survives.
        let d = drainStack(base().state, (st, pc) => pc.entityId === 'ward_ransom'
            ? act(st, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: false } }).state : null);
        expect(d.counters.health.player_2).toBe(20);
        expect(d.fields.battlefield.player_1!.some(c => c.id === 'w1')).toBe(true);
    });

    it('Menace: cannot be blocked by exactly one creature', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('w1', 'sedgemoor_witch')],
                player_2: [readyCreature('b1', 'psychic_frog'), readyCreature('b2', 'psychic_frog')],
            },
        });
        s = declareAttackers(s, 'player_1', ['w1']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        expect(declareBlockers(s, 'player_2', [{ blockerId: 'b1', attackerId: 'w1' }]).error).toBeTruthy();
        expect(declareBlockers(s, 'player_2', [
            { blockerId: 'b1', attackerId: 'w1' }, { blockerId: 'b2', attackerId: 'w1' }]).error).toBeUndefined();
    });
});
