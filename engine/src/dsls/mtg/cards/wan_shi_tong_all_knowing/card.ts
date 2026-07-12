import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { currentTypes, expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens, postChoice, stampTriggerTargets } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const wan_shi_tong_all_knowing = {
            id: 'wan_shi_tong_all_knowing', name: 'Wan Shi Tong, All-Knowing', types: ['creature'], manaCost: '3UU',
            text: 'Flying\nWhen Wan Shi Tong enters, target nonland permanent\'s owner puts it into their library second from the top or on the bottom.\nWhenever one or more cards are put into a library from anywhere, create two 1/1 colorless Spirit creature tokens with "This token can\'t block or be blocked by non-Spirit creatures."',
            supertypes: ['Legendary'], subtypes: ['Bird', 'Spirit'], colors: ['U'], power: 4, toughness: 4, flying: true,
            triggers: {
                // ETB targeted tuck — the targeted-trigger pattern (mint the
                // ability targetsPending, post the aim choice, stamp on answer).
                tuck_etb: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // A nonland permanent always exists (Wan Shi Tong itself), so
                        // the ability always has a legal target (CR 603.3c).
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('wan_shi_tong_all_knowing', 'tuck'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('wan_shi_tong_all_knowing', 'aim'), controller, {}, index),
                        ];
                    },
                },
                // "One or more cards put into a library from anywhere" — coalesced
                // ONCE per batch (CR 603.2a), so a multi-card put makes two Spirits,
                // not two-per-card. Fires off its own ETB tuck too.
                librarize: {
                    on: 'CARD_PUT_INTO_LIBRARY',
                    coalesceBatch: true,
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, _action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        return controller ? mintCreatureTokens(state, 'spirit_wst_token', controller, 2, { uniq: index }) : [];
                    },
                },
            },
            abilities: {
                tuck: {
                    activated: false,
                    validateTargets: (state, targets) => {
                        if (targets.length !== 1) return 'Requires one target nonland permanent.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield') return `'${targets[0]}' is not on the battlefield.`;
                        if (currentTypes(state, loc.entity as MtgCardInstance).includes('land')) return `'${(loc.entity as MtgCardInstance).name}' is a land.`;
                        return true;
                    },
                    resolveEffect: (state, instance, _c, targets) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const owner = ((loc.entity as MtgCardInstance).owner as string | undefined) ?? loc.playerId!;
                        // The OWNER chooses where in their library it goes.
                        return postChoice(state, choiceTemplateId('wan_shi_tong_all_knowing', 'place'), owner, { card: targets[0]! }, instance.id);
                    },
                },
            },
            choices: {
                aim: {
                    targeted: true,
                    name: "Wan Shi Tong: choose a target nonland permanent to put into its owner's library",
                    // Authored enumeration (batch-5 pool sweep, task #6): the
                    // answer key is not soup-brewable — the choice was latent-
                    // unanswerable at the seat until enumerated here.
                    enumerateAnswers: (state) => {
                        const out: unknown[] = [];
                        for (const pid of state.players) {
                            for (const perm of state.fields.battlefield[pid] || []) {
                                if (!currentTypes(state, perm).includes('land')) out.push({ target: perm.id });
                            }
                        }
                        return out;
                    },
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <nonland permanent id> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not a permanent on the battlefield.`;
                        if (currentTypes(state, loc.entity as MtgCardInstance).includes('land')) return `'${(loc.entity as MtgCardInstance).name}' is a land.`;
                        return true;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('wan_shi_tong_all_knowing', 'tuck'), [(answer as { target: string }).target]),
                },
                place: {
                    name: 'Wan Shi Tong: put it second from the top of your library, or on the bottom?',
                    // Authored enumeration (batch-5 pool sweep): 'position' string
                    // arms are not soup-brewable — latent-unanswerable until here.
                    enumerateAnswers: () => [{ position: 'second' }, { position: 'bottom' }],
                    validateAnswer: (_state, _choice, answer) => {
                        const pos = (answer as { position?: unknown })?.position;
                        return pos === 'second' || pos === 'bottom' ? true : "Answer must be { position: 'second' | 'bottom' }.";
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const card = choice.counters!.card as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card);
                        if (!loc || loc.fieldName !== 'battlefield') return []; // already gone
                        const owner = ((loc.entity as MtgCardInstance).owner as string | undefined) ?? chooserId;
                        // second-from-top = index 1; bottom = append (no index).
                        return [(answer as { position: string }).position === 'second'
                            ? moveEntity({ entityId: card, toField: 'deck', toPlayerId: owner, index: 1 })
                            : moveEntity({ entityId: card, toField: 'deck', toPlayerId: owner })];
                    },
                },
            },
        } satisfies MtgCardDef;
