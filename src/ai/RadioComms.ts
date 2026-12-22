import type { Team } from '../types/game';

export type RadioCommandId =
  | 'NEED_BACKUP'
  | 'FOLLOW_ME'
  | 'STORM_A'
  | 'STORM_B'
  | 'REGROUP';

export interface RadioMessage {
  id: number;
  sender: string;
  team: Team;
  text: string;
  timestampSec: number;
  isCommand: boolean;
}

export const RADIO_COMMAND_TEXT: Record<RadioCommandId, string> = {
  NEED_BACKUP: 'Need backup!',
  FOLLOW_ME: 'Follow me.',
  STORM_A: 'Storm the front — Go A!',
  STORM_B: 'Storm the front — Go B!',
  REGROUP: 'Regroup team.',
};

const DEFAULT_MAX_VISIBLE = 6;
const DEFAULT_TTL_SEC = 7.5;
const DEFAULT_COOLDOWN_SEC = 2.5;

/**
 * Manages Sandline Tactical bot radio callouts, per-bot rate limiting, and the active
 * ring buffer of expiring lower-left radio/chat messages.
 */
const ZONE_DISPLAY_NAMES: Record<string, string> = {
  CT_SPAWN: 'Defender Spawn',
  T_SPAWN: 'Attacker Spawn',
  A_RAMP: 'A-Ramp',
  SITE_A: 'Zone A',
  SITE_B: 'Zone B',
  LONG_A: 'Long A',
  LONG_DOORS: 'Long Doors',
  OUTSIDE_LONG: 'Outside Long',
  ABOVE_PIT: 'Above Pit',
  PIT: 'Long Pit',
  LONG_PLATFORM: 'Long Platform',
  SHORT_A: 'Short A',
  SHORT_STAIRS: 'Short Stairs',
  CATWALK: 'Catwalk',
  MID: 'Mid',
  MID_ARCH: 'Mid Arch',
  MID_DOORS: 'Mid Doors',
  MID_CRATE: 'Mid Crate',
  B_TUNNEL_UPPER: 'Upper B Tunnels',
  B_TUNNEL_LOWER: 'Lower B Tunnels',
  OUTSIDE_B: 'Outside B Tunnels',
  B_DOORS: 'B Doors',
  B_PLATFORM: 'B Platform',
  ROCKS: 'Rocks',
};

export function formatZoneCallout(zone: string): string {
  if (ZONE_DISPLAY_NAMES[zone]) {
    return ZONE_DISPLAY_NAMES[zone];
  }
  return zone
    .toLowerCase()
    .split('_')
    .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ');
}

export class RadioComms {
  private readonly maxVisible: number;
  private readonly ttlSec: number;
  private readonly cooldownSec: number;
  private readonly messages: RadioMessage[] = [];
  private readonly lastPostBySender = new Map<string, number>();
  private nextId = 1;

  constructor(
    maxVisible = DEFAULT_MAX_VISIBLE,
    ttlSec = DEFAULT_TTL_SEC,
    cooldownSec = DEFAULT_COOLDOWN_SEC
  ) {
    this.maxVisible = Math.max(1, maxVisible);
    this.ttlSec = Math.max(1, ttlSec);
    this.cooldownSec = Math.max(0, cooldownSec);
  }

  /**
   * Post a radio callout to the feed.
   * Non-critical callouts (`force = false`) are rate-limited per sender.
   * Returns `true` if the message was accepted.
   */
  public postCallout(
    sender: string,
    team: Team,
    text: string,
    nowSec: number,
    force = false,
    isCommand = false
  ): boolean {
    if (!force) {
      const last = this.lastPostBySender.get(sender);
      if (last !== undefined && nowSec - last < this.cooldownSec) {
        return false;
      }
    }

    this.lastPostBySender.set(sender, nowSec);

    if (this.messages.length >= this.maxVisible) {
      this.messages.shift();
    }

    this.messages.push({
      id: this.nextId++,
      sender,
      team,
      text,
      timestampSec: nowSec,
      isCommand,
    });
    return true;
  }

  /**
   * Returns currently active (unexpired) messages without allocating a new array.
   */
  public getVisibleMessages(nowSec: number): readonly RadioMessage[] {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      if (nowSec - this.messages[i].timestampSec > this.ttlSec) {
        this.messages.splice(i, 1);
      }
    }
    return this.messages;
  }

  public clear(): void {
    this.messages.length = 0;
    this.lastPostBySender.clear();
  }

  public calloutRoundStrat(
    sender: string,
    team: Team,
    stratText: string,
    nowSec: number
  ): boolean {
    return this.postCallout(sender, team, stratText, nowSec, true, true);
  }

  public calloutAck(
    sender: string,
    team: Team,
    nowSec: number,
    variant: 'affirmative' | 'roger' = 'affirmative'
  ): boolean {
    const text = variant === 'roger' ? 'Roger that.' : 'Affirmative.';
    return this.postCallout(sender, team, text, nowSec, true, true);
  }

  public calloutEnemySpotted(
    sender: string,
    team: Team,
    zone: string,
    nowSec: number,
    enemyCount = 1,
    site?: 'A' | 'B'
  ): boolean {
    const zoneLabel = formatZoneCallout(zone);
    if (enemyCount >= 2 && site) {
      return this.postCallout(
        sender,
        team,
        `2+ enemies on ${site}, rotating!`,
        nowSec,
        true,
        false
      );
    }
    return this.postCallout(sender, team, `Enemy spotted in ${zoneLabel}!`, nowSec, false, false);
  }

  public calloutSoundHeard(
    sender: string,
    team: Team,
    kind: 'footsteps' | 'gunfire',
    zone: string,
    nowSec: number
  ): boolean {
    const zoneLabel = formatZoneCallout(zone);
    const text =
      kind === 'footsteps'
        ? `I hear footsteps in ${zoneLabel}!`
        : `Gunfire ${zoneLabel} — checking it!`;
    return this.postCallout(sender, team, text, nowSec, false, false);
  }

  public calloutBreach(
    sender: string,
    team: Team,
    event: 'defusing' | 'spotted' | 'planted',
    nowSec: number,
    site?: 'A' | 'B'
  ): boolean {
    let text: string;
    if (event === 'defusing') {
      text = 'Cover me, defusing!';
    } else if (event === 'spotted') {
      text = 'Breach charge spotted!';
    } else {
      text = site ? `Breach charge has been planted at ${site}!` : 'Breach charge has been planted!';
    }
    return this.postCallout(sender, team, text, nowSec, true, false);
  }

  public calloutC4(
    sender: string,
    team: Team,
    event: 'defusing' | 'spotted' | 'planted',
    nowSec: number,
    site?: 'A' | 'B'
  ): boolean {
    return this.calloutBreach(sender, team, event, nowSec, site);
  }

  public calloutCommand(
    sender: string,
    team: Team,
    commandId: RadioCommandId,
    nowSec: number
  ): boolean {
    return this.postCallout(sender, team, RADIO_COMMAND_TEXT[commandId], nowSec, true, true);
  }
}
