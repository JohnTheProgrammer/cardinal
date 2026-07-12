// Per-card oracle test for the Map token. Oracle:
//   {1}, {T}, Sacrifice this token: Target creature you control explores.
//   Activate only as a sorcery.
// Explore = reveal the top card; if a land, put it in hand; otherwise put a
// +1/+1 counter on the creature and choose to bin the card or leave it on top.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const mapTok = (id: string) =>
    ({ ...mtgCard(id, 'map_token'), isToken: true, counters: { tapped: false } }) as MtgCardInstance;

/** Resolve the Map ability, then answer the `sift` choice with `toGraveyard`. */
function resolveExplore(s: MState, toGraveyard?: boolean): MState {
    s = drainStack(s);
    const pc = s.fields.pending_choices[0];
    if (pc?.entityId === 'map_token_sift' && toGraveyard !== undefined) {
        const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { toGraveyard } });
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
}

describe('Map token — explore', () => {
    it('nonland on top: +1/+1 on the creature, then the card is left on top (concealed)', () => {
        let s = makeState({
            floating: { player_1: 'R' }, // {1}
            deck: { player_1: [mtgCard('top', 'lightning_bolt'), mtgCard('u', 'island')] },
            battlefield: { player_1: [mapTok('map'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'map', abilityKey: 'chart', targets: ['bear'] });
        expect(r.error).toBeUndefined();
        s = resolveExplore(r.state, false); // leave the nonland on top
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'bear')!.counters!.plus1).toBe(1);
        expect(s.fields.deck.player_1![0]!.id).toBe('top'); // still on top
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'map')).toBe(false); // sacrificed
    });

    it('nonland on top: choosing to bin it puts the card in the graveyard', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            deck: { player_1: [mtgCard('top', 'lightning_bolt'), mtgCard('u', 'island')] },
            battlefield: { player_1: [mapTok('map'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        s = resolveExplore(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'map', abilityKey: 'chart', targets: ['bear'] }).state, true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'bear')!.counters!.plus1).toBe(1);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'top')).toBe(true);
        expect(s.fields.deck.player_1![0]!.id).toBe('u');
    });

    it('land on top: the land goes to hand with no counter and no bin choice', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            deck: { player_1: [mtgCard('top', 'island'), mtgCard('u', 'lightning_bolt')] },
            battlefield: { player_1: [mapTok('map'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'map', abilityKey: 'chart', targets: ['bear'] });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.pending_choices).toHaveLength(0); // land branch posts no sift choice
        expect(s.fields.hand.player_1!.some(c => c.id === 'top')).toBe(true);
        expect((s.fields.battlefield.player_1!.find(c => c.id === 'bear')!.counters!.plus1) ?? 0).toBe(0);
    });

    it('the +1/+1 is a RELATIVE add: it stacks on an existing counter (no stale set)', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            deck: { player_1: [mtgCard('top', 'lightning_bolt'), mtgCard('u', 'island')] },
            battlefield: { player_1: [mapTok('map'),
                { ...readyCreature('bear', 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0, plus1: 1 } } as MtgCardInstance],
                player_2: [] },
        });
        s = resolveExplore(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'map', abilityKey: 'chart', targets: ['bear'] }).state, false);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'bear')!.counters!.plus1).toBe(2); // 1 + 1
    });

    it('targeting: must be a creature YOU control — an opponent creature is illegal, and none-to-target cannot activate', () => {
        const s = makeState({
            floating: { player_1: 'R' },
            deck: { player_1: [mtgCard('top', 'lightning_bolt')] },
            battlefield: { player_1: [mapTok('map')], player_2: [readyCreature('foe', 'grizzly_bears')] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'map', abilityKey: 'chart', targets: ['foe'] }).error).toBeTruthy();
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'map', abilityKey: 'chart', targets: [] }).error).toBeTruthy();
    });

    it('totality: an empty library explores to nothing and is not a deadlock', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            deck: { player_1: [] },
            battlefield: { player_1: [mapTok('map'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'map', abilityKey: 'chart', targets: ['bear'] });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect((s.fields.battlefield.player_1!.find(c => c.id === 'bear')!.counters!.plus1) ?? 0).toBe(0);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'map')).toBe(false); // still sacrificed
    });
});
