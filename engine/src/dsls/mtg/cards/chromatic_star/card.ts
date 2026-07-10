import { MtgCardDef } from '../../types.js';

export const chromatic_star = {
            id: 'chromatic_star', name: 'Chromatic Star', types: ['artifact'], manaCost: '1',
            text: '{1}, {T}, Sacrifice this artifact: Add one mana of any color. When this artifact is put into a graveyard from the battlefield, draw a card.',
            manaAbilities: {
                w: { produces: 'W', sacrificeSource: true, manaCost: '1' }, u: { produces: 'U', sacrificeSource: true, manaCost: '1' },
                b: { produces: 'B', sacrificeSource: true, manaCost: '1' }, r: { produces: 'R', sacrificeSource: true, manaCost: '1' },
                g: { produces: 'G', sacrificeSource: true, manaCost: '1' },
            },
            triggers: {
                shatter_spark: {
                    on: 'LEFT_BATTLEFIELD',
                    looksBack: true,
                    handle: (state, self, action, _index) => {
                        const p = action.payload as { entityId?: string; toField?: string; fromPlayerId?: string };
                        if (p.entityId !== self.id || p.toField !== 'graveyard') return [];
                        return p.fromPlayerId ? [{ type: 'DRAW_CARD', payload: { playerId: p.fromPlayerId } }] : [];
                    },
                },
            },
        } satisfies MtgCardDef;
