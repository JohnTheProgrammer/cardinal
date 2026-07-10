// ─── Hero plate: flat utility panel (Cockatrice pivot) ───────────────────────
// The hero is still a live game entity — an attack source and target — so the
// plate keeps the full interaction surface (press-to-arm power button, weapon
// hover, outline affordances). Only the chrome is flat: a bordered rectangle
// of name + counters, no portrait art, no gems, no glows.

import { Circle, Container, FederatedPointerEvent, Graphics, Text, TextStyle } from 'pixi.js';
import { COLORS, FLAT, FONT_BODY, LAYOUT } from '../../theme';
import { artSprite } from './art';
import type { HSCardInstance, HState } from './engine';
import { heroAttackPower } from './engine';
import { HERO_POWER_INFO, HERO_NAMES } from './cardText';

const W = 176;
const H = 84;

export class HeroSprite extends Container {
  readonly playerId: string;
  readonly heroId: string;

  private readonly plate: Graphics;
  private readonly lifeText: Text;
  private readonly infoText: Text;
  private readonly weaponText: Text;
  private readonly frozenTag: Text;
  private readonly powerButton: Container;
  private readonly powerBg: Graphics;
  private readonly powerLabel: Text;

  /** Pressing the power button (arming/targeting is the table's business).
   *  Passes the pointer event: gesture math needs the REAL press position —
   *  measuring from the button's center misreads edge-clicks as drags. */
  onPowerPress?: (e: FederatedPointerEvent) => void;
  /** Hovering the power button (true = show info, false = hide). */
  onPowerHover?: (over: boolean) => void;
  /** Hovering the weapon line: the equipped weapon card, or null on leave. */
  onWeaponHover?: (card: HSCardInstance | null) => void;

  private weaponInstance: HSCardInstance | null = null;
  private powerUsable = false;
  private powerUsed = false;

  constructor(playerId: string, powerId: string, powerOffset?: { x: number; y: number }) {
    super();
    const pOff = powerOffset ?? { x: LAYOUT.heroPowerOffset.x, y: LAYOUT.heroPowerOffset.y };
    this.playerId = playerId;
    this.heroId = `hero_${playerId}`;

    this.plate = new Graphics();
    this.addChild(this.plate);
    this.drawPlate(false);

    // hero portrait (user: render the heroes in the player box) — flat-framed
    // art thumb on the plate's left; texts shift right beside it
    const art = artSprite(powerId ? `hero_${powerId}` : `hero_${playerId}_face`, 'hero', 52, 70);
    art.position.set(-W / 2 + 32, 0);
    const mask = new Graphics();
    mask.rect(-W / 2 + 6, -H / 2 + 7, 52, 70).fill(0xffffff);
    art.mask = mask;
    this.addChild(art, mask);
    const rim = new Graphics();
    rim.rect(-W / 2 + 6, -H / 2 + 7, 52, 70).stroke({ width: 1, color: FLAT.paneBorder });
    this.addChild(rim);

    const name = new Text({
      text: HERO_NAMES[playerId] ?? playerId,
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 11, fontWeight: 'bold', fill: FLAT.text, wordWrap: true, wordWrapWidth: 108, lineHeight: 13 }),
    });
    name.position.set(-W / 2 + 64, -H / 2 + 4);
    this.addChild(name);

    this.lifeText = new Text({
      text: 'Life 30',
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 17, fontWeight: 'bold', fill: 0xff9a8a }),
    });
    this.lifeText.position.set(-W / 2 + 64, -H / 2 + 33);
    this.addChild(this.lifeText);

    this.infoText = new Text({
      text: '',
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 12, fill: FLAT.textDim }),
    });
    this.infoText.position.set(-W / 2 + 64, -H / 2 + 55);
    this.addChild(this.infoText);

    this.weaponText = new Text({
      text: '',
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 12, fill: 0xd8c06a }),
    });
    this.weaponText.position.set(-W / 2 + 64, -H / 2 + 69);
    this.weaponText.eventMode = 'static';
    this.weaponText.on('pointerover', () => this.onWeaponHover?.(this.weaponInstance));
    this.weaponText.on('pointerout', () => this.onWeaponHover?.(null));
    this.addChild(this.weaponText);

    this.frozenTag = new Text({
      text: 'FROZEN',
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 11, fontWeight: 'bold', fill: COLORS.frost }),
    });
    this.frozenTag.anchor.set(1, 0);
    this.frozenTag.position.set(W / 2 - 8, -H / 2 + 5);
    this.frozenTag.visible = false;
    this.addChild(this.frozenTag);

    // hero power: flat button right of the plate, same center as the old
    // circular one (e2e presses it off-center — geometry is a contract)
    this.powerButton = new Container();
    this.powerBg = new Graphics();
    this.powerButton.addChild(this.powerBg);
    const info = HERO_POWER_INFO[powerId];
    this.powerLabel = new Text({
      text: `${info?.name ?? powerId ?? 'Power'}\n(2)`,
      style: new TextStyle({
        fontFamily: FONT_BODY, fontSize: 10, fontWeight: 'bold', fill: FLAT.buttonText,
        align: 'center', wordWrap: true, wordWrapWidth: 66,
      }),
    });
    this.powerLabel.anchor.set(0.5);
    this.powerButton.addChild(this.powerLabel);
    this.drawPower();
    this.powerButton.position.set(pOff.x, pOff.y);
    this.powerButton.hitArea = new Circle(0, 0, 38);
    this.powerButton.eventMode = 'static';
    this.powerButton.cursor = 'pointer';
    // press (not tap) arms the power, so click-move-click and drag both work
    this.powerButton.on('pointerdown', e => {
      e.stopPropagation();
      this.onPowerPress?.(e);
    });
    this.powerButton.on('pointerover', () => this.onPowerHover?.(true));
    this.powerButton.on('pointerout', () => this.onPowerHover?.(false));
    this.addChild(this.powerButton);
  }

  private drawPlate(frozen: boolean): void {
    const g = this.plate;
    g.clear();
    g.rect(-W / 2, -H / 2, W, H).fill({ color: FLAT.panelBg });
    g.rect(-W / 2, -H / 2, W, H).stroke({ width: frozen ? 2 : 1, color: frozen ? COLORS.frost : FLAT.paneBorder });
  }

  private drawPower(): void {
    const g = this.powerBg;
    const usable = this.powerUsable && !this.powerUsed;
    g.clear();
    g.rect(-34, -28, 68, 56).fill({ color: usable ? 0x2e4a2e : FLAT.button });
    g.rect(-34, -28, 68, 56).stroke({ width: 1, color: usable ? 0x58e06a : FLAT.buttonBorder });
    this.powerLabel.style.fill = this.powerUsed ? 0x6a6a70 : usable ? 0x9ef29b : FLAT.buttonText;
    this.powerButton.alpha = this.powerUsed ? 0.55 : 1;
  }

  update(state: HState): void {
    const pid = this.playerId;
    const hp = state.counters.health[pid] ?? 0;
    this.lifeText.text = `Life ${hp}`;
    this.lifeText.style.fill = hp < 10 ? 0xff5a4a : 0xff9a8a;

    const armor = state.counters.armor[pid] ?? 0;
    const atk = heroAttackPower(state, pid);
    this.infoText.text = [
      armor > 0 ? `Armor ${armor}` : null,
      atk > 0 ? `Attack ${atk}` : null,
    ].filter(Boolean).join('   ');

    const weapon = state.fields.weapon[pid]?.[0];
    this.weaponInstance = weapon ?? null;
    this.weaponText.text = weapon
      ? `${weapon.name} ${heroAttackPower(state, pid)}/${weapon.counters?.durability ?? 0}`
      : '';

    this.frozenTag.visible = state.counters.hero_frozen[pid] === true;
    this.drawPlate(this.frozenTag.visible);

    this.powerUsed = state.counters.hero_power_used[pid] === true;
    this.drawPower();
    // ready/power affordances — the Table drives them from the host's
    // legal-action list (setReady / setPowerUsable)
  }

  /** Affordance on the power button (driven by the action list). */
  setPowerUsable(on: boolean): void {
    this.powerUsable = on;
    this.drawPower();
  }

  // Outline affordance language (see MinionSprite): green = actionable,
  // orange-red = staged.
  setReady(ready: boolean): void {
    this.flagReady = ready;
    this.redrawOutline();
  }

  setTargetable(on: boolean): void {
    this.flagTargetable = on;
    this.redrawOutline();
  }

  setSelected(on: boolean): void {
    this.flagSelected = on;
    this.redrawOutline();
  }

  private redrawOutline(): void {
    const kind = this.flagSelected ? 'selected' : (this.flagTargetable || this.flagReady) ? 'select' : null;
    if (kind === this.outlineKind) return;
    this.outlineKind = kind;
    if (!this.outlineRing) {
      this.outlineRing = new Graphics();
      this.addChild(this.outlineRing);
    }
    const o = this.outlineRing;
    o.clear();
    if (kind) {
      const color = kind === 'selected' ? COLORS.selectedOutline : COLORS.selectableOutline;
      o.rect(-W / 2 - 4, -H / 2 - 4, W + 8, H + 8).stroke({ width: kind === 'selected' ? 4 : 3, color });
    }
  }
  private flagReady = false;
  private flagTargetable = false;
  private flagSelected = false;
  private outlineKind: 'select' | 'selected' | null = null;
  private outlineRing: Graphics | null = null;
}
