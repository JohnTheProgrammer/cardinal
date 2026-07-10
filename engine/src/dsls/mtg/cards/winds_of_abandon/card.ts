import { findEntity, revealEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenMethod, isCreatureNow, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const winds_of_abandon = {
            id: 'winds_of_abandon', name: 'Winds of Abandon', types: ['sorcery'], manaCost: '1W',
            text: "Exile target creature you don't control. For each creature exiled this way, its controller searches their library for a basic land card. Those players put those cards onto the battlefield tapped, then shuffle. Overload {4}{W}{W}",
            alternateCosts: {
                overload: { name: 'Overload {4}{W}{W}', cost: { mana: '4WW' } },
            },
            validateTargets: (state, targets, casterId, self) => {
                if (self?.method === 'overload') return targets.length === 0 ? true : 'Overloaded: no targets.';
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                return loc && loc.fieldName === 'battlefield' && loc.playerId !== casterId
                    && isCreatureNow(state, loc.entity as MtgCardInstance)
                    ? true : "Target a creature you don't control.";
            },
            resolveEffect: (state, instance, controllerId, targets) => {
                const victims = chosenMethod(instance) === 'overload'
                    ? state.players.filter(p => p !== controllerId)
                        .flatMap(p => (state.fields.battlefield[p] || []).filter(c => isCreatureNow(state, c)).map(c => c.id))
                    : targets;
                const actions: GameAction[] = [];
                const owed = new Map<string, number>();
                for (const t of victims) {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                    if (!loc || loc.fieldName !== 'battlefield') continue;
                    const perm = loc.entity as MtgCardInstance;
                    actions.push(moveEntity({ entityId: t, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! }));
                    owed.set(loc.playerId!, (owed.get(loc.playerId!) ?? 0) + 1);
                }
                for (const [pid, n] of owed) {
                    if ((state.fields.deck[pid] || []).length === 0) continue;
                    actions.push(revealEntity({ field: 'deck', fieldPlayerId: pid, index: 0, amount: (state.fields.deck[pid] || []).length, toPlayers: [pid] }));
                    for (let i = 0; i < n; i++) {
                        actions.push(...postChoice(state, 'path_basic_search', pid, {}, `${instance.id}_${pid}_${i}`));
                    }
                }
                return actions;
            },
        } satisfies MtgCardDef;
