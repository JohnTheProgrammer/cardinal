// Divergence pins: mustBlock is enforced; the reach is the printed MAY.
// (Learn's sideboard reveal arm is the ONE ledgered exception — RULES-DEBT.md.)
import { MState, mtgCard, makeState, act, drainStack, readyCreature, calculatePower, currentTypes, hasKeyword, passUntil, declareBlockers, MtgCardInstance } from '../../tests/harness.js';

const submit = (s: MState, pid: string, answer: unknown) => {
    const pc = (s.fields.pending_choices ?? [])[0]!;
    expect(pc).toBeDefined();
    const r = act(s, 'SUBMIT_CHOICE', pid, { choiceId: pc.id, answer });
    if (r.error) throw new Error(`submit: ${r.error}`);
    return drainStack(r.state);
};
const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('Academic Dispute — strictness pins', () => {
    it('the target must block if able; reach arrives only via the confirm', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('ad', 'academic_dispute'), mtgCard('spare', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'mountain')], player_2: [] },
        });
        let r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ad', targets: ['bear'] });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        const bear = () => s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(hasKeyword(s, bear(), 'mustBlock')).toBe(true);
        expect(hasKeyword(s, bear(), 'reach')).toBe(false);
        s = submit(s, 'player_1', { reach: false }); // the MAY declined
        expect(hasKeyword(s, bear(), 'reach')).toBe(false);
        s = submit(s, 'player_1', { decline: true }); // learn declined
    });

    it('an able must-blocker cannot sit out', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_1', phaseId: 'combat_blockers',
            battlefield: {
                player_1: [readyCreature('bear', 'grizzly_bears')],
                player_2: [{ ...readyCreature('att', 'grizzly_bears'), counters: { tapped: true, summoningSickness: false, damage: 0, attacking: true } } as MtgCardInstance],
            },
        });
        s = { ...s, effects: [...(s.effects ?? []), {
            instanceId: 'mb_row', sourceInstanceId: 'ad', sourceTemplateId: 'academic_dispute',
            kind: 'modifier' as const, key: 'longarm', order: 0, targetId: 'bear',
        }] };
        expect(declareBlockers(s, 'player_1', []).error).toBeTruthy();
        expect(declareBlockers(s, 'player_1', [{ blockerId: 'bear', attackerId: 'att' }]).error).toBeUndefined();
    });
});
