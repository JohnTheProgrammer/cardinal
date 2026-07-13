/** Bespoke hooks for kytheon_hero_of_akros (data half in card.json) — the
 *  manifold_mouse MOVE_TO_NEXT_PHASE(combat_end) trigger window ("at end of
 *  combat" still sees attacking counters) + the jace_vryns
 *  exileAndReturnTransformed flip. */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { exileAndReturnTransformed, expireSourceNotOnBattlefield, registerModifier } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    proven: {
        on: 'MOVE_TO_NEXT_PHASE',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, _index) => {
            if (action.payload?.phaseId !== 'combat_end') return [];
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
            if (!loc || loc.fieldName !== 'battlefield') return [];
            if (!loc.entity.counters?.attacking) return [];
            // "It and at least two OTHER creatures attacked this combat" is
            // attack HISTORY (CR: the check is on having been declared) — an
            // attacker that died to a blocker still counts. Live `attacking`
            // flags at end of combat miss the dead (dogfood batch 13: Kytheon
            // + two others, one traded, no flip). The per-combat tally counts
            // every declared attacker including Kytheon: need >= 3 total.
            if ((state.counters.creatures_attacked_this_combat ?? 0) < 3) return [];
            return exileAndReturnTransformed(state, self.id, 'gideon_battle_forged', loc.playerId!);
        },
    },
};

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    brace: {
        name: 'Kytheon: gain indestructible until end of turn', manaCost: '2W',
        resolveEffect: (state, instance, _c, _targets) => {
            const source = instance.counters!.source as string;
            return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                ? registerModifier(state, { key: 'braced', sourceTemplateId: 'kytheon_hero_of_akros', sourceInstanceId: source, targetId: source })
                : [];
        },
    },
};

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    braced: { untilEndOfTurn: true, grantKeywords: ['indestructible'] },
};
