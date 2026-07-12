// Per-card oracle test for Lion Sash. Oracle:
//   {W}: Exile target card from a graveyard. If it was a permanent card, put a
//        +1/+1 counter on this permanent.
//   Equipped creature gets +1/+1 for each +1/+1 counter on this Equipment.
//   Reconfigure {2}  (attach to a creature you control; or unattach. Sorcery
//        speed. While attached, this isn't a creature.)
import { MState, mtgCard, makeState, readyCreature, act, drainStack, currentTypes, calculatePower, MtgCardInstance } from '../../tests/harness.js';

const sash = (id: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, 'lion_sash'), counters: { tapped: false, summoningSickness: false, damage: 0, attachedTo: '', plus1: 0, ...counters } }) as MtgCardInstance;
const modRow = (key: string, sourceId: string, aura: boolean) =>
    ({ instanceId: `${key}_${sourceId}`, sourceInstanceId: sourceId, sourceTemplateId: 'lion_sash',
       kind: 'modifier' as const, key, layer: 0, order: 0, ...(aura ? {} : { targetId: sourceId }) });

describe('Lion Sash', () => {
    // ── {W}: eat a graveyard card ────────────────────────────────────────────
    it('exiling a PERMANENT card adds a +1/+1 counter to the Sash', () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: '' },
            battlefield: { player_1: [sash('ls')], player_2: [] },
            graveyard: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] }, // a creature (permanent) card
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ls', abilityKey: 'consume_grave', targets: ['bear'] });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(s.fields.exile.player_1!.some(c => c.id === 'bear')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bear')).toBe(false);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'ls')!.counters!.plus1).toBe(1);
    });

    it('exiling a NONpermanent card adds no counter (only "if it was a permanent card")', () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: '' },
            battlefield: { player_1: [sash('ls')], player_2: [] },
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] }, // an instant
        });
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ls', abilityKey: 'consume_grave', targets: ['bolt'] }).state);
        expect(s.fields.exile.player_1!.some(c => c.id === 'bolt')).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'ls')!.counters!.plus1).toBe(0);
    });

    it('two eats accumulate (relative counter add, batch-safe)', () => {
        let s = makeState({
            floating: { player_1: 'WW', player_2: '' },
            battlefield: { player_1: [sash('ls')], player_2: [] },
            graveyard: { player_1: [mtgCard('b1', 'grizzly_bears'), mtgCard('b2', 'grizzly_bears')], player_2: [] },
        });
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ls', abilityKey: 'consume_grave', targets: ['b1'] }).state);
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ls', abilityKey: 'consume_grave', targets: ['b2'] }).state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'ls')!.counters!.plus1).toBe(2);
    });

    it('rejects a target that is in no graveyard', () => {
        const s = makeState({
            floating: { player_1: 'W', player_2: '' },
            battlefield: { player_1: [sash('ls')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ls', abilityKey: 'consume_grave', targets: ['nope'] }).error).toBeTruthy();
    });

    // ── Reconfigure + the equip boost ────────────────────────────────────────
    it('reconfigure attach: the Sash stops being a creature and pumps its host by its counters', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: { player_1: [sash('ls', { plus1: 2 }), readyCreature('host', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [modRow('sash_boost', 'ls', true), modRow('reconfigured', 'ls', false)] } as MState;
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ls', abilityKey: 'reconfigure_attach', targets: ['host'] });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        const ls = s.fields.battlefield.player_1!.find(c => c.id === 'ls')!;
        expect(ls.counters!.attachedTo).toBe('host');
        expect(currentTypes(s, ls)).not.toContain('creature'); // "While attached, this isn't a creature."
        const host = s.fields.battlefield.player_1!.find(c => c.id === 'host')!;
        expect(calculatePower(s, host)).toBe(4); // 2/2 base + 2 counters
    });

    it('reconfigure unattach: clears the attachment and the Sash is a creature again', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: { player_1: [sash('ls', { plus1: 1, attachedTo: 'host' }), readyCreature('host', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [modRow('sash_boost', 'ls', true), modRow('reconfigured', 'ls', false)] } as MState;
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ls', abilityKey: 'reconfigure_unattach' });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        const ls = s.fields.battlefield.player_1!.find(c => c.id === 'ls')!;
        expect(ls.counters!.attachedTo).toBe('');
        expect(currentTypes(s, ls)).toContain('creature'); // unattached → a creature again
    });
});
