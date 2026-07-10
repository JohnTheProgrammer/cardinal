// Per-card oracle test for Jace's mill emblem. Oracle: jace_emblem's own
// oracle.json says "Whenever you cast a spell, target opponent mills five
// cards." — matching, word for word, the emblem clause of Jace, Telepath
// Unbound's real ultimate: "−9: You get an emblem with 'Whenever you cast a
// spell, target opponent mills five cards.'" (jace_telepath_unbound/oracle.json).
// Minted via `mintEmblem` (utils.ts) into the COMMAND zone, not the
// battlefield — emblems are not permanents (CR 122.6): untargetable, can't be
// destroyed/exiled/bounced, and persist for the rest of the game.
import { MState, mtgCard, makeState, act, drainStack, isCreatureNow } from '../../tests/harness.js';

/** Hand-place a Jace emblem in player_1's command zone (mirrors what
 *  mintEmblem does) plus its own mindstorm trigger row (hand-built boards
 *  skip registerPrintedAbilities). */
function withJaceEmblem(s: MState): MState {
    const emblem = { id: 'emb', entityId: 'jace_emblem', name: 'Emblem — Jace', types: ['emblem'], owner: 'player_1' } as unknown as MState['fields']['command'][string][number];
    return {
        ...s,
        fields: { ...s.fields, command: { ...s.fields.command, player_1: [...(s.fields.command.player_1 || []), emblem] } },
        effects: [...(s.effects ?? []), { instanceId: 'mindstorm_emb', sourceInstanceId: 'emb', sourceTemplateId: 'jace_emblem', kind: 'trigger', key: 'mindstorm', order: 0 }],
    } as MState;
}

describe('Jace emblem — "whenever you cast a spell, target opponent mills five"', () => {
    it('minted via the real ultimate lands in the COMMAND zone, not the battlefield, and is not a permanent type', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            battlefield: { player_1: [{ ...mtgCard('jace', 'jace_telepath_unbound'), counters: { loyalty: 9 } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'mindstorm' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // the −9 ability resolves, minting the emblem
        const emblem = s.fields.command.player_1!.find(c => c.entityId === 'jace_emblem');
        expect(emblem).toBeDefined();
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'jace_emblem')).toBe(false); // NEVER on the battlefield
        expect(isCreatureNow(s, emblem as any)).toBe(false); // not a creature, can't block/be blocked
    });

    it('once minted, fires every time its controller casts a spell and mills the opponent exactly five', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('opt1', 'opt')], player_2: [] },
            deck: {
                player_1: [mtgCard('d1', 'island')],
                player_2: [mtgCard('m1', 'mountain'), mtgCard('m2', 'mountain'), mtgCard('m3', 'mountain'), mtgCard('m4', 'mountain'), mtgCard('m5', 'mountain'), mtgCard('m6', 'mountain')],
            },
        });
        s = withJaceEmblem(s);
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'opt1' }).state;
        s = drainStack(s, (st, pc) =>
            pc.entityId === 'opt_scry' ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state : null);
        expect(s.fields.graveyard.player_2).toHaveLength(5); // milled exactly five
        expect(s.fields.deck.player_2).toHaveLength(1);       // one mountain left on top
    });

    it('BATCHED: two spells cast in the same turn mill five twice (10 total), once per cast', () => {
        let s = makeState({
            floating: { player_1: 'UU', player_2: '' },
            hand: { player_1: [mtgCard('o1', 'opt'), mtgCard('o2', 'opt')], player_2: [] },
            deck: {
                player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')],
                player_2: Array.from({ length: 12 }, (_, i) => mtgCard(`m${i}`, 'mountain')),
            },
        });
        s = withJaceEmblem(s);
        const castOptAndScryKeep = (state: MState, optId: string) => {
            const t = act(state, 'CAST_SPELL', 'player_1', { cardId: optId }).state;
            return drainStack(t, (st, pc) =>
                pc.entityId === 'opt_scry' ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state : null);
        };
        s = castOptAndScryKeep(s, 'o1');
        expect(s.fields.graveyard.player_2).toHaveLength(5);
        s = castOptAndScryKeep(s, 'o2');
        expect(s.fields.graveyard.player_2).toHaveLength(10);
    });
});
