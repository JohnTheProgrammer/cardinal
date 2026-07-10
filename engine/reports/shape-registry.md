# Interaction-Shape Registry

Generated: 2026-07-10T03:57:38.708Z

Fuzz census: reports/seat-fuzz-latest.json (generated 2026-07-10T02:49:19.960Z)

## Headline

| game | templates | composable | enumerable |
| --- | ---: | ---: | ---: |
| mtg | 238 | 63 | 175 |
| hearthstone | 1 | 1 | 0 |
| grand-archive | 17 | 7 | 10 |

## mtg — 238 choice templates

Shapes: enumerable×175, pick-n×26, confirm-decline×11, mode-select×6, targeted×6, compose-declaration×4, order×4, palette×2, division×2, partition×1, name×1

| template | kind | shape | posts from | fuzz× | example answer |
| --- | --- | --- | --- | ---: | --- |
| aang_swift_savior_lift | enumerable |  | aang_swift_savior |  |  |
| aangs_iceberg_freeze_pick | enumerable |  | aangs_iceberg |  |  |
| aangs_iceberg_scry | enumerable |  | aangs_iceberg |  |  |
| abhorrent_oculus_manifest_dread | enumerable |  | abhorrent_oculus |  |  |
| agathas_soul_cauldron_grant_target | enumerable |  | agathas_soul_cauldron_grant |  |  |
| ajani_nacatl_avenger_aim | enumerable |  | ajani_nacatl_avenger |  |  |
| ajani_nacatl_avenger_spare | enumerable |  | ajani_nacatl_avenger |  |  |
| ajani_nacatl_pariah_avenge | enumerable |  | ajani_nacatl_pariah |  |  |
| alpha_deathclaw_maul_target | enumerable |  | alpha_deathclaw_maul |  |  |
| appa_steadfast_guardian_lift | enumerable |  | appa_steadfast_guardian |  |  |
| archon_of_cruelty_sac | enumerable |  | archon_of_cruelty |  |  |
| archon_of_cruelty_toss | enumerable |  | archon_of_cruelty |  |  |
| assign_combat_damage | compose-declaration | schema=combat-damage answerKeys=[assignments] | (system) |  |  |
| atraxa_grand_unifier_gather | enumerable |  | atraxa_grand_unifier |  |  |
| badgermole_cub_earthbend | enumerable |  | badgermole_cub |  |  |
| balance_keep | pick-n | answerKeys=[keep] min=0 max=dynamic | balance |  |  |
| barrowgoyf_plunder | enumerable |  | barrowgoyf |  |  |
| barrowgoyf_salvage | enumerable |  | barrowgoyf |  |  |
| batroc_the_leaper_leap | enumerable |  | batroc_the_leaper |  |  |
| bazaar_of_baghdad_discard | pick-n | answerKeys=[discard] min=3 max=3 | bazaar_of_baghdad |  |  |
| black_widow_super_spy_spoils | enumerable |  | black_widow_super_spy |  |  |
| blood_artist_drain_target | enumerable |  | blood_artist_drain |  |  |
| brainstorm_putback | pick-n | answerKeys=[back] min=2 max=2 ordered=true | brainstorm |  |  |
| brightglass_gearhulk_fetch | enumerable |  | brightglass_gearhulk |  |  |
| bristly_bill_aim | enumerable |  | bristly_bill |  |  |
| carnage_crimson_chaos_incarnate_target | enumerable |  | carnage_crimson_chaos_incarnate |  |  |
| cascade | confirm-decline | key=cast | (system) |  |  |
| chain_lightning_chain | enumerable |  | chain_lightning |  |  |
| chain_of_smog_chain | mode-select | key=copy | chain_of_smog |  |  |
| chain_of_smog_toss | pick-n | answerKeys=[discard] min=0 max=dynamic | chain_of_smog |  |  |
| chandra_emblem_aim | enumerable |  | chandra_emblem |  |  |
| chandra_torch_of_defiance_spark_window | enumerable |  | chandra_torch_of_defiance_spark |  |  |
| chrome_mox_imprint | enumerable |  | chrome_mox |  |  |
| cleanup_discard | pick-n | answerKeys=[discard] min=0 max=dynamic | (system) |  |  |
| cloak_and_dagger_entwined_exile | enumerable |  | cloak_and_dagger_entwined |  |  |
| coalition_relic_hues | palette | key=colors symbols=[W,U,B,R,G] count=dynamic | coalition_relic |  |  |
| concealing_curtains_extract | enumerable |  | concealing_curtains |  |  |
| consider_surveil | confirm-decline | key=toGraveyard | consider |  |  |
| copy_retarget | targeted | key=targets of=entity min=0 | (system) |  |  |
| cori_steel_cutter_attach | enumerable |  | cori_steel_cutter |  |  |
| councils_judgment_vote | targeted | key=vote of=entity | councils_judgment |  |  |
| currency_converter_bank | enumerable |  | currency_converter |  |  |
| currency_converter_toss | pick-n | answerKeys=[discard] min=1 max=1 | currency_converter |  |  |
| cycling_search_pick | enumerable |  | cycling_search | 1243 | `{"target":"player_1_main_card_10"}` |
| dack_fayden_toss | pick-n | answerKeys=[discard] min=2 max=2 | dack_fayden |  |  |
| death_greeters_champion_back | enumerable |  | death_greeters_champion |  |  |
| deathrite_shaman_anycolor | enumerable |  | deathrite_shaman |  |  |
| declare_attackers | compose-declaration | schema=attackers answerKeys=[attackerIds,attackTargets] enumerable | (system) | 118 | `{"attackerIds":[]}` |
| declare_blockers | compose-declaration | schema=blockers answerKeys=[blocks] enumerable | (system) | 4 | `{"blocks":[]}` |
| deep_cavern_bat_exile | enumerable |  | deep_cavern_bat |  |  |
| demonic_tutor_search | enumerable |  | demonic_tutor |  |  |
| dig_bin | enumerable |  | (system) |  |  |
| dig_hand_bottom | pick-n | answerKeys=[hand,bottom] min=0 max=dynamic | (system) |  |  |
| displacer_kitten_aim | enumerable |  | displacer_kitten |  |  |
| doomsday_pile | pick-n | answerKeys=[cards] min=0 max=dynamic ordered=true | doomsday |  |  |
| duress_pick | enumerable |  | duress |  |  |
| elite_spellbinder_bind_pick | enumerable |  | elite_spellbinder |  |  |
| emeritus_of_ideation_reprepare | enumerable |  | emeritus_of_ideation |  |  |
| emeritus_of_truce_inkling | enumerable |  | emeritus_of_truce |  |  |
| emperor_of_bones_raise | enumerable |  | emperor_of_bones |  |  |
| emperor_of_bones_reap | enumerable |  | emperor_of_bones |  |  |
| emrakul_the_aeons_torn_annihilate | enumerable |  | emrakul_the_aeons_torn |  |  |
| endurance_bottom | enumerable |  | endurance | 1 | `{"player":null}` |
| entomb_search | enumerable |  | entomb |  |  |
| ephemerate_rebound_window | enumerable |  | ephemerate |  |  |
| esikas_chariot_copycat | enumerable |  | esikas_chariot |  |  |
| eternal_witness_pick | enumerable |  | eternal_witness |  |  |
| exhume_raise | enumerable |  | exhume |  |  |
| expedition_map_search | enumerable |  | expedition_map |  |  |
| expressive_iteration_sort | partition | bins=[hand,bottom,exile] | expressive_iteration |  |  |
| fable_of_the_mirror_breaker_rummage | enumerable |  | fable_of_the_mirror_breaker |  |  |
| fabled_passage_search | enumerable |  | fabled_passage | 22 | `{"cardId":"player_1_main_card_38"}` |
| faebloom_trick_snare | enumerable |  | faebloom_trick |  |  |
| faithless_looting_toss | pick-n | answerKeys=[discard] min=2 max=2 | faithless_looting |  |  |
| fear_of_missing_out_loot | enumerable |  | fear_of_missing_out |  |  |
| fear_of_missing_out_pick | enumerable |  | fear_of_missing_out |  |  |
| fetch_land_search | enumerable |  | (system) |  |  |
| fire_covenant_divide | division | key=division total=dynamic | fire_covenant |  |  |
| flash_keep | enumerable |  | flash |  |  |
| flash_sneak | enumerable |  | flash |  |  |
| flickerwisp_pick | enumerable |  | flickerwisp |  |  |
| formidable_speaker_offer | enumerable |  | formidable_speaker |  |  |
| formidable_speaker_search | enumerable |  | formidable_speaker |  |  |
| frantic_search_churn | enumerable |  | frantic_search |  |  |
| fury_divide | division | key=division total=4 | fury |  |  |
| galvanic_discharge_spend | enumerable |  | galvanic_discharge |  |  |
| generous_plunderer_stash | enumerable |  | generous_plunderer |  |  |
| giver_of_runes_hue | enumerable |  | giver_of_runes |  |  |
| goblin_engineer_search | enumerable |  | goblin_engineer |  |  |
| green_suns_zenith_search | enumerable |  | green_suns_zenith |  |  |
| grist_the_hunger_tide_feed | enumerable |  | grist_the_hunger_tide |  |  |
| guardian_scalelord_back | enumerable |  | guardian_scalelord |  |  |
| guardian_scalelord_raise | enumerable |  | guardian_scalelord |  |  |
| guide_of_souls_anoint | enumerable |  | guide_of_souls |  |  |
| gut_true_soul_zealot_raid | enumerable |  | gut_true_soul_zealot |  |  |
| imperial_seal_search | enumerable |  | imperial_seal |  |  |
| inti_seneschal_pump | enumerable |  | inti_seneschal |  |  |
| jace_the_mind_sculptor_seal | enumerable |  | jace_the_mind_sculptor |  |  |
| jace_vryns_prodigy_toss | enumerable |  | jace_vryns_prodigy |  |  |
| jaya_fiery_negotiator_pick_impulse | enumerable |  | jaya_fiery_negotiator |  |  |
| kaito_bane_of_nightmares_surveil | pick-n | answerKeys=[bin,top] min=0 ordered=true | kaito_bane_of_nightmares |  |  |
| karn_scion_of_urza_judge | enumerable |  | karn_scion_of_urza |  |  |
| karn_scion_of_urza_retrieve | enumerable |  | karn_scion_of_urza |  |  |
| ledger_shredder_shred | enumerable |  | ledger_shredder |  |  |
| legend_rule | targeted | key=keep of=entity | (system) |  |  |
| legion_extruder_aim | enumerable |  | legion_extruder |  |  |
| leovold_emissary_of_trest_may_draw | enumerable |  | leovold_emissary_of_trest |  |  |
| leyline_binding_bind_pick | enumerable |  | leyline_binding_bind |  |  |
| liliana_of_the_veil_condemn_pile | enumerable |  | liliana_of_the_veil |  |  |
| liliana_of_the_veil_split | pick-n | answerKeys=[pile] min=0 | liliana_of_the_veil |  |  |
| liliana_of_the_veil_toss | enumerable |  | liliana_of_the_veil |  |  |
| loran_of_the_third_path_aim | enumerable |  | loran_of_the_third_path |  |  |
| luminarch_aspirant_bless | enumerable |  | luminarch_aspirant |  |  |
| lutri_the_spellchaser_echo_pick | targeted | key=spell of=entity | lutri_the_spellchaser |  |  |
| madness_window | enumerable |  | (system) |  |  |
| magda_brazen_outlaw_search | enumerable |  | magda_brazen_outlaw |  |  |
| malcolm_alluring_scoundrel_toss | enumerable |  | malcolm_alluring_scoundrel |  |  |
| mana_vault_rewind | enumerable |  | mana_vault |  |  |
| manamorphose_fix | palette | key=mana symbols=[W,U,B,R,G] count=2 | manamorphose |  |  |
| manifold_mouse_combat_mode | enumerable |  | manifold_mouse |  |  |
| map_token_sift | enumerable |  | map_token |  |  |
| master_of_death_rise | confirm-decline | key=rise | master_of_death |  |  |
| melded_moxite_rummage | enumerable |  | melded_moxite |  |  |
| metamorphosis_fanatic_raise | enumerable |  | metamorphosis_fanatic |  |  |
| minsc_and_boo_aim_hurl | enumerable |  | minsc_and_boo |  |  |
| minsc_and_boo_summon_boo | enumerable |  | minsc_and_boo |  |  |
| minsc_and_boo_throw | enumerable |  | minsc_and_boo |  |  |
| miracle_cast | confirm-decline | key=cast | (system) |  |  |
| miracle_reveal | confirm-decline | key=reveal | (system) |  |  |
| moloid_token_grind | enumerable |  | moloid_token |  |  |
| mox_diamond_pay | enumerable |  | mox_diamond |  |  |
| mulligan | compose-declaration | schema=mulligan answerKeys=[mulligan,keep,bottom] enumerable | (system) | 7569 | `{"mulligan":true}` |
| multiversal_passage_attune | mode-select | key=type | multiversal_passage |  |  |
| myr_battlesphere_charge | pick-n | answerKeys=[tap] min=0 | myr_battlesphere |  |  |
| mystical_tutor_search | enumerable |  | mystical_tutor |  |  |
| narset_parter_of_veils_dig | enumerable |  | narset_parter_of_veils |  |  |
| natural_order_search | enumerable |  | natural_order |  |  |
| night_nurse_healer_of_heroes_heal | enumerable |  | night_nurse_healer_of_heroes |  |  |
| nissa_who_shakes_the_world_fetch_forests | pick-n | answerKeys=[cards] min=0 | nissa_who_shakes_the_world |  |  |
| oath_of_druids_oath | enumerable |  | oath_of_druids |  |  |
| occult_epiphany_toss | pick-n | answerKeys=[discard] min=0 max=dynamic | occult_epiphany |  |  |
| okoye_mighty_and_adored_aim | enumerable |  | okoye_mighty_and_adored |  |  |
| oliphaunt_aim | enumerable |  | oliphaunt |  |  |
| once_upon_a_time_dig | enumerable |  | once_upon_a_time |  |  |
| opt_scry | enumerable |  | opt |  |  |
| orcish_bowmasters_aim | enumerable |  | orcish_bowmasters |  |  |
| order_triggers | order | key=order | (system) | 6 | `{"order":[0,1]}` |
| overlord_of_the_balemurk_reclaim | enumerable |  | overlord_of_the_balemurk |  |  |
| palace_jailer_pick_prisoner | enumerable |  | palace_jailer |  |  |
| palantir_of_orthanc_oracle | enumerable |  | palantir_of_orthanc |  |  |
| palantir_of_orthanc_scry | enumerable |  | palantir_of_orthanc |  |  |
| path_basic_search | enumerable |  | (system) |  |  |
| pay_or_counter | confirm-decline | key=pay | (system) | 3 | `{"pay":false}` |
| phantasmal_image_mirror | enumerable |  | phantasmal_image |  |  |
| phelia_exuberant_shepherd_fetch | enumerable |  | phelia_exuberant_shepherd |  |  |
| phlage_aim | enumerable |  | phlage |  |  |
| phyrexian_dragon_engine_wheel | enumerable |  | phyrexian_dragon_engine |  |  |
| phyrexian_metamorph_mirror | enumerable |  | phyrexian_metamorph |  |  |
| pillage_the_bog_delve | targeted | key=toHand of=entity | pillage_the_bog |  |  |
| ponder_arrange | order | key=order | ponder |  |  |
| portable_hole_bind_pick | enumerable |  | portable_hole_bind |  |  |
| portal_to_phyrexia_pick | enumerable |  | portal_to_phyrexia |  |  |
| portal_to_phyrexia_toll | pick-n | answerKeys=[sacrifice] min=0 max=dynamic | portal_to_phyrexia |  |  |
| preordain_scry | pick-n | answerKeys=[toTop,toBottom] min=0 ordered=true | preordain |  |  |
| profts_eidetic_memory_aim | enumerable |  | profts_eidetic_memory |  |  |
| pyrogoyf_aim | enumerable |  | pyrogoyf |  |  |
| questing_beast_strike | enumerable |  | questing_beast |  |  |
| relic_of_sauron_toss | enumerable |  | relic_of_sauron |  |  |
| screaming_nemesis_reflect | enumerable |  | screaming_nemesis |  |  |
| scythecat_cub_aim | enumerable |  | scythecat_cub |  |  |
| seasoned_pyromancer_kindle | pick-n | answerKeys=[discard] min=2 max=2 | seasoned_pyromancer |  |  |
| sensational_she_hulk_smash | enumerable |  | sensational_she_hulk |  |  |
| senseis_divining_top_arrange | order | key=order | senseis_divining_top |  |  |
| sewer_veillance_cam_twist | enumerable |  | sewer_veillance_cam |  |  |
| shelldock_isle_stash | enumerable |  | shelldock_isle |  |  |
| sheoldreds_edict_pick | enumerable |  | sheoldreds_edict |  |  |
| shockland_entry | confirm-decline | key=payLife enumerable | (system) | 8 | `{"payLife":true}` |
| shorikai_genesis_engine_stash | enumerable |  | shorikai_genesis_engine |  |  |
| show_and_tell_reveal | enumerable |  | show_and_tell |  |  |
| skyclave_apparition_seize | enumerable |  | skyclave_apparition |  |  |
| sleight_of_hand_pick | enumerable |  | sleight_of_hand |  |  |
| smugglers_copter_loot | enumerable |  | smugglers_copter |  |  |
| smugglers_copter_stash | enumerable |  | smugglers_copter |  |  |
| snapcaster_mage_grant | enumerable |  | snapcaster_mage |  |  |
| sneak_attack_pick | enumerable |  | sneak_attack |  |  |
| solitude_banish | enumerable |  | solitude |  |  |
| soul_guide_lantern_exile | enumerable |  | soul_guide_lantern |  |  |
| spellseeker_search | enumerable |  | spellseeker |  |  |
| springheart_nantuko_landfall_pay | enumerable |  | springheart_nantuko |  |  |
| squee_goblin_nabob_return | confirm-decline | key=return | squee_goblin_nabob |  |  |
| stoneforge_mystic_drop | enumerable |  | stoneforge_mystic |  |  |
| stoneforge_mystic_search | enumerable |  | stoneforge_mystic |  |  |
| stormchasers_talent_recall | enumerable |  | stormchasers_talent |  |  |
| subtlety_aim | enumerable |  | subtlety |  |  |
| subtlety_tuck | mode-select | key=where modes=[top,bottom] | subtlety |  |  |
| superior_spider_man_mind_swap | enumerable |  | superior_spider_man |  |  |
| surveil | confirm-decline | key=toGraveyard | (system) |  |  |
| surveil_bin | pick-n | answerKeys=[bin,top] min=0 ordered=true | (system) |  |  |
| survival_of_the_fittest_search | enumerable |  | survival_of_the_fittest |  |  |
| tamiyo_collector_of_tales_name_a_card | name | key=name | tamiyo_collector_of_tales |  |  |
| teferi_emblem_aim | enumerable |  | teferi_emblem |  |  |
| teferi_hero_of_dominaria_untap | pick-n | answerKeys=[lands] min=0 max=2 | teferi_hero_of_dominaria |  |  |
| territorial_kavu_marauder | mode-select | key=mode modes=[loot,exile] | territorial_kavu |  |  |
| tersa_lightshatter_loot | pick-n | answerKeys=[discard] min=0 max=2 | tersa_lightshatter |  |  |
| tezzeret_cruel_captain_search | enumerable |  | tezzeret_cruel_captain |  |  |
| tezzeret_emblem_aim | enumerable |  | tezzeret_emblem |  |  |
| thassas_oracle_arrange | order | key=order | thassas_oracle |  |  |
| the_legend_of_roku_attune | enumerable |  | the_legend_of_roku |  |  |
| the_mightstone_and_weakstone_mode | mode-select | key=mode modes=[draw,weaken] | the_mightstone_and_weakstone |  |  |
| the_wondrous_wasp_aim | enumerable |  | the_wondrous_wasp |  |  |
| thieving_skydiver_steal | enumerable |  | thieving_skydiver |  |  |
| three_steps_ahead_discard | pick-n | answerKeys=[discard] min=1 max=1 | three_steps_ahead |  |  |
| through_the_breach_pick | enumerable |  | through_the_breach |  |  |
| thundertrap_trainer_pick | enumerable |  | thundertrap_trainer |  |  |
| tidehollow_sculler_exile | enumerable |  | tidehollow_sculler |  |  |
| time_spiral_unwind | enumerable |  | time_spiral |  |  |
| tinker_search | enumerable |  | tinker |  |  |
| tishanas_tidebinder_aim | enumerable |  | tishanas_tidebinder |  |  |
| titania_protector_of_argoth_pick_land | enumerable |  | titania_protector_of_argoth |  |  |
| torsten_founder_of_benalia_sift | pick-n | answerKeys=[take] min=0 | torsten_founder_of_benalia |  |  |
| traumatic_critique_toss | pick-n | answerKeys=[discard] min=1 max=1 | traumatic_critique |  |  |
| twilight_diviner_pick | targeted | key=copy of=entity | twilight_diviner |  |  |
| ugin_eye_of_the_storms_aim | enumerable |  | ugin_eye_of_the_storms |  |  |
| ugin_eye_of_the_storms_tutor | pick-n | answerKeys=[cardIds] min=0 | ugin_eye_of_the_storms |  |  |
| uro_landfall | enumerable |  | uro |  |  |
| urzas_saga_relic | enumerable |  | urzas_saga |  |  |
| vampiric_tutor_search | enumerable |  | vampiric_tutor |  |  |
| vengevine_rise | confirm-decline | key=rise | vengevine |  |  |
| vibrance_blaze | enumerable |  | vibrance |  |  |
| vibrance_fetch | enumerable |  | vibrance |  |  |
| wan_shi_tong_all_knowing_aim | enumerable |  | wan_shi_tong_all_knowing |  |  |
| wan_shi_tong_all_knowing_place | mode-select | key=position modes=[second,bottom] | wan_shi_tong_all_knowing |  |  |
| ward_ransom | confirm-decline | key=pay | (system) |  |  |
| wishclaw_talisman_search | enumerable |  | wishclaw_talisman |  |  |
| wistfulness_toss | pick-n | answerKeys=[discard] min=1 max=1 | wistfulness |  |  |
| wistfulness_uproot | enumerable |  | wistfulness |  |  |
| witch_enchanter_dispel | enumerable |  | witch_enchanter |  |  |
| woodfall_primus_smash_target | enumerable |  | woodfall_primus_smash |  |  |

## hearthstone — 1 choice templates

Shapes: pick-n×1

| template | kind | shape | posts from | fuzz× | example answer |
| --- | --- | --- | --- | ---: | --- |
| mulligan | pick-n | answerKeys=[replace] min=0 enumerable | (system) | 408 | `{"replace":["player_1_main_card_24"]}` |

## grand-archive — 17 choice templates

Shapes: enumerable×10, order×2, confirm-decline×1, partition×1, mode-select×1, pick-n×1, compose-declaration×1

| template | kind | shape | posts from | fuzz× | example answer |
| --- | --- | --- | --- | ---: | --- |
| arcanists_prism_order | order | key=order | arcanists_prism | 35 | `{"order":["player_2_main_card_2","player_2_main_card_14","player_2_main_card_50","player_2_main_card_9","player_2_main_card_27"]}` |
| banish_for_draw | confirm-decline | key=banish enumerable | (system) | 56 | `{"banish":false}` |
| creative_shock_damage | enumerable |  | creative_shock |  |  |
| creative_shock_discard | enumerable |  | creative_shock | 68 | `{"cardId":"player_2_main_card_13"}` |
| crux_sight_return | enumerable |  | crux_sight |  |  |
| glimpse | partition | bins=[top,bottom] ordered=true enumerable | (system) | 35 | `{"top":["player_2_main_card_18","player_2_main_card_51","player_2_main_card_42","player_2_main_card_52"],"bottom":[]}` |
| intercept | mode-select | key=redirect modes=[redirect] enumerable | (system) | 16 | `{"redirect":false}` |
| lorraine_wandering_warrior_tutor | enumerable |  | lorraine_wandering_warrior |  |  |
| order_triggers | order | key=order | (system) | 16 | `{"order":[0,1]}` |
| ornamental_greatsword_buff | enumerable |  | ornamental_greatsword |  |  |
| power_overwhelming_remove | enumerable |  | power_overwhelming |  |  |
| prismatic_edge_fire | enumerable |  | prismatic_edge |  |  |
| retaliation | pick-n | answerKeys=[retaliators] min=0 enumerable | (system) | 10 | `{"retaliators":[]}` |
| spirit_blade_ascension_tutor | enumerable |  | spirit_blade_ascension |  |  |
| spirit_blade_dispersion_resolve | compose-declaration | schema=spirit-blade-dispersion answerKeys=[weapons,split] | spirit_blade_dispersion | 8 | `{"weapons":["player_1_material_card_9"],"split":[{"target":"player_1_main_card_43","amount":3}]}` |
| spirit_blade_ghost_strike_boon | enumerable |  | spirit_blade_ghost_strike | 164 | `{"weaponId":"player_1_main_card_8"}` |
| weaponsmith_durability | enumerable |  | weaponsmith |  |  |
