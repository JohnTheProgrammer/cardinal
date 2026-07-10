import { MState, mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Bone Shards — additional cost (sac a creature or discard), destroy target creature/PW', () => {
    it('sacrificing a creature as the additional cost destroys the target', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('bs', 'bone_shards')], player_2: [] },
            battlefield: { player_1: [readyCreature('fodder', 'hired_claw')], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bs', targets: ['sailor'], method: 'sac', payment: { sacrifice: ['fodder'] } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'fodder')).toBe(false); // sacrificed as cost
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'sailor')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sailor')).toBe(true);
    });

    it('discarding a card is the alternate additional cost', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('bs', 'bone_shards'), mtgCard('junk', 'island')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bs', targets: ['sailor'], method: 'disc', payment: { discard: ['junk'] } }).state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'junk')).toBe(true);
    });

    it('requires choosing an additional cost — a bare cast fails', () => {
        const s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('bs', 'bone_shards')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bs', targets: ['sailor'] }).error).toBeDefined();
    });
});
