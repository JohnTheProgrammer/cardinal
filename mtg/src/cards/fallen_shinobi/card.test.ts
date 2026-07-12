// Per-card oracle test for Fallen Shinobi.
// Oracle: "Ninjutsu {2}{U}{B}. Whenever this creature deals combat damage to a
// player, that player exiles the top two cards of their library. Until end of
// turn, you may play those cards without paying their mana costs."
import { MState, MtgCardInstance, mtgCard, makeState, readyCreature, act, drainStack, declareAttackers, declareBlockers, handIds } from '../../tests/harness.js';

// Register a heist trigger row for a Shinobi instance (a hand-built board never
// runs registerPrintedAbilities), mirroring the wave-test convention.
const withHeist = (s: MState, instId: string): MState =>
    ({ ...s, effects: [...(s.effects ?? []),
        { instanceId: `heist_${instId}`, sourceInstanceId: instId, sourceTemplateId: 'fallen_shinobi', kind: 'trigger', key: 'heist', order: 0 }] }) as MState;

// Drive combat to the damage step and resolve the heist trigger(s).
const combatDamage = (s: MState, attackerIds: string[]): MState => {
    let t = declareAttackers(s, 'player_1', attackerIds).state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
    t = declareBlockers(t, 'player_2', []).state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat damage; heist fires onto the stack
    return drainStack(t); // resolve the triggered ability
};

describe('Fallen Shinobi — ninjutsu and the combat-damage heist', () => {
    it('ninjutsu {2}{U}{B}: return an unblocked attacker to hand, put Shinobi in tapped and attacking', () => {
        const bear = { ...mtgCard('bear', 'grizzly_bears'), counters: { tapped: true, attacking: true, attackTarget: '', damage: 0 } } as MtgCardInstance;
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_blockers', priority: 'player_1',
            floating: { player_1: 'UUBB', player_2: '' },
            hand: { player_1: [mtgCard('shin', 'fallen_shinobi')], player_2: [] },
            battlefield: { player_1: [bear], player_2: [] } });
        const r = act(s, 'NINJUTSU', 'player_1', { cardId: 'shin', returnId: 'bear' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(handIds(s, 'player_1')).toContain('bear');
        const shin = s.fields.battlefield.player_1!.find(c => c.id === 'shin')!;
        expect(shin.counters!.attacking).toBe(true);
        expect(shin.counters!.tapped).toBe(true);
    });

    it('heist: combat damage to a player exiles THEIR top two into YOUR playable-exile, stamped free-to-play', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [mtgCard('x1', 'lightning_bolt'), mtgCard('x2', 'grizzly_bears'), mtgCard('x3', 'island')] },
            battlefield: { player_1: [readyCreature('shin', 'fallen_shinobi')], player_2: [] } });
        s = withHeist(s, 'shin');
        s = combatDamage(s, ['shin']);
        expect(s.counters.health.player_2).toBe(15); // 5 combat damage
        const exiled = (s.fields.exile.player_1 || []).map(c => c.id).sort();
        expect(exiled).toEqual(['x1', 'x2']); // defender's top two, into the controller's exile
        expect(s.fields.deck.player_2!.map(c => c.id)).toEqual(['x3']); // one left
        const bolt = s.fields.exile.player_1!.find(c => c.id === 'x1')!;
        expect(bolt.counters!.impulsePlayableBy).toBe('player_1');
        expect(bolt.counters!.grantedCastCost).toBe('0'); // "without paying their mana costs"
        expect(bolt.counters!.grantedCastTurn).toBe(s.turnState.turnNumber);
    });

    it('you MAY play a stolen card for free this turn (granted method), with no mana floating', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [mtgCard('x1', 'lightning_bolt'), mtgCard('x2', 'grizzly_bears')] },
            battlefield: { player_1: [readyCreature('shin', 'fallen_shinobi')], player_2: [] } });
        s = withHeist(s, 'shin');
        s = combatDamage(s, ['shin']);
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'x1', method: 'granted', targets: ['player_2'] });
        expect(cast.error).toBeUndefined(); // free cast; no mana needed
        expect(cast.state.fields.stack.some(c => c.id === 'x1')).toBe(true);
    });

    it('empty defender library: nothing to exile, no heist effect (totality)', () => {
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [] },
            battlefield: { player_1: [readyCreature('shin', 'fallen_shinobi')], player_2: [] } });
        s = withHeist(s, 'shin');
        s = combatDamage(s, ['shin']);
        expect(s.counters.health.player_2).toBe(15); // damage still dealt
        expect(s.fields.exile.player_1 || []).toHaveLength(0); // no cards to steal
    });

    // Two heist triggers fire on the SAME combat-damage batch. Each mints a
    // stack ability that resolves separately (CR 603.3), re-reading the
    // defender's top two against LIVE state — so together they exile all four
    // distinct cards, never the same pair twice. (A fire-time `deck.slice(0,2)`
    // against one shared snapshot double-read the top; the read now defers to
    // resolution.)
    it('BATCHED: two Shinobis dealing combat damage in one batch each steal a DISTINCT top two', () => {
        // Defender library of four; two heist triggers fire on the same combat
        // damage batch. They resolve one at a time (CR 603.3), each re-reading
        // the library, so together they exile all four — never the same pair twice.
        let s = makeState({ activePlayerId: 'player_1', phaseId: 'combat_attackers',
            health: { player_1: 20, player_2: 20 },
            deck: { player_1: [], player_2: [mtgCard('x1', 'lightning_bolt'), mtgCard('x2', 'shock'), mtgCard('x3', 'island'), mtgCard('x4', 'mountain')] },
            battlefield: { player_1: [readyCreature('s1', 'fallen_shinobi'), readyCreature('s2', 'fallen_shinobi')], player_2: [] } });
        s = withHeist(s, 's1');
        s = withHeist(s, 's2');
        s = combatDamage(s, ['s1', 's2']);
        expect(s.counters.health.player_2).toBe(10); // 5 + 5
        const exiled = (s.fields.exile.player_1 || []).map(c => c.id).sort();
        expect(exiled).toEqual(['x1', 'x2', 'x3', 'x4']); // all four, distinct — no snapshot collision
        expect(s.fields.deck.player_2!).toHaveLength(0);
        // Each stolen card independently stamped free-to-play.
        for (const c of s.fields.exile.player_1!) {
            expect(c.counters!.impulsePlayableBy).toBe('player_1');
            expect(c.counters!.grantedCastCost).toBe('0');
        }
    });
});
