// Per-card oracle test for Grist, the Hunger Tide. Loyalty abilities are
// activated (ACTIVATE_ABILITY, sourceId+abilityKey; loyalty paid up front),
// then resolve off the stack. Grist is a planeswalker ON the battlefield and a
// 1/1 Insect creature everywhere else (the pw_only layer-4 strip).
import { MState, mtgCard, makeState, readyCreature, act, drainStack, currentTypes, MtgCardInstance } from '../../tests/harness.js';

describe('Grist, the Hunger Tide', () => {
    const walker = (id: string, loyalty: number) =>
        ({ ...mtgCard(id, 'grist_the_hunger_tide'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
    // Documented hand-built-permanent convention: the layer-4 pw_only modifier
    // and any printed rows must be seeded by hand.
    const pwRow = () => ({ instanceId: 'pw_only_grist', sourceInstanceId: 'grist', sourceTemplateId: 'grist_the_hunger_tide',
                           kind: 'modifier' as const, key: 'pw_only', order: 0, targetId: 'grist' });
    const resolve = (s: MState) => {
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        return act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
    };

    it('is a planeswalker on the battlefield but keeps both types as a card elsewhere', () => {
        let s = makeState({ battlefield: { player_1: [walker('grist', 3)], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), pwRow()] } as MState;
        const g = s.fields.battlefield.player_1!.find(c => c.id === 'grist')!;
        expect(currentTypes(s, g)).toEqual(['planeswalker']);
        // The card face off the battlefield is still a creature (GSZ/Reanimate reach it).
        expect(mtgCard('g0', 'grist_the_hunger_tide').types).toEqual(['creature', 'planeswalker']);
    });

    // BATCHED counter-writer + seq-mint case: milling an Insect makes the swarm
    // LOOP — two token mints computed against ONE resolution snapshot. If they
    // don't disambiguate their ids they collide at PLACE_ENTITY (§4.1a).
    it('+1 swarms while it keeps milling Insect cards: multiple tokens, no id collision, loyalty climbs', () => {
        let s = makeState({
            // Grist's own card face is an Insect → milling it feeds the swarm; the Island stops it.
            deck: { player_1: [mtgCard('bug', 'grist_the_hunger_tide'), mtgCard('stop', 'island'), mtgCard('d3', 'island')], player_2: [] },
            battlefield: { player_1: [walker('grist', 3)], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), pwRow()] } as MState;
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'grist', abilityKey: 'swarm' });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'grist')!.counters!.loyalty).toBe(4); // +1 paid up front
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1');
        expect(res.error).toBeUndefined();
        s = act(res.state, 'EXCHANGE_PRIORITY', 'player_2').state; // swarm resolves

        // Two tokens: the pre-loop mint + one more after milling the Insect.
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'insect_token')).toHaveLength(2);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['bug', 'stop']); // milled the Insect, then the Island stopped it
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['d3']);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'grist')!.counters!.loyalty).toBe(5); // +1 up front, +1 from the milled Insect
    });

    it('+1 stops immediately when the first milled card is not an Insect: one token, one mill', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('m1', 'island'), mtgCard('m2', 'island')], player_2: [] },
            battlefield: { player_1: [walker('grist', 3)], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), pwRow()] } as MState;
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'grist', abilityKey: 'swarm' }).state);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'insect_token')).toHaveLength(1);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['m1']);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'grist')!.counters!.loyalty).toBe(4); // only the +1 payment
    });

    it('−2: declining the optional sacrifice destroys nothing (CR "you MAY")', () => {
        let s = makeState({
            battlefield: { player_1: [walker('grist', 3), readyCreature('sac', 'grizzly_bears')],
                           player_2: [readyCreature('foe', 'grizzly_bears')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), pwRow()] } as MState;
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'grist', abilityKey: 'consume' }).state);
        expect(s.fields.pending_choices.some(c => c.entityId.includes('feed'))).toBe(true);
        const dec = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { decline: true } });
        expect(dec.error).toBeUndefined();
        s = dec.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sac')).toBe(true);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'foe')).toBe(true);
    });

    it('−2: sacrificing a creature destroys the chosen target (both leave)', () => {
        let s = makeState({
            battlefield: { player_1: [walker('grist', 3), readyCreature('sac', 'grizzly_bears')],
                           player_2: [readyCreature('foe', 'grizzly_bears')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), pwRow()] } as MState;
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'grist', abilityKey: 'consume' }).state);
        const take = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { sacrifice: 'sac', target: 'foe' } });
        expect(take.error).toBeUndefined();
        s = drainStack(take.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sac')).toBe(false);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'foe')).toBe(false);
    });

    it('−5: each opponent loses life equal to the creature cards in your graveyard', () => {
        // Loyalty 7 so Grist survives at 2 and doesn't fall into the graveyard as
        // a creature card that would count itself (SBA at 0).
        let s = makeState({
            graveyard: { player_1: [mtgCard('c1', 'grizzly_bears'), mtgCard('c2', 'grizzly_bears'), mtgCard('nl', 'shock')], player_2: [] },
            battlefield: { player_1: [walker('grist', 7)], player_2: [] },
            health: { player_1: 20, player_2: 20 },
        });
        s = { ...s, effects: [...(s.effects ?? []), pwRow()] } as MState;
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'grist', abilityKey: 'tide' }).state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'grist')!.counters!.loyalty).toBe(2); // 7 − 5
        expect(s.counters.health.player_2).toBe(18); // two creature cards (Shock does not count)
        expect(s.counters.health.player_1).toBe(20);
    });

    it('−5 for exactly lethal loyalty counts Grist itself (it dies first, and a Grist card is a creature)', () => {
        let s = makeState({
            graveyard: { player_1: [mtgCard('c1', 'grizzly_bears'), mtgCard('c2', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [walker('grist', 5)], player_2: [] },
            health: { player_1: 20, player_2: 20 },
        });
        s = { ...s, effects: [...(s.effects ?? []), pwRow()] } as MState;
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'grist', abilityKey: 'tide' }).state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'grist')).toBe(false); // 0 loyalty → SBA
        expect(s.counters.health.player_2).toBe(17); // two Bears + Grist (now a creature card in the yard) = 3
    });
});
