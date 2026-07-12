/** Bespoke hooks for sanguine_evangelist — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addModifier, findEntity } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                battle_cry: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    // `index` is the firing ordinal — two Sanguine Evangelists
                    // attacking together fire two battle-cry triggers against ONE
                    // snapshot (spec §4.1a), so both read the same entity_seq base.
                    // The shared other-attacker would collide on `battlecry_${a}_${seq+i}`;
                    // folding `index` into the id disambiguates the sibling mints.
                    handle: (state, self, action, index) => {
                        const attackers = (action.payload?.attackerIds as string[] | undefined) ?? [];
                        if (!attackers.includes(self.id)) return [];
                        const others = attackers.filter(a => a !== self.id);
                        const { base: seq, bump } = mintFromSeq(state, others.length);
                        return others.length === 0 ? [] : [bump, ...others.map((a, i) => addModifier({ modifier: {
                            instanceId: `battlecry_${a}_${index}_${seq + i}`,
                            sourceInstanceId: self.id, sourceTemplateId: 'sanguine_evangelist',
                            modifierKey: 'cry', layer: 0, targetId: a,
                            counters: { grantSeq: seq + i },
                        } }))];
                    },
                },
                bats: {
                    on: ['PERMANENT_ENTERED', 'CREATURE_DIED'],
                    looksBack: true,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintCreatureTokens(state, 'bat_token', controller, 1, { uniq: index });
                    },
                },
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                cry: { calculatePower: (b: number) => b + 1, untilEndOfTurn: true },
            };
