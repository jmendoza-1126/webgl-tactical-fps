import type { MatchHudState, Team } from '../types/game';

export type BuyItemId =
  | 'p45'
  | 'p9'
  | 'h50'
  | 'r47'
  | 't16'
  | 'sr338'
  | 'armor'
  | 'armor_helmet'
  | 'frag'
  | 'stun'
  | 'defuse_kit';

export type TeamChoice = 'T' | 'CT' | 'AUTO';

export interface BuyMenuCallbacks {
  onPurchase: (item: BuyItemId) => boolean | void;
  onSelectTeam: (choice: TeamChoice) => void;
  onClose: () => void;
}

export interface BuyMenuOptions {
  root?: HTMLElement;
  callbacks: BuyMenuCallbacks;
  autoBindKeys?: boolean;
}

type BuyCategoryKey = 'root' | 'pistols' | 'rifles' | 'sniper' | 'equipment';

interface BuyCatalogItem {
  id: BuyItemId;
  key: string;
  name: string;
  price: number;
  team: 'T' | 'CT' | 'BOTH';
  summary: string;
}

const BUY_CATALOG: Record<Exclude<BuyCategoryKey, 'root'>, readonly BuyCatalogItem[]> = {
  pistols: [
    {
      id: 'p45',
      key: '1',
      name: 'P-45 Suppressed',
      price: 500,
      team: 'BOTH',
      summary: '12-round .45 ACP | Detachable silencer | Crisp accuracy'
    },
    {
      id: 'p9',
      key: '2',
      name: 'P-9 Sidearm',
      price: 400,
      team: 'BOTH',
      summary: '20-round 9mm | Semi / 3-Round Burst | High capacity'
    },
    {
      id: 'h50',
      key: '3',
      name: 'H-50 Sidearm',
      price: 650,
      team: 'BOTH',
      summary: '7-round .50 AE | Massive stopping power | Wall penetration'
    }
  ],
  rifles: [
    {
      id: 'r47',
      key: '1',
      name: 'R-47 Rifle',
      price: 2500,
      team: 'T',
      summary: '30-round 7.62mm | 1-tap headshot | Attackers (Red Team) only'
    },
    {
      id: 't16',
      key: '2',
      name: 'T-16 Carbine',
      price: 3100,
      team: 'CT',
      summary: '30-round 5.56mm | Detachable silencer | Defenders (Blue Team) only'
    }
  ],
  sniper: [
    {
      id: 'sr338',
      key: '1',
      name: 'SR-338 Sniper',
      price: 4750,
      team: 'BOTH',
      summary: '10-round .338 | 2x Zoom | Lethal chest/head hit'
    }
  ],
  equipment: [
    {
      id: 'armor',
      key: '1',
      name: 'Tactical Armor',
      price: 650,
      team: 'BOTH',
      summary: '100 Armor | Reduces chest & stomach bullet damage'
    },
    {
      id: 'armor_helmet',
      key: '2',
      name: 'Tactical Armor + Helmet',
      price: 1000,
      team: 'BOTH',
      summary: '100 Armor + Helmet | Protects against fatal pistol/rifle headshots'
    },
    {
      id: 'frag',
      key: '3',
      name: 'Frag Grenade',
      price: 300,
      team: 'BOTH',
      summary: 'High-explosive fragmentation grenade (Slot 4)'
    },
    {
      id: 'stun',
      key: '4',
      name: 'Stun Charge',
      price: 200,
      team: 'BOTH',
      summary: 'Concussion stun charge — blinds enemies facing detonation'
    },
    {
      id: 'defuse_kit',
      key: '5',
      name: 'Defuse Kit',
      price: 200,
      team: 'CT',
      summary: 'Halves Breach Charge defuse time to 5.0 seconds | Defenders (Blue Team) only'
    }
  ]
};

const ROOT_CATEGORIES: readonly { key: string; cat: Exclude<BuyCategoryKey, 'root'>; label: string }[] = [
  { key: '1', cat: 'pistols', label: 'Pistols' },
  { key: '2', cat: 'rifles', label: 'Rifles' },
  { key: '3', cat: 'sniper', label: 'Sniper' },
  { key: '4', cat: 'equipment', label: 'Equipment' }
];

function injectBuyMenuStyles(): void {
  if (document.getElementById('buy-menu-styles')) return;
  const style = document.createElement('style');
  style.id = 'buy-menu-styles';
  style.textContent = `
    .buy-menu-backdrop {
      position: absolute;
      inset: 0;
      display: none;
      align-items: center;
      justify-content: center;
      background: rgba(5, 8, 12, 0.42);
      z-index: 32;
      font-family: 'Tahoma', 'Trebuchet MS', 'Segoe UI', sans-serif;
    }
    .buy-menu-backdrop.open {
      display: flex;
    }
    .buy-menu-panel {
      width: min(640px, 92vw);
      background: rgba(20, 26, 33, 0.92);
      border: 1px solid rgba(255, 176, 0, 0.62);
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(255, 255, 255, 0.08);
      color: #ffb000;
      padding: 16px 18px;
      border-radius: 2px;
    }
    .buy-menu-panel.team-panel {
      width: min(440px, 90vw);
    }
    .buy-menu-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid rgba(255, 176, 0, 0.35);
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    .buy-menu-title {
      font-size: 18px;
      font-weight: 700;
      letter-spacing: 1px;
      text-transform: uppercase;
    }
    .buy-menu-meta {
      font-size: 13px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      color: #54e865;
    }
    .buy-menu-body {
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      gap: 14px;
    }
    .buy-menu-panel.team-panel .buy-menu-body {
      grid-template-columns: 1fr;
    }
    .buy-menu-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .buy-menu-btn {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      width: 100%;
      text-align: left;
      padding: 8px 11px;
      background: rgba(14, 19, 25, 0.82);
      border: 1px solid rgba(255, 176, 0, 0.36);
      color: #ffb000;
      font-family: inherit;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      border-radius: 2px;
      transition: background 90ms ease, border-color 90ms ease;
    }
    .buy-menu-btn:hover:not(:disabled) {
      background: rgba(255, 176, 0, 0.16);
      border-color: #ffb000;
    }
    .buy-menu-btn:disabled {
      opacity: 0.42;
      cursor: not-allowed;
      color: #b49a66;
    }
    .buy-menu-btn-key {
      display: inline-block;
      min-width: 18px;
      color: #ffe29a;
    }
    .buy-menu-btn-price {
      font-variant-numeric: tabular-nums;
      color: #6ce87b;
    }
    .buy-menu-btn:disabled .buy-menu-btn-price {
      color: #ff6254;
    }
    .buy-menu-btn.close-btn {
      margin-top: 6px;
      border-color: rgba(200, 200, 200, 0.3);
      color: #d6d0c0;
    }
    .buy-menu-btn.t-btn {
      color: #ff6d5e;
      border-color: rgba(255, 90, 74, 0.48);
    }
    .buy-menu-btn.ct-btn {
      color: #9ad0ff;
      border-color: rgba(154, 208, 255, 0.48);
    }
    .buy-menu-info {
      background: rgba(12, 16, 21, 0.78);
      border: 1px solid rgba(255, 176, 0, 0.25);
      padding: 12px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 10px;
      border-radius: 2px;
    }
    .buy-menu-info-title {
      font-size: 14px;
      font-weight: 700;
      color: #ffe4a1;
      margin-bottom: 4px;
    }
    .buy-menu-info-desc {
      font-size: 12px;
      line-height: 1.45;
      color: #c8c4b8;
    }
    .buy-menu-info-warn {
      font-size: 11px;
      font-weight: 700;
      color: #ff5a4a;
      min-height: 16px;
    }
    .buy-menu-footer {
      margin-top: 10px;
      padding-top: 8px;
      border-top: 1px solid rgba(255, 176, 0, 0.22);
      font-size: 11px;
      color: #b7b3a6;
      display: flex;
      justify-content: space-between;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Sandline Tactical numbered `B` Buy Menu and `M` Team Switch overlay.
 * Supports both mouse clicks and number keys (1-5, 0, Escape).
 */
export class BuyMenu {
  private root: HTMLElement;
  private callbacks: BuyMenuCallbacks;

  private buyBackdrop: HTMLDivElement;
  private buyMetaEl: HTMLDivElement;
  private buyTitleEl: HTMLDivElement;
  private buyListEl: HTMLDivElement;
  private infoTitleEl: HTMLDivElement;
  private infoDescEl: HTMLDivElement;
  private infoWarnEl: HTMLDivElement;

  private teamBackdrop: HTMLDivElement;

  private buyOpen = false;
  private teamOpen = false;
  private category: BuyCategoryKey = 'root';

  private currentMoney = 800;
  private currentTeam: Team = 'CT';
  private inBuyZone = true;
  private armor = 0;
  private hasHelmet = false;
  private hasDefuseKit = false;

  private prevRenderSignature = '';
  private boundKeyListener: ((e: KeyboardEvent) => void) | null = null;

  constructor(options: BuyMenuOptions) {
    injectBuyMenuStyles();
    this.root = options.root ?? document.getElementById('game-root') ?? document.body;
    this.callbacks = options.callbacks;

    // 1. Buy Menu DOM
    this.buyBackdrop = document.createElement('div');
    this.buyBackdrop.className = 'buy-menu-backdrop';

    const buyPanel = document.createElement('div');
    buyPanel.className = 'buy-menu-panel';

    const header = document.createElement('div');
    header.className = 'buy-menu-header';
    this.buyTitleEl = document.createElement('div');
    this.buyTitleEl.className = 'buy-menu-title';
    this.buyTitleEl.textContent = 'Buy Menu';
    this.buyMetaEl = document.createElement('div');
    this.buyMetaEl.className = 'buy-menu-meta';
    this.buyMetaEl.textContent = '$800';
    header.append(this.buyTitleEl, this.buyMetaEl);

    const body = document.createElement('div');
    body.className = 'buy-menu-body';
    this.buyListEl = document.createElement('div');
    this.buyListEl.className = 'buy-menu-list';

    const infoBox = document.createElement('div');
    infoBox.className = 'buy-menu-info';
    const infoTop = document.createElement('div');
    this.infoTitleEl = document.createElement('div');
    this.infoTitleEl.className = 'buy-menu-info-title';
    this.infoDescEl = document.createElement('div');
    this.infoDescEl.className = 'buy-menu-info-desc';
    infoTop.append(this.infoTitleEl, this.infoDescEl);
    this.infoWarnEl = document.createElement('div');
    this.infoWarnEl.className = 'buy-menu-info-warn';
    infoBox.append(infoTop, this.infoWarnEl);

    body.append(this.buyListEl, infoBox);

    const footer = document.createElement('div');
    footer.className = 'buy-menu-footer';
    footer.innerHTML = '<span>Use Number Keys [1-5] or Click</span><span>[0] Back / Close</span>';

    buyPanel.append(header, body, footer);
    this.buyBackdrop.appendChild(buyPanel);

    // 2. Team Switch Overlay DOM
    this.teamBackdrop = document.createElement('div');
    this.teamBackdrop.className = 'buy-menu-backdrop';

    const teamPanel = document.createElement('div');
    teamPanel.className = 'buy-menu-panel team-panel';

    const teamHeader = document.createElement('div');
    teamHeader.className = 'buy-menu-header';
    const teamTitle = document.createElement('div');
    teamTitle.className = 'buy-menu-title';
    teamTitle.textContent = 'Select Team';
    teamHeader.appendChild(teamTitle);

    const teamBody = document.createElement('div');
    teamBody.className = 'buy-menu-body';
    const teamList = document.createElement('div');
    teamList.className = 'buy-menu-list';

    const tBtn = this.makeButton('1', 'Attackers (Red Team)', '', 't-btn', () => this.selectTeam('T'));
    const ctBtn = this.makeButton('2', 'Defenders (Blue Team)', '', 'ct-btn', () =>
      this.selectTeam('CT')
    );
    const autoBtn = this.makeButton('5', 'Auto-Assign', '', '', () => this.selectTeam('AUTO'));
    const cancelBtn = this.makeButton('0', 'Cancel', '', 'close-btn', () => this.callbacks.onClose());

    teamList.append(tBtn, ctBtn, autoBtn, cancelBtn);
    teamBody.appendChild(teamList);
    teamPanel.append(teamHeader, teamBody);
    this.teamBackdrop.appendChild(teamPanel);

    this.root.append(this.buyBackdrop, this.teamBackdrop);

    if (options.autoBindKeys !== false) {
      this.boundKeyListener = (e: KeyboardEvent) => {
        if (!this.buyOpen && !this.teamOpen) return;
        const consumed = this.handleKey(e.key);
        if (consumed) {
          e.preventDefault();
          e.stopPropagation();
        }
      };
      window.addEventListener('keydown', this.boundKeyListener, { capture: true });
    }
  }

  public update(state: MatchHudState): void {
    this.currentMoney = Math.max(0, Math.round(state.money));
    this.currentTeam = state.playerTeam;
    this.inBuyZone = state.inBuyZone;
    this.armor = Math.round(state.armor);
    this.hasHelmet = state.hasHelmet;
    this.hasDefuseKit = state.hasDefuseKit;

    if (state.buyMenuOpen !== this.buyOpen) {
      this.buyOpen = state.buyMenuOpen;
      if (this.buyOpen) {
        this.category = 'root';
        this.prevRenderSignature = '';
        this.buyBackdrop.classList.add('open');
      } else {
        this.buyBackdrop.classList.remove('open');
      }
    }

    if (state.teamMenuOpen !== this.teamOpen) {
      this.teamOpen = state.teamMenuOpen;
      if (this.teamOpen) {
        this.teamBackdrop.classList.add('open');
      } else {
        this.teamBackdrop.classList.remove('open');
      }
    }

    if (this.buyOpen) {
      const sig = `${this.category}|${this.currentMoney}|${this.currentTeam}|${this.inBuyZone ? 1 : 0}|${this.armor}|${this.hasHelmet ? 1 : 0}|${this.hasDefuseKit ? 1 : 0}`;
      if (sig !== this.prevRenderSignature) {
        this.prevRenderSignature = sig;
        this.renderBuyMenu();
      }
    }
  }

  /**
   * Handle a pressed key character (`'1'..'5'`, `'0'`, `'Escape'`).
   * Returns `true` if the menu consumed the key.
   */
  public handleKey(key: string): boolean {
    if (this.teamOpen) {
      if (key === '1') {
        this.selectTeam('T');
        return true;
      }
      if (key === '2') {
        this.selectTeam('CT');
        return true;
      }
      if (key === '5') {
        this.selectTeam('AUTO');
        return true;
      }
      if (key === '0' || key === 'Escape') {
        this.callbacks.onClose();
        return true;
      }
      return false;
    }

    if (!this.buyOpen) return false;

    if (key === 'Escape') {
      this.callbacks.onClose();
      return true;
    }

    if (key === '0') {
      if (this.category !== 'root') {
        this.category = 'root';
        this.prevRenderSignature = '';
        this.renderBuyMenu();
      } else {
        this.callbacks.onClose();
      }
      return true;
    }

    if (this.category === 'root') {
      for (let i = 0; i < ROOT_CATEGORIES.length; i++) {
        if (ROOT_CATEGORIES[i].key === key) {
          this.category = ROOT_CATEGORIES[i].cat;
          this.prevRenderSignature = '';
          this.renderBuyMenu();
          return true;
        }
      }
      return false;
    }

    const items = BUY_CATALOG[this.category];
    for (let i = 0; i < items.length; i++) {
      if (items[i].key === key) {
        this.tryPurchase(items[i]);
        return true;
      }
    }
    return false;
  }

  public dispose(): void {
    if (this.boundKeyListener) {
      window.removeEventListener('keydown', this.boundKeyListener, { capture: true });
      this.boundKeyListener = null;
    }
    this.buyBackdrop.remove();
    this.teamBackdrop.remove();
  }

  private selectTeam(choice: TeamChoice): void {
    this.callbacks.onSelectTeam(choice);
  }

  private tryPurchase(item: BuyCatalogItem): void {
    if (!this.canBuy(item)) return;
    this.callbacks.onPurchase(item.id);
  }

  private canBuy(item: BuyCatalogItem): boolean {
    if (!this.inBuyZone) return false;
    if (item.team !== 'BOTH' && item.team !== this.currentTeam) return false;
    if (this.currentMoney < item.price) return false;
    if (item.id === 'armor' && this.armor >= 100) return false;
    if (item.id === 'armor_helmet' && this.armor >= 100 && this.hasHelmet) return false;
    if (item.id === 'defuse_kit' && this.hasDefuseKit) return false;
    return true;
  }

  private renderBuyMenu(): void {
    this.buyMetaEl.textContent = `$${this.currentMoney}  [${this.currentTeam}]`;
    this.buyMetaEl.style.color = this.inBuyZone ? '#54e865' : '#ff5a4a';
    this.infoWarnEl.textContent = this.inBuyZone ? '' : 'You are outside the Buy Zone!';

    this.buyListEl.innerHTML = '';

    if (this.category === 'root') {
      this.buyTitleEl.textContent = 'Buy Menu';
      this.setInfo('Sandline Tactical Equipment', 'Choose a category [1-4] to purchase weapons and tactical gear.');

      for (let i = 0; i < ROOT_CATEGORIES.length; i++) {
        const c = ROOT_CATEGORIES[i];
        const btn = this.makeButton(c.key, c.label, '>', '', () => {
          this.category = c.cat;
          this.prevRenderSignature = '';
          this.renderBuyMenu();
        });
        btn.addEventListener('mouseenter', () => {
          const count = BUY_CATALOG[c.cat].length;
          this.setInfo(c.label, `${count} item${count > 1 ? 's' : ''} available in ${c.label}.`);
        });
        this.buyListEl.appendChild(btn);
      }

      const closeBtn = this.makeButton('0', 'Close Menu', '', 'close-btn', () =>
        this.callbacks.onClose()
      );
      this.buyListEl.appendChild(closeBtn);
      return;
    }

    const catLabels: Record<Exclude<BuyCategoryKey, 'root'>, string> = {
      pistols: 'Buy Pistols',
      rifles: 'Buy Rifles',
      sniper: 'Buy Sniper',
      equipment: 'Buy Equipment'
    };
    this.buyTitleEl.textContent = catLabels[this.category];

    const items = BUY_CATALOG[this.category];
    if (items.length > 0) {
      this.setInfo(items[0].name, items[0].summary);
    }

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const allowedTeam = item.team === 'BOTH' || item.team === this.currentTeam;
      const affordable = this.currentMoney >= item.price;
      const enabled = this.canBuy(item);

      const btn = this.makeButton(item.key, item.name, `$${item.price}`, '', () =>
        this.tryPurchase(item)
      );
      btn.disabled = !enabled;
      btn.addEventListener('mouseenter', () => {
        this.setInfo(item.name, item.summary);
        if (!this.inBuyZone) {
          this.infoWarnEl.textContent = 'You are outside the Buy Zone!';
        } else if (!allowedTeam) {
          this.infoWarnEl.textContent = `Restricted to ${item.team === 'CT' ? 'Defenders (Blue Team)' : 'Attackers (Red Team)'}`;
        } else if (!affordable) {
          this.infoWarnEl.textContent = 'Insufficient funds!';
        } else {
          this.infoWarnEl.textContent = '';
        }
      });
      this.buyListEl.appendChild(btn);
    }

    const backBtn = this.makeButton('0', 'Back', '', 'close-btn', () => {
      this.category = 'root';
      this.prevRenderSignature = '';
      this.renderBuyMenu();
    });
    this.buyListEl.appendChild(backBtn);
  }

  private setInfo(title: string, desc: string): void {
    this.infoTitleEl.textContent = title;
    this.infoDescEl.textContent = desc;
  }

  private makeButton(
    key: string,
    label: string,
    rightText: string,
    extraClass: string,
    onClick: () => void
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = extraClass ? `buy-menu-btn ${extraClass}` : 'buy-menu-btn';

    const left = document.createElement('span');
    const keySpan = document.createElement('span');
    keySpan.className = 'buy-menu-btn-key';
    keySpan.textContent = `${key}.`;
    left.append(keySpan, ' ', label);

    const right = document.createElement('span');
    right.className = 'buy-menu-btn-price';
    right.textContent = rightText;

    btn.append(left, right);
    btn.addEventListener('click', onClick);
    return btn;
  }
}
