// The console side of the spread map: hands the matter's people to the map frame and listens for clicks.
// Only one Frame can render per module, so the Spread tab mounts this only while it is open.
import { useEffect, useMemo } from 'react';
import { Box, Frame } from '@forge/react';
import { events } from '@forge/bridge';
import type { MapData } from '../map-frame/layout';
import type { Register } from './types';

export function mapData(reg: Register): MapData | null {
  const m = reg.matter;
  if (!m) return null;
  const me = reg.me ?? null;
  const questions = new Set((reg.unexplained ?? []).map((u) => u.account_id));
  const names: Record<string, string> = { ...(reg.introducedByNames ?? {}) };
  for (const r of reg.rows ?? []) names[r.account_id] = r.display_name;
  if (me) names[me] = 'You';
  return {
    codename: m.codename,
    demo: m.is_demo,
    flaggedAt: m.identified_at ?? m.created_at,
    announcedAt: m.disclosed_at ?? null,
    endLabel: m.end_kind === 'stood-down' ? 'Closed, not announced' : 'Announced',
    names,
    people: (reg.rows ?? []).map((r) => ({
      account_id: r.account_id,
      display_name: r.display_name,
      status: r.status,
      introduced_by: r.introduced_by,
      notified_at: r.notified_at,
      notified_via: r.notified_via,
      first_access_at: r.first_access_at,
      first_access_basis: r.first_access_basis,
      simulated: Boolean(r.simulated) || r.account_id.startsWith('sim:'),
      you: r.account_id === me,
      role: r.role ?? null,
      external: r.external ?? null,
      ack_at: r.ack_at,
      ended_at: r.ended_at,
      reason: r.reason,
      first_item: r.first_item ?? null,
      checkins: reg.marks?.checkins[r.account_id] ?? [],
      lost_at: reg.marks?.lost[r.account_id] ?? null,
      question: questions.has(r.account_id),
    })),
  };
}

export const SpreadMap = ({ reg, onPick }: { reg: Register; onPick: (accountId: string) => void }) => {
  const data = useMemo(() => mapData(reg), [reg]);
  const key = JSON.stringify(data);
  useEffect(() => {
    if (!data) return;
    const send = () => void events.emit('IL_MAP_DATA', data).catch(() => undefined);
    const ready = events.on('IL_MAP_READY', send);
    // In case the frame was ready before this listener.
    send();
    const t = setTimeout(send, 1500);
    return () => {
      clearTimeout(t);
      ready.then((s) => s.unsubscribe()).catch(() => undefined);
    };
  }, [key]);
  useEffect(() => {
    const pick = events.on('IL_MAP_PICK', (p: { name?: string; you?: boolean }) => {
      const row = (reg.rows ?? []).find((r) => (p.you ? r.account_id === reg.me : r.display_name.replace(/\s*\(simulated\)\s*$/, '') === p.name));
      if (row) onPick(row.account_id);
    });
    return () => {
      pick.then((s) => s.unsubscribe()).catch(() => undefined);
    };
  }, [reg, onPick]);
  // Full width, and a height from the number of rows (the frame's own layout: 124 px of chart furniture and
  // 32 px per person, plus the controls, legend and footnote). Fixed sizes, so the frame never chases its content.
  const rows = data?.people.length ?? 0;
  return (
    <Box xcss={{ width: '100%' }}>
      <Frame resource="map" width="100%" height={`${244 + rows * 32}px`} />
    </Box>
  );
};
