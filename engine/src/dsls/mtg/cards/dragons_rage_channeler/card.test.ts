// Per-card oracle test for Dragon's Rage Channeler: surveil 1 on each
// noncreature cast, and a delirium static (+2/+2, flying, attacks-each-combat
// while 4+ card types sit in your graveyard). Shared driver from the harness.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, calculatePower, calculateToughness, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

// Four distinct card types in a graveyard: instant, land, creature, artifact.
const fourTypes = () => [mtgCard('g1', 'shock'), mtgCard('g2', 'island'), mtgCard('g3', 'sheoldred'), mtgCard('g4', 'sol_ring')];
const trigRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'dragons_rage_channeler', key: 'spellslinger', kind: 'trigger', order: 0 });
const drc = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'drc')! as MtgCardInstance;

describe("Dragon's Rage Channeler", () => {
    it('delirium: 4+ graveyard card types give +2/+2, flying, and attacks-each-combat; below four grants nothing', () => {
        // Cast it (real entry) so the delirium static registers.
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            graveyard: { player_1: fourTypes(), player_2: [] },
            hand: { player_1: [mtgCard('drc', 'dragons_rage_channeler')], player_2: [] },
        });
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'drc' }).state);
        expect(calculatePower(s, drc(s))).toBe(3);      // 1 + 2
        expect(calculateToughness(s, drc(s))).toBe(3);  // 1 + 2
        expect(hasKeyword(s, drc(s), 'flying')).toBe(true);
        expect(hasKeyword(s, drc(s), 'mustAttack')).toBe(true);

        // Drop to three card types → delirium off.
        s = { ...s, fields: { ...s.fields, graveyard: { ...s.fields.graveyard,
            player_1: s.fields.graveyard.player_1!.filter(c => c.id !== 'g4') } } } as MState;
        expect(calculatePower(s, drc(s))).toBe(1);
        expect(hasKeyword(s, drc(s), 'flying')).toBe(false);
        expect(hasKeyword(s, drc(s), 'mustAttack')).toBe(false);
    });

    it('surveil 1 on a noncreature cast: the top card can be binned to the graveyard', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            deck: { player_1: [mtgCard('top', 'island'), mtgCard('next', 'mountain')], player_2: [] },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [readyCreature('drc', 'dragons_rage_channeler')], player_2: [readyCreature('dummy', 'llanowar_elves')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('spellslinger_drc', 'drc')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['dummy'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        // The spellslinger trigger sits above the bolt; resolve just it → surveil.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const surveil = s.fields.pending_choices.find(c => c.entityId === 'surveil_bin')!;
        expect(surveil).toBeDefined();

        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { bin: ['top'], top: [] } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'top')).toBe(true); // binned
        expect(s.fields.deck.player_1![0]!.id).toBe('next');
    });

    it('surveil 1 on a noncreature cast: the top card can be kept on top', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            deck: { player_1: [mtgCard('top', 'island'), mtgCard('next', 'mountain')], player_2: [] },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [readyCreature('drc', 'dragons_rage_channeler')], player_2: [readyCreature('dummy', 'llanowar_elves')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('spellslinger_drc', 'drc')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['dummy'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { bin: [], top: ['top'] } }).state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'top')).toBe(false);
        expect(s.fields.deck.player_1![0]!.id).toBe('top'); // stays on top
    });

    it('does NOT surveil when the cast spell is a creature', () => {
        let s = makeState({
            floating: { player_1: 'G', player_2: '' },
            deck: { player_1: [mtgCard('top', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('elf', 'llanowar_elves')], player_2: [] },
            battlefield: { player_1: [readyCreature('drc', 'dragons_rage_channeler')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('spellslinger_drc', 'drc')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'elf' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.pending_choices.some(c => c.entityId === 'surveil_bin')).toBe(false);
    });

    it('BATCHED: two Channelers each surveil on one noncreature cast (two firings, one event)', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            deck: { player_1: [mtgCard('top', 'island'), mtgCard('n1', 'mountain')], player_2: [] },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [readyCreature('drc', 'dragons_rage_channeler'), readyCreature('drc2', 'dragons_rage_channeler')], player_2: [readyCreature('dummy', 'llanowar_elves')] },
        });
        s = { ...s, effects: [...(s.effects ?? []),
            trigRow('spellslinger_drc', 'drc'),
            { instanceId: 'spellslinger_drc2', sourceInstanceId: 'drc2', sourceTemplateId: 'dragons_rage_channeler', key: 'spellslinger', kind: 'trigger', order: 0 }] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['dummy'] }).state;

        // Both spellslinger triggers fire off ONE SPELL_CAST → keep each surveil.
        let surveils = 0;
        s = drainStack(s, (st, pc) => {
            if (pc.entityId === 'surveil_bin') {
                surveils++;
                const seen = (st.fields.deck.player_1 || []).slice(0, pc.counters!.n as number).map(c => c.id);
                return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { bin: [], top: seen } }).state;
            }
            return null;
        });
        expect(surveils).toBe(2);
    });
});
