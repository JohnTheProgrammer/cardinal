import { MtgCardDef } from '../../types.js';

export const lions_eye_diamond = {
            id: 'lions_eye_diamond', name: "Lion's Eye Diamond", types: ['artifact'], manaCost: '0',
            text: "Sacrifice Lion's Eye Diamond: Add three mana of any one color. Discard your hand. Activate only as an instant.",
            manaAbilities: {
                w: { produces: 'WWW', sacrificeSource: true, noTap: true, discardHand: true, instantSpeedOnly: true },
                u: { produces: 'UUU', sacrificeSource: true, noTap: true, discardHand: true, instantSpeedOnly: true },
                b: { produces: 'BBB', sacrificeSource: true, noTap: true, discardHand: true, instantSpeedOnly: true },
                r: { produces: 'RRR', sacrificeSource: true, noTap: true, discardHand: true, instantSpeedOnly: true },
                g: { produces: 'GGG', sacrificeSource: true, noTap: true, discardHand: true, instantSpeedOnly: true },
            },
        } satisfies MtgCardDef;
