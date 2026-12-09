const HOUR = 3_600_000, DAY = 24 * HOUR;
const FUNNEL = ['page_view', 'explore_click', 'work_view', 'inquiry_started', 'inquiry_submitted'];
const MODELS = ['model_view', 'model_interaction'];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function analyticsOptions(params, now = Date.now()) {
  const start = params.get('start'), end = params.get('end');
  let from, to = now;
  const hours = params.get('hours');
  if (start !== null || end !== null) {
    if (!ISO.test(start ?? '') || !ISO.test(end ?? '')) return null;
    from = Date.parse(start); to = Date.parse(end);
    if (!Number.isFinite(from) || !Number.isFinite(to) ||
        new Date(from).toISOString() !== start || new Date(to).toISOString() !== end ||
        to <= from || to - from > 366 * DAY || from > now || to > now + 26 * HOUR) return null;
    to = Math.min(to, now);
    if (to <= from) return null;
  } else if (hours !== null) {
    if (hours !== '24' && hours !== '48') return null;
    from = to - Number(hours) * HOUR;
  } else {
    const days = Math.min(365, Math.max(1, Number(params.get('days')) || 30));
    from = to - Math.floor(days) * DAY;
  }
  const filters = ['source', 'medium', 'campaign']
    .filter(key => params.has(key)).map(key => [key, params.get(key)]);
  if (filters.some(([, value]) => !/^[a-zA-Z0-9_. -]{0,80}$/.test(value))) return null;
  return {from, to, filters, now};
}

export function analyticsSummary(db, works, {from, to, filters, now}) {
  const iso = ms => new Date(ms).toISOString();
  const start = iso(from), end = iso(to);
  const where = 'created_at >= ? AND created_at < ?' + filters.map(([key]) => ' AND ' + key + ' = ?').join('');
  const filterValues = filters.map(([, value]) => value);
  const args = [start, end, ...filterValues];
  const duration = to - from;
  const eventCounts = (range, values) => db.prepare(`
    SELECT name, count(DISTINCT session_hash) AS sessions, count(*) AS events
    FROM events WHERE ${range} GROUP BY name`).all(...values);
  const counts = new Map(eventCounts(where, args).map(row => [row.name, row]));
  const count = name => counts.get(name)?.sessions ?? 0;
  const funnel = FUNNEL.map(name => counts.get(name) ?? {name, sessions: 0, events: 0});
  const inquiries = db.prepare('SELECT count(*) AS n FROM inquiries WHERE ' + where).get(...args).n;
  const worksViewed = new Map(db.prepare(`
    SELECT work_id, count(*) AS views, count(DISTINCT session_hash) AS sessions
    FROM events WHERE name = 'work_view' AND ${where} GROUP BY work_id`).all(...args).map(row => [row.work_id, row]));
  const worksInquired = new Map(db.prepare(`
    SELECT work_id, count(*) AS n FROM inquiries WHERE ${where} GROUP BY work_id`).all(...args).map(row => [row.work_id, row.n]));
  const interest = works.map(({id, title}) => ({
    work_id: id, title, views: worksViewed.get(id)?.views ?? 0,
    sessions: worksViewed.get(id)?.sessions ?? 0, inquiries: worksInquired.get(id) ?? 0
  })).filter(row => row.views || row.inquiries).sort((a, b) => b.inquiries - a.inquiries || b.sessions - a.sessions || b.views - a.views);
  // Tags are assigned on first touch. Group by the actual tuple rather than guessing from the referrer.
  const sources = db.prepare(`
    WITH activity AS (
      SELECT source, medium, campaign,
        count(DISTINCT CASE WHEN name = 'page_view' THEN session_hash END) AS sessions,
        count(DISTINCT CASE WHEN name = 'work_view' THEN session_hash END) AS work_sessions, 0 AS inquiries
      FROM events WHERE ${where} AND name IN ('page_view','work_view') GROUP BY source, medium, campaign
      UNION ALL
      SELECT source, medium, campaign, 0, 0, count(*) FROM inquiries WHERE ${where} GROUP BY source, medium, campaign
    )
    SELECT source, medium, campaign, sum(sessions) AS sessions, sum(work_sessions) AS work_sessions, sum(inquiries) AS inquiries
    FROM activity GROUP BY source, medium, campaign ORDER BY sessions DESC, inquiries DESC, source, medium, campaign LIMIT 50
  `).all(...args, ...args);
  const referrers = db.prepare(`
    SELECT referrer, count(DISTINCT session_hash) AS sessions FROM events
    WHERE ${where} AND name = 'page_view' AND source = '' AND referrer <> ''
    GROUP BY referrer ORDER BY sessions DESC, referrer LIMIT 10`).all(...args);

  const unit = duration <= 48 * HOUR ? 'hour' : duration <= 45 * DAY ? 'day' : 'week';
  const size = unit === 'hour' ? HOUR : unit === 'day' ? DAY : 7 * DAY;
  // 1970-01-05 was Monday, the anchor for UTC week buckets.
  const anchor = unit === 'week' ? 4 * DAY : 0;
  const bucket = `CAST((unixepoch(created_at) - ${anchor / 1000}) / ${size / 1000} AS INTEGER) * ${size / 1000} + ${anchor / 1000}`;
  const visitsByTime = new Map(db.prepare(`
    SELECT ${bucket} AS time, count(DISTINCT CASE WHEN name = 'page_view' THEN session_hash END) AS sessions,
      count(DISTINCT CASE WHEN name = 'work_view' THEN session_hash END) AS work_sessions
    FROM events WHERE ${where} AND name IN ('page_view','work_view') GROUP BY time`).all(...args).map(row => [row.time, row]));
  const inquiriesByTime = new Map(db.prepare(`
    SELECT ${bucket} AS time, count(*) AS n FROM inquiries WHERE ${where} GROUP BY time`).all(...args).map(row => [row.time, row.n]));
  const trend = [];
  for (let time = Math.floor((from - anchor) / size) * size + anchor; time < to; time += size) {
    const visits = visitsByTime.get(time / 1000);
    trend.push({start: iso(time), sessions: visits?.sessions ?? 0, work_sessions: visits?.work_sessions ?? 0, inquiries: inquiriesByTime.get(time / 1000) ?? 0});
  }
  // Don't show a comparison against site activity that is outside the retention window.
  const previousStart = from - duration;
  let comparison = null;
  if (previousStart >= now - 365 * DAY) {
    const previousArgs = [iso(previousStart), start, ...filterValues];
    const previous = new Map(eventCounts(where, previousArgs).map(row => [row.name, row.sessions]));
    comparison = {
      sessions: previous.get('page_view') ?? 0, work_sessions: previous.get('work_view') ?? 0,
      inquiries: db.prepare('SELECT count(*) AS n FROM inquiries WHERE ' + where).get(...previousArgs).n
    };
  }
  return {
    days: duration / DAY, start, end, unit, filters: Object.fromEntries(filters), funnel, works: interest,
    sources, referrers, trend, comparison, inquiries,
    modelActivity: Object.fromEntries(MODELS.map(name => [name, count(name)])),
    photoActivity: {sessions: count('photo_view')},
    definition: 'Sessions are measured browser visits, not unique visitors. A session can appear in more than one time bucket.'
  };
}
