import { MtgCardDef } from '../../types.js';

export const spider_woman_stunning_savior = {
            id: 'spider_woman_stunning_savior', name: 'Spider-Woman, Stunning Savior',
            types: ['creature'], manaCost: '1(WU)',
            text: 'Flying\nVenom Blast — Artifacts and creatures your opponents control enter tapped.',
            supertypes: ['Legendary'], colors: ['W', 'U'], subtypes: ['Spider', 'Human', 'Hero'],
            power: 2, toughness: 2, flying: true,
            opponentsPermanentsEnterTapped: true,
        } satisfies MtgCardDef;
