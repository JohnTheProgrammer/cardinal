// Per-card oracle test for Nissa's indestructible-lands emblem. Oracle:
// nissa_emblem's own oracle.json says "Lands you control have
// indestructible." — matching the emblem clause of Nissa, Who Shakes the
// World's real ultimate: "−8: You get an emblem with 'Lands you control have
// indestructible.' Search your library for any number of Forest cards, put
// them onto the battlefield tapped, then shuffle." (nissa_who_shakes_the_world
// /oracle.json). Minted via `mintEmblem` into the COMMAND zone — not the
// battlefield, not a creature/permanent, untargetable, and persists as a
// controller-scoped land anthem for the rest of the game (CR 122.6).
import { MState, mtgCard, makeState, readyCreature, act, drainStack, hasKeyword, isCreatureNow, MtgCardInstance } from '../../tests/harness.js';

const bf = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

/** Hand-place a Nissa emblem in `owner`'s command zone (mirrors mintEmblem)
 *  plus its own aura-modifier registration row (hand-built boards skip
 *  registerPrintedAbilities — the modifier's matchTarget still runs off the
 *  live effect row regardless of the emblem's zone). */
function withNissaEmblem(s: MState, owner: string, emblemId = 'emb'): MState {
    const emblem = { id: emblemId, entityId: 'nissa_emblem', name: 'Emblem — Nissa, Who Shakes the World', types: ['emblem'], owner } as unknown as MState['fields']['command'][string][number];
    return {
        ...s,
        fields: { ...s.fields, command: { ...s.fields.command, [owner]: [...(s.fields.command[owner] || []), emblem] } },
        effects: [...(s.effects ?? []), { instanceId: `bedrock_${emblemId}`, sourceInstanceId: emblemId, sourceTemplateId: 'nissa_emblem', kind: 'modifier', key: 'bedrock', order: 0 }],
    } as MState;
}

describe('Nissa emblem — "Lands you control have indestructible"', () => {
    it('minted via the real −8 ultimate lands in the COMMAND zone, not the battlefield, and is not a permanent/creature', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            deck: { player_1: [], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('nissa', 'nissa_who_shakes_the_world'), counters: { loyalty: 8 } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'nissa', abilityKey: 'cataclysm' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // −8 resolves: mints the emblem, then posts the Forest-search choice
        const emblem = s.fields.command.player_1!.find(c => c.entityId === 'nissa_emblem');
        expect(emblem).toBeDefined();
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'nissa_emblem')).toBe(false); // NEVER on the battlefield
        expect(isCreatureNow(s, emblem as any)).toBe(false);
        // Decline the compensation search (bounded, satisfiable answer).
        if (s.fields.pending_choices[0]?.entityId === 'nissa_who_shakes_the_world_fetch_forests') {
            s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: [] } }).state;
        }
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    it('grants indestructible to a land you control, not a land you don\'t control, and not a non-land permanent', () => {
        let s = makeState({
            battlefield: {
                player_1: [bf('mine', 'tundra', { tapped: false }), readyCreature('bear', 'hired_claw')],
                player_2: [bf('theirs', 'tundra', { tapped: false })],
            },
        });
        s = withNissaEmblem(s, 'player_1');
        const mine = s.fields.battlefield.player_1!.find(c => c.id === 'mine')!;
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        const theirs = s.fields.battlefield.player_2!.find(c => c.id === 'theirs')!;
        expect(hasKeyword(s, mine, 'indestructible')).toBe(true);   // your land — protected
        expect(hasKeyword(s, bear, 'indestructible')).toBe(false);  // your creature — NOT a land, untouched
        expect(hasKeyword(s, theirs, 'indestructible')).toBe(false); // opponent's land — not "you control"
    });

    it('BATCHED: two lands you control are each independently made indestructible by the one emblem', () => {
        let s = makeState({
            battlefield: { player_1: [bf('l1', 'tundra', { tapped: false }), bf('l2', 'island', { tapped: false })], player_2: [] },
        });
        s = withNissaEmblem(s, 'player_1');
        const l1 = s.fields.battlefield.player_1!.find(c => c.id === 'l1')!;
        const l2 = s.fields.battlefield.player_1!.find(c => c.id === 'l2')!;
        expect(hasKeyword(s, l1, 'indestructible')).toBe(true);
        expect(hasKeyword(s, l2, 'indestructible')).toBe(true);
    });

    it('end-to-end: a real destroy effect (Boseiju\'s channel) fails to destroy your protected land — CR 702.12', () => {
        let s = makeState({
            priority: 'player_2',
            floating: { player_1: '', player_2: 'CG' },
            hand: { player_1: [], player_2: [mtgCard('bose', 'boseiju_who_endures')] },
            battlefield: { player_1: [bf('tun', 'tundra', { tapped: false })], player_2: [] },
        });
        s = withNissaEmblem(s, 'player_1');
        const ch = act(s, 'CHANNEL_CARD', 'player_2', { cardId: 'bose', targets: ['tun'] });
        expect(ch.error).toBeUndefined();
        s = ch.state;
        s = drainStack(s, (st, pc) =>
            pc.entityId === 'nissa_who_shakes_the_world_fetch_forests' || pc.entityId === 'fetch_land_search'
                ? act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { cardId: null, cards: [] } }).state
                : null);
        // "Destroy" does nothing to an indestructible permanent — the land survives.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'tun')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'tun')).toBe(false);
    });
});
