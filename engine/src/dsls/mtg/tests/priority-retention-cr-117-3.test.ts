// ─── Priority anchor: who holds priority when something hits the stack ───────
// Locks CR 117.3b/117.3c against a dogfooding misconception ("the active player
// should always get priority first when something is added to the stack"). The
// TRUTH the rules encode:
//   · 117.3c — a player who casts a spell or activates an ability RETAINS
//     priority afterward (they do NOT hand it straight to the active player).
//   · 117.3d — passing priority hands it to the next player in turn order.
//   · 117.3b — after everyone passes in succession over a NON-empty stack, the
//     top object resolves and priority goes to the ACTIVE player.
// So the observed sequence (non-active player activates an ability, keeps
// priority, then passes to the active player) is RULES-CORRECT, not a bug.

import { makeState, act, mtgCard, MtgCardInstance } from './harness.js';

describe('Priority retention on the stack (CR 117.3b / 117.3c)', () => {
    it('the ACTIVATOR (even the non-active player) retains priority; the active player only gets it after a pass, and after resolution', () => {
        // player_1 is the ACTIVE player; player_2 is the NON-active player (NAP),
        // holding an artifact with a respondable "{1}, Sacrifice: Draw" ability.
        const bomb: MtgCardInstance = {
            ...mtgCard('bomb', 'aether_spellbomb'),
            counters: { controller: 'player_2', tapped: false },
        };
        let s = makeState({
            activePlayerId: 'player_1',
            priority: 'player_1',
            phaseId: 'main1',
            floating: { player_1: 'U', player_2: 'R' },
            hand: { player_1: [mtgCard('opt1', 'opt')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [mtgCard('d2', 'island')] },
            battlefield: { player_1: [], player_2: [bomb] },
        });

        // AP casts a spell → onto the stack; the CASTER retains priority (CR 601.2i).
        let r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'opt1' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.stack.map(c => c.entityId)).toEqual(['opt']);
        expect(s.counters.priority).toBe('player_1');

        // AP passes → priority rotates to the NON-active player (CR 117.3d).
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(s.counters.priority).toBe('player_2');

        // NAP activates its ability → it goes on the stack, and NAP *RETAINS*
        // priority (CR 117.3c). This is the exact moment the dogfooding note
        // misread: the active player does NOT jump the queue here.
        r = act(s, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'bomb', abilityKey: 'cantrip' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.stack.length).toBe(2); // spell + the activated ability
        expect(s.counters.priority).toBe('player_2'); // the activator keeps priority

        // NAP passes → NOW the active player receives priority, ability still unresolved.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.priority).toBe('player_1');
        expect(s.fields.stack.length).toBe(2);

        // AP passes too → all players have passed over a non-empty stack, so the
        // TOP object (the ability, LIFO) resolves and priority returns to the
        // ACTIVE player (CR 117.3b).
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(s.fields.stack.length).toBe(1); // ability resolved; the spell remains
        expect(s.counters.priority).toBe('player_1');
    });
});
