// Per-card oracle test for Esika's Chariot — ETB two Cats, Crew 4, and the
// attack trigger that copies a token you control.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, declareAttackers, isCreatureNow, MtgCardInstance } from '../../tests/harness.js';

const resolve = (s: MState) => act(act(s, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state;
const vehicle = (id: string) => ({ ...mtgCard(id, 'esikas_chariot'), counters: { tapped: false, summoningSickness: false, damage: 0 } } as MtgCardInstance);
type Eff = NonNullable<MState['effects']>[number];
const paradeRow = (src: string): Eff => ({ instanceId: `parade_${src}`, sourceInstanceId: src, sourceTemplateId: 'esikas_chariot', key: 'parade', kind: 'trigger', order: 0 });
const catTok = (id: string) => ({ ...readyCreature(id, 'cat_token'), isToken: true } as MtgCardInstance);

describe("Esika's Chariot", () => {
    it('BATCHED ETB: creates TWO 2/2 green Cat tokens in one event (distinct ids)', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            hand: { player_1: [mtgCard('ch', 'esikas_chariot')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ch' });
        expect(cast.error).toBeUndefined();
        s = drainStack(resolve(cast.state));
        const cats = s.fields.battlefield.player_1!.filter(c => c.entityId === 'cat_token');
        expect(cats).toHaveLength(2);
        expect(new Set(cats.map(c => c.id)).size).toBe(2); // no id collision in the batch mint
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ch')).toBe(true);
    });

    it('Crew 4: tapping creatures totalling power ≥4 turns the Chariot into a creature', () => {
        let s = makeState({
            battlefield: { player_1: [vehicle('ch'), catTok('c1'), catTok('c2')], player_2: [] },
        });
        expect(isCreatureNow(s, s.fields.battlefield.player_1!.find(c => c.id === 'ch')!)).toBe(false); // artifact only
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ch', abilityKey: 'crew', payment: { tapCreatures: ['c1', 'c2'] } });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        expect(isCreatureNow(s, s.fields.battlefield.player_1!.find(c => c.id === 'ch')!)).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'c1')!.counters!.tapped).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'c2')!.counters!.tapped).toBe(true);
    });

    it('Crew 4: insufficient total power is rejected', () => {
        const s = makeState({
            battlefield: { player_1: [vehicle('ch'), catTok('c1')], player_2: [] }, // one 2/2 = power 2 < 4
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ch', abilityKey: 'crew', payment: { tapCreatures: ['c1'] } }).error).toBeTruthy();
    });

    it('attack trigger: copies a chosen token you control (a new copy appears)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [vehicle('ch'), catTok('c1'), catTok('c2'), catTok('kitty')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), paradeRow('ch')] };
        // Crew it (instant speed) so it can attack.
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ch', abilityKey: 'crew', payment: { tapCreatures: ['c1', 'c2'] } }).state);
        const dec = declareAttackers(s, 'player_1', ['ch']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state); // resolve the parade triggered ability → it posts the copycat choice
        const copycat = s.fields.pending_choices.find(c => c.entityId === 'esikas_chariot_copycat')!;
        expect(copycat).toBeDefined();
        const before = s.fields.battlefield.player_1!.filter(c => c.entityId === 'cat_token').length;
        const ans = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'kitty' } });
        expect(ans.error).toBeUndefined();
        s = drainStack(ans.state);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'cat_token').length).toBe(before + 1);
    });

    it('attack trigger: with no token you control, no copy choice is posted', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [vehicle('ch'), readyCreature('e1', 'llanowar_elves'), readyCreature('big', 'screaming_nemesis')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), paradeRow('ch')] };
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ch', abilityKey: 'crew', payment: { tapCreatures: ['e1', 'big'] } }).state); // power 1+3 = 4
        const dec = declareAttackers(s, 'player_1', ['ch']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state);
        expect(s.fields.pending_choices.some(c => c.entityId === 'esikas_chariot_copycat')).toBe(false);
    });
});
