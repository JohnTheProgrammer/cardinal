// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Abhorrent Oculus + capability C (presentation-layer visibility)', () => {
    // A trigger effect row, as registerPrintedAbilities would write it.
    const trigRow = (src: string, key: string, order: number) =>
        ({ instanceId: `${key}_${src}`, sourceInstanceId: src, sourceTemplateId: 'abhorrent_oculus', kind: 'trigger', key, order });

    // A battlefield permanent that is FACE DOWN (real card `real`).
    const faceDown = (id: string, real: string): MtgCardInstance =>
        ({ ...mtgCard(id, real), counters: { tapped: false, summoningSickness: false, damage: 0, faceDown: true } });

    /** Pass priority / auto-answer routine choices until `stopAt(head)` — used
     *  to cross into an opponent's upkeep where the manifest trigger fires. */
    const advanceUntil = (s: MState, stopAt: (pc: MtgCardInstance) => boolean, bound = 400): MState => {
        for (let i = 0; i < bound; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc && stopAt(pc)) return s;
            if (pc?.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            if (pc?.entityId === 'cleanup_discard') {
                const chooser = pc.counters!.chooser as string;
                const excess = pc.counters!.excess as number;
                const discard = (s.fields.hand[chooser] || []).slice(0, excess).map(c => c.id);
                const r = act(s, 'SUBMIT_CHOICE', chooser, { answer: { discard } });
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            if (pc?.entityId === 'declare_attackers') {
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { attackerIds: [] } });
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            if (pc?.entityId === 'declare_blockers') {
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { blocks: [] } });
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            if (pc) throw new Error(`unexpected pending choice '${pc.entityId}'`);
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error); s = r.state;
        }
        throw new Error('advanceUntil exceeded its bound');
    };

    // ── 1. Cast requires exiling six graveyard cards ─────────────────────────
    it('casts only when six graveyard cards are exiled; exactly six leave; the Oculus enters', () => {
        const sixGy = () => Array.from({ length: 6 }, (_, i) => mtgCard(`gy${i}`, 'island'));
        const base = () => makeState({
            floating: { player_1: 'UUU', player_2: '' }, // {2}{U}
            hand: { player_1: [mtgCard('oc', 'abhorrent_oculus')], player_2: [] },
            graveyard: { player_1: sixGy(), player_2: [] },
        });

        // No payment offered → rejected.
        expect(act(base(), 'CAST_SPELL', 'player_1', { cardId: 'oc' }).error).toMatch(/exileFromGraveyard/i);

        // Only five in the graveyard, offering five → "requires exactly 6".
        const five = makeState({
            floating: { player_1: 'UUU', player_2: '' },
            hand: { player_1: [mtgCard('oc', 'abhorrent_oculus')], player_2: [] },
            graveyard: { player_1: sixGy().slice(0, 5), player_2: [] },
        });
        expect(act(five, 'CAST_SPELL', 'player_1', { cardId: 'oc', payment: { exileFromGraveyard: ['gy0', 'gy1', 'gy2', 'gy3', 'gy4'] } }).error)
            .toMatch(/exactly 6/i);

        // Six exiled → the spell is announced and the six leave the graveyard.
        const cast = act(base(), 'CAST_SPELL', 'player_1', { cardId: 'oc', payment: { exileFromGraveyard: ['gy0', 'gy1', 'gy2', 'gy3', 'gy4', 'gy5'] } });
        expect(cast.error).toBeUndefined();
        let s = cast.state;
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
        expect(s.fields.exile.player_1 ?? []).toHaveLength(6);
        expect(s.fields.stack.map(c => c.entityId)).toContain('abhorrent_oculus');

        // Resolve it onto the battlefield.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const oc = s.fields.battlefield.player_1!.find(c => c.id === 'oc')!;
        expect(oc).toBeDefined();
        expect(calculatePower(s, oc)).toBe(5);
        expect(calculateToughness(s, oc)).toBe(5);
    });

    // ── 2. Manifest dread (BATCHED: two Oculi on one opponent upkeep) ────────
    it('manifest dread (batched) — two Oculi each manifest a face-down 2/2 and bin the other card', () => {
        // Six distinct library cards; the two triggers claim windows [0,1] and
        // [2,3] (the ordinal simultaneity guard), so four distinct cards move.
        const lib = ['llanowar_elves', 'island', 'lightning_bolt', 'forest', 'shock', 'mountain']
            .map((t, i) => mtgCard(`lib${i}`, t));
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            hand: { player_1: [], player_2: [] },
            deck: { player_1: lib, player_2: [mtgCard('p2a', 'mountain'), mtgCard('p2b', 'mountain')] },
            battlefield: { player_1: [readyCreature('oc1', 'abhorrent_oculus'), readyCreature('oc2', 'abhorrent_oculus')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('oc1', 'dread', 0), trigRow('oc2', 'dread', 1)] } as MState;

        // Cross into player_2's upkeep — both dread triggers fire (player_1 is
        // their controller; the upkeep is player_2's).
        s = advanceUntil(s, pc => pc.entityId === 'abhorrent_oculus_manifest_dread');

        // Answer both manifest choices: each puts its topA face down, topB to gy.
        // Each Oculus's trigger sits separately on the stack (CR 603.3) — after
        // answering the first manifest choice, drain the stack again to let the
        // second trigger resolve and post its own choice.
        for (let guard = 0; guard < 4; guard++) {
            const head = s.fields.pending_choices[0];
            if (head?.entityId === 'abhorrent_oculus_manifest_dread') {
                const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toBattlefield: head.counters!.topA } });
                expect(r.error).toBeUndefined();
                s = r.state;
                continue;
            }
            if (s.fields.stack.length > 0) {
                const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
                expect(r.error).toBeUndefined();
                s = r.state;
                continue;
            }
            break;
        }

        // Two new face-down permanents; four library cards consumed (2 manifested
        // + 2 binned), all DISTINCT — the batched reads never collided.
        const faceDowns = s.fields.battlefield.player_1!.filter(c => c.counters?.faceDown === true);
        expect(faceDowns).toHaveLength(2);
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(2);
        expect(s.fields.deck.player_1!).toHaveLength(2); // 6 − 4
        const consumed = [...faceDowns.map(c => c.id), ...(s.fields.graveyard.player_1 ?? []).map(c => c.id)];
        expect(new Set(consumed).size).toBe(4);

        // GAMEPLAY characteristics of a face-down manifested permanent: a vanilla
        // 2/2 colorless creature with no name/types (via the MTG characteristic
        // fns), and a +1/+1 folds on top of the 2/2 base (→ 3/3).
        const fd = faceDowns[0]!;
        expect(currentTypes(s, fd)).toEqual(['creature']);
        expect(currentSubtypes(s, fd)).toEqual([]);
        expect(instanceColors(fd)).toEqual([]);
        expect(instanceName(fd)).toBe('');
        expect(calculatePower(s, fd)).toBe(2);
        expect(calculateToughness(s, fd)).toBe(2);
        const pumped = { ...fd, counters: { ...fd.counters, plus1: 1 } } as MtgCardInstance;
        expect(calculatePower(s, pumped)).toBe(3);
        expect(calculateToughness(s, pumped)).toBe(3);
    });

    // ── 3. Turn face up ──────────────────────────────────────────────────────
    it('turns a face-down creature face up for its mana cost; a noncreature cannot be turned up this way', () => {
        // A face-down Llanowar Elves (real {G} 1/1 Elf Druid) and a face-down
        // Island (a land — not a creature card).
        let s = makeState({
            floating: { player_1: 'G', player_2: '' },
            battlefield: { player_1: [faceDown('elf', 'llanowar_elves'), faceDown('isle', 'island')], player_2: [] },
        });

        // The land can't be turned up (not a creature card).
        expect(act(s, 'TURN_FACE_UP', 'player_1', { cardId: 'isle' }).error)
            .toMatch(/creature card/i);

        // While face down the elf is a 2/2 colorless creature.
        const before = s.fields.battlefield.player_1!.find(c => c.id === 'elf')!;
        expect(calculatePower(s, before)).toBe(2);
        expect(currentSubtypes(s, before)).toEqual([]);

        // Pay {G} → turned face up → its real characteristics return.
        const up = act(s, 'TURN_FACE_UP', 'player_1', { cardId: 'elf' });
        expect(up.error).toBeUndefined();
        s = up.state;
        const elf = s.fields.battlefield.player_1!.find(c => c.id === 'elf')!;
        expect(elf.counters?.faceDown).toBe(false);
        expect(currentTypes(s, elf)).toContain('creature');
        expect(currentSubtypes(s, elf)).toEqual(expect.arrayContaining(['Elf', 'Druid']));
        expect(instanceColors(elf)).toEqual(['G']);
        expect(instanceName(elf)).toBe('Llanowar Elves');
        expect(calculatePower(s, elf)).toBe(1);
        expect(s.counters.floating_mana.player_1).toBe(''); // {G} spent
    });

    // ── 4. ADVERSARIAL LEAK TEST (engine playerView) ─────────────────────────
    it('playerView never leaks a face-down card to non-owners; the owner keeps the base identity', () => {
        const s = makeState({
            battlefield: {
                player_1: [faceDown('fd', 'llanowar_elves'), { ...mtgCard('landx', 'island'), counters: { tapped: false, summoningSickness: false } }],
                player_2: [],
            },
        });

        // NON-OWNER: only the 2/2 shell — no real templateId, name, or types.
        const oppFd = playerView(mtgDsl, s, 'player_2').fields.battlefield.player_1!.find(c => c.id === 'fd')! as any;
        expect(oppFd.entityId).toBe('face_down_creature');
        expect(oppFd.entityId).not.toBe('llanowar_elves');
        expect(oppFd.name).toBe('');
        expect(oppFd.subtypes).toEqual([]);
        expect(oppFd.power).toBe(2);
        expect(oppFd.toughness).toBe(2);
        expect(JSON.stringify(oppFd).toLowerCase()).not.toContain('llanowar'); // nothing identifies the card
        expect(oppFd.layers).toHaveLength(1);
        expect(oppFd.layers[0].tag).toBe('active');

        // OWNER: the active 2/2 shell AND a base layer carrying the real card.
        const ownFd = playerView(mtgDsl, s, 'player_1').fields.battlefield.player_1!.find(c => c.id === 'fd')! as any;
        expect(ownFd.entityId).toBe('face_down_creature'); // active is viewer-independent (same as opponent)
        expect(ownFd.power).toBe(2);
        expect(ownFd.layers).toHaveLength(2);
        const base = ownFd.layers.find((l: any) => l.tag === 'base');
        const active = ownFd.layers.find((l: any) => l.tag === 'active');
        expect(base.snapshot.entityId).toBe('llanowar_elves');
        expect(base.snapshot.name).toBe('Llanowar Elves');
        expect(active.snapshot.entityId).toBe('face_down_creature'); // identical active for both viewers

        // REGRESSION: an ordinary battlefield permanent projects exactly as before.
        const oppLand = playerView(mtgDsl, s, 'player_2').fields.battlefield.player_1!.find(c => c.id === 'landx')! as any;
        expect(oppLand.entityId).toBe('island');
        expect(oppLand.name).toBe('Island');
        expect(oppLand.layers).toBeUndefined();
    });

    // ── 4b. ADVERSARIAL LEAK — the DELTA path over a REAL manifest ────────────
    // playerDelta is the OTHER projection (over the journal); the file warns a
    // divergence between it and playerView WOULD be a leak. Exercise a genuine
    // manifest-from-library (not a hand-built face-down): the manifested card's
    // identity must ride NEITHER the opponent's delta NOR their post-view, while
    // the publicly-binned card and the owner's view are unaffected.
    it('a real manifest leaks no identity to the opponent via the delta OR the view', () => {
        // Top two of player_1's library: a DISTINCTIVE card (topA → manifested
        // face down, must stay secret) then a filler (topB → binned publicly).
        const lib = [mtgCard('secret', 'griselbrand'), mtgCard('bin', 'island'),
            mtgCard('l3', 'mountain'), mtgCard('l4', 'forest')];
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            hand: { player_1: [], player_2: [] },
            deck: { player_1: lib, player_2: [mtgCard('p2a', 'mountain'), mtgCard('p2b', 'mountain')] },
            battlefield: { player_1: [readyCreature('oc', 'abhorrent_oculus')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('oc', 'dread', 0)] } as MState;
        s = advanceUntil(s, pc => pc.entityId === 'abhorrent_oculus_manifest_dread');
        const head = s.fields.pending_choices[0]!;
        expect(head.counters!.topA).toBe('secret'); // topA (the manifested one) is Griselbrand

        // Capture the manifest delta and project it to the OPPONENT.
        const pre = s;
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toBattlefield: 'secret' } });
        expect(res.error).toBeUndefined();
        const oppDelta = playerDelta(mtgDsl, pre, res.delta, 'player_2');
        // The manifested card's identity NEVER rides the opponent's delta (the
        // move carries only the opaque instance id; the reveal was owner-only).
        expect(JSON.stringify(oppDelta).toLowerCase()).not.toContain('griselbrand');

        // ...nor the opponent's post-manifest VIEW (template masked by the layer).
        const oppView = playerView(mtgDsl, res.state, 'player_2');
        expect(JSON.stringify(oppView.fields.battlefield).toLowerCase()).not.toContain('griselbrand');
        // The owner's view DOES carry the real identity (owner-only base layer),
        // and the binned card is public to both (correct — it went to graveyard).
        const ownView = playerView(mtgDsl, res.state, 'player_1');
        expect(JSON.stringify(ownView.fields.battlefield.player_1).toLowerCase()).toContain('griselbrand');
        expect(res.state.fields.graveyard.player_1!.map(c => c.id)).toEqual(['bin']);
    });

    // ── 5. Fires on opponents' upkeeps only, not the controller's own ────────
    it('manifest dread triggers on an opponent upkeep but not the controller\'s own', () => {
        const mkState = (active: string) => {
            let s = makeState({
                activePlayerId: active, phaseId: 'main1',
                hand: { player_1: [], player_2: [] },
                deck: {
                    player_1: [mtgCard('a', 'island'), mtgCard('b', 'forest'), mtgCard('c', 'mountain')],
                    player_2: [mtgCard('x', 'mountain'), mtgCard('y', 'mountain'), mtgCard('z', 'mountain')],
                },
                battlefield: { player_1: [readyCreature('oc', 'abhorrent_oculus')], player_2: [] },
            });
            return { ...s, effects: [...(s.effects ?? []), trigRow('oc', 'dread', 0)] } as MState;
        };

        // Opponent (player_2) upkeep: the Oculus's controller (player_1) manifests.
        let opp = mkState('player_1');
        opp = advanceUntil(opp, pc => pc.entityId === 'abhorrent_oculus_manifest_dread');
        expect(opp.fields.pending_choices[0]!.counters!.chooser).toBe('player_1');

        // The controller's OWN upkeep (player_1): start on player_2's turn (its
        // upkeep already past) and cross to player_1's upkeep. passUntil crosses
        // cleanly ONLY if nothing froze it — a manifest choice would (its freeze
        // makes the next EXCHANGE_PRIORITY error). Reaching the upkeep with the
        // library untouched proves the trigger did NOT fire on the own upkeep.
        let own = mkState('player_2');
        own = passUntil(own, 'upkeep', 'player_1');
        expect(own.fields.pending_choices.some(c => c.entityId === 'abhorrent_oculus_manifest_dread')).toBe(false);
        expect(own.fields.deck.player_1!.map(c => c.id)).toEqual(['a', 'b', 'c']); // no manifest touched it
    });
});
