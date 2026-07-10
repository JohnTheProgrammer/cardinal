import { revealEntity } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';
import { mintCreatureTokens, postChoice } from '../../utils.js';

export const malevolent_rumble = {
            id: 'malevolent_rumble', name: 'Malevolent Rumble', types: ['sorcery'], manaCost: '1G',
            text: 'Reveal the top four cards of your library. You may put a permanent card from among them into your hand. Put the rest into your graveyard. Create a 0/1 colorless Eldrazi Spawn creature token with "Sacrifice this token: Add {C}."',
            resolveEffect: (state, instance, controllerId, _targets) => {
                const top = (state.fields.deck[controllerId] || []).slice(0, 4);
                return [
                    ...(top.length > 0 ? [
                        revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: top.length, toPlayers: 'all' }),
                        ...postChoice(state, 'dig_bin', controllerId, { ids: top.map(c => c.id).join(','), filter: 'permanent', bonus: '' }, instance.id),
                    ] : []),
                    ...mintCreatureTokens(state, 'eldrazi_spawn_token', controllerId, 1),
                ];
            },
        } satisfies MtgCardDef;
