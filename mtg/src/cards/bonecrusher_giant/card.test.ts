// Per-card oracle test for Bonecrusher Giant // Stomp.
// Oracle:
//   Giant face — "Whenever this creature becomes the target of a spell, this
//     creature deals 2 damage to that spell's controller."
//   Stomp (Adventure {1}{R}) — "Damage can't be prevented this turn. Stomp
//     deals 2 damage to any target."
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const bf = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

// A hand-built board never runs registerPrintedAbilities, so a card-def trigger
// must be seeded as an effect row (mirrors the wave-9 She-Hulk setup).
const triggerRow = (key: string, sourceId: string, templateId: string) =>
    ({ instanceId: `${key}_${sourceId}`, sourceInstanceId: sourceId, sourceTemplateId: templateId,
       kind: 'trigger' as const, key, order: 0 });
const withTriggers = (s: MState, rows: ReturnType<typeof triggerRow>[]): MState =>
    ({ ...s, effects: [...(s.effects ?? []), ...rows] } as MState);

describe('Bonecrusher Giant // Stomp', () => {
    it('Stomp (adventure) deals 2, opens the no-prevention window, exiles the Giant with a return ticket', () => {
        let s = makeState({
            floating: { player_1: 'CCCRR' }, // Stomp {1}{R} then creature {2}{R}
            hand: { player_1: [mtgCard('bone', 'bonecrusher_giant')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bone', method: 'adventure', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Stomp resolves
        expect(s.counters.health.player_2).toBe(18); // 2 damage
        expect(s.counters.damage_prevention_off_turn).toBe(s.turnState.turnNumber); // window open
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('bone'); // exiled on its adventure

        // The creature face is castable from exile at its printed {2}{R}.
        const recast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bone' });
        expect(recast.error).toBeUndefined();
        s = recast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bone')).toBe(true);
    });

    it('Stomp targeting is "any target" — a land is not a legal target', () => {
        const s = makeState({
            floating: { player_1: 'CR' },
            hand: { player_1: [mtgCard('bone', 'bonecrusher_giant')] },
            battlefield: { player_1: [bf('ln', 'island', { tapped: false })] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bone', method: 'adventure', targets: ['ln'] }).error)
            .toBeDefined();
    });

    it('becomes-targeted trigger: fires ONLY for the targeted Giant, 2 damage to the spell’s controller', () => {
        // p1 controls two Giants; p2 (opponent) casts Petty Theft at just g1.
        let s = makeState({
            floating: { player_2: 'CU' }, // Petty Theft {1}{U}
            battlefield: { player_1: [readyCreature('g1', 'bonecrusher_giant'), readyCreature('g2', 'bonecrusher_giant')] },
            hand: { player_2: [mtgCard('bb', 'brazen_borrower')] },
        });
        s = withTriggers(s, [triggerRow('stomped_pride', 'g1', 'bonecrusher_giant'), triggerRow('stomped_pride', 'g2', 'bonecrusher_giant')]);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // priority to p2
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bb', method: 'adventure', targets: ['g1'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = drainStack(s); // trigger resolves (2 to p2), then Petty Theft bounces g1
        expect(s.counters.health.player_2).toBe(18); // exactly g1's trigger, not g2's
        expect(s.fields.hand.player_1!.some(c => c.id === 'g1')).toBe(true); // bounced
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'g2')).toBe(true); // untargeted, silent
    });

    it('BATCHED: one spell targeting BOTH Giants fires both triggers off one SPELL_CAST → 4 to the caster', () => {
        // Pyrokinesis targets both Giants at announcement; one event, two firings.
        let s = makeState({
            floating: { player_2: 'CCCCRR' }, // Pyrokinesis {4}{R}{R}
            battlefield: { player_1: [readyCreature('g1', 'bonecrusher_giant'), readyCreature('g2', 'bonecrusher_giant')] },
            hand: { player_2: [mtgCard('pyro', 'pyrokinesis')] },
        });
        s = withTriggers(s, [triggerRow('stomped_pride', 'g1', 'bonecrusher_giant'), triggerRow('stomped_pride', 'g2', 'bonecrusher_giant')]);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // priority to p2
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'pyro', targets: ['g1', 'g2'], division: { g1: 2, g2: 2 } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = drainStack(s); // order_triggers auto-answered, both triggers + Pyrokinesis resolve
        expect(s.counters.health.player_2).toBe(16); // 2 (g1) + 2 (g2) to the spell's controller
        // Pyrokinesis put 2 on each 4/3 — both survive to prove both triggers fired independently.
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'bonecrusher_giant')).toHaveLength(2);
    });
});
