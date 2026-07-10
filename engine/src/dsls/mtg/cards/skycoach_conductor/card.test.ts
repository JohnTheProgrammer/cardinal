// Per-card oracle test for Skycoach Conductor // All Aboard:
//   Front — Flash; Flying, vigilance; enters prepared.
//   Back  — All Aboard {U} instant: exile target non-Pilot creature you control,
//           then return that card to the battlefield under its owner's control.
//   Casting the prepared copy unprepares the source (and IS casting a spell).
import { MState, makeState, mtgCard, readyCreature, act, drainStack, calculatePower, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, extra: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0, ...extra } }) as MtgCardInstance;
const bf = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id);
const prowessRow = (iid: string, src: string, tpl: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, key: 'prowess', kind: 'trigger' as const, order: 0 });

describe('Skycoach Conductor — flash / prepared / All Aboard blink', () => {
    it('enters prepared via flash, then All Aboard blinks a non-Pilot creature and unprepares', () => {
        let s = makeState({
            floating: { player_1: 'UUUU', player_2: '' }, // {2}{U} Skycoach + {U} copy
            hand: { player_1: [mtgCard('sky', 'skycoach_conductor')], player_2: [] },
            battlefield: { player_1: [onField('ally', 'llanowar_elves')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sky' }).state;
        s = drainStack(s);
        expect(bf(s, 'sky')!.counters!.prepared).toBe(true);

        const cast = act(s, 'CAST_PREPARED_SPELL', 'player_1', { sourceId: 'sky', targets: ['ally'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(bf(s, 'sky')!.counters!.prepared).toBe(false);          // unprepared by casting the copy
        expect(bf(s, 'ally')).toBeDefined();                            // returned to the battlefield
        expect(bf(s, 'ally')!.counters!.summoningSickness).toBe(true);  // a fresh object (new life)
    });

    it('All Aboard cannot target a Pilot (Skycoach itself)', () => {
        const s = makeState({
            floating: { player_1: 'U', player_2: '' },
            battlefield: { player_1: [onField('sky', 'skycoach_conductor', { prepared: true })], player_2: [] },
        });
        expect(act(s, 'CAST_PREPARED_SPELL', 'player_1', { sourceId: 'sky', targets: ['sky'] }).error)
            .toMatch(/non-Pilot creature you control/i);
    });

    it("All Aboard cannot target a creature you don't control", () => {
        const s = makeState({
            floating: { player_1: 'U', player_2: '' },
            battlefield: {
                player_1: [onField('sky', 'skycoach_conductor', { prepared: true })],
                player_2: [readyCreature('foe', 'llanowar_elves')],
            },
        });
        expect(act(s, 'CAST_PREPARED_SPELL', 'player_1', { sourceId: 'sky', targets: ['foe'] }).error)
            .toMatch(/non-Pilot creature you control/i);
    });

    it('casting the prepared spell IS casting a spell (triggers prowess)', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            battlefield: { player_1: [
                onField('sky', 'skycoach_conductor', { prepared: true }),
                onField('sw', 'monastery_swiftspear'),
                onField('ally', 'llanowar_elves'),
            ], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), prowessRow('prow_sw', 'sw', 'monastery_swiftspear')] } as MState;
        s = act(s, 'CAST_PREPARED_SPELL', 'player_1', { sourceId: 'sky', targets: ['ally'] }).state;
        s = drainStack(s);
        expect(calculatePower(s, bf(s, 'sw')!)).toBe(2); // 1/2 base +1/+1 from prowess
    });

    it('Flash: castable at instant speed on the opponent\'s turn', () => {
        const s = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            floating: { player_1: 'UUU', player_2: '' },
            hand: { player_1: [mtgCard('sky', 'skycoach_conductor')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sky' });
        expect(cast.error).toBeUndefined();
        // NB: a genuine two-sibling batch of the prepared stamp is unreachable —
        // each Skycoach is flash-cast singly and All Aboard has a single target;
        // the entersPrepared stamp shares the generic ETB batch covered elsewhere.
    });
});
