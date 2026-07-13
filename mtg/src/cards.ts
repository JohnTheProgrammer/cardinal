import { MtgDsl } from './dsl-ref.js';
import { removeEntity } from '@cardinal/engine/engine/index.js';
import { sorcerySpeed, enterBattlefield } from './utils.js';

export const mtgCardTypes: NonNullable<MtgDsl['cardTypes']> = {
        land: {},
        sorcery: {
            validateCast: sorcerySpeed,
        },
        // Instant timing: castable any time its caster holds priority — including
        // in response to a spell (non-empty stack) and on an opponent's turn. The
        // priority requirement itself is universal and already checked by
        // CAST_SPELL, so there is nothing further to restrict.
        instant: {
            validateCast: () => true,
        },
        // Creature spells are cast at sorcery speed (flash cards override
        // validateCast per-card) and resolve into PERMANENTS: the terminal step
        // puts the card onto the battlefield under its controller, untapped and
        // summoning-sick, instead of the default trip to the graveyard. Declared
        // triggered abilities auto-register on entry (the HS minion pattern) —
        // a new triggered creature touches only its own definition.
        creature: {
            validateCast: sorcerySpeed,
            // "A permanent spell becomes a permanent" (CR 608.3a) — through THE
            // battlefield-entry chokepoint: full runtime-counter init (a bounced
            // creature re-enters carrying stale marks from its previous life),
            // stale per-turn latch resets (a re-entering card is a new object,
            // CR 400.7), printed-ability registration, and the move.
            resolveSpell: (state, instance, controllerId, _targets) =>
                enterBattlefield(state, instance, controllerId),
        },
        // Ability stack-objects (minted by ACTIVATE_ABILITY / trigger handles —
        // never cast from hand, hence no validateCast). Resolved OR fizzled, an
        // ability CEASES TO EXIST (CR 113.3b): deleted outright via the
        // REMOVE_ENTITY engine primitive — it never visits a graveyard, and the
        // state tree carries no junk zone for it.
        ability: {
            resolveSpell: (_state, instance) => [
                removeEntity({ entityId: instance.id }),
            ],
            resolveFizzle: (_state, instance) => [
                removeEntity({ entityId: instance.id }),
            ],
        },
        // Planeswalker permanents: resolve to the battlefield with printed
        // loyalty initialized; loyalty abilities activate through the ordinary
        // ability machinery (loyaltyCost implies sorcery timing + the shared
        // per-turn latch). Damage routes to loyalty; 0 loyalty is death.
        planeswalker: {
            validateCast: sorcerySpeed,
            // Chokepoint entry — printed loyalty initialization and the
            // loyalty-ability latch live inside enterBattlefield's
            // planeswalker branch.
            resolveSpell: (state, instance, controllerId, _targets) =>
                enterBattlefield(state, instance, controllerId),
        },
        // Artifact permanents: cast at sorcery speed, resolve to the
        // battlefield through the entry chokepoint. Mana-producing artifacts
        // work through ACTIVATE_MANA_ABILITY (its guard was always any-permanent) and
        // planManaPayment automatically.
        artifact: {
            validateCast: sorcerySpeed,
            resolveSpell: (state, instance, controllerId, _targets) =>
                enterBattlefield(state, instance, controllerId),
        },
        // Enchantment permanents: same casting/entry shape as artifacts.
        // (Attached Role tokens are minted, never cast — minting bypasses
        // validateCast and enters via mintAttachedToken.)
        enchantment: {
            validateCast: sorcerySpeed,
            resolveSpell: (state, instance, controllerId, _targets) =>
                enterBattlefield(state, instance, controllerId),
        },
        // Battles (CR 310): sorcery-speed permanents; entry seeds the defense
        // counter (enterBattlefield's battle block), the damage pipeline
        // debits it, and the defeat SBA exiles + casts the back face.
        battle: {
            validateCast: sorcerySpeed,
            resolveSpell: (state, instance, controllerId, _targets) =>
                enterBattlefield(state, instance, controllerId),
        },
        // Emblem pseudo-entities (Jaya's −8): battlefield-resident by
        // simplification, never cast, never targetable, never die.
        emblem: {},
        // Choice pseudo-entities (lifted from cards' inline `choices`, posted
        // into `pending_choices` by postChoice — never cast, never on the stack,
        // never resolved by RESOLVE_TOP_OF_STACK). Their whole lifecycle is
        // SUBMIT_CHOICE's: validateAnswer gates the answer, resolveChoice is the
        // continuation, REMOVE_ENTITY ends them.
        choice: {},
};
