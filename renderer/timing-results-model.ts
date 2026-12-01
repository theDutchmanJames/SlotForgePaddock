(function (root) {
  function requiresCorrection(session: any) {
    return session.state === 'active' && session.participants.some(participantRequiresCorrection);
  }
  function participantRequiresCorrection(p: any) {
    let previousEnd = -1;
    return [...p.laps]
      .sort((a, b) => a.endedAtMs - b.endedAtMs)
      .some(l => {
        const overlap = l.endedAtMs - l.durationMs < previousEnd;
        previousEnd = l.endedAtMs;
        return overlap;
      });
  }
  function statistics(session: any, participant: any, safe = !requiresCorrection(session)) {
    const included = session.state === 'active' && safe && participant.kind === 'physical' && !!participant.carId;
    const laps = included ? participant.laps : [],
      valid = laps.filter((l: any) => l.valid && !l.pit),
      eligible = valid.filter((l: any) => l.recordEligible),
      distance = laps.filter((l: any) => l.countsForDistance);
    return {
      validLaps: valid.length,
      recordEligibleLaps: eligible.length,
      bestLapMs: eligible.length ? Math.min(...eligible.map((l: any) => l.durationMs)) : null,
      averageLapMs: valid.length ? valid.reduce((n: any, l: any) => n + l.durationMs, 0) / valid.length : null,
      measuredTimeMs: valid.reduce((n: any, l: any) => n + l.durationMs, 0),
      distanceM: distance.reduce((n: any, l: any) => n + (l.distanceM ?? 0), 0),
      distanceComplete: distance.every((l: any) => l.distanceM !== null),
      wins:
        included &&
        session.type !== 'practice' &&
        session.type !== 'qualifying' &&
        session.standings.some((s: any) => s.participantId === participant.id && s.position === 1 && s.status === 'finished')
          ? 1
          : 0
    };
  }
  function participantSummary(session: any, p: any, safe: any) {
    return {
      participantId: p.id,
      carId: p.carId,
      included: safe && p.kind === 'physical' && !!p.carId,
      statistics: statistics(session, p, safe)
    };
  }
  // Reuse callbacks belong to the internal projection builder, never an API input.
  function analyze(session: any, reuse: Record<string, any> = {}) {
    const participants = session.state === 'active' ? session.participants : [],
      overlaps = participants.map(reuse.correctionFor || participantRequiresCorrection),
      correction = overlaps.some(Boolean),
      safe = !correction;
    return {
      requiresCorrection: correction,
      overlaps,
      summaries: participants.map((p: any) => (reuse.summaryFor || participantSummary)(session, p, safe))
    };
  }
  function summaries(session: any) {
    return analyze(session).summaries;
  }
  function aggregate(records: any, carId: any) {
    const rows = records
      .filter((r: any) => r.format !== 'history-v1')
      .flatMap((r: any) =>
        summaries(r.payload)
          .filter((s: any) => s.carId === carId && s.included)
          .map((s: any) => s.statistics)
      );
    return aggregateStatistics(rows);
  }
  function aggregateStatistics(rows: any) {
    const result = {
      sessions: rows.length,
      validLaps: 0,
      recordEligibleLaps: 0,
      bestLapMs: null,
      averageLapMs: null as number | null,
      measuredTimeMs: 0,
      distanceM: 0,
      distanceComplete: true,
      wins: 0
    };
    for (const s of rows) {
      for (const k of ['validLaps', 'recordEligibleLaps', 'measuredTimeMs', 'distanceM', 'wins']) (result as any)[k] += s[k];
      if (s.bestLapMs !== null)
        result.bestLapMs = result.bestLapMs === null ? s.bestLapMs : Math.min(result.bestLapMs, s.bestLapMs);
      result.distanceComplete &&= s.distanceComplete;
    }
    result.averageLapMs = result.validLaps ? result.measuredTimeMs / result.validLaps : null;
    return result;
  }
  const api = {
    statistics,
    summaries,
    aggregate,
    aggregateStatistics,
    analyze,
    requiresCorrection,
    participantRequiresCorrection,
    participantSummary
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root!.TimingResultsModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
