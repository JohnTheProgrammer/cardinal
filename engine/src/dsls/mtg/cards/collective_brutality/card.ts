import { findEntity, revealEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { chosenOptionTargets, chosenOptions, gainLife, isCreatureNow, postChoice, registerModifier } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

/**
         * Collective Brutality — {1}{B} Sorcery. Escalate—Discard a card. Choose
         * one or more of three modes. Modal via optionalCosts (min 1, max 3, each
         * a zero-mana option with its own target — the Kolaghan's Command shape);
         * escalate rides the NEW `escalate` def field ({ discard: 1 } per extra
         * mode, folded into a single `discard` cost component by computeCastCost).
         * Mode 1 reuses Duress's shared `pick` choice (filter instant_sorcery);
         * mode 2 is a -2/-2 EOT modifier (Dismember's shape); mode 3 is a drain
         * (Tendrils' health/gainLife pair).
         */
export const collective_brutality = {
            id: 'collective_brutality', name: 'Collective Brutality', types: ['sorcery'], manaCost: '1B',
            text: 'Escalate—Discard a card. (Pay this cost for each mode chosen beyond the first.)\nChoose one or more —\n• Target opponent reveals their hand. You choose an instant or sorcery card from it. That player discards that card.\n• Target creature gets -2/-2 until end of turn.\n• Target opponent loses 2 life and you gain 2 life.',
            colors: ['B'],
            escalate: { discard: { count: 1 } },
            optionalCosts: {
                min: 1, max: 3,
                options: {
                    expose: { cost: '0', name: 'Target opponent reveals their hand; you choose an instant or sorcery card; they discard it', targets: { min: 1, max: 1 } },
                    wither: { cost: '0', name: 'Target creature gets -2/-2 until end of turn', targets: { min: 1, max: 1 } },
                    drain: { cost: '0', name: 'Target opponent loses 2 life and you gain 2 life', targets: { min: 1, max: 1 } },
                },
            },
            validateOptions: (state, _card, casterId, options, optionTargets) => {
                for (const mode of ['expose', 'drain'] as const) {
                    if (options.includes(mode)) {
                        const t = optionTargets[mode]?.[0];
                        if (!t || !state.players.includes(t) || t === casterId) return `${mode} mode: target must be an opponent.`;
                    }
                }
                if (options.includes('wither')) {
                    const t = optionTargets['wither']?.[0];
                    const loc = t ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
                    if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)) {
                        return 'wither mode: target must be a creature on the battlefield.';
                    }
                }
                return true;
            },
            resolveEffect: (state, instance, controllerId, _targets) => {
                const opts = chosenOptions(instance);
                const optTargets = chosenOptionTargets(instance);
                const actions: GameAction[] = [];
                if (opts.includes('expose')) {
                    const t = optTargets['expose']?.[0];
                    if (t) {
                        const hand = state.fields.hand[t] || [];
                        actions.push(...hand.map(c => revealEntity({ entityIds: [c.id], toPlayers: [controllerId] })));
                        actions.push(...postChoice(state, choiceTemplateId('duress', 'pick'), controllerId, { victim: t, filter: 'instant_sorcery' }, `${instance.id}_expose`));
                    }
                }
                if (opts.includes('wither')) {
                    const t = optTargets['wither']?.[0];
                    if (t && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t)) {
                        actions.push(...registerModifier(state, { key: 'wither', sourceTemplateId: 'collective_brutality', sourceInstanceId: instance.id, targetId: t }));
                    }
                }
                if (opts.includes('drain')) {
                    const t = optTargets['drain']?.[0];
                    if (t) {
                        actions.push(modifyCounter({ counterId: 'health', playerId: t, operation: 'add', value: -2 }));
                        actions.push(...gainLife(state, controllerId, 2));
                    }
                }
                return actions;
            },
            modifiers: {
                wither: { calculatePower: (base) => base - 2, calculateToughness: (base) => base - 2, untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
