'use strict';
// A car's Performance tab as a pit wall (option B, docs/ui-reference/performance-2026-12): a ticker of the car's
// totals, a season chart of each session's lap time (track and lane filters, best or average), a drill-down for the
// chosen session, the session log, a lane matrix of measured records and the bench log of manual tests.
// The figures come from the shared-history reads in history-view.ts; the trend read adds one figure set per session.

/** One session in the season chart (src/history-view.cts 'trend'). */
interface PitTrendFigures {
  bestTrackLapMs: number | null;
  bestPersonalLapMs: number | null;
  averageLapMs: number | null;
  validLaps: number;
}
interface PitTrendPoint extends HistoryCarEntry {
  trackName?: string;
  figures: PitTrendFigures | null;
  lanes: Record<string, PitTrendFigures | null>;
}
interface PitTrend {
  points: PitTrendPoint[];
  truncated: boolean;
  limit: number;
}
/** A manual test as the bench log reads it. */
type PitTest = import('../types/domain.js').Test & Record<string, unknown>;

const pitWall = {
  track: 'all',
  lane: 'all',
  metric: 'best' as 'best' | 'average',
  selected: '',
  openTest: '',
  trend: null as PitTrend | null,
  trendKey: '',
  trendError: '',
  trendLoading: false
};
/** Fixed track colours, in order (validated for colour-blind separation on the dark and light panels). */
const PIT_TRACK_COLOURS = 7;
const pitKey = (e: { sourceId: string; sessionId: string }) => e.sourceId + ':' + e.sessionId;
const pitDateOf = (e: { startedAt?: string | null; savedAt?: string | null }) => e.startedAt || e.savedAt || '';
const pitSeconds = (ms: number | null | undefined) => (Number.isFinite(ms) ? (ms! / 1000).toFixed(3) : '—');

function pitFigures(p: PitTrendPoint): PitTrendFigures | null {
  return pitWall.lane === 'all' ? p.figures : p.lanes[pitWall.lane] || null;
}
function pitValue(p: PitTrendPoint) {
  const f = pitFigures(p);
  return f ? (pitWall.metric === 'best' ? f.bestTrackLapMs : f.averageLapMs) : null;
}
const pitCounts = (e: HistoryCarEntry) => e.accepted.state !== 'withdrawn' && !e.quarantined && e.participants.length > 0;
function pitTracks(points: PitTrendPoint[]) {
  return [...new Set(points.map(p => p.trackName || 'Unknown track'))].sort((a, b) => a.localeCompare(b));
}
/** A track's colour slot: fixed by name order across all of the car's tracks, so filtering never repaints. */
function pitTrackSlot(track: string, all: string[]) {
  const i = all.indexOf(track);
  return i >= 0 && i < PIT_TRACK_COLOURS ? 'perf-s' + (i + 1) : 'perf-s0';
}

/** Loads the season figures once per history snapshot; the page draws without them first. */
function pitLoadTrend(state: HistoryCarState) {
  const key = state.key;
  if (pitWall.trendKey === key && (pitWall.trend || pitWall.trendLoading || pitWall.trendError)) return;
  pitWall.trendKey = key;
  pitWall.trend = null;
  pitWall.trendError = '';
  pitWall.trendLoading = true;
  void api('historyView', { ...historyIdentity(), operation: 'trend', carId: state.carId })
    .then(
      (trend: PitTrend) => {
        if (pitWall.trendKey === key) pitWall.trend = trend;
      },
      (e: Error) => {
        if (pitWall.trendKey === key) pitWall.trendError = e.message;
      }
    )
    .finally(() => {
      if (pitWall.trendKey !== key) return;
      pitWall.trendLoading = false;
      pitRepaint();
    });
}
function pitRepaint() {
  const root = document.getElementById('shared-history-car');
  if (root && historyCarState) root.innerHTML = historyCarHtml(historyCarState);
}

function pitTicker(s: HistoryStatistics | null, c: HistoryConsistency | null | undefined) {
  if (!s)
    return '<p class="note">No physical-car totals: this participant is virtual, unlinked, or its car is no longer in this library.</p>';
  const items = [
    ['Physical distance', !s.distanceComplete && !s.distanceM ? 'Unknown' : historyNumber(s.distanceM) + ' m', s.distanceComplete ? 'Known measured travel' : s.unknownDistanceLaps + ' lap(s) with unknown distance', ''],
    ['Average valid lap', HistoryViewModel.seconds(s.averageLapMs), s.validLaps + ' valid non-pit laps', ''],
    ['Personal record', HistoryViewModel.seconds(s.bestPersonalLapMs), s.personalRecordLaps + ' eligible laps', 'rec'],
    ['Track-eligible best', HistoryViewModel.seconds(s.bestTrackLapMs), s.trackRecordLaps + ' eligible laps', 'rec'],
    [
      'Consistency · standard deviation',
      HistoryViewModel.seconds(c?.standardDeviationMs),
      c?.sampleLaps! >= 2 ? historyNumber(c!.coefficientPercent) + '% of mean pace' : 'Needs at least two valid laps',
      ''
    ],
    ['Classification wins', s.overallWins + ' overall · ' + s.classWins + ' class', 'Adjusted classification; no added distance', '']
  ];
  return (
    `<div class="perf-ticker history-metrics">${items.map(([label, value, note, cls]) => `<div class="history-metric"><span>${esc(label)}</span><strong class="${cls}">${esc(value)}</strong><small>${esc(note)}</small></div>`).join('')}</div>` +
    `<p class="perf-fine tiny muted">${s.acceptedSessions} contributing sessions · ${s.historicalSessions} historical · ${s.measuredLaps} timed laps. Invalid and pit laps never set records. ${s.quarantinedSessions ? s.quarantinedSessions + ' session(s) need timing correction and are excluded. ' : ''}Totals combine tracks, lanes and drivers; compare pace and consistency within a single session and lane below. Manual test records remain separate.</p>`
  );
}

function pitSelect(id: string, label: string, options: [string, string][], value: string) {
  return `<label class="perf-filter"><span>${esc(label)}</span><select id="${id}">${options.map(([v, t]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
}
function pitStrip(points: PitTrendPoint[]) {
  const tracks = pitTracks(points),
    lanes = [...new Set(points.flatMap(p => Object.keys(p.lanes)))].sort((a, b) => Number(a) - Number(b));
  if (pitWall.track !== 'all' && !tracks.includes(pitWall.track)) pitWall.track = 'all';
  if (pitWall.lane !== 'all' && !lanes.includes(pitWall.lane)) pitWall.lane = 'all';
  return `<div class="perf-strip"><h2>Pit wall</h2>${pitSelect('perf-track', 'Track', [['all', 'All tracks'], ...tracks.map((t): [string, string] => [t, t])], pitWall.track)}${pitSelect('perf-lane', 'Lane', [['all', 'All lanes'], ...lanes.map((l): [string, string] => [l, 'Lane ' + l])], pitWall.lane)}<span class="perf-grow"></span>${btn('Refresh', 'history-view-refresh', 'small outline')}${btn('Compare pace…', 'compare-pace', 'small', historyCarState?.carId || '')}${btn(icon('plus') + ' Record test', 'add-test', 'small primary', historyCarState?.carId || '')}</div>`;
}

/** The season chart: lap time per session over time, one line per track; faster is higher. */
function pitChart(points: PitTrendPoint[], tests: PitTest[]) {
  const allTracks = pitTracks(points),
    shown = points.filter(p => (pitWall.track === 'all' || (p.trackName || 'Unknown track') === pitWall.track) && pitDateOf(p)),
    measured = shown.filter(p => pitCounts(p) && pitValue(p) !== null),
    hollow = shown.filter(p => !pitCounts(p) && pitValue(p) !== null),
    manual =
      pitWall.metric === 'best'
        ? tests.filter(
            t =>
              Number(t.best) > 0 &&
              t.date &&
              (pitWall.lane === 'all' || String(t.lane) === pitWall.lane) &&
              allTracks.some(n => n.toLowerCase() === String(t.track || '').trim().toLowerCase()) &&
              (pitWall.track === 'all' || String(t.track).trim().toLowerCase() === pitWall.track.toLowerCase())
          )
        : [];
  const values = [...measured, ...hollow].map(p => pitValue(p)! / 1000).concat(manual.map(t => Number(t.best)));
  if (!values.length)
    return `<div class="perf-chart-empty"><p class="muted">${points.length ? 'No sessions with a ' + (pitWall.metric === 'best' ? 'track-eligible best lap' : 'valid average lap') + ' match these filters.' : 'No racing history yet. Lap times appear here once Timing sends results for this car.'}</p></div>`;
  const times = [...measured, ...hollow].map(p => Date.parse(pitDateOf(p))).concat(manual.map(t => Date.parse(t.date as string))).filter(Number.isFinite);
  let t0 = Math.min(...times),
    t1 = Math.max(...times);
  if (t1 - t0 < 864e5 * 6) {
    t0 -= 864e5 * 3;
    t1 += 864e5 * 3;
  }
  const pad = (t1 - t0) * 0.04;
  t0 -= pad;
  t1 += pad;
  let lo = Math.min(...values),
    hi = Math.max(...values);
  const span = Math.max(hi - lo, 0.2);
  lo -= span * 0.08;
  hi += span * 0.08;
  const W = 900,
    H = 320,
    x0 = 52,
    x1 = 760,
    y0 = 16,
    y1 = 280;
  const X = (t: number) => x0 + ((x1 - x0) * (t - t0)) / (t1 - t0),
    Y = (v: number) => y0 + ((y1 - y0) * (v - lo)) / (hi - lo);
  const steps = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5],
    step = steps.find(s => (hi - lo) / s <= 6) || 10;
  let g = '';
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step)
    g += `<line class="perf-grid" x1="${x0}" x2="${x1}" y1="${Y(v)}" y2="${Y(v)}"/><text class="perf-axis-t" x="${x0 - 8}" y="${Y(v) + 4}" text-anchor="end">${v.toFixed(step < 0.1 ? 2 : 1)}</text>`;
  // Month (or year) ticks along the bottom.
  const months = (t1 - t0) / 2.6e9,
    every = months > 30 ? 12 : months > 14 ? 3 : 1,
    start = new Date(t0);
  for (let d = new Date(start.getFullYear(), start.getMonth() + 1, 1); d.getTime() <= t1; d = new Date(d.getFullYear(), d.getMonth() + every, 1))
    g += `<text class="perf-axis-t" x="${X(d.getTime())}" y="${H - 14}" text-anchor="middle">${esc(d.toLocaleDateString(undefined, every === 12 ? { year: 'numeric' } : { month: 'short', ...(d.getMonth() === 0 || every > 1 ? { year: '2-digit' } : {}) }))}</text>`;
  g += `<line class="perf-axis" x1="${x0}" x2="${x1}" y1="${y1 + 8}" y2="${y1 + 8}"/>`;
  let marks = '';
  const labels: { y: number; x: number; track: string; v: number; slot: string }[] = [];
  const tracks = allTracks.filter(t => pitWall.track === 'all' || t === pitWall.track);
  for (const track of tracks) {
    const pts = measured
      .filter(p => (p.trackName || 'Unknown track') === track)
      .map(p => ({ p, t: Date.parse(pitDateOf(p)), v: pitValue(p)! / 1000 }))
      .filter(p => Number.isFinite(p.t))
      .sort((a, b) => a.t - b.t);
    if (!pts.length) continue;
    const slot = pitTrackSlot(track, allTracks),
      best = Math.min(...pts.map(p => p.v));
    if (pts.length > 1) marks += `<polyline class="perf-line ${slot}" points="${pts.map(p => X(p.t) + ',' + Y(p.v)).join(' ')}"/>`;
    for (const p of pts) {
      const isBest = pitWall.metric === 'best' && p.v === best,
        when = historySessionDate(p.p.startedAt, p.p.savedAt);
      marks += `<circle class="perf-dot ${slot}${isBest ? ' is-best' : ''}" cx="${X(p.t)}" cy="${Y(p.v)}" r="${isBest ? 5.5 : 4}"/><circle class="perf-hit" cx="${X(p.t)}" cy="${Y(p.v)}" r="11" data-action="history-view-select" data-id="${esc(pitKey(p.p))}" data-tip="${esc(`<b>${esc(p.p.name || 'Race session')}</b><br>${esc(track)} · ${esc(when)}<br><span class="mono">${p.v.toFixed(3)} s</span> ${pitWall.metric === 'best' ? 'best track-eligible lap' : 'average valid lap'}${isBest ? '<br>Best on this track' : ''}`)}"><title>${esc((p.p.name || 'Race session') + ' · ' + p.v.toFixed(3) + ' s')}</title></circle>`;
    }
    const last = pts[pts.length - 1];
    labels.push({ y: Y(last.v), x: X(last.t), track, v: last.v, slot });
  }
  for (const p of hollow) {
    const t = Date.parse(pitDateOf(p)),
      v = pitValue(p)! / 1000;
    if (!Number.isFinite(t)) continue;
    marks += `<circle class="perf-dot is-hollow" cx="${X(t)}" cy="${Y(v)}" r="4"/><circle class="perf-hit" cx="${X(t)}" cy="${Y(v)}" r="10" data-action="history-view-select" data-id="${esc(pitKey(p))}" data-tip="${esc(`<b>${esc(p.name || 'Race session')}</b><br>Not counted: ${p.accepted.state === 'withdrawn' ? 'withdrawn' : 'needs correction'}<br><span class="mono">${v.toFixed(3)} s</span>`)}"/>`;
  }
  for (const test of manual) {
    const t = Date.parse(test.date as string),
      v = Number(test.best);
    if (!Number.isFinite(t)) continue;
    const x = X(t),
      y = Y(v);
    marks += `<rect class="perf-test" x="${x - 4.5}" y="${y - 4.5}" width="9" height="9" transform="rotate(45 ${x} ${y})"/><circle class="perf-hit" cx="${x}" cy="${y}" r="10" data-action="test-snapshot" data-id="${esc(test.id)}" data-tip="${esc(`<b>Manual test</b> · ${esc(test.track)}${test.lane ? ' · lane ' + esc(test.lane) : ''}<br>${esc(date(test.date as string))} · reported best <span class="mono">${v.toFixed(3)} s</span><br>Click for the recorded configuration`)}"/>`;
  }
  const sel = shown.find(p => pitKey(p) === pitWall.selected);
  if (sel && pitValue(sel) !== null && Number.isFinite(Date.parse(pitDateOf(sel))))
    marks += `<circle class="perf-sel" cx="${X(Date.parse(pitDateOf(sel)))}" cy="${Y(pitValue(sel)! / 1000)}" r="10"/>`;
  // Direct end labels for up to four lines; spread so they never overlap.
  let ends = '';
  if (labels.length <= 4) {
    labels.sort((a, b) => a.y - b.y);
    for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 30) labels[i].y = labels[i - 1].y + 30;
    for (const l of labels)
      ends += `<line class="perf-lead" x1="${l.x + 7}" x2="${x1 + 8}" y1="${l.y}" y2="${l.y}"/><text class="perf-end" x="${x1 + 12}" y="${l.y - 2}">${esc(l.track.length > 18 ? l.track.slice(0, 17) + '…' : l.track)}</text><text class="perf-axis-t" x="${x1 + 12}" y="${l.y + 12}">${l.v.toFixed(3)} s</text>`;
  }
  const legend =
    tracks.length > 1 || manual.length || hollow.length
      ? `<div class="perf-key">${tracks.map(t => `<span><i class="perf-swatch ${pitTrackSlot(t, allTracks)}"></i>${esc(t)}</span>`).join('')}${pitWall.metric === 'best' ? '<span><i class="perf-swatch is-best"></i>Best on that track</span>' : ''}${manual.length ? '<span><i class="perf-diamond"></i>Manual test (reported best)</span>' : ''}${hollow.length ? '<span><i class="perf-swatch is-hollow"></i>Withdrawn or needs correction (not counted)</span>' : ''}</div>`
      : '';
  return `${legend}<div class="perf-chart-box"><svg class="perf-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${pitWall.metric === 'best' ? 'Best track-eligible' : 'Average valid'} lap per session over time; the session log below lists the same sessions.">${g}${marks}${ends}</svg><div class="perf-tip" role="tooltip" hidden></div></div>`;
}

function pitStatus(e: HistoryCarEntry) {
  return e.accepted.state === 'withdrawn'
    ? 'Withdrawn'
    : e.quarantined
      ? 'Needs correction'
      : !e.participants.length
        ? 'Car removed by correction'
        : e.corrections
          ? 'Corrected'
          : 'Accepted';
}
function pitDrill(points: PitTrendPoint[], entries: HistoryCarEntry[]) {
  const all: (HistoryCarEntry & Partial<PitTrendPoint>)[] = [...points, ...entries.filter(e => !points.some(p => pitKey(p) === pitKey(e)))];
  const e = all.find(p => pitKey(p) === pitWall.selected) || points.find(p => pitCounts(p) && pitValue(p) !== null) || all[0];
  if (!e) return '<aside class="perf-drill is-empty"><span class="perf-eye">Session drill-down</span><p class="muted">No sessions yet.</p></aside>';
  const f = e.figures ? (pitWall.lane === 'all' ? e.figures : e.lanes?.[pitWall.lane] || null) : null;
  const lanes = [...new Set(e.participants.flatMap(p => p.lanes))];
  return `<aside class="perf-drill"><span class="perf-eye">Session drill-down</span><h3>${esc(e.name || 'Race session')}</h3><div class="actions">${badge(pitStatus(e), e.accepted.state === 'active' && !e.quarantined ? 'info' : '')}${badge(e.provenance === 'historical' ? 'Historical evidence' : 'Measured session')}<span class="tiny muted">Revision ${e.accepted.revision}</span></div><p>${esc(e.trackName || 'Unknown track')} · ${esc(historySessionDate(e.startedAt, e.savedAt))}</p><p class="tiny muted">${esc(e.participants.flatMap(p => p.drivers.map(d => d.name)).join(' · ') || 'No current participant for this car')} · ${esc(lanes.length ? 'Lanes ' + lanes.join(', ') : 'Lane unknown')}</p>${
    f
      ? `<div class="perf-drill-figures"><div><span>Best track-eligible</span><b class="mono">${pitSeconds(f.bestTrackLapMs)}</b></div><div><span>Personal best</span><b class="mono">${pitSeconds(f.bestPersonalLapMs)}</b></div><div><span>Average valid</span><b class="mono">${pitSeconds(f.averageLapMs)}</b></div><div><span>Valid laps</span><b class="mono">${f.validLaps}</b></div></div><p class="tiny muted">${pitWall.lane === 'all' ? 'All lanes this car raced in the session.' : 'Lane ' + esc(pitWall.lane) + ' only.'} Times in seconds.</p>`
      : `<p class="tiny muted">${pitWall.trendLoading ? 'Loading the session figures…' : 'No figures for this car' + (pitWall.lane === 'all' ? '' : ' in lane ' + esc(pitWall.lane)) + ' in this session.'}</p>`
  }${e.accepted.state === 'withdrawn' ? '<p class="note">' + esc(e.reason || 'Withdrawn by the source') + ' · No current contribution.</p>' : ''}<div class="actions">${btn('View session', 'history-view-session', 'small primary', pitKey(e))}${btn('Compare pace…', 'compare-pace', 'small', historyCarState?.carId || '')}</div></aside>`;
}

function pitLog(state: HistoryCarState, points: PitTrendPoint[]) {
  const entries = state.result!.entries,
    byKey = new Map(points.map(p => [pitKey(p), p]));
  if (!entries.length) return '<p class="muted">No accepted racing history for this car yet.</p>';
  return `<div class="table-wrap perf-log"><table><thead><tr><th>Date</th><th>Session</th><th>Track</th><th>Drivers · lanes</th><th>Status</th><th class="num">${pitWall.metric === 'best' ? 'Best' : 'Average'} (s)</th><th></th></tr></thead><tbody>${entries
    .map((e, i) => {
      const p = byKey.get(pitKey(e)),
        v = p ? pitValue(p) : null,
        lanes = [...new Set(e.participants.flatMap(p => p.lanes))];
      return `<tr class="perf-log-row${pitKey(e) === pitWall.selected ? ' selected' : ''}${pitCounts(e) ? '' : ' is-dim'}" data-action="history-view-select" data-id="${esc(pitKey(e))}"><td class="mono">${esc(historySessionDate(e.startedAt, e.savedAt))}</td><td><strong>${esc(e.name || 'Race session')}</strong><small class="muted">${e.provenance === 'historical' ? 'Historical evidence' : 'Measured session'} · Revision ${e.accepted.revision}${e.participants.some(p => p.configurationRevision) ? ' · captured configuration' : ''}</small></td><td>${esc(e.trackName || 'Unknown track')}</td><td>${esc(e.participants.flatMap(p => p.drivers.map(d => d.name)).join(' · ') || '—')}<small class="muted">${esc(lanes.length ? 'Lanes ' + lanes.join(', ') : 'Lane unknown')}</small></td><td>${badge(pitStatus(e), e.accepted.state === 'active' && !e.quarantined ? 'info' : '')}</td><td class="num mono">${v === null ? '—' : pitSeconds(v)}</td><td>${btn('View session', 'history-view-open', 'small', String(i))}</td></tr>`;
    })
    .join('')}</tbody></table></div>`;
}

/** Measured track and lane records as a matrix: a row per track, a column per lane. */
function pitMatrix(info: HistoryLaneRecords) {
  const rows = info.rows.map((r, i) => ({ ...r, i })).filter(r => pitWall.track === 'all' || r.track === pitWall.track);
  const lanes = [...new Set(info.rows.map(r => r.lane))].sort((a, b) => a - b),
    tracks = [...new Map(rows.map(r => [r.track + '\u0000' + r.source, r])).values()];
  const pager = `<div class="actions mt">${info.offset ? pagerBtn('prev', 'Previous records', 'history-view-records-prev') : ''}<span class="tiny muted">${info.rows.length ? info.offset + 1 + '–' + (info.offset + info.rows.length) + ' of ' + info.total : '0'} records</span>${info.nextOffset !== null ? pagerBtn('next', 'Next records', 'history-view-records-next') : ''}</div>`;
  if (!rows.length) return '<p class="muted">No eligible measured lane records yet.</p>' + (info.rows.length ? pager : '');
  return `<div class="perf-matrix perf-lanes-${Math.min(lanes.length, 8)}"><div class="perf-mh">Track / source</div>${lanes.map(l => `<div class="perf-mh">Lane ${l}</div>`).join('')}${tracks
    .map(t => {
      const own = rows.filter(r => r.track === t.track && r.source === t.source),
        best = Math.min(...own.map(r => r.durationMs));
      return `<div class="perf-mt">${esc(t.track)}<small>${esc(t.source)}</small></div>${lanes
        .map(l => {
          const r = own.find(r => r.lane === l),
            dim = pitWall.lane !== 'all' && pitWall.lane !== String(l) ? ' is-dim' : '';
          if (!r) return `<div class="perf-cell is-none${dim}"><b>—</b><small>Not raced</small></div>`;
          const gap = r.durationMs - best;
          return `<button type="button" class="perf-cell perf-close-${Math.round(Math.max(0, 1 - gap / Math.max(best * 0.05, 1)) * 4)}${gap === 0 ? ' is-best' : ''}${dim}" data-action="history-view-record" data-id="${r.i}" title="View the session that set this record"><b class="mono">${pitSeconds(r.durationMs)}</b><small>${gap === 0 ? 'Track best' : '+' + pitSeconds(gap)} · ${esc(r.driver || 'Unknown')}</small><small>${esc(historySessionDate(r.startedAt, r.savedAt))}</small></button>`;
        })
        .join('')}`;
    })
    .join('')}</div><p class="tiny muted">Fastest track-eligible lap for this car on each source, track and lane. Darker is closer to the track best; click a record to view its session. Personal-only eligibility does not set these records.</p>${pager}`;
}

/** Manual test records as a bench log: a row per test that opens into its full record. */
function pitBench(c: import('../types/domain.js').Car, tests: PitTest[]) {
  const setups = current().setups;
  const rows = tests
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .map(t => {
      const open = pitWall.openTest === t.id;
      return `<details class="perf-bench-row" data-test="${esc(t.id)}" ${open ? 'open' : ''}><summary><span class="mono">${esc(date(t.date as string))}</span><span><strong>${esc(t.track || 'Manual test')}</strong><small class="muted">${t.lane ? 'Lane ' + esc(t.lane) : 'Lane —'}</small></span><span>${esc(t.driver || '—')}</span><span class="muted">${esc([t.voltage ? t.voltage + ' V' : '', t.direction, t.magnetStatus].filter(Boolean).join(' · ') || '—')}</span><span class="num mono">${esc(t.laps || '—')}</span><span class="num mono">${esc(t.best || '—')}</span><span class="num mono">${esc(t.average || '—')}</span></summary><div class="perf-bench-body"><div class="tiny muted">${date(t.date as string)} · ${esc(t.setupId ? 'Saved historical snapshot: ' + (setups.find(s => s.id === t.setupId)?.name || 'Setup') : 'Actual current configuration')}${t.jobId ? ' · During workshop job' : ''}</div>${dl([['Recorded motor', t.technical.motor], ...ratioRows(t.technical), ['Recorded rear tyres', t.technical.rearTyres], ['Recorded weight', t.technical.weight]])}<p class="tiny muted">${t.installations ? (t.installations as unknown[]).length + ' tracked component record(s) captured' : 'Earlier record: no inventory snapshot'}</p>${dl([
        ['Driver', t.driver],
        ['Lane', t.lane],
        ['Voltage', t.voltage],
        ['Direction', t.direction || 'Unknown'],
        ['Magnets', t.magnetStatus || 'Unknown'],
        ['Laps', t.laps],
        ['Best (seconds)', t.best],
        ['Average (seconds)', t.average]
      ])}<p class="prewrap mt">${esc(t.notes)}</p>${local() ? btn('View recorded configuration', 'test-snapshot', 'small', t.id) : ''}</div></details>`;
    })
    .join('');
  return `<section class="perf-pane perf-bench"><div class="perf-pane-h"><h3>Bench log</h3><span class="tiny muted">Manual test records · kept apart from Timing · click a row for its full record</span><span class="perf-grow"></span>${local() ? btn(icon('plus') + ' Record test', 'add-test', 'small', c.id) : ''}</div>${
    tests.length
      ? `<div class="perf-bench-head"><span>Date</span><span>Track · lane</span><span>Driver</span><span>Conditions</span><span class="num">Laps</span><span class="num">Best</span><span class="num">Avg</span></div>${rows}`
      : empty('Keep track of your testing', 'Record the setup, conditions, figures and how the car felt.')
  }</section>`;
}

/** The shared-history part of the pit wall (inside #shared-history-car, redrawn as its reads arrive). */
function pitWallHistoryHtml(state: HistoryCarState) {
  const result = state.result;
  if (result) pitLoadTrend(state);
  const points = pitWall.trend?.points || [],
    tests = (current().tests as PitTest[]).filter(t => t.carId === state.carId);
  const head = pitStrip(points) + (state.error ? `<p class="note warning" role="alert">${esc(state.error)}</p>` : '');
  if (!result)
    return head + '<p class="muted" role="status">' + (state.error ? 'Use Refresh to try again.' : 'Loading racing history…') + '</p>';
  return (
    head +
    pitTicker(result.statistics, result.consistency) +
    `<div class="perf-main"><section class="perf-pane perf-chart"><div class="perf-pane-h"><h3>Lap time over the season</h3><span class="tiny muted">${pitWall.metric === 'best' ? 'Best track-eligible' : 'Average valid'} lap per session · faster is higher · hover a dot, click to drill down</span><span class="perf-grow"></span><span class="segment" role="group" aria-label="Lap figure">${[
      ['best', 'Best lap'],
      ['average', 'Average lap']
    ]
      .map(([id, label]) => `<button type="button" class="btn small ${pitWall.metric === id ? 'on active' : ''}" data-action="history-view-metric" data-id="${id}" aria-pressed="${pitWall.metric === id}">${label}</button>`)
      .join('')}</span></div>${
      pitWall.trendError
        ? `<p class="note warning">${esc(pitWall.trendError)}</p>`
        : !pitWall.trend
          ? '<p class="muted perf-chart-empty" role="status">Loading the season…</p>'
          : pitChart(points, tests)
    }${pitWall.trend?.truncated ? `<p class="tiny muted">The chart shows the ${pitWall.trend.limit} most recent sessions.</p>` : ''}</section>${pitDrill(points, result.entries)}</div>` +
    `<section class="perf-pane"><div class="perf-pane-h"><h3>Session log</h3><span class="tiny muted">Accepted racing history · click a row to drill down</span></div>${pitLog(state, points)}<div class="actions mt">${state.index ? pagerBtn('prev', 'Previous sessions', 'history-view-prev') : ''}<span class="tiny muted">Page ${state.index + 1}</span>${result.nextPage ? pagerBtn('next', 'Next sessions', 'history-view-next') : ''}</div></section>` +
    `<section class="perf-pane"><div class="perf-pane-h"><h3>Lane matrix</h3><span class="tiny muted">Measured track and lane records</span></div>${pitMatrix(result.records)}</section>`
  );
}

/** The whole Performance tab when shared racing history is available. */
function renderPitWall(c: import('../types/domain.js').Car) {
  const tests = (current().tests as PitTest[]).filter(t => t.carId === c.id);
  return `<div class="perf-wall">${renderTimingResults(c)}${pitBench(c, tests)}${renderLaneRecords(c)}</div>`;
}

async function pitWallAction(action: string, id: string | undefined) {
  if (action === 'history-view-select') {
    pitWall.selected = id || '';
    pitRepaint();
    return true;
  }
  if (action === 'history-view-metric') {
    pitWall.metric = id === 'average' ? 'average' : 'best';
    pitRepaint();
    return true;
  }
  if (action === 'history-view-session') {
    const [sourceId, ...rest] = (id || '').split(':');
    if (sourceId && rest.length) await openSharedHistory(sourceId, rest.join(':'), historyCarState?.carId);
    return true;
  }
  return false;
}

document.addEventListener('change', event => {
  const el = event.target as HTMLSelectElement;
  if (el.id !== 'perf-track' && el.id !== 'perf-lane') return;
  if (el.id === 'perf-track') pitWall.track = el.value;
  else pitWall.lane = el.value;
  pitRepaint();
});
document.addEventListener('toggle', event => {
  const d = event.target as HTMLDetailsElement;
  if (d.classList?.contains('perf-bench-row')) pitWall.openTest = d.open ? d.dataset.test || '' : pitWall.openTest === d.dataset.test ? '' : pitWall.openTest;
}, true);
// The chart's hover card: follows the pointer over a dot.
document.addEventListener('pointerover', event => {
  const hit = (event.target as Element).closest?.('.perf-hit') as SVGElement | null,
    box = hit?.closest('.perf-chart-box'),
    tip = box?.querySelector<HTMLElement>('.perf-tip');
  if (!hit || !box || !tip) return;
  tip.innerHTML = hit.dataset.tip || '';
  tip.hidden = false;
  const b = box.getBoundingClientRect(),
    h = hit.getBoundingClientRect(),
    x = h.left + h.width / 2 - b.left,
    y = h.top - b.top;
  tip.style.left = Math.min(Math.max(8, x - tip.offsetWidth / 2), b.width - tip.offsetWidth - 8) + 'px';
  tip.style.top = Math.max(4, y - tip.offsetHeight - 6) + 'px';
});
document.addEventListener('pointerout', event => {
  const hit = (event.target as Element).closest?.('.perf-hit');
  if (hit) hit.closest('.perf-chart-box')?.querySelector<HTMLElement>('.perf-tip')?.setAttribute('hidden', '');
});
