import type { KillFeedEntry, MatchHudState, ScoreRow } from '../types/game';

export interface ScoreboardOptions {
  root?: HTMLElement;
}

const WEAPON_BADGE_LABELS: Record<string, string> = {
  r47: 'R-47',
  t16: 'T-16',
  sr338: 'SR-338',
  h50: 'H-50',
  p45: 'P-45',
  p9: 'P-9',
  blade: 'BLADE',
  frag: 'FRAG',
  stun: 'STUN',
  breach: 'CHARGE'
};

function formatWeaponLabel(weaponId: string): string {
  return WEAPON_BADGE_LABELS[weaponId] ?? weaponId.toUpperCase();
}

function injectScoreboardStyles(): void {
  if (document.getElementById('sb-styles')) return;
  const style = document.createElement('style');
  style.id = 'sb-styles';
  style.textContent = `
    /* Top-right Kill Feed */
    .sb-killfeed {
      position: absolute;
      top: 14px;
      right: 14px;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
      pointer-events: none;
      z-index: 20;
      font-family: 'Tahoma', 'Trebuchet MS', 'Segoe UI', sans-serif;
    }
    .sb-kf-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 3px 8px;
      background: rgba(10, 14, 18, 0.62);
      border: 1px solid rgba(255, 176, 0, 0.22);
      border-radius: 2px;
      font-size: 12px;
      font-weight: 700;
      text-shadow: 1px 1px 0 rgba(0, 0, 0, 0.92);
      white-space: nowrap;
    }
    .sb-kf-ct {
      color: #9ad0ff;
    }
    .sb-kf-t {
      color: #ff5a4a;
    }
    .sb-kf-weapon {
      padding: 1px 5px;
      background: rgba(255, 176, 0, 0.14);
      border: 1px solid rgba(255, 176, 0, 0.48);
      color: #ffb000;
      font-size: 10px;
      letter-spacing: 0.5px;
      border-radius: 2px;
    }
    .sb-kf-hs {
      padding: 1px 4px;
      background: rgba(215, 36, 28, 0.26);
      border: 1px solid #ff4a3d;
      color: #ff6e63;
      font-size: 10px;
      letter-spacing: 0.5px;
      border-radius: 2px;
    }

    /* Tab Scoreboard Modal */
    .sb-backdrop {
      position: absolute;
      inset: 0;
      display: none;
      align-items: center;
      justify-content: center;
      pointer-events: none;
      z-index: 30;
      font-family: 'Tahoma', 'Trebuchet MS', 'Segoe UI', sans-serif;
    }
    .sb-backdrop.open {
      display: flex;
    }
    .sb-panel {
      width: min(680px, 92vw);
      background: rgba(16, 21, 27, 0.88);
      border: 1px solid rgba(255, 176, 0, 0.56);
      box-shadow: 0 14px 40px rgba(0, 0, 0, 0.78);
      padding: 14px 16px;
      border-radius: 2px;
      color: #e2dfd4;
    }
    .sb-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid rgba(255, 176, 0, 0.36);
      padding-bottom: 8px;
      margin-bottom: 10px;
    }
    .sb-title {
      font-size: 16px;
      font-weight: 700;
      color: #ffb000;
      letter-spacing: 1px;
      text-transform: uppercase;
    }
    .sb-meta {
      font-size: 12px;
      font-weight: 700;
      color: #c9c3b4;
      font-variant-numeric: tabular-nums;
    }
    .sb-section {
      margin-bottom: 12px;
    }
    .sb-section:last-child {
      margin-bottom: 0;
    }
    .sb-team-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 5px 8px;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.6px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.14);
    }
    .sb-team-bar.ct {
      background: rgba(58, 118, 184, 0.24);
      color: #9ad0ff;
    }
    .sb-team-bar.t {
      background: rgba(188, 56, 44, 0.24);
      color: #ff5a4a;
    }
    .sb-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }
    .sb-table th {
      text-align: left;
      padding: 4px 8px;
      font-size: 11px;
      color: #ffb000;
      opacity: 0.85;
      border-bottom: 1px solid rgba(255, 176, 0, 0.18);
    }
    .sb-table th.num,
    .sb-table td.num {
      text-align: right;
      width: 64px;
    }
    .sb-table td {
      padding: 4px 8px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.05);
    }
    .sb-row.ct {
      color: #9ad0ff;
    }
    .sb-row.t {
      color: #ff5a4a;
    }
    .sb-row.dead {
      opacity: 0.56;
    }
    .sb-row.self {
      background: rgba(255, 176, 0, 0.14);
      font-weight: 700;
    }
    .sb-status-alive {
      color: #54e865;
      font-weight: 700;
      font-size: 11px;
    }
    .sb-status-dead {
      color: #a8a39a;
      font-size: 11px;
    }
    .sb-footer {
      margin-top: 10px;
      padding-top: 7px;
      border-top: 1px solid rgba(255, 176, 0, 0.22);
      font-size: 11px;
      color: rgba(201, 195, 180, 0.78);
      text-align: center;
      letter-spacing: 0.2px;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Sandline Tactical Tab Scoreboard and top-right Kill Feed.
 * Re-renders DOM nodes only when kill-feed IDs or scoreboard state actually change.
 */
export class Scoreboard {
  private root: HTMLElement;
  private killFeedEl: HTMLDivElement;
  private backdropEl: HTMLDivElement;
  private metaEl: HTMLDivElement;
  private ctHeaderScoreEl: HTMLSpanElement;
  private tHeaderScoreEl: HTMLSpanElement;
  private ctBodyEl: HTMLTableSectionElement;
  private tBodyEl: HTMLTableSectionElement;

  private prevKillFeedSig = '';
  private prevOpen = false;
  private prevBoardSig = '';

  constructor(options: ScoreboardOptions = {}) {
    injectScoreboardStyles();
    this.root = options.root ?? document.getElementById('game-root') ?? document.body;

    // Top-right Kill Feed
    this.killFeedEl = document.createElement('div');
    this.killFeedEl.className = 'sb-killfeed';

    // Tab Scoreboard Modal
    this.backdropEl = document.createElement('div');
    this.backdropEl.className = 'sb-backdrop';

    const panel = document.createElement('div');
    panel.className = 'sb-panel';

    const header = document.createElement('div');
    header.className = 'sb-header';
    const title = document.createElement('div');
    title.className = 'sb-title';
    title.textContent = 'Sandline Tactical — SUNYARD';
    this.metaEl = document.createElement('div');
    this.metaEl.className = 'sb-meta';
    this.metaEl.textContent = 'Round 1';
    header.append(title, this.metaEl);

    const ctSection = this.createTeamSection('Defenders (Blue Team)', 'ct');
    this.ctHeaderScoreEl = ctSection.scoreEl;
    this.ctBodyEl = ctSection.tbody;

    const tSection = this.createTeamSection('Attackers (Red Team)', 't');
    this.tHeaderScoreEl = tSection.scoreEl;
    this.tBodyEl = tSection.tbody;

    const footer = document.createElement('div');
    footer.className = 'sb-footer';
    footer.textContent = 'Sandline Tactical — Sunyard Sector';

    panel.append(header, ctSection.section, tSection.section, footer);
    this.backdropEl.appendChild(panel);

    this.root.append(this.killFeedEl, this.backdropEl);
  }

  public update(state: MatchHudState): void {
    // 1. Update Kill Feed (always visible when entries exist)
    let kfSig = '';
    const feedLen = state.killFeed.length;
    const startIdx = feedLen > 5 ? feedLen - 5 : 0;
    for (let i = startIdx; i < feedLen; i++) {
      kfSig += `${state.killFeed[i].id},`;
    }
    if (kfSig !== this.prevKillFeedSig) {
      this.prevKillFeedSig = kfSig;
      this.renderKillFeed(state.killFeed, startIdx);
    }

    // 2. Toggle Scoreboard visibility
    if (state.scoreboardOpen !== this.prevOpen) {
      this.prevOpen = state.scoreboardOpen;
      if (state.scoreboardOpen) {
        this.backdropEl.classList.add('open');
        this.prevBoardSig = '';
      } else {
        this.backdropEl.classList.remove('open');
      }
    }

    if (!state.scoreboardOpen) return;

    // 3. Diff scoreboard rows before touching DOM
    let sig = `${state.ctScore}|${state.tScore}|${state.roundNumber}|`;
    for (let i = 0; i < state.scores.length; i++) {
      const r = state.scores[i];
      sig += `${r.id}:${r.team}:${r.alive ? 1 : 0}:${r.kills}:${r.deaths}:${r.ping};`;
    }
    if (sig !== this.prevBoardSig) {
      this.prevBoardSig = sig;
      this.renderScoreboard(state);
    }
  }

  public dispose(): void {
    this.killFeedEl.remove();
    this.backdropEl.remove();
  }

  private renderKillFeed(entries: readonly KillFeedEntry[], startIdx: number): void {
    this.killFeedEl.innerHTML = '';
    for (let i = startIdx; i < entries.length; i++) {
      const entry = entries[i];
      const row = document.createElement('div');
      row.className = 'sb-kf-row';

      if (entry.killerName) {
        const killer = document.createElement('span');
        killer.className = entry.killerTeam === 'CT' ? 'sb-kf-ct' : 'sb-kf-t';
        killer.textContent = entry.killerName;
        row.appendChild(killer);
      }

      const weapon = document.createElement('span');
      weapon.className = 'sb-kf-weapon';
      weapon.textContent = `[${formatWeaponLabel(entry.weaponId)}]`;
      row.appendChild(weapon);

      if (entry.headshot) {
        const hs = document.createElement('span');
        hs.className = 'sb-kf-hs';
        hs.textContent = '[HS]';
        row.appendChild(hs);
      }

      const victim = document.createElement('span');
      victim.className = entry.victimTeam === 'CT' ? 'sb-kf-ct' : 'sb-kf-t';
      victim.textContent = entry.victimName;
      row.appendChild(victim);

      this.killFeedEl.appendChild(row);
    }
  }

  private renderScoreboard(state: MatchHudState): void {
    this.metaEl.textContent = `Round ${state.roundNumber}  |  DEF ${state.ctScore} : ${state.tScore} ATK`;
    this.ctHeaderScoreEl.textContent = `Rounds Won: ${state.ctScore}`;
    this.tHeaderScoreEl.textContent = `Rounds Won: ${state.tScore}`;

    const ctRows: ScoreRow[] = [];
    const tRows: ScoreRow[] = [];
    for (let i = 0; i < state.scores.length; i++) {
      const r = state.scores[i];
      if (r.team === 'CT') ctRows.push(r);
      else tRows.push(r);
    }

    ctRows.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    tRows.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);

    this.populateTableBody(this.ctBodyEl, ctRows);
    this.populateTableBody(this.tBodyEl, tRows);
  }

  private populateTableBody(tbody: HTMLTableSectionElement, rows: readonly ScoreRow[]): void {
    tbody.innerHTML = '';
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const tr = document.createElement('tr');
      let cls = r.team === 'CT' ? 'sb-row ct' : 'sb-row t';
      if (!r.alive) cls += ' dead';
      if (r.isPlayer) cls += ' self';
      tr.className = cls;

      const tdName = document.createElement('td');
      tdName.textContent = r.isPlayer ? `${r.name} (YOU)` : r.name;

      const tdStatus = document.createElement('td');
      tdStatus.className = r.alive ? 'sb-status-alive' : 'sb-status-dead';
      tdStatus.textContent = r.alive ? 'ALIVE' : 'DEAD';

      const tdKills = document.createElement('td');
      tdKills.className = 'num';
      tdKills.textContent = String(r.kills);

      const tdDeaths = document.createElement('td');
      tdDeaths.className = 'num';
      tdDeaths.textContent = String(r.deaths);

      const tdPing = document.createElement('td');
      tdPing.className = 'num';
      tdPing.textContent = `${r.ping}`;

      tr.append(tdName, tdStatus, tdKills, tdDeaths, tdPing);
      tbody.appendChild(tr);
    }
  }

  private createTeamSection(
    titleText: string,
    teamClass: 'ct' | 't'
  ): {
    section: HTMLDivElement;
    scoreEl: HTMLSpanElement;
    tbody: HTMLTableSectionElement;
  } {
    const section = document.createElement('div');
    section.className = 'sb-section';

    const bar = document.createElement('div');
    bar.className = `sb-team-bar ${teamClass}`;
    const labelEl = document.createElement('span');
    labelEl.textContent = titleText;
    const scoreEl = document.createElement('span');
    scoreEl.textContent = 'Rounds Won: 0';
    bar.append(labelEl, scoreEl);

    const table = document.createElement('table');
    table.className = 'sb-table';
    const thead = document.createElement('thead');
    thead.innerHTML =
      '<tr><th>Player</th><th>Status</th><th class="num">Kills</th><th class="num">Deaths</th><th class="num">Ping</th></tr>';
    const tbody = document.createElement('tbody');
    table.append(thead, tbody);

    section.append(bar, table);
    return { section, scoreEl, tbody };
  }
}
