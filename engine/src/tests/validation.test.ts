import { validateDsl } from '../engine/index.js';
import { GameDefinition } from '../engine/types.js';

// A structurally-valid baseline we can perturb per test. Each test passes a fresh
// object (validateDsl caches by reference).
function baseDsl(): GameDefinition<any, any, any, any> {
    return {
        counters: [],
        fields: [],
        phases: { p: { id: 'p', name: 'p', shouldAdvance: () => false } },
        turns: { t: { id: 't', name: 't', phases: ['p'] } },
        gameActions: { GO: { id: 'GO', execute: () => [] } },
        initialTurnId: 't',
    };
}

describe('validateDsl', () => {
    it('accepts a well-formed DSL', () => {
        expect(() => validateDsl(baseDsl())).not.toThrow();
    });

    it('rejects a game action that shadows a built-in engine action', () => {
        const dsl = baseDsl();
        dsl.gameActions['MOVE_ENTITY'] = { id: 'MOVE_ENTITY', execute: () => [] };
        expect(() => validateDsl(dsl)).toThrow(/collides with a built-in engine action/);
    });

    it('rejects a card whose map key does not match its id', () => {
        const dsl = baseDsl();
        dsl.cards = { wisp: { id: 'not_wisp' } };
        expect(() => validateDsl(dsl)).toThrow(/Card key 'wisp' does not match card.id 'not_wisp'/);
    });

    it('rejects an entity whose map key does not match its id', () => {
        const dsl = baseDsl();
        dsl.entities = { hero: { id: 'villain' } };
        expect(() => validateDsl(dsl)).toThrow(/Entity key 'hero' does not match entity.id 'villain'/);
    });
});
