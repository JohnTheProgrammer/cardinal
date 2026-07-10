# Seat-Playability Fuzz Census

Generated: 2026-07-10T02:49:19.960Z

Step cap: 2500 · probeAll: true

## Violations by class (whole campaign)

| class | total |
| --- | --- |
| STALL | 10 |
| PARITY | 0 |
| VISIBILITY | 0 |
| JSON | 0 |
| CRASH | 0 |

## mtg

Matches: 12 · terminal: 0 · hit step cap: 3 · stopped early: 9
Steps: min 29, mean 832, max 2500
Winners: —

Violations: STALL=9, PARITY=0, VISIBILITY=0, JSON=0, CRASH=0

### Violation repro samples

- **STALL** seed=`mtg-s0-m0` step=335 — no seat has any offer but the game is not over
- **STALL** seed=`mtg-s2-m0` step=29 — no seat has any offer but the game is not over
- **STALL** seed=`mtg-s3-m0` step=163 — no seat has any offer but the game is not over
- **STALL** seed=`mtg-s4-m0` step=441 — no seat has any offer but the game is not over
- **STALL** seed=`mtg-s5-m0` step=316 — no seat has any offer but the game is not over
- **STALL** seed=`mtg-s8-m0` step=207 — no seat has any offer but the game is not over
- **STALL** seed=`mtg-s9-m0` step=178 — no seat has any offer but the game is not over
- **STALL** seed=`mtg-s10-m0` step=177 — no seat has any offer but the game is not over
- **STALL** seed=`mtg-s11-m0` step=639 — no seat has any offer but the game is not over

### Card coverage

Appeared in decks: 589 · exercised (cast/activated): 48 (8.1%)
Exercised sample: aang_and_la, abrade, aether_spellbomb, ajani_nacatl_avenger, black_lotus, blazing_rootwalla, breeding_pool, brineborn_cutthroat, chain_of_smog, containment_priest, daze, endurance, fabled_passage, faerie_mastermind, fire_covenant, forest, fury, generous_ent, haywire_mite, hedge_maze, infernal_grasp, inquisition_of_kozilek, island, jace_telepath_unbound, jetmirs_garden
Never exercised (sample): aang_swift_savior, aangs_iceberg, abandoned_air_temple, abhorrent_oculus, adeline, agathas_soul_cauldron, ajani_nacatl_pariah, alpha_deathclaw, ancestral_recall, ancient_tomb, anger, animate_dead, anjes_ravager, appa_steadfast_guardian, archon_of_cruelty, arena_of_glory, arid_mesa, arwen_mortal_queen, astrologians_planisphere, atraxa_grand_unifier, avacyns_pilgrim, avatar_roku, badgermole_cub, badlands, balance

### Shape census — 58 distinct offer/answer shapes

| count | action type | shape | example |
| ---: | --- | --- | --- |
| 7532 | SUBMIT_CHOICE | `{answer:{mulligan:boolean},choiceId:string}` | |
| 2345 | EXCHANGE_PRIORITY | `{}` | |
| 1150 | ACTIVATE_MANA_ABILITY | `{cardId:string}` | (e.g. swamp) |
| 332 | ACTIVATE_MANA_ABILITY | `{abilityKey:string,cardId:string}` | (e.g. breeding_pool) |
| 276 | PLAY_LAND | `{cardId:string}` | (e.g. swamp) |
| 122 | SUBMIT_CHOICE | `{answer:{target:string},choiceId:string}` | |
| 122 | SUBMIT_CHOICE | `{answer:{card:string},choiceId:string}` | |
| 120 | SUBMIT_CHOICE | `{answer:{keep:string},choiceId:string}` | |
| 120 | SUBMIT_CHOICE | `{answer:{toHand:string},choiceId:string}` | |
| 120 | SUBMIT_CHOICE | `{answer:{play:string},choiceId:string}` | |
| 120 | SUBMIT_CHOICE | `{answer:{sacrifice:string},choiceId:string}` | |
| 120 | SUBMIT_CHOICE | `{answer:{land:string},choiceId:string}` | |
| 120 | SUBMIT_CHOICE | `{answer:{discard:string},choiceId:string}` | |
| 120 | SUBMIT_CHOICE | `{answer:{top:string},choiceId:string}` | |
| 120 | SUBMIT_CHOICE | `{answer:{targets:[string]},choiceId:string}` | |
| 106 | SUBMIT_CHOICE | `{answer:{attackerIds:[]},choiceId:string}` | |
| 55 | CAST_SPELL | `{cardId:string,targets:[]}` | (e.g. aang_and_la) |
| 37 | SUBMIT_CHOICE | `{answer:{bottom:[],keep:boolean},choiceId:string}` | |
| 22 | ACTIVATE_ABILITY | `{abilityKey:string,sourceId:string,targets:[]}` | (e.g. aether_spellbomb) |
| 21 | SUBMIT_CHOICE | `{answer:{cardId:string},choiceId:string}` | |
| 12 | SUBMIT_CHOICE | `{answer:{attackerIds:[string]},choiceId:string}` | |
| 11 | CAST_SPELL | `{cardId:string,targets:[string]}` | (e.g. chain_of_smog) |
| 8 | SUBMIT_CHOICE | `{answer:{payLife:boolean},choiceId:string}` | |
| 6 | SUBMIT_CHOICE | `{answer:{order:[number]},choiceId:string}` | |
| 5 | CAST_SPELL | `{cardId:string,method:string,payment:{exileFromHand:[string]},targets:[]}` | (e.g. fury) |
| 5 | SUBMIT_CHOICE | `{answer:{color:string},choiceId:string}` | |
| 4 | SUBMIT_CHOICE | `{answer:{blocks:[]},choiceId:string}` | |
| 4 | SUBMIT_CHOICE | `{answer:{player:string},choiceId:string}` | |
| 4 | SUBMIT_CHOICE | `{answer:{toGraveyard:boolean},choiceId:string}` | |
| 3 | SUBMIT_CHOICE | `{answer:{pay:boolean},choiceId:string}` | |
| 2 | CAST_SPELL | `{cardId:string,optionTargets:{damage:[string]},options:[string],targets:[string]}` | (e.g. abrade) |
| 2 | CYCLE_CARD | `{cardId:string}` | (e.g. generous_ent) |
| 2 | SUBMIT_CHOICE | `{answer:{toBottom:boolean},choiceId:string}` | |
| 2 | SUBMIT_CHOICE | `{answer:{mill:boolean},choiceId:string}` | |
| 2 | SUBMIT_CHOICE | `{answer:{attach:boolean},choiceId:string}` | |
| 2 | SUBMIT_CHOICE | `{answer:{draw:boolean},choiceId:string}` | |
| 2 | SUBMIT_CHOICE | `{answer:{transform:boolean},choiceId:string}` | |
| 2 | SUBMIT_CHOICE | `{answer:{create:boolean},choiceId:string}` | |
| 2 | SUBMIT_CHOICE | `{answer:{sacrifice:number},choiceId:string}` | |
| 2 | CAST_SPELL | `{cardId:string,targets:[],x:number}` | (e.g. fire_covenant) |

## hearthstone

Matches: 12 · terminal: 12 · hit step cap: 0 · stopped early: 0
Steps: min 38, mean 85, max 135
Winners: player_2×9, player_1×3

Violations: STALL=0, PARITY=0, VISIBILITY=0, JSON=0, CRASH=0

### Card coverage

Appeared in decks: 28 · exercised (cast/activated): 28 (100%)
Exercised sample: arcane_explosion, arcane_intellect, arcane_missile, blessing_of_might, bloodfen_raptor, boulderfist_ogre, fireball, gnomish_inventor, goldshire_footman, hammer_of_wrath, hand_of_protection, holy_light, ironforge_rifleman, lights_justice, lord_of_the_arena, murloc_raider, nightblade, novice_engineer, oasis_snapjaw, polymorph, raid_leader, river_crocolisk, senjin_shieldmasta, stonetusk_boar, stormpike_commando

### Shape census — 8 distinct offer/answer shapes

| count | action type | shape | example |
| ---: | --- | --- | --- |
| 1752 | PLAY_CARD | `{cardId:string}` | (e.g. lights_justice) |
| 1641 | DECLARE_ATTACK | `{attackerId:string,defenderId:string}` | (e.g. hero) |
| 1184 | PLAY_CARD | `{cardId:string,targetId:string}` | (e.g. blessing_of_might) |
| 995 | HEARTHSTONE_END_TURN | `{}` | |
| 900 | USE_HERO_POWER | `{targetId:string}` | |
| 372 | SUBMIT_CHOICE | `{answer:{replace:[string]},choiceId:string}` | |
| 275 | USE_HERO_POWER | `{}` | |
| 36 | SUBMIT_CHOICE | `{answer:{replace:[]},choiceId:string}` | |

## grand-archive

Matches: 8 · terminal: 7 · hit step cap: 0 · stopped early: 1
Steps: min 160, mean 563, max 773
Winners: player_2×2, player_1×5

Violations: STALL=1, PARITY=0, VISIBILITY=0, JSON=0, CRASH=0

### Violation repro samples

- **STALL** seed=`ga-m5` step=477 — no seat has any offer but the game is not over

### Card coverage

Appeared in decks: 70 · exercised (cast/activated): 59 (84.3%)
Exercised sample: arcane_blast, arcane_disposition, arcane_sight, arcanists_prism, banner_knight, barrier_servant, bauble_of_abundance, blitz_mage, careful_study, clarent_sword_of_peace, creative_shock, crusader_of_aesa, crystal_of_empowerment, deflecting_edge, disintegrate, endura_scepter_of_ignition, esteemed_knight, favorable_winds, fire_resonance_bauble, fireball, flame_rune_swordsman, focused_flames, honorable_vanguard, idle_thoughts, ignite_the_soul
Never exercised (sample): anger_the_skies, cremation_ritual, crux_sight, hurricane_sweep, power_overwhelming, spellshield_arcane, spirit_blade_ascension, spirit_blade_infusion, spirit_of_fire, spirit_of_wind, spirits_blessing

### Shape census — 26 distinct offer/answer shapes

| count | action type | shape | example |
| ---: | --- | --- | --- |
| 4404 | EXCHANGE_PRIORITY | `{}` | |
| 2546 | DECLARE_ATTACK | `{attacker:string,target:string}` | |
| 714 | ACTIVATE | `{cardId:string,payment:[string]}` | (e.g. esteemed_knight) |
| 621 | MATERIALIZE | `{cardId:string}` | (e.g. lorraine_wandering_warrior) |
| 538 | DECLARE_ATTACK | `{attacker:string,target:string,weapon:string}` | |
| 452 | ACTIVATE | `{cardId:string,payment:[string],target:string}` | (e.g. deflecting_edge) |
| 102 | ACTIVATE_REGALIA | `{cardId:string,target:string}` | (e.g. endura_scepter_of_ignition) |
| 68 | SUBMIT_CHOICE | `{answer:{cardId:string},choiceId:string}` | |
| 56 | SUBMIT_CHOICE | `{answer:{banish:boolean},choiceId:string}` | |
| 55 | SUBMIT_CHOICE | `{answer:{weaponId:string},choiceId:string}` | |
| 53 | ACTIVATE_REGALIA | `{cardId:string}` | (e.g. fire_resonance_bauble) |
| 37 | SUBMIT_CHOICE | `{answer:{allyId:string},choiceId:string}` | |
| 35 | SUBMIT_CHOICE | `{answer:{target:string},choiceId:string}` | |
| 35 | SUBMIT_CHOICE | `{answer:{unitId:string},choiceId:string}` | |
| 35 | SUBMIT_CHOICE | `{answer:{order:[string]},choiceId:string}` | |
| 27 | SUBMIT_CHOICE | `{answer:{bottom:[],top:[string]},choiceId:string}` | |
| 16 | SUBMIT_CHOICE | `{answer:{order:[number]},choiceId:string}` | |
| 15 | ACTIVATE | `{cardId:string,payment:[]}` | (e.g. spirit_blade_ghost_strike) |
| 11 | ACTIVATE_ENLIGHTEN | `{}` | |
| 8 | SUBMIT_CHOICE | `{answer:{bottom:[string],top:[]},choiceId:string}` | |
| 8 | SUBMIT_CHOICE | `{answer:{redirect:boolean},choiceId:string}` | |
| 8 | SUBMIT_CHOICE | `{answer:{allyId:string,redirect:boolean},choiceId:string}` | |
| 8 | SUBMIT_CHOICE | `{answer:{split:[{amount:number,target:string}],weapons:[string]},choiceId:string}` | |
| 5 | SUBMIT_CHOICE | `{answer:{retaliators:[]},choiceId:string}` | |
| 5 | SUBMIT_CHOICE | `{answer:{retaliators:[string]},choiceId:string}` | |
| 2 | SUBMIT_CHOICE | `{answer:{},choiceId:string}` | |
