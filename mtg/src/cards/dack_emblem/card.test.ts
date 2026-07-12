// Per-card oracle test, co-located with the card def. Mirrors mintEmblem's
// real shape: a command-zone entity carrying `owner`, with its trigger row
// anchored to THAT entity's id (not the player id — see jaya_emblem's
// findEntity(self.id)?.playerId precedent this card's handle follows via
// self.owner, since mintEmblem stamps `owner` on the entity itself).
import { MState, makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe("Dack's emblem — cast a spell targeting a permanent, gain control of it", () => {
    const withEmblem = (s: MState, owner: string) => ({
        ...s,
        fields: { ...s.fields, command: { ...s.fields.command, [owner]: [
            { id: 'dack_row', entityId: 'dack_emblem', name: 'Emblem — Dack Fayden', types: ['emblem'], owner } as unknown as MState['fields']['command'][string][number],
        ] } },
        effects: [
            ...(s.effects ?? []),
            { instanceId: 'grand_theft_dack', sourceInstanceId: 'dack_row', sourceTemplateId: 'dack_emblem', kind: 'trigger', key: 'grand_theft', order: 0 },
        ],
    } as MState);

    /** Resolve just the TOP of the stack (the minted trigger ability) — order
     *  triggers first if the single-firing posted one, then one pass-around,
     *  stopping BEFORE the original spell underneath also resolves. */
    const resolveTopTrigger = (s: MState): MState => {
        let t = s;
        const oc = t.fields.pending_choices[0];
        if (oc?.entityId === 'order_triggers') {
            const groups = JSON.parse(oc.counters!.groups as string) as unknown[];
            t = act(t, 'SUBMIT_CHOICE', oc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
        }
        t = act(t, 'EXCHANGE_PRIORITY', t.counters.priority!).state;
        t = act(t, 'EXCHANGE_PRIORITY', t.counters.priority!).state;
        return t;
    };

    it('steals every targeted permanent when its owner casts a targeted spell — BEFORE the spell itself resolves', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shock', 'shock')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('mystic', 'elvish_mystic')] },
        });
        s = withEmblem(s, 'player_1');
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shock', targets: ['mystic'] }).state;
        s = resolveTopTrigger(s); // the emblem's trigger — control changes at CAST time
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mystic')).toBe(true);
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0);
        expect(s.fields.stack.map(c => c.id)).toEqual(['shock']); // shock itself hasn't resolved yet
    });

    it('does not fire for someone else casting a targeted spell', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('shock', 'shock')] },
            battlefield: { player_1: [readyCreature('mystic', 'elvish_mystic')], player_2: [] },
        });
        s = withEmblem(s, 'player_1');
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shock', targets: ['mystic'] });
        s = cast.state;
        // No trigger fired at all — nothing sits above shock on the stack.
        expect(s.fields.stack.map(c => c.id)).toEqual(['shock']);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mystic')).toBe(true); // unchanged, still p1's
    });
});
