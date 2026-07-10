import { dispatch, findEntity, createGameState, settleState, availableActions } from '../engine/index.js';
import {
    hearthstoneDsl, HSCounters, HSFields, HSCardDef, HSEntityDef, HSCardInstance,
    boltCandidates, createHearthstoneGame, calculateAttack, applyDamage,
} from '../dsls/hearthstone/index.js';
import { simulateGame } from '../simulation/simulate.js';
import { MAGE_DECK, PALADIN_DECK } from '../dsls/hearthstone/decks.js';
import { GameState, Effect } from '../engine/types.js';

type HState = GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>;

// ─── Test state builders ───────────────────────────────────────────────────────

function makeState(opts: {
    seed: string;
    mana?: Record<string, number>;
    health?: Record<string, number>;
    hand?: Record<string, HSCardInstance[]>;
    battlefield?: Record<string, HSCardInstance[]>;
}): HState {
    return {
        players: ['player_1', 'player_2'],
        counters: {
            health: opts.health ?? { player_1: 30, player_2: 30 },
            armor: { player_1: 0, player_2: 0 },
            mana: opts.mana ?? { player_1: 10, player_2: 10 },
            max_mana: { player_1: 10, player_2: 10 },
            fatigue: { player_1: 0, player_2: 0 },
            active_player: 'player_1',
            end_turn_requested: false,
            game_over: false,
            winner: '',
            hero_power: { player_1: '', player_2: '' },
            hero_power_used: { player_1: false, player_2: false },
            hero_attacks_this_turn: { player_1: 0, player_2: 0 },
            hero_frozen: { player_1: false, player_2: false },
            hero_frozen_this_turn: { player_1: false, player_2: false },
            entity_seq: 0,
        },
        fields: {
            deck: { player_1: [], player_2: [] },
            hand: opts.hand ?? { player_1: [], player_2: [] },
            battlefield: opts.battlefield ?? { player_1: [], player_2: [] },
            graveyard: { player_1: [], player_2: [] },
            removed: { player_1: [], player_2: [] },
            weapon: { player_1: [], player_2: [] },
            hero_power: { player_1: [], player_2: [] },
            secret_zone: { player_1: [], player_2: [] },
            hero: {
                player_1: [{ id: 'hero_player_1', entityId: 'hero', name: 'Hero player_1' }],
                player_2: [{ id: 'hero_player_2', entityId: 'hero', name: 'Hero player_2' }],
            },
            pending_choices: [],
        },
        turnState: {
            activePlayerId: 'player_1',
            turnId: 'standard_turn',
            phaseId: 'main',
            turnNumber: 1,
            playerTurnCounts: { player_1: 0, player_2: 0 },
        },
        effects: [],
        seed: opts.seed,
        nonce: 0,
    };
}

/** A card sitting in hand (data-only, as hydration would produce). */
function handCard(id: string, entityId: string): HSCardInstance {
    const def = hearthstoneDsl.cards![entityId]!;
    return { id, entityId, name: def.name, cost: def.cost, type: def.type };
}

/** A minion instance on the battlefield, with runtime counters initialised. */
function boardMinion(id: string, entityId: string, damageTaken = 0): HSCardInstance {
    const def = hearthstoneDsl.cards![entityId]!;
    return {
        id, entityId, name: def.name, cost: def.cost, type: def.type,
        baseHealth: def.baseHealth!, baseAttack: def.baseAttack!,
        counters: { damageTaken, attacksThisTurn: 0, summoningSickness: false },
    };
}

/** A Divine Shield replacement effect for a board minion (matches divineShieldEffect). */
function shieldEffect(minionId: string, templateId = 'river_crocolisk'): Effect {
    return {
        instanceId: `divine_shield_${minionId}`, sourceInstanceId: minionId, sourceTemplateId: templateId,
        kind: 'replacement', key: 'divine_shield', order: 0, targetId: minionId,
    };
}

/** Whether a minion currently has a Divine Shield effect registered. */
const isShielded = (state: HState, minionId: string) =>
    state.effects!.some(e => e.kind === 'replacement' && e.key === 'divine_shield' && e.targetId === minionId);

/** Damage a minion absorbed after resolution — its lethal (== base health) if it died. */
function minionDamage(state: HState, playerId: string, id: string): number {
    const alive = (state.fields.battlefield[playerId] || []).find(c => c.id === id);
    if (alive) return alive.counters?.damageTaken ?? 0;
    const dead = (state.fields.graveyard[playerId] || []).find(c => c.id === id);
    if (dead) return hearthstoneDsl.cards![dead.entityId]!.baseHealth ?? 0;
    return 0;
}

const play = (state: HState, payload: Record<string, unknown>) =>
    dispatch(hearthstoneDsl, state, { type: 'PLAY_CARD', playerId: 'player_1', payload });

// ─── boltCandidates unit behaviour ─────────────────────────────────────────────

describe('boltCandidates', () => {
    it('excludes a minion already at lethal damage and respects scope/exclude', () => {
        const state = makeState({
            seed: 's',
            battlefield: {
                player_1: [boardMinion('friend', 'river_crocolisk')],
                player_2: [boardMinion('deadwisp', 'wisp', 1), boardMinion('livecroc', 'river_crocolisk')],
            },
        });

        // Enemy scope from player_1: enemy hero + living enemy minions; the wisp
        // (1 damage on 1 health = lethal) is excluded, friendly side is excluded.
        expect(boltCandidates(state, 'player_1', 'enemies')).toEqual(['hero_player_2', 'livecroc']);

        // All-others scope, excluding a specific character (e.g. the caster).
        expect(boltCandidates(state, 'player_1', 'all_others', 'friend')).toEqual([
            'hero_player_1', 'hero_player_2', 'livecroc',
        ]);
    });
});

// ─── Arcane Missiles ────────────────────────────────────────────────────────────

describe('Arcane Missiles', () => {
    it('deals all 3 damage to the enemy hero when it is the only target', () => {
        const state = makeState({
            seed: 'am-hero',
            mana: { player_1: 1, player_2: 0 },
            hand: { player_1: [handCard('am', 'arcane_missile')], player_2: [] },
        });

        const res = play(state, { cardId: 'am' });

        expect(res.error).toBeUndefined();
        expect(res.state.counters.health.player_2).toBe(27); // 3 bolts × 1
        expect(res.state.counters.health.player_1).toBe(30); // never friendly
        expect(res.state.counters.mana.player_1).toBe(0);
        expect(res.state.fields.graveyard.player_1!.some(c => c.id === 'am')).toBe(true);
        // Three independent rolls were made — one per missile.
        expect(res.delta.filter(a => a.type === 'GENERATE_RANDOM')).toHaveLength(3);
    });

    it('splits exactly 3 damage among living enemies and never overkills or hits friendlies', () => {
        for (let i = 0; i < 100; i++) {
            const state = makeState({
                seed: `am-split-${i}`,
                mana: { player_1: 1, player_2: 0 },
                hand: { player_1: [handCard('am', 'arcane_missile')], player_2: [] },
                battlefield: { player_1: [], player_2: [boardMinion('wisp', 'wisp')] }, // 1-health
            });

            const res = play(state, { cardId: 'am' });
            expect(res.error).toBeUndefined();

            const wispDmg = minionDamage(res.state, 'player_2', 'wisp');
            const heroDmg = 30 - res.state.counters.health.player_2!;

            expect(heroDmg + wispDmg).toBe(3);   // no missile lost
            expect(wispDmg).toBeLessThanOrEqual(1); // dead wisp isn't hit again
            expect(res.state.counters.health.player_1).toBe(30); // enemies only
        }
    });

    it('is deterministic for a given seed', () => {
        const build = () => makeState({
            seed: 'am-determinism',
            mana: { player_1: 1, player_2: 0 },
            hand: { player_1: [handCard('am', 'arcane_missile')], player_2: [] },
            battlefield: { player_1: [], player_2: [boardMinion('croc', 'river_crocolisk')] },
        });
        const a = play(build(), { cardId: 'am' }).state;
        const b = play(build(), { cardId: 'am' }).state;
        expect(a.counters.health.player_2).toBe(b.counters.health.player_2);
        expect(minionDamage(a, 'player_2', 'croc')).toBe(minionDamage(b, 'player_2', 'croc'));
    });

    it('a bolt into a Divine Shield is absorbed — it pops the shield, deals no damage, and no missile leaks', () => {
        let everPopped = false;
        for (let i = 0; i < 200; i++) {
            const snap = boardMinion('snap', 'oasis_snapjaw'); // 2/7, survives all 3 bolts
            const state = makeState({
                seed: `am-shield-${i}`,
                mana: { player_1: 1, player_2: 0 },
                hand: { player_1: [handCard('am', 'arcane_missile')], player_2: [] },
                battlefield: { player_1: [], player_2: [snap] },
            });
            state.effects = [shieldEffect('snap', 'oasis_snapjaw')];

            const res = play(state, { cardId: 'am' });
            expect(res.error).toBeUndefined();

            const heroLoss = 30 - res.state.counters.health.player_2!;
            const minionDmg = minionDamage(res.state, 'player_2', 'snap');
            const shieldGone = !isShielded(res.state, 'snap');
            if (shieldGone) everPopped = true;

            // Every one of the 3 bolts is accounted for now that bolts route through the
            // shield pipeline: each either damaged the hero, damaged the minion, or was
            // absorbed by the shield (which eats exactly one). Ordering is preserved, so
            // no bolt is lost even when one is absorbed mid-chain.
            expect(heroLoss + minionDmg + (shieldGone ? 1 : 0)).toBe(3);
            // The minion can only take bolt damage once its shield is gone.
            expect(minionDmg === 0 || shieldGone).toBe(true);
        }
        expect(everPopped).toBe(true); // some seed actually routed a bolt into the shield
    });
});

// ─── Soulfire ──────────────────────────────────────────────────────────────────

describe('Soulfire', () => {
    it('deals 4 damage to the target and discards one random other card from hand', () => {
        const state = makeState({
            seed: 'sf',
            mana: { player_1: 0, player_2: 0 },
            hand: { player_1: [handCard('sf', 'soulfire'), handCard('f1', 'fireball'), handCard('f2', 'fireball')], player_2: [] },
        });

        const res = play(state, { cardId: 'sf', targetId: 'hero_player_2' });

        expect(res.error).toBeUndefined();
        expect(res.state.counters.health.player_2).toBe(26); // 30 - 4

        // Soulfire itself + exactly one discarded filler end up in the graveyard;
        // the other filler remains in hand.
        const hand = res.state.fields.hand.player_1!;
        const graveyard = res.state.fields.graveyard.player_1!;
        expect(hand).toHaveLength(1);
        expect(['f1', 'f2']).toContain(hand[0]!.id);
        expect(graveyard.map(c => c.id).sort()).toEqual(['f1', 'f2', 'sf'].filter(id => id !== hand[0]!.id).sort());
    });

    it('deals damage with no discard when it is the only card in hand', () => {
        const state = makeState({
            seed: 'sf-empty',
            mana: { player_1: 0, player_2: 0 },
            hand: { player_1: [handCard('sf', 'soulfire')], player_2: [] },
        });

        const res = play(state, { cardId: 'sf', targetId: 'hero_player_2' });

        expect(res.error).toBeUndefined();
        expect(res.state.counters.health.player_2).toBe(26);
        expect(res.state.fields.hand.player_1!).toHaveLength(0);
        expect(res.state.fields.graveyard.player_1!.map(c => c.id)).toEqual(['sf']);
        expect(res.delta.some(a => a.type === 'GENERATE_RANDOM')).toBe(false); // nothing to discard
    });

    it('discards the same card for the same seed', () => {
        const build = () => makeState({
            seed: 'sf-determinism',
            mana: { player_1: 0, player_2: 0 },
            hand: { player_1: [handCard('sf', 'soulfire'), handCard('f1', 'fireball'), handCard('f2', 'fireball')], player_2: [] },
        });
        const remaining = (s: HState) => s.fields.hand.player_1!.map(c => c.id);
        expect(remaining(play(build(), { cardId: 'sf', targetId: 'hero_player_2' }).state))
            .toEqual(remaining(play(build(), { cardId: 'sf', targetId: 'hero_player_2' }).state));
    });
});


// ─── Internal-action enforcement ────────────────────────────────────────────────

describe('internal action enforcement', () => {
    it('rejects a direct dispatch of effect-only actions', () => {
        const state = makeState({ seed: 'guard' });
        for (const type of ['DESTROY_ENTITY', 'DAMAGE_TARGET', 'RANDOM_BOLT', 'DISCARD_RANDOM_CARD']) {
            const res = dispatch(hearthstoneDsl, state, { type, payload: {} });
            expect(res.error).toMatch(/internal and cannot be dispatched directly/);
            expect(res.state).toBe(state); // rejected → state untouched
        }
    });

    it('still applies those actions when the engine enqueues them internally', () => {
        // Soulfire's internal DAMAGE_TARGET (4 to the target) resolves normally.
        const state = makeState({
            seed: 'internal-ok',
            hand: { player_1: [handCard('sf', 'soulfire')], player_2: [] },
        });
        const res = play(state, { cardId: 'sf', targetId: 'hero_player_2' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.health.player_2).toBe(26); // 30 - 4
    });
});

// ─── Mad Bomber ─────────────────────────────────────────────────────────────────

describe('Mad Bomber', () => {
    it('enters play and splits 3 damage among all other characters, never itself', () => {
        let friendlyHeroWasHit = false;

        for (let i = 0; i < 100; i++) {
            const state = makeState({
                seed: `mb-${i}`,
                mana: { player_1: 2, player_2: 0 },
                hand: { player_1: [handCard('mb', 'mad_bomber')], player_2: [] },
            });

            const res = play(state, { cardId: 'mb' });
            expect(res.error).toBeUndefined();

            const bomber = findEntity(res.state, 'mb');
            expect(bomber?.fieldName).toBe('battlefield');
            expect((bomber?.entity as HSCardInstance).counters?.damageTaken).toBe(0); // excludes itself

            const totalHeroDamage = (30 - res.state.counters.health.player_1!) + (30 - res.state.counters.health.player_2!);
            expect(totalHeroDamage).toBe(3);

            if (res.state.counters.health.player_1! < 30) friendlyHeroWasHit = true;
        }

        // "All other characters" includes the caster's own side.
        expect(friendlyHeroWasHit).toBe(true);
    });
});

// ─── Start-of-turn draw & fatigue (DRAW_CARD) ──────────────────────────────────

describe('turn draw and fatigue', () => {
    it('draws the top card of the deck at the start of a turn', () => {
        const state = makeState({ seed: 'draw' });
        state.fields.deck.player_2 = [handCard('drawn_1', 'wisp'), handCard('drawn_2', 'wisp')];

        // player_1 ends turn → player_2's turn begins and they draw.
        const res = dispatch(hearthstoneDsl, state, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' });
        expect(res.error).toBeUndefined();
        expect(res.state.fields.hand.player_2!.map(c => c.id)).toEqual(['drawn_1']);
        expect(res.state.fields.deck.player_2!.map(c => c.id)).toEqual(['drawn_2']);
        expect(res.state.counters.health.player_2).toBe(30); // deck wasn't empty, no fatigue
    });

    it('deals escalating fatigue damage when drawing from an empty deck', () => {
        // Both decks empty. Each of player_2's turns draws from empty → fatigue.
        let state = makeState({ seed: 'fatigue' });

        // Turn 1 → player_2 draws from empty deck: 1 fatigue damage.
        state = dispatch(hearthstoneDsl, state, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' }).state;
        expect(state.counters.fatigue.player_2).toBe(1);
        expect(state.counters.health.player_2).toBe(29);

        // player_2 → player_1 (player_1 also fatigues for 1), then back to player_2.
        state = dispatch(hearthstoneDsl, state, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_2' }).state;
        state = dispatch(hearthstoneDsl, state, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' }).state;
        // player_2's second draw from empty deck: 2 more damage (escalates 1→2).
        expect(state.counters.fatigue.player_2).toBe(2);
        expect(state.counters.health.player_2).toBe(27); // 29 - 2
    });
});

// ─── Win / loss (game_over + winner) ───────────────────────────────────────────

describe('win and loss', () => {
    it('ends the game and records the winner when a hero reaches 0 health', () => {
        const state = makeState({
            seed: 'lethal',
            health: { player_1: 30, player_2: 1 },
            hand: { player_1: [handCard('fb', 'fireball')], player_2: [] },
        });
        const res = dispatch(hearthstoneDsl, state, {
            type: 'PLAY_CARD', playerId: 'player_1',
            payload: { cardId: 'fb', targetId: 'hero_player_2' },
        });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.health.player_2).toBeLessThanOrEqual(0);
        expect(res.state.counters.game_over).toBe(true);
        expect(res.state.counters.winner).toBe('player_1');
    });

    it('rejects further actions once the game is over', () => {
        const state = makeState({
            seed: 'lethal2',
            health: { player_1: 30, player_2: 1 },
            hand: { player_1: [handCard('fb', 'fireball')], player_2: [] },
        });
        const over = dispatch(hearthstoneDsl, state, {
            type: 'PLAY_CARD', playerId: 'player_1',
            payload: { cardId: 'fb', targetId: 'hero_player_2' },
        }).state;
        expect(over.counters.game_over).toBe(true);

        const rejected = dispatch(hearthstoneDsl, over, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' });
        expect(rejected.error).toMatch(/game is over/);
    });
});

// ─── Keyword mechanics & basic deck cards ──────────────────────────────────────

describe('keyword mechanics and deck cards', () => {
    const attack = (state: HState, attackerId: string, defenderId: string, playerId = 'player_1') =>
        dispatch(hearthstoneDsl, state, { type: 'DECLARE_ATTACK', playerId, payload: { attackerId, defenderId } });

    it('charge lets a minion attack the turn it is played', () => {
        const state = makeState({ seed: 'charge', mana: { player_1: 3, player_2: 0 },
            hand: { player_1: [handCard('wr', 'wolfrider')], player_2: [] } });
        const played = play(state, { cardId: 'wr' }).state;
        expect(played.fields.battlefield.player_1!.find(m => m.id === 'wr')!.counters!.summoningSickness).toBe(false);

        const res = attack(played, 'wr', 'hero_player_2');
        expect(res.error).toBeUndefined();
        expect(res.state.counters.health.player_2).toBe(27); // Wolfrider is 3 attack
    });

    it('a non-charge minion has summoning sickness the turn it is played', () => {
        const state = makeState({ seed: 'sick', mana: { player_1: 2, player_2: 0 },
            hand: { player_1: [handCard('cr', 'river_crocolisk')], player_2: [] } });
        const played = play(state, { cardId: 'cr' }).state;
        expect(attack(played, 'cr', 'hero_player_2').error).toMatch(/summoning sickness/);
    });

    it('taunt forces attacks onto the taunt minion', () => {
        const state = makeState({ seed: 'taunt',
            battlefield: { player_1: [boardMinion('att', 'wolfrider')], player_2: [boardMinion('gf', 'goldshire_footman')] } });
        expect(attack(state, 'att', 'hero_player_2').error).toMatch(/Taunt/);
        expect(attack(state, 'att', 'gf').error).toBeUndefined();
    });

    it('divine shield (replacement effect) absorbs the first instance of damage, then pops', () => {
        const shielded = boardMinion('sh', 'river_crocolisk'); // 2/3
        const state = makeState({ seed: 'ds', mana: { player_1: 4, player_2: 0 },
            hand: { player_1: [handCard('fb', 'fireball')], player_2: [] },
            battlefield: { player_1: [], player_2: [shielded] } });
        state.effects = [shieldEffect('sh')];
        const res = play(state, { cardId: 'fb', targetId: 'sh' });
        const m = res.state.fields.battlefield.player_2!.find(x => x.id === 'sh')!;
        expect(m).toBeDefined();                     // survived a 6-damage Fireball
        expect(isShielded(res.state, 'sh')).toBe(false); // shield consumed
        expect(m.counters!.damageTaken).toBe(0);     // no damage got through
        // The pop is a REMOVE_EFFECT delta the client animates; the DAMAGE_TARGET
        // attempt is still logged, but no DAMAGE_DEALT follows it.
        expect(res.delta.some(d => d.type === 'REMOVE_EFFECT' && d.payload?.instanceId === 'divine_shield_sh')).toBe(true);
        expect(res.delta.some(d => d.type === 'DAMAGE_TARGET' && d.payload?.targetId === 'sh')).toBe(true);
        expect(res.delta.some(d => d.type === 'DAMAGE_DEALT' && d.payload?.targetId === 'sh')).toBe(false);

        // Provenance: the replaced DAMAGE_TARGET and the shield-pop point at each other.
        const dtIndex = res.delta.findIndex(d => d.type === 'DAMAGE_TARGET' && d.payload?.targetId === 'sh');
        const pop = res.delta.find(d => d.type === 'REMOVE_EFFECT' && d.payload?.instanceId === 'divine_shield_sh')!;
        expect(res.delta[dtIndex]!.meta?.replacedByEffect).toBe('divine_shield_sh');
        expect(pop.meta?.replacesActionIndex).toBe(dtIndex);
    });

    it('Hand of Protection grants Divine Shield (a replacement effect) to a minion', () => {
        const state = makeState({ seed: 'hop', mana: { player_1: 1, player_2: 0 },
            hand: { player_1: [handCard('hop', 'hand_of_protection')], player_2: [] },
            battlefield: { player_1: [boardMinion('m', 'river_crocolisk')], player_2: [] } });
        const after = play(state, { cardId: 'hop', targetId: 'm' }).state;
        expect(isShielded(after, 'm')).toBe(true);
    });

    it('Holy Light heals a damaged minion and never overheals a hero past 30', () => {
        const dmg = boardMinion('o', 'oasis_snapjaw', 2); // 2 damage on a 2/7
        const minionState = makeState({ seed: 'heal', mana: { player_1: 2, player_2: 0 },
            hand: { player_1: [handCard('hl', 'holy_light')], player_2: [] },
            battlefield: { player_1: [dmg], player_2: [] } });
        expect(play(minionState, { cardId: 'hl', targetId: 'o' }).state
            .fields.battlefield.player_1!.find(x => x.id === 'o')!.counters!.damageTaken).toBe(0);

        const heroState = makeState({ seed: 'heal2', mana: { player_1: 2, player_2: 0 }, health: { player_1: 28, player_2: 30 },
            hand: { player_1: [handCard('hl', 'holy_light')], player_2: [] } });
        expect(play(heroState, { cardId: 'hl', targetId: 'hero_player_1' }).state.counters.health.player_1).toBe(30);
    });

    it('Arcane Explosion damages every enemy minion but no friendly ones', () => {
        const state = makeState({ seed: 'aoe', mana: { player_1: 2, player_2: 0 },
            hand: { player_1: [handCard('ae', 'arcane_explosion')], player_2: [] },
            battlefield: {
                player_1: [boardMinion('friend', 'oasis_snapjaw')],
                player_2: [boardMinion('e1', 'oasis_snapjaw'), boardMinion('e2', 'oasis_snapjaw')],
            } });
        const after = play(state, { cardId: 'ae' }).state;
        expect(after.fields.battlefield.player_2!.find(x => x.id === 'e1')!.counters!.damageTaken).toBe(1);
        expect(after.fields.battlefield.player_2!.find(x => x.id === 'e2')!.counters!.damageTaken).toBe(1);
        expect(after.fields.battlefield.player_1!.find(x => x.id === 'friend')!.counters!.damageTaken).toBe(0);
    });

    it('Novice Engineer draws a card as its battlecry', () => {
        const state = makeState({ seed: 'ne', mana: { player_1: 2, player_2: 0 },
            hand: { player_1: [handCard('ne', 'novice_engineer')], player_2: [] } });
        state.fields.deck.player_1 = [handCard('top', 'wisp')];
        const after = play(state, { cardId: 'ne' }).state;
        expect(after.fields.hand.player_1!.map(c => c.id)).toContain('top');
        expect(after.fields.battlefield.player_1!.some(m => m.id === 'ne')).toBe(true);
    });

    it('Nightblade deals 3 to the enemy hero on battlecry', () => {
        const state = makeState({ seed: 'nb', mana: { player_1: 5, player_2: 0 },
            hand: { player_1: [handCard('nb', 'nightblade')], player_2: [] } });
        expect(play(state, { cardId: 'nb' }).state.counters.health.player_2).toBe(27);
    });
});

// ─── Hero powers (USE_HERO_POWER) ──────────────────────────────────────────────

describe('hero powers', () => {
    it('Mage Fireblast deals 1 damage to a target and is once per turn', () => {
        const state = makeState({ seed: 'hp-mage', mana: { player_1: 4, player_2: 0 } });
        state.counters.hero_power.player_1 = 'fireblast';

        const res = dispatch(hearthstoneDsl, state, { type: 'USE_HERO_POWER', playerId: 'player_1', payload: { targetId: 'hero_player_2' } });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.health.player_2).toBe(29);
        expect(res.state.counters.mana.player_1).toBe(2); // 4 - 2
        expect(res.state.counters.hero_power_used.player_1).toBe(true);

        const again = dispatch(hearthstoneDsl, res.state, { type: 'USE_HERO_POWER', playerId: 'player_1', payload: { targetId: 'hero_player_2' } });
        expect(again.error).toMatch(/already used/);
    });

    it('Paladin Reinforce summons a 1/1 Silver Hand Recruit with a unique id', () => {
        const state = makeState({ seed: 'hp-pala', mana: { player_1: 2, player_2: 0 } });
        state.counters.hero_power.player_1 = 'reinforce';

        const res = dispatch(hearthstoneDsl, state, { type: 'USE_HERO_POWER', playerId: 'player_1' });
        expect(res.error).toBeUndefined();
        const board = res.state.fields.battlefield.player_1!;
        expect(board).toHaveLength(1);
        expect(board[0]!.entityId).toBe('silver_hand_recruit');
        expect(board[0]!.counters!.summoningSickness).toBe(true); // no charge
        expect(res.state.counters.entity_seq).toBe(1);
    });

    it('rejects a hero power with insufficient mana', () => {
        const state = makeState({ seed: 'hp-mana', mana: { player_1: 1, player_2: 0 } });
        state.counters.hero_power.player_1 = 'reinforce';
        expect(dispatch(hearthstoneDsl, state, { type: 'USE_HERO_POWER', playerId: 'player_1' }).error).toMatch(/Not enough mana/);
    });
});

// ─── Weapons, hero attacks, and Polymorph ──────────────────────────────────────

describe('weapons and hero attacks', () => {
    it("equipping Light's Justice lets the hero attack for 1 and spends durability", () => {
        const state = makeState({ seed: 'weapon', mana: { player_1: 1, player_2: 0 },
            hand: { player_1: [handCard('lj', 'lights_justice')], player_2: [] } });
        const equipped = play(state, { cardId: 'lj' }).state;
        expect(equipped.fields.weapon.player_1![0]!.entityId).toBe('lights_justice');
        expect(equipped.fields.weapon.player_1![0]!.counters!.durability).toBe(4);

        const res = dispatch(hearthstoneDsl, equipped, {
            type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attackerId: 'hero_player_1', defenderId: 'hero_player_2' } });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.health.player_2).toBe(29);                       // 1 attack
        expect(res.state.fields.weapon.player_1![0]!.counters!.durability).toBe(3); // 4 → 3
        expect(res.state.counters.hero_attacks_this_turn.player_1).toBe(1);

        const again = dispatch(hearthstoneDsl, res.state, {
            type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attackerId: 'hero_player_1', defenderId: 'hero_player_2' } });
        expect(again.error).toMatch(/already attacked/);
    });

    it('a hero with no weapon cannot attack', () => {
        const state = makeState({ seed: 'noweapon' });
        expect(dispatch(hearthstoneDsl, state, {
            type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attackerId: 'hero_player_1', defenderId: 'hero_player_2' } }).error)
            .toMatch(/no attack power/);
    });

    it('the weapon is destroyed when its durability runs out', () => {
        const weapon: HSCardInstance = {
            id: 'lj', entityId: 'lights_justice', name: "Light's Justice", cost: 1, type: 'weapon', baseAttack: 1,
            counters: { damageTaken: 0, attacksThisTurn: 0, summoningSickness: false, durability: 1 },
        };
        const state = makeState({ seed: 'wdestroy' });
        state.fields.weapon.player_1 = [weapon];

        const res = dispatch(hearthstoneDsl, state, {
            type: 'DECLARE_ATTACK', playerId: 'player_1', payload: { attackerId: 'hero_player_1', defenderId: 'hero_player_2' } });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.health.player_2).toBe(29);
        expect(res.state.fields.weapon.player_1).toHaveLength(0);                       // destroyed
        expect(res.state.fields.graveyard.player_1!.some(c => c.id === 'lj')).toBe(true);
    });

    it('Polymorph turns a minion into a 1/1 Sheep', () => {
        const state = makeState({ seed: 'poly', mana: { player_1: 4, player_2: 0 },
            hand: { player_1: [handCard('pm', 'polymorph')], player_2: [] },
            battlefield: { player_1: [], player_2: [boardMinion('big', 'boulderfist_ogre')] } });
        const after = play(state, { cardId: 'pm', targetId: 'big' }).state;
        const board = after.fields.battlefield.player_2!;
        expect(board).toHaveLength(1);
        expect(board[0]!.entityId).toBe('sheep');
        expect(board[0]!.baseAttack).toBe(1);
        expect(board[0]!.baseHealth).toBe(1);
        expect(board.some(m => m.id === 'big')).toBe(false); // original removed from board
        // The original goes to the removed-from-play zone, NOT the graveyard.
        expect(after.fields.removed.player_2!.some(m => m.id === 'big')).toBe(true);
        expect(after.fields.graveyard.player_2!.some(m => m.id === 'big')).toBe(false);
    });
});

// ─── Frothing Berserker (declarative event-keyed trigger, auto-registered) ──────
//
// These play the Berserker from hand on purpose: that exercises the whole path —
// the minion cardType's resolvePlay auto-registers the `frothing_gain` trigger
// into state.effects, and fireTriggers (run from onStateSettled) fires it off the
// damage residue in each dispatch's recentActions. No per-card wiring exists
// anywhere but the card's own definition.

describe('Frothing Berserker', () => {
    const attackOf = (state: HState, playerId: string, id: string) =>
        calculateAttack(state, state.fields.battlefield[playerId]!.find(m => m.id === id)!);

    it('registers its trigger on summon and gains +1 Attack when a minion takes damage', () => {
        const state = makeState({
            seed: 'froth-1', mana: { player_1: 7, player_2: 0 },
            hand: { player_1: [handCard('fb', 'frothing_berserker'), handCard('fire', 'fireball')], player_2: [] },
            battlefield: { player_1: [], player_2: [boardMinion('victim', 'oasis_snapjaw')] },
        });

        const summoned = play(state, { cardId: 'fb' }).state;
        expect(summoned.effects!.filter(e => e.kind === 'trigger').map(e => e.key)).toEqual(['frothing_gain']); // auto-registered
        expect(attackOf(summoned, 'player_1', 'fb')).toBe(2); // summoning alone grants nothing

        const after = play(summoned, { cardId: 'fire', targetId: 'victim' }).state; // 6 dmg to a 2/7
        expect(attackOf(after, 'player_1', 'fb')).toBe(3); // 2 base + 1 stack
    });

    it('gains +1 Attack for its own damage, not just damage to other minions', () => {
        const state = makeState({
            seed: 'froth-self', mana: { player_1: 5, player_2: 0 },
            hand: { player_1: [handCard('fb', 'frothing_berserker')], player_2: [] },
        });
        state.counters.hero_power.player_1 = 'fireblast';

        const summoned = play(state, { cardId: 'fb' }).state;
        const res = dispatch(hearthstoneDsl, summoned, { type: 'USE_HERO_POWER', playerId: 'player_1', payload: { targetId: 'fb' } });
        expect(res.error).toBeUndefined();
        expect(res.state.fields.battlefield.player_1!.find(m => m.id === 'fb')!.counters!.damageTaken).toBe(1);
        expect(attackOf(res.state, 'player_1', 'fb')).toBe(3); // 2 base + 1 stack, from its own damage
    });

    it('stacks once per independent damage event (AoE hitting two minions grants two stacks)', () => {
        const state = makeState({
            seed: 'froth-aoe', mana: { player_1: 5, player_2: 0 },
            hand: { player_1: [handCard('fb', 'frothing_berserker'), handCard('ae', 'arcane_explosion')], player_2: [] },
            battlefield: { player_1: [], player_2: [boardMinion('e1', 'oasis_snapjaw'), boardMinion('e2', 'oasis_snapjaw')] },
        });

        const summoned = play(state, { cardId: 'fb' }).state;
        const after = play(summoned, { cardId: 'ae' }).state; // 1 dmg to each of two enemy minions
        expect(attackOf(after, 'player_1', 'fb')).toBe(4); // 2 base + 2 stacks (one per minion hit)
        // Two distinct modifier instances, not one clobbered id.
        expect(after.effects!.filter(e => e.kind === 'modifier' && e.key === 'frothing_stack')).toHaveLength(2);
    });

    it('does not trigger on a Divine-Shield-absorbed hit (no damageTaken residue)', () => {
        const shielded = boardMinion('sh', 'river_crocolisk'); // 2/3
        const state = makeState({
            seed: 'froth-shield', mana: { player_1: 7, player_2: 0 },
            hand: { player_1: [handCard('fb', 'frothing_berserker'), handCard('fire', 'fireball')], player_2: [] },
            battlefield: { player_1: [], player_2: [shielded] },
        });
        state.effects = [shieldEffect('sh')];

        const summoned = play(state, { cardId: 'fb' }).state;
        const after = play(summoned, { cardId: 'fire', targetId: 'sh' }).state; // absorbed by shield
        expect(attackOf(after, 'player_1', 'fb')).toBe(2); // no stack gained
    });

    it('does not trigger on healing — only real damage stacks', () => {
        const state = makeState({
            seed: 'froth-heal', mana: { player_1: 7, player_2: 0 },
            hand: { player_1: [handCard('fb', 'frothing_berserker'), handCard('hl', 'holy_light')], player_2: [] },
        });
        state.counters.hero_power.player_1 = 'fireblast';

        // Summon, Fireblast itself (1 dmg → +1 stack), then heal it back up.
        const summoned = play(state, { cardId: 'fb' }).state;
        const hurt = dispatch(hearthstoneDsl, summoned, { type: 'USE_HERO_POWER', playerId: 'player_1', payload: { targetId: 'fb' } }).state;
        expect(attackOf(hurt, 'player_1', 'fb')).toBe(3); // +1 from the fireblast damage

        const healed = play(hurt, { cardId: 'hl', targetId: 'fb' }).state; // Holy Light restores 6
        expect(healed.fields.battlefield.player_1!.find(m => m.id === 'fb')!.counters!.damageTaken).toBe(0);
        expect(attackOf(healed, 'player_1', 'fb')).toBe(3); // heal added no stack — still just the one
    });

    it('is a permanent buff that survives a turn change', () => {
        const state = makeState({
            seed: 'froth-perm', mana: { player_1: 7, player_2: 0 },
            hand: { player_1: [handCard('fb', 'frothing_berserker'), handCard('fire', 'fireball')], player_2: [] },
            battlefield: { player_1: [], player_2: [boardMinion('victim', 'oasis_snapjaw')] },
        });
        const summoned = play(state, { cardId: 'fb' }).state;
        const buffed = play(summoned, { cardId: 'fire', targetId: 'victim' }).state;
        expect(attackOf(buffed, 'player_1', 'fb')).toBe(3);

        const afterTurns = dispatch(hearthstoneDsl, buffed, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' }).state;
        expect(attackOf(afterTurns, 'player_1', 'fb')).toBe(3); // stack still applies
    });

    it('sweeps the trigger when the Berserker leaves play', () => {
        const state = makeState({
            seed: 'froth-death', mana: { player_1: 7, player_2: 0 },
            hand: { player_1: [handCard('fb', 'frothing_berserker'), handCard('fire', 'fireball')], player_2: [] },
        });
        const summoned = play(state, { cardId: 'fb' }).state;
        expect(summoned.effects!.filter(e => e.kind === 'trigger')).toHaveLength(1);

        // Fireball the Berserker itself (6 dmg to a 2/4) → it dies → trigger swept.
        const dead = play(summoned, { cardId: 'fire', targetId: 'fb' }).state;
        expect(dead.fields.battlefield.player_1!.some(m => m.id === 'fb')).toBe(false);
        expect(dead.effects!.filter(e => e.kind === 'trigger')).toHaveLength(0);
    });
});

// ─── Divine Shield as a replacement effect ──────────────────────────────────────

describe('Divine Shield (replacement effect)', () => {
    const declareAttack = (state: HState, attackerId: string, defenderId: string, playerId = 'player_1') =>
        dispatch(hearthstoneDsl, state, { type: 'DECLARE_ATTACK', playerId, payload: { attackerId, defenderId } });

    it('Scarlet Crusader enters with a Divine Shield (auto-registered on summon)', () => {
        const state = makeState({ seed: 'sc', mana: { player_1: 3, player_2: 0 },
            hand: { player_1: [handCard('sc', 'scarlet_crusader')], player_2: [] } });
        const res = play(state, { cardId: 'sc' });
        expect(res.error).toBeUndefined();
        expect(isShielded(res.state, 'sc')).toBe(true);
        expect(res.delta.some(d => d.type === 'ADD_EFFECT')).toBe(true); // client animates shield on
    });

    it('absorbs a combat hit while the attack + shield-pop + counter-attack all produce deltas', () => {
        const attacker = boardMinion('att', 'oasis_snapjaw');  // 2/7
        const crusader = boardMinion('cru', 'scarlet_crusader'); // 3/1 + shield
        const state = makeState({ seed: 'dscombat',
            battlefield: { player_1: [attacker], player_2: [crusader] } });
        state.effects = [shieldEffect('cru', 'scarlet_crusader')];

        const res = declareAttack(state, 'att', 'cru');
        expect(res.error).toBeUndefined();

        // (1) the attack still animates, (2) the shield pop is an explicit delta.
        expect(res.delta.some(d => d.type === 'DECLARE_ATTACK')).toBe(true);
        expect(res.delta.some(d => d.type === 'REMOVE_EFFECT' && d.payload?.instanceId === 'divine_shield_cru')).toBe(true);

        // The Crusader took no damage (shield ate it) and lost its shield…
        const cru = res.state.fields.battlefield.player_2!.find(m => m.id === 'cru')!;
        expect(cru.counters!.damageTaken).toBe(0);
        expect(isShielded(res.state, 'cru')).toBe(false);
        // …but combat is otherwise normal: the attacker took the 3 counter-damage.
        expect(res.state.fields.battlefield.player_1!.find(m => m.id === 'att')!.counters!.damageTaken).toBe(3);
    });
});

// ─── Water Elemental & Freeze (source-attributed DAMAGE_DEALT trigger) ──────────

describe('Water Elemental and freeze', () => {
    const declareAttack = (state: HState, attackerId: string, defenderId: string, playerId = 'player_1') =>
        dispatch(hearthstoneDsl, state, { type: 'DECLARE_ATTACK', playerId, payload: { attackerId, defenderId } });

    // Water Elemental's trigger, as auto-registration would produce it (boardMinion bypasses resolvePlay).
    const waterTrigger = (id: string): Effect => ({
        instanceId: `water_freeze_${id}`, sourceInstanceId: id, sourceTemplateId: 'water_elemental',
        kind: 'trigger', key: 'water_freeze', order: 0,
    });

    it('freezes a minion it damages in combat, via the source-attributed DAMAGE_DEALT', () => {
        const we = boardMinion('we', 'water_elemental'); // 3/6
        const enemy = boardMinion('e', 'oasis_snapjaw');  // 2/7
        const state = makeState({ seed: 'we', battlefield: { player_1: [we], player_2: [enemy] } });
        state.effects = [waterTrigger('we')];

        const res = declareAttack(state, 'we', 'e');
        expect(res.error).toBeUndefined();

        const frozen = res.state.fields.battlefield.player_2!.find(m => m.id === 'e')!;
        expect(frozen.counters!.damageTaken).toBe(3); // took WE's 3
        expect(frozen.counters!.frozen).toBe(true);   // …and was frozen by it

        // WE took the counter-damage but is NOT frozen (it isn't its own damage source's target).
        const weAfter = res.state.fields.battlefield.player_1!.find(m => m.id === 'we')!;
        expect(weAfter.counters!.damageTaken).toBe(2);
        expect(weAfter.counters!.frozen).toBeFalsy();
    });

    it('a frozen minion cannot attack', () => {
        const fz = boardMinion('fz', 'oasis_snapjaw');
        fz.counters!.frozen = true;
        const state = makeState({ seed: 'fz-attack',
            battlefield: { player_1: [fz], player_2: [boardMinion('t', 'wisp')] } });
        expect(declareAttack(state, 'fz', 't').error).toMatch(/frozen/);
    });

    it("thaws at its controller's next start-of-turn once the freeze has been spent", () => {
        const fz = boardMinion('fz', 'oasis_snapjaw');
        fz.counters!.frozen = true; // frozenThisTurn falsy → freeze already spent a turn
        const state = makeState({ seed: 'thaw', battlefield: { player_1: [fz], player_2: [] } });

        // player_1 ends turn → player_2's start-of-turn (does not touch player_1's minion).
        const s1 = dispatch(hearthstoneDsl, state, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' }).state;
        expect(s1.fields.battlefield.player_1!.find(m => m.id === 'fz')!.counters!.frozen).toBe(true);
        // player_2 ends turn → player_1's start-of-turn thaws its frozen minion.
        const s2 = dispatch(hearthstoneDsl, s1, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_2' }).state;
        expect(s2.fields.battlefield.player_1!.find(m => m.id === 'fz')!.counters!.frozen).toBe(false);
    });

    it('a freshly frozen minion stays frozen through its next turn (misses an attack) before thawing', () => {
        const fz = boardMinion('fz', 'oasis_snapjaw');
        fz.counters!.frozen = true;
        fz.counters!.frozenThisTurn = true; // as FREEZE_TARGET stamps it (e.g. attacking into a Water Elemental)
        const state = makeState({ seed: 'thaw2', battlefield: { player_1: [fz], player_2: [] } });

        // player_1's next start-of-turn: the freeze is now spent (flag cleared), but the
        // minion is still frozen — so it misses this turn's attack.
        const s1 = dispatch(hearthstoneDsl, state, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' }).state;
        const s2 = dispatch(hearthstoneDsl, s1, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_2' }).state;
        const m2 = s2.fields.battlefield.player_1!.find(m => m.id === 'fz')!;
        expect(m2.counters!.frozen).toBe(true);
        expect(m2.counters!.frozenThisTurn).toBe(false);

        // One more round to player_1's turn → thaws.
        const s3 = dispatch(hearthstoneDsl, s2, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' }).state;
        const s4 = dispatch(hearthstoneDsl, s3, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_2' }).state;
        expect(s4.fields.battlefield.player_1!.find(m => m.id === 'fz')!.counters!.frozen).toBe(false);
    });

    it('freezes the enemy hero too (Water Elemental to the face), and the hero cannot attack while frozen', () => {
        const we = boardMinion('we', 'water_elemental'); // 3/6
        const state = makeState({ seed: 'we-face', battlefield: { player_1: [we], player_2: [] } });
        state.effects = [waterTrigger('we')];
        // Give player_2 a weapon so the hero *could* otherwise attack.
        state.fields.weapon.player_2 = [{ id: 'wpn', entityId: 'lights_justice', name: "Light's Justice", cost: 1, type: 'weapon', counters: { damageTaken: 0, attacksThisTurn: 0, summoningSickness: false, durability: 4 } }];

        const res = declareAttack(state, 'we', 'hero_player_2');
        expect(res.error).toBeUndefined();
        expect(res.state.counters.hero_frozen.player_2).toBe(true);
        expect(res.state.counters.hero_frozen_this_turn.player_2).toBe(true);

        // On player_2's turn the frozen hero cannot attack with its weapon.
        const p2turn = dispatch(hearthstoneDsl, res.state, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' }).state;
        expect(declareAttack(p2turn, 'hero_player_2', 'hero_player_1', 'player_2').error).toMatch(/frozen/);
    });
});

// ─── Per-player setup config (hero powers via onSetup) ─────────────────────────

describe('game setup (setupConfig channel)', () => {
    it('assigns hero powers through the engine setup-config channel, read in onSetup', () => {
        const setup = createHearthstoneGame({
            seed: 'setup',
            decks: { player_1: ['wisp', 'wisp', 'wisp', 'wisp'], player_2: ['wisp', 'wisp', 'wisp', 'wisp', 'wisp'] },
            heroPowers: { player_1: 'fireblast', player_2: 'reinforce' },
        });
        expect(setup.state.counters.hero_power.player_1).toBe('fireblast');
        expect(setup.state.counters.hero_power.player_2).toBe('reinforce');
        // Setup input never rides the state — it reaches onSetup only as an
        // argument, so no turnState key exists to leak or clean up.
        expect('setupConfig' in setup.state.turnState).toBe(false);
    });

    it('leaves hero powers empty when none are configured', () => {
        const setup = createHearthstoneGame({
            seed: 'setup2',
            decks: { player_1: ['wisp', 'wisp', 'wisp', 'wisp'], player_2: ['wisp', 'wisp', 'wisp', 'wisp', 'wisp'] },
        });
        expect(setup.state.counters.hero_power.player_1).toBe('');
        expect(setup.state.counters.hero_power.player_2).toBe('');
    });
});

// ─── Board position & targeted battlecries ─────────────────────────────────────

describe('minion board position (PLAY_CARD payload.position)', () => {
    const board = () => makeState({
        seed: 'pos',
        hand: { player_1: [handCard('newguy', 'wisp')], player_2: [] },
        battlefield: { player_1: [boardMinion('left', 'river_crocolisk'), boardMinion('right', 'bloodfen_raptor')], player_2: [] },
    });

    it('a chosen position summons BETWEEN existing minions; omitted appends', () => {
        const between = play(board(), { cardId: 'newguy', position: 1 }).state;
        expect(between.fields.battlefield.player_1!.map(c => c.id)).toEqual(['left', 'newguy', 'right']);

        const appended = play(board(), { cardId: 'newguy' }).state;
        expect(appended.fields.battlefield.player_1!.map(c => c.id)).toEqual(['left', 'right', 'newguy']);
    });

    it('rejects out-of-range and non-integer positions', () => {
        expect(play(board(), { cardId: 'newguy', position: 7 }).error).toMatch(/Invalid position/i);
        expect(play(board(), { cardId: 'newguy', position: -1 }).error).toMatch(/Invalid position/i);
        expect(play(board(), { cardId: 'newguy', position: 0.5 }).error).toMatch(/Invalid position/i);
    });
});

describe('targeted battlecries require a player-chosen target', () => {
    it('Ironforge Rifleman: enumeration offers per-character plays; the chosen target is hit', () => {
        const s = makeState({
            seed: 'rifle',
            hand: { player_1: [handCard('rifle', 'ironforge_rifleman')], player_2: [] },
            battlefield: { player_1: [], player_2: [boardMinion('croc', 'river_crocolisk')] },
        });

        // Offers are per-character (the play is targeted), not a single default.
        const offers = availableActions(hearthstoneDsl, s, 'player_1')
            .filter(a => a.type === 'PLAY_CARD' && a.payload?.cardId === 'rifle');
        const offered = offers.map(o => o.payload!.targetId);
        expect(offered).toContain('croc');
        expect(offered).toContain('hero_player_2');
        expect(offered).not.toContain(undefined); // no untargeted default play

        // A targetless play is rejected — the choice belongs to the player.
        expect(play(s, { cardId: 'rifle' }).error).toMatch(/requires a target/i);

        // The chosen minion takes the hit, not the enemy face.
        const hit = play(s, { cardId: 'rifle', targetId: 'croc' }).state;
        expect(hit.fields.battlefield.player_2![0]!.counters!.damageTaken).toBe(1);
        expect(hit.counters.health.player_2).toBe(30);
    });
});

// ─── Full-game simulation (deterministic golden) ────────────────────────────────
// Locks the exact outcome of a fixed Mage-vs-Paladin game. Because the engine is
// pure and seeded, the whole trajectory is deterministic — so an unintended change
// to any mechanic (damage routing, freeze, triggers, divine shield, …) that shifts
// how the game plays out is caught here. If a rules change *intentionally* alters
// play, update these golden values in the same commit.
describe('full-game simulation (deterministic golden — seed "demo-1")', () => {
    const run = () => simulateGame({
        seed: 'demo-1',
        decks: { player_1: MAGE_DECK, player_2: PALADIN_DECK },
        heroPowers: { player_1: 'fireblast', player_2: 'reinforce' },
    });

    it('reaches the known terminal state (winner, turn count, final health)', () => {
        const res = run();
        expect(res.winner).toBe('player_1');
        expect(res.turns).toBe(11);
        expect(res.finalState.counters.game_over).toBe(true);
        expect(res.finalState.counters.health.player_1).toBe(14);
        expect(res.finalState.counters.health.player_2).toBe(0);
    });

    it('produces the exact same action trajectory (delta-length canary)', () => {
        // A change in delta length means the action sequence changed even if the
        // winner/turns/health did not. Update deliberately when mechanics change.
        // (423 → 421 when deck hydration moved into onSetup: the two
        // DECK_HYDRATED setup entries are gone — setup is an unlogged pure
        // transform; gameplay trajectory bit-identical, outcomes unchanged.)
        // (434 → 423 when mulligans moved onto the shared pending-choice
        // machinery: the per-turn mulligan phase marker is gone; outcomes
        // unchanged. 419 → 434 had added the pregame decisions.)
        // (441 → 419 in the 2026-07 repo review: hero damage now emits one
        // relative counter write instead of two absolute ones per unarmored hit.)
        expect(run().delta).toHaveLength(421);
    });
});

// ─── Board capacity, id minting, and dead-target fizzles (review fixes) ─────────

describe('board capacity', () => {
    it('rejects playing a minion onto a full board', () => {
        const board = Array.from({ length: 7 }, (_, i) => boardMinion(`m${i}`, 'wisp'));
        const state = makeState({ seed: 'full-board', mana: { player_1: 10, player_2: 0 },
            hand: { player_1: [handCard('w', 'wisp')], player_2: [] },
            battlefield: { player_1: board, player_2: [] } });

        const res = play(state, { cardId: 'w' });
        expect(res.error).toMatch(/board is full/i);
        expect(res.state.fields.battlefield.player_1).toHaveLength(7); // nothing snuck on
    });
});

describe('effect id minting (entity_seq)', () => {
    it('mints collision-safe modifier ids even after sweeps shrink the effect store', () => {
        // A dangling modifier that the first cast's settle sweeps away, shrinking
        // state.effects back to its pre-cast length — the exact condition under
        // which the old effects.length-based ids collided (REMOVE_EFFECT would
        // then eat both buffs at once).
        const dangling: Effect = {
            instanceId: 'dangling', sourceInstanceId: 'ghost', sourceTemplateId: 'blessing_of_might',
            kind: 'modifier', key: 'blessing_of_might_buff', order: 20, targetId: 'ghost',
        };
        const state = makeState({ seed: 'seq-mint', mana: { player_1: 2, player_2: 0 },
            hand: { player_1: [handCard('b1', 'blessing_of_might'), handCard('b2', 'blessing_of_might')], player_2: [] },
            battlefield: { player_1: [boardMinion('m1', 'oasis_snapjaw')], player_2: [] } });
        state.effects = [dangling];

        const s1 = play(state, { cardId: 'b1', targetId: 'm1' }).state;
        expect(s1.effects!.map(e => e.instanceId)).not.toContain('dangling'); // swept

        const s2 = dispatch(hearthstoneDsl, s1,
            { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'b2', targetId: 'm1' } }).state;

        const ids = s2.effects!.filter(e => e.key === 'blessing_of_might_buff').map(e => e.instanceId);
        expect(ids).toHaveLength(2);
        expect(new Set(ids).size).toBe(2); // distinct — length-based minting collided here
        expect(calculateAttack(s2, s2.fields.battlefield.player_1![0]!)).toBe(8); // 2 base + 3 + 3
    });
});

describe('damage to out-of-play targets', () => {
    it('fizzles instead of mutating an entity that already left play', () => {
        const corpse = boardMinion('corpse', 'wisp');
        const state = makeState({ seed: 'corpse' });
        state.fields.graveyard.player_2 = [corpse]; // findEntity still sees it here

        expect(applyDamage(hearthstoneDsl, state, 'corpse', 3)).toEqual([]);
    });
});

// ─── Repo-review fixes: the simultaneity law + effect liveness ──────────────────

describe('the simultaneity law — draws chain instead of running as siblings', () => {
    it('Arcane Intellect draws TWO different cards (was: both draws read the same top card)', () => {
        const state = makeState({ seed: 'ai-two', mana: { player_1: 3, player_2: 0 },
            hand: { player_1: [handCard('ai', 'arcane_intellect')], player_2: [] } });
        state.fields.deck.player_1 = [handCard('d1', 'wisp'), handCard('d2', 'wisp'), handCard('d3', 'wisp')];

        const res = dispatch(hearthstoneDsl, state, { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'ai' } });
        expect(res.error).toBeUndefined();
        expect(res.state.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd2']);
        expect(res.state.fields.deck.player_1).toHaveLength(1);
    });

    it('an empty-deck draw-2 escalates fatigue WITHIN the batch, and both hero hits stack', () => {
        const state = makeState({ seed: 'ai-fatigue', mana: { player_1: 3, player_2: 0 },
            hand: { player_1: [handCard('ai', 'arcane_intellect')], player_2: [] } });

        const res = dispatch(hearthstoneDsl, state, { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'ai' } });
        expect(res.error).toBeUndefined();
        // The chain makes the second draw see the first one's fatigue write:
        // hits of 1 then 2, both landing (relative health math, no last-writer-wins).
        expect(res.state.counters.fatigue.player_1).toBe(2);
        expect(res.state.counters.health.player_1).toBe(27); // 30 - (1 + 2)
    });
});

describe('effect lifetimes — liveness zones sweep effects of dead entities', () => {
    it("Polymorph removes a shielded minion — its Divine Shield row is swept, not leaked", () => {
        const state = makeState({ seed: 'leak-shield', mana: { player_1: 4, player_2: 0 },
            hand: { player_1: [handCard('poly', 'polymorph')], player_2: [] },
            battlefield: { player_1: [], player_2: [boardMinion('sc', 'scarlet_crusader')] } });
        state.effects = [shieldEffect('sc', 'scarlet_crusader')];

        const res = dispatch(hearthstoneDsl, state, { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'poly', targetId: 'sc' } });
        expect(res.error).toBeUndefined();
        expect(res.state.effects!.some(e => e.key === 'divine_shield')).toBe(false);
    });

    it("a dead Frothing Berserker's accumulated stack modifiers are swept with it", () => {
        const state = makeState({ seed: 'leak-frothing', mana: { player_1: 4, player_2: 0 },
            hand: { player_1: [handCard('fb', 'fireball')], player_2: [] },
            battlefield: { player_1: [], player_2: [boardMinion('froth', 'frothing_berserker')] } });
        state.effects = [{
            instanceId: 'frothing_stack_froth_0', sourceInstanceId: 'froth', sourceTemplateId: 'frothing_berserker',
            kind: 'modifier', key: 'frothing_stack', order: 0, targetId: 'froth',
        }];

        const res = dispatch(hearthstoneDsl, state, { type: 'PLAY_CARD', playerId: 'player_1', payload: { cardId: 'fb', targetId: 'froth' } });
        expect(res.error).toBeUndefined();
        expect(res.state.fields.graveyard.player_2!.some(c => c.id === 'froth')).toBe(true);
        expect(res.state.effects).toHaveLength(0); // modifier swept — the graveyard is not a live zone
    });
});

// ─── Pregame mulligan (shared pending-choice machinery) ─────────────────────
describe('Hearthstone mulligan', () => {
    /** A fresh settled game with both opening mulligan choices pending. */
    function pregame(seed = 'hs-mull') {
        const filler = Array(15).fill('river_crocolisk');
        const raw = createGameState<HSCounters, HSFields, HSCardDef, HSEntityDef>(
            hearthstoneDsl, seed, 2,
            { player_1: { decks: { main: [...filler] } }, player_2: { decks: { main: [...filler] } } },
        );
        return settleState(hearthstoneDsl, raw).state;
    }
    const answer = (s: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, replace: string[], pid?: string) => {
        const c = s.fields.pending_choices[0]!;
        return dispatch(hearthstoneDsl, s, {
            type: 'SUBMIT_CHOICE', playerId: pid ?? ((c.counters as unknown as Record<string, unknown>).chooser as string),
            payload: { choiceId: c.id, answer: { replace } },
        });
    };

    it('the turn does not begin until both players resolve their mulligan', () => {
        const s0 = pregame();
        expect(s0.fields.pending_choices).toHaveLength(2);
        expect(s0.fields.pending_choices.every(c => c.entityId === 'mulligan')).toBe(true);

        // Setup has NOT started turn 1: no mana, no turn draw — P1 mulligans
        // from their true 3-card opener, and the game rests at the engine's
        // reserved 'setup' phase, outside any turn.
        expect(s0.turnState.phaseId).toBe('setup');
        expect(s0.counters.max_mana.player_1).toBe(0);
        expect(s0.fields.hand.player_1).toHaveLength(3);

        // The shared choice freeze rejects ordinary play — no special pregame guard.
        const r = dispatch(hearthstoneDsl, s0, { type: 'HEARTHSTONE_END_TURN', playerId: 'player_1' });
        expect(r.error).toMatch(/Waiting/);

        const s1 = answer(s0, []).state;
        expect(s1.fields.pending_choices).toHaveLength(1);
        expect(s1.counters.max_mana.player_1).toBe(0); // still pregame

        // The LAST answer begins turn 1: mana, the turn draw, then main.
        const s2 = answer(s1, []).state;
        expect(s2.fields.pending_choices).toHaveLength(0);
        expect(s2.turnState.phaseId).toBe('main');
        expect(s2.counters.max_mana.player_1).toBe(1);
        expect(s2.fields.hand.player_1).toHaveLength(4); // 3 kept + turn draw
    });

    it('mulligans are simultaneous: either player may answer first, own choices only', () => {
        const s0 = pregame();
        const byChooser = (st: GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>, pid: string) =>
            st.fields.pending_choices.find(c => (c.counters as unknown as Record<string, unknown>).chooser === pid)!;

        // P2 answers first, naming their own (non-head, concurrent) choice.
        const p2c = byChooser(s0, 'player_2');
        const r = dispatch(hearthstoneDsl, s0, {
            type: 'SUBMIT_CHOICE', playerId: 'player_2',
            payload: { choiceId: p2c.id, answer: { replace: [] } },
        });
        expect(r.error).toBeUndefined();
        expect(r.state.fields.pending_choices).toHaveLength(1);
        // …but never someone ELSE's choice.
        const p1c = byChooser(r.state, 'player_1');
        const bad = dispatch(hearthstoneDsl, r.state, {
            type: 'SUBMIT_CHOICE', playerId: 'player_2',
            payload: { choiceId: p1c.id, answer: { replace: [] } },
        });
        expect(bad.error).toMatch(/decision, not/);
        // The turn still waits on P1.
        expect(r.state.counters.max_mana.player_1).toBe(0);
    });

    it('replaces the named cards: shuffled back, same number redrawn, hand size preserved', () => {
        const s0 = pregame();
        const hand = s0.fields.hand.player_1!;
        const deckBefore = s0.fields.deck.player_1!.length;
        const tossed = [hand[0]!.id, hand[1]!.id];

        const s1 = answer(s0, tossed).state;
        const handAfter = s1.fields.hand.player_1!;
        expect(handAfter).toHaveLength(hand.length);
        expect(s1.fields.deck.player_1!).toHaveLength(deckBefore);
        for (const id of tossed) {
            expect(handAfter.some(c => c.id === id) || s1.fields.deck.player_1!.some(c => c.id === id)).toBe(true);
        }
    });

    it('rejects replacing The Coin, unknown cards, and malformed answers', () => {
        const s0 = pregame();
        const s1 = answer(s0, []).state; // p1 keeps; p2's choice is now head
        const coin = s1.fields.hand.player_2!.find(c => c.entityId === 'the_coin')!;
        expect(answer(s1, [coin.id]).error).toMatch(/Coin/);
        expect(answer(s1, ['nonsense']).error).toMatch(/not in your hand/);
        const bad = dispatch(hearthstoneDsl, s1, {
            type: 'SUBMIT_CHOICE', playerId: 'player_2',
            payload: { choiceId: s1.fields.pending_choices[0]!.id, answer: {} },
        });
        expect(bad.error).toMatch(/replace: string/);
    });
});
