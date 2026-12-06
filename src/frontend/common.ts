// Helpers shared by the console screens.
import { useEffect, useState } from 'react';
import { invoke, realtime } from '@forge/bridge';

/** invoke() returns the body directly unless response metadata was requested. */
export function unwrap<T>(r: T | { body: T }): T {
  return r !== null && typeof r === 'object' && 'body' in (r as object) && !Array.isArray(r) ? (r as { body: T }).body : (r as T);
}
export async function call<T>(name: string, payload?: Record<string, unknown>): Promise<T> {
  return unwrap(await invoke<T>(name, payload));
}

const LEDGER_CHANNEL = 'insider-ledger-changes';

/**
 * Calls onChange when the ledger changes (Realtime). Polls every 15 s only while Realtime is not connected, and every
 * 2 minutes as a safety net when it is, so an open console stays well inside Forge's free usage. A burst of writes
 * (the demo cast, a close) becomes one reload at most every 700 ms instead of one per entry.
 */
export function useLedgerChanges(onChange: () => void, filterMatterId?: string) {
  const [live, setLive] = useState(false);
  useEffect(() => {
    let active = true;
    let liveNow = false;
    let ticks = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const soon = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        if (active) onChange();
      }, 700);
    };
    const sub = realtime
      .subscribeGlobal(LEDGER_CHANNEL, (payload) => {
        const p = (typeof payload === 'string' ? JSON.parse(payload) : payload) as { matterId?: string };
        if (!filterMatterId || p.matterId === filterMatterId) soon();
      })
      .then((s) => {
        liveNow = true;
        if (active) setLive(true);
        return s;
      })
      .catch(() => {
        liveNow = false;
        setLive(false);
        return null;
      });
    const poll = setInterval(() => {
      ticks += 1;
      if (!liveNow || ticks % 8 === 0) onChange();
    }, 15000);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      clearInterval(poll);
      sub.then((s) => s?.unsubscribe()).catch(() => undefined);
    };
  }, [onChange, filterMatterId]);
  return live;
}

// One time rule for every screen: times are shown in UTC and say so, like the record and the export.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const utcDay = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ''}`;

/** A time with seconds, in UTC: "26 Nov 23:51:07 UTC". */
export const fmt = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const t = new Date(iso).toISOString();
  return `${utcDay(t)} ${t.slice(11, 19)} UTC`;
};

/** Short UTC time for tables: "26 Nov 23:51 UTC", or "23:51 UTC" for today (in UTC). */
export const short = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const t = new Date(iso).toISOString();
  return t.slice(0, 10) === new Date().toISOString().slice(0, 10) ? `${t.slice(11, 16)} UTC` : `${utcDay(t)} ${t.slice(11, 16)} UTC`;
};

/** The console's URL inside Jira, for links from issue panels and pages. Falls back to the module route. */
export function consolePath(localId: string | undefined, environmentId: string | undefined, path: string): string | null {
  const app = /extension\/([0-9a-f-]{36})\//.exec(localId ?? '')?.[1];
  return app && environmentId ? `/jira/apps/${app}/${environmentId}${path}` : null;
}

/** A time as the export writes it: yyyy-mm-dd hh:mm UTC. */
export const fmtUtc = (iso: string | null | undefined) => (iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : '—');

/** Splits an ISO time into the UTC date and time a DatePicker and TimePicker show. */
export const utcParts = (iso: string) => ({ date: iso.slice(0, 10), time: iso.slice(11, 16) });
export const fromUtcParts = (date: string, time: string) => (date && /^\d{2}:\d{2}/.test(time) ? `${date}T${time.slice(0, 5)}:00.000Z` : '');
