import { concealEntity, revealEntity } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';

export const gitaxian_probe = {
            id: 'gitaxian_probe', name: 'Gitaxian Probe', types: ['sorcery'], manaCost: 'u',
            text: "({U/P} can be paid with either {U} or 2 life.) Look at target player's hand. Draw a card.",
            validateTargets: (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!)
                    ? true : 'Requires exactly one target player.',
            resolveEffect: (state, _i, controllerId, targets) => {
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
            },
        } satisfies MtgCardDef;
