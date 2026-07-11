import { concealEntity, getCardBehavior, revealEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Tamiyo, Collector of Tales — her defining STATIC ("opponents'
         *  spells/abilities can't cause you to discard or sacrifice") is the
         *  source-anchored `no_forced_discard_sac` replacement row (registered on
         *  entry by def `replacements`, swept when she leaves): the DISCARD half
         *  is that row (utils MTG_REPLACEMENTS), the SACRIFICE half is the
         *  canForceSacrifice guard every opponent-forced sacrifice consults. +1
         *  is the dig_bin-style name-then-partition; −3 is Regrowth (any card
         *  from your own graveyard). */
export const tamiyo_collector_of_tales = {
            id: 'tamiyo_collector_of_tales', name: 'Tamiyo, Collector of Tales', types: ['planeswalker'], manaCost: '2GU',
            text: "Spells and abilities your opponents control can't cause you to discard cards or sacrifice permanents.\n+1: Choose a nonland card name, then reveal the top four cards of your library. Put all cards with the chosen name from among them into your hand and the rest into your graveyard.\n−3: Return target card from your graveyard to your hand.",
            supertypes: ['Legendary'], subtypes: ['Tamiyo'], colors: ['G', 'U'], loyalty: 5,
            replacements: ['no_forced_discard_sac'],
            abilities: {
                collect: {
                    name: 'Tamiyo +1: name a card, dig the top four', loyaltyCost: 1,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        postChoice(state, choiceTemplateId('tamiyo_collector_of_tales', 'name_a_card'), controllerId, {}, instance.id),
                },
                regrow: {
                    name: 'Tamiyo −3: a card back from your graveyard', loyaltyCost: -3,
                    validateTargets: (state, targets, casterId) =>
                        targets.length === 1 && (state.fields.graveyard[casterId] || []).some(c => c.id === targets[0])
                            ? true : 'Requires one target card in your own graveyard.',
                    resolveEffect: (state, _instance, controllerId, targets) => {
                        const card = (state.fields.graveyard[controllerId] || []).find(c => c.id === targets[0]);
                        return card ? [moveEntity({ entityId: card.id, toField: 'hand', toPlayerId: controllerId })] : [];
                    },
                },
            },
            choices: {
                name_a_card: {
                    name: 'Tamiyo +1: name a nonland card, then dig the top four',
                    // Authored enumeration (batch-5 pool sweep, task #6): the answer
                    // key is not soup-brewable — latent-unanswerable until enumerated.
                    enumerateAnswers: () => {
                        const names = new Set<string>();
                        for (const def of Object.values(getMtgDsl().cards ?? {})) {
                            if (def.name && !def.types.includes('land') && !def.types.includes('choice') && !def.types.includes('ability')) names.add(def.name);
                            if (names.size >= 60) break; // bounded — totality needs SOME, the client's type-to-search composes the rest
                        }
                        return [...names].map(name => ({ name }));
                    },
                    validateAnswer: (_state, _choice, answer) => {
                        const nm = (answer as { name?: unknown })?.name;
                        if (typeof nm !== 'string') return 'Answer must be { name: <a nonland card name> }.';
                        const ok = Object.values(getMtgDsl().cards ?? {}).some(def =>
                            def.name === nm && !def.types.includes('land'));
                        return ok ? true : `'${nm}' is not the name of a nonland card.`;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const nm = (answer as { name: string }).name;
                        const top4 = (state.fields.deck[chooserId] || []).slice(0, 4);
                        if (top4.length === 0) return [];
                        const seen = top4.map(c => c.id);
                        const actions: GameAction[] = [
                            revealEntity({ entityIds: seen, toPlayers: 'all' }),
                        ];
                        for (const c of top4) {
                            const matches = getCardBehavior(getMtgDsl(), c).name === nm;
                            actions.push(moveEntity({
                                entityId: c.id,
                                toField: matches ? 'hand' : 'graveyard',
                                toPlayerId: chooserId,
                            }));
                        }
                        // Retract the reveal — static field visibility governs
                        // again (hand → owner only; graveyard is public).
                        actions.push(concealEntity({ entityIds: seen }));
                        return actions;
                    },
                },
            },
        } satisfies MtgCardDef;
