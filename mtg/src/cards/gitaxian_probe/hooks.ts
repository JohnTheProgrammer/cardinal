/** Bespoke hooks for gitaxian_probe — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, revealEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!)
                    ? true : 'Requires exactly one target player.';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, controllerId, targets) => {
                const seen = (state.fields.hand[targets[0]!] || []).map(c => c.id);
                return [
                    // A momentary "look" with no decision window — reveal and
                    // conceal in the SAME batch (the journal still shows the
                    // look; the reveals store doesn't carry a permanent hole
                    // into the target's hand, which would otherwise resurface
                    // in later, unrelated view/dialog contexts).
                    ...(seen.length ? [
                        revealEntity({ entityIds: seen, toPlayers: [controllerId] }),
                        concealEntity({ entityIds: seen }),
                    ] : []),
                    { type: 'DRAW_CARD', payload: { playerId: controllerId } },
                ];
            };
