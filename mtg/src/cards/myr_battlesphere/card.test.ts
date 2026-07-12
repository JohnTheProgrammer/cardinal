// Per-card oracle test for Myr Battlesphere. Oracle:
//   "When this creature enters, create four 1/1 colorless Myr artifact creature
//    tokens.
//    Whenever this creature attacks, you may tap X untapped Myr you control. If
//    you do, this creature gets +X/+0 until end of turn and deals X damage to
//    the player or planeswalker it's attacking."
import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, drainStack, calculatePower, MtgCardInstance } from '../../tests/harness.js';

const myr = (id: string) => readyCreature(id, 'myr_token');
const sphere = (id: string) => readyCreature(id, 'myr_battlesphere');
/** The hand-built trigger row for a Battlesphere's attack trigger. */
const chargeRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'myr_battlesphere', kind: 'trigger', key: 'charge', order: 0 });

describe('Myr Battlesphere — ETB four Myr, attack pump + damage', () => {
    it('ETB: casting it makes exactly four distinct 1/1 Myr tokens', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCCC', player_2: '' }, // {7}
            hand: { player_1: [mtgCard('sph', 'myr_battlesphere')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sph' }).state;
        s = drainStack(s); // Battlesphere resolves, then its assemble trigger resolves → ETB tokens
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sph')).toBe(true);
        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'myr_token');
        expect(tokens).toHaveLength(4);
        expect(new Set(tokens.map(c => c.id)).size).toBe(4); // no minted-id collision
    });

    it('attack: tapping 2 Myr gives +2/+0 and deals 2 to the defending player', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [sphere('sph'), myr('m1'), myr('m2'), myr('m3')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), chargeRow('sph_c', 'sph')] } as MState;
        const res = declareAttackers(s, 'player_1', ['sph']);
        expect(res.error).toBeUndefined();
        s = res.state;
        // Resolve the charge trigger off the stack, answering its tap choice.
        s = drainStack(s, (st, pc) =>
            pc.entityId === 'myr_battlesphere_charge'
                ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { tap: ['m1', 'm2'] } }).state
                : null);
        expect(s.counters.health.player_2).toBe(18);      // 2 damage
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'm1')!.counters?.tapped).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'm2')!.counters?.tapped).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'm3')!.counters?.tapped).toBeFalsy();
        const sph = s.fields.battlefield.player_1!.find(c => c.id === 'sph')! as MtgCardInstance;
        expect(calculatePower(s, sph)).toBe(6);            // 4 + 2
    });

    it('may-decline: tapping zero Myr deals no damage and leaves power at 4', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [sphere('sph'), myr('m1')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), chargeRow('sph_c', 'sph')] } as MState;
        s = declareAttackers(s, 'player_1', ['sph']).state;
        s = drainStack(s, (st, pc) =>
            pc.entityId === 'myr_battlesphere_charge'
                ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { tap: [] } }).state
                : null);
        expect(s.counters.health.player_2).toBe(20);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'm1')!.counters?.tapped).toBeFalsy();
        const sph = s.fields.battlefield.player_1!.find(c => c.id === 'sph')! as MtgCardInstance;
        expect(calculatePower(s, sph)).toBe(4);
    });

    it('empty universe: no other untapped Myr means no choice is posted at all', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [sphere('sph')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), chargeRow('sph_c', 'sph')] } as MState;
        s = declareAttackers(s, 'player_1', ['sph']).state;
        s = drainStack(s);
        expect(s.fields.pending_choices.some(c => c.entityId === 'myr_battlesphere_charge')).toBe(false);
        expect(s.counters.health.player_2).toBe(20);
    });

    it('BATCHED: two Battlespheres attack in one declaration → two distinct charge choices, both resolve', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [sphere('sph1'), sphere('sph2'), myr('m1'), myr('m2')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), chargeRow('c1', 'sph1'), chargeRow('c2', 'sph2')] } as MState;
        const res = declareAttackers(s, 'player_1', ['sph1', 'sph2']);
        expect(res.error).toBeUndefined();
        s = res.state;
        // Each sphere's charge choice taps its own Myr (m1 for whichever posts
        // first, m2 for the second). The choices must carry DISTINCT ids so one
        // answer never erases the other (spec §4.1a id-mint law).
        const seenChoiceIds = new Set<string>();
        let nextMyr = ['m1', 'm2'];
        s = drainStack(s, (st, pc) => {
            if (pc.entityId !== 'myr_battlesphere_charge') return null;
            seenChoiceIds.add(pc.id);
            const tapId = nextMyr.shift()!;
            return act(st, 'SUBMIT_CHOICE', (pc.counters!.chooser as string), { answer: { tap: [tapId] } }).state;
        });
        expect(seenChoiceIds.size).toBe(2);              // two independent choices, not one clobbered
        expect(s.counters.health.player_2).toBe(18);     // 1 + 1 damage, both landed
        expect(calculatePower(s, s.fields.battlefield.player_1!.find(c => c.id === 'sph1')! as MtgCardInstance)).toBe(5);
        expect(calculatePower(s, s.fields.battlefield.player_1!.find(c => c.id === 'sph2')! as MtgCardInstance)).toBe(5);
    });
});
