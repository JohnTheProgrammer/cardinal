// ─── Pioneer Mono-Red Prowess — batch B (real mechanics) ─────────────────────
// Tests authored from the oracle text, independently of the implementations.
import { mtgCard, makeState, act, drainStack, readyCreature, MtgCardInstance, calculatePower, calculateToughness, isCreatureNow, currentSubtypes } from './harness.js';

const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('Mutavault — {1}: becomes a 2/2 creature until end of turn', () => {
    it('animates into a creature land with 2/2 stats', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [artifact('vault', 'mutavault', {})], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'vault', abilityKey: 'animate' }).state;
        s = drainStack(s);
        const vault = s.fields.battlefield.player_1!.find(c => c.id === 'vault')!;
        expect(isCreatureNow(s, vault)).toBe(true);
        expect(calculatePower(s, vault)).toBe(2);
        expect(calculateToughness(s, vault)).toBe(2);
        expect(currentSubtypes(s, vault)).toContain('Shapeshifter');
    });
});

describe('Sokenzan — Channel: two hasty 1/1 colorless Spirits, legendary discount', () => {
    it('channels from hand for {3}{R}; the Spirits arrive attack-ready', () => {
        let s = makeState({
            floating: { player_1: 'CCCR', player_2: '' },
            hand: { player_1: [mtgCard('sok', 'sokenzan_crucible_of_defiance')], player_2: [] },
        });
        s = act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'sok' }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('sok'); // discard is the cost
        s = drainStack(s);
        const spirits = s.fields.battlefield.player_1!.filter(c => c.entityId === 'spirit_wst_token');
        expect(spirits).toHaveLength(2);
        for (const sp of spirits) expect(sp.counters?.summoningSickness).toBe(false); // "gain haste"
    });

    it('costs {1} less per legendary creature you control', () => {
        let s = makeState({
            floating: { player_1: 'CCR', player_2: '' }, // {2}{R} — only legal with the discount
            hand: { player_1: [mtgCard('sok', 'sokenzan_crucible_of_defiance')], player_2: [] },
            battlefield: { player_1: [readyCreature('ade', 'adeline')], player_2: [] }, // Legendary creature
        });
        const r = act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'sok' });
        expect(r.error).toBeUndefined();
    });
});

describe('Ramunap Ruins — pain {R}, and the Desert-sacrifice burn', () => {
    it('{T}, pay 1 life: adds {R}', () => {
        let s = makeState({ battlefield: { player_1: [artifact('ruins', 'ramunap_ruins', {})], player_2: [] } });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ruins', abilityKey: 'r' }).state;
        expect(s.counters.floating_mana.player_1).toBe('R');
        expect(s.counters.health.player_1).toBe(19);
    });

    it('the burn ability sacrifices a Desert (itself) and hits each opponent for 2', () => {
        let s = makeState({
            floating: { player_1: 'CCRR', player_2: '' },
            battlefield: { player_1: [artifact('ruins', 'ramunap_ruins', {})], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', {
            sourceId: 'ruins', abilityKey: 'burn', payment: { sacrifice: ['ruins'] },
        });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.counters.health.player_2).toBe(18);
        expect(s.counters.health.player_1).toBe(20); // opponents only
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('ruins');
    });
});

describe('Soul-Scar Mage — noncombat damage to their creatures becomes -1/-1 counters', () => {
    it('shock on an opposing 1/4 lands as two -1/-1 counters instead of damage', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('mage', 'soul_scar_mage'), mtgCard('sh', 'shock')], player_2: [] },
            battlefield: { player_2: [readyCreature('liz', 'magebane_lizard')], player_1: [] },
        });
        // The mage must ENTER for its replacement row to register.
        let rc = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mage' });
        if (rc.error) throw new Error(rc.error);
        s = drainStack(rc.state);
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['liz'] });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        const liz = s.fields.battlefield.player_2!.find(c => c.id === 'liz')!;
        expect(liz.counters?.plus1).toBe(-2);           // counters, not damage
        expect(calculateToughness(s, liz)).toBe(2);      // 4 - 2, permanently
    });

    it("your OWN creatures still take ordinary damage (replacement is opponents-only)", () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('sh', 'shock')], player_2: [] },
            battlefield: { player_1: [readyCreature('mage', 'soul_scar_mage'), readyCreature('liz', 'magebane_lizard')], player_2: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['liz'] });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        const liz = s.fields.battlefield.player_1!.find(c => c.id === 'liz')!;
        expect(liz.counters?.plus1 ?? 0).toBe(0);
    });
});

describe('Sunspine Lynx — ETB burn by nonbasic count; players cannot gain life', () => {
    it('enters and burns each player for their nonbasic land count', () => {
        let s = makeState({
            floating: { player_1: 'CCRR', player_2: '' },
            hand: { player_1: [mtgCard('lynx', 'sunspine_lynx')], player_2: [] },
            battlefield: {
                player_1: [artifact('brush', 'brushland', {})],                       // 1 nonbasic
                player_2: [artifact('tun', 'tundra', {}), artifact('isl', 'island', {})], // 1 nonbasic + 1 basic
            },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'lynx' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.counters.health.player_1).toBe(19);
        expect(s.counters.health.player_2).toBe(19);
    });

    it('while on the battlefield, Zuran Orb gains no life', () => {
        let s = makeState({
            battlefield: {
                player_1: [readyCreature('lynx', 'sunspine_lynx')],
                player_2: [artifact('orb', 'zuran_orb', {}), artifact('isl', 'island', {})],
            },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const r = act(s, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'orb', abilityKey: 'gain', payment: { sacrifice: ['isl'] } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.counters.health.player_2).toBe(20); // no life gained
    });
});

describe('Weathered Runestone — hidden-zone lockdown', () => {
    it("blocks Lurrus's graveyard recast", () => {
        let s = makeState({
            floating: { player_2: 'CC', player_1: '' },
            battlefield: {
                player_1: [artifact('stone', 'weathered_runestone', {})],
                player_2: [readyCreature('lur', 'lurrus_of_the_dream_den')],
            },
            graveyard: { player_2: [mtgCard('bear', 'grizzly_bears')], player_1: [] },
            activePlayerId: 'player_2', priority: 'player_2',
        });
        const r = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bear', method: 'dreamden' });
        expect(r.error).toContain('cannot be cast from your graveyard');
    });

    it('voids reanimation entry: Animate Dead resolves but the creature stays put', () => {
        let s = makeState({
            floating: { player_2: 'CB', player_1: '' },
            hand: { player_2: [mtgCard('ad', 'animate_dead')], player_1: [] },
            battlefield: { player_1: [artifact('stone', 'weathered_runestone', {})], player_2: [] },
            graveyard: { player_2: [mtgCard('bear', 'grizzly_bears')], player_1: [] },
            activePlayerId: 'player_2', priority: 'player_2',
        });
        const r = act(s, 'CAST_SPELL', 'player_2', { cardId: 'ad', targets: ['bear'] });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('bear'); // never entered
        expect(s.fields.battlefield.player_2!.map(c => c.id)).not.toContain('bear');
    });
});
