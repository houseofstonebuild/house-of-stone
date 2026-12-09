const $ = selector => document.querySelector(selector);
function el(tag, className, text) { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; }
const labels = {page_view:'Website visits',explore_click:'Collection clicks',work_view:'Work views',inquiry_started:'Inquiries started',inquiry_submitted:'Inquiries submitted'};
const notifications = {inbox_only:'Saved in inbox',pending:'Notification queued',retrying:'Notification retrying',sent:'Notification accepted',failed:'Notification failed'};
const formatter = new Intl.NumberFormat();
const formatHour = new Intl.DateTimeFormat(undefined, {month:'short',day:'numeric',hour:'numeric',timeZoneName:'short'});
const formatWeek = new Intl.DateTimeFormat(undefined, {month:'short',day:'numeric',timeZone:'UTC'});
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const asLocalDate = d => {
  const n = i => String(i).padStart(2, '0');
  return d.getFullYear() + '-' + n(d.getMonth()+1) + '-' + n(d.getDate());
};
const asMidnight = value => {
  const [y,m,d] = value.split('-').map(Number);
  const date = new Date(0);
  date.setFullYear(y, m-1, d); date.setHours(0,0,0,0);
  return Number.isFinite(date.getTime()) && asLocalDate(date) === value ? date : null;
};
let scope = null, activeRequest, range = new URLSearchParams({hours:'24'});
function chartDate(iso, unit) {
  const date = new Date(iso);
  return unit === 'hour' ? formatHour.format(date) : formatWeek.format(date);
}
function dataRow(values) {
  const row = el('tr');
  values.forEach(value => row.append(el('td','',typeof value === 'number' ? formatter.format(value) : value)));
  return row;
}
function emptyRow(values, message) {
  if (values.length) return values;
  const row = el('tr'), cell = el('td','empty',message);
  cell.colSpan = 4;
  row.append(cell);
  return [row];
}
function renderTrend(summary) {
  const bins = summary.trend;
  const hasTraffic = bins.some(b => b.sessions || b.work_sessions);
  const hasData = hasTraffic || bins.some(b => b.inquiries);
  const tick = summary.unit === 'hour' ? 'Hourly · ' + zone : summary.unit === 'day' ? 'Daily · UTC' : 'Weekly · UTC (Monday starts)';
  const rangeLabel = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
  $('#trend-range').textContent = tick + ' | ' + rangeLabel.format(new Date(summary.start)) + ' to ' + rangeLabel.format(new Date(summary.end));
  $('#trend-empty').hidden = hasData;
  $('#trend-details').hidden = !hasData;
  $('#trend-visual').hidden = !hasTraffic;
  $('#trend-rows').replaceChildren(...bins.map(b => dataRow([chartDate(b.start,summary.unit),b.sessions,b.work_sessions,b.inquiries])));
  const max = Math.max(1, ...bins.map(b => Math.max(b.sessions,b.work_sessions)));
  const cap = max <= 5 ? max : Math.ceil(max / 5) * 5;
  $('#trend-axis').replaceChildren(el('span','',String(cap)), el('span','','0'));
  $('#trend-dates').replaceChildren(...(bins.length > 1 ? [bins[0],bins.at(-1)] : bins).map(b => el('span','',chartDate(b.start,summary.unit))));
  const svgNS = 'http://www.w3.org/2000/svg';
  const step = 1000 / Math.max(1,bins.length);
  const barWidth = step * .32;
  const bars = bins.flatMap((b,index) => [b.sessions,b.work_sessions].map((value,j) => {
    const bar = document.createElementNS(svgNS,'rect');
    const h = value / cap * 138;
    bar.setAttribute('x',String(index * step + step * .13 + j * barWidth));
    bar.setAttribute('y',String(140-h));
    bar.setAttribute('width',String(barWidth));
    bar.setAttribute('height',String(h));
    bar.setAttribute('class',j ? 'bar-works' : 'bar-sessions');
    return bar;
  }));
  $('#trend-plot').replaceChildren(...bars);
}
function renderSources(summary) {
  const rows = summary.sources.map(source => {
    const row = dataRow([source.source || 'Untagged',source.sessions,source.work_sessions,source.inquiries]);
    const label = el('button','source-button',source.source || 'Untagged');
    if (source.medium || source.campaign) label.append(el('small','', [source.medium,source.campaign].filter(Boolean).join(' / ')));
    label.type = 'button';
    label.disabled = !!scope;
    label.addEventListener('click', () => {
      scope = {source: source.source, medium: source.medium, campaign: source.campaign};
      load({focusScope:true});
    });
    row.firstChild.replaceChildren(label);
    return row;
  });
  $('#sources').replaceChildren(...emptyRow(rows,'No traffic or inquiries for these dates.'));
  $('#scope').hidden = !scope;
  $('#scope-label').textContent = scope ? 'Showing ' + (scope.source || 'untagged') + (scope.campaign ? ' / ' + scope.campaign : '') : '';
  $('#referrer-details').hidden = !summary.referrers.length;
  $('#referrers').replaceChildren(...summary.referrers.map(r => dataRow([r.referrer,r.sessions])));
}
async function load({focusScope = false} = {}) {
  activeRequest?.abort();
  const request = new AbortController();
  activeRequest = request;
  $('#refresh').disabled = true;
  $('#status').setAttribute('role','status');
  $('#status').textContent = 'Loading analytics and inquiries…';
  try {
    const params = new URLSearchParams(range);
    for (const [key,value] of Object.entries(scope ?? {})) params.set(key,value);
    const options = {signal:request.signal};
    const [analytics,inbox] = await Promise.all([fetch('/api/admin/summary?' + params, options),fetch('/api/admin/inquiries', options)]);
    if (analytics.status === 400) throw new Error('Choose a date range of up to one year, ending no later than today.');
    if (!analytics.ok || !inbox.ok) throw new Error('Could not load Admin. Refresh and sign in again if prompted.');
    const [summary,inquiries] = await Promise.all([analytics.json(),inbox.json()]);
    if (request.signal.aborted) return;
    const count = name => summary.funnel.find(step => step.name === name)?.sessions || 0;
    const previous = summary.comparison;
    const metrics = [['Website sessions',count('page_view'),previous?.sessions],['Work viewing sessions',count('work_view'),previous?.work_sessions],['Inquiries received',summary.inquiries,previous?.inquiries],['Collection click sessions',count('explore_click')],['Image inspection sessions',summary.photoActivity?.sessions || 0],['3D viewer sessions',summary.modelActivity?.model_view || 0],['3D interaction sessions',summary.modelActivity?.model_interaction || 0]];
    $('#metrics').replaceChildren(...metrics.map(([label,value,prior]) => {
      const item = el('div','metric');
      item.append(el('span','',label),el('strong','',formatter.format(value)));
      if (prior !== undefined) {
        const delta = value - prior;
        item.append(el('small','metric-delta',(delta > 0 ? '+' : '') + formatter.format(delta) + ' vs. prior period'));
      }
      return item;
    }));
    renderTrend(summary);
    renderSources(summary);
    if (focusScope) $('#clear-scope').focus();
    $('#funnel').replaceChildren(...summary.funnel.map(step => {
      const row = el('div','funnel-row'),track = el('div','funnel-track'),fill = el('div','funnel-fill');
      const percent = count('page_view') ? Math.round(step.sessions / count('page_view') * 100) : 0;
      fill.style.width = Math.min(100,percent) + '%'; track.append(fill);
      const value = el('div','funnel-value',String(step.sessions)); value.append(el('small','',percent + '%'));
      row.append(el('span','',labels[step.name]),track,value); return row;
    }));
    $('#works').replaceChildren(...summary.works.map(work => { const row = el('tr'); for (const value of [work.title,work.views,work.sessions,work.inquiries]) row.append(el('td','',String(value))); return row; }));
    if (!summary.works.length) { const row = el('tr'),cell = el('td','empty','No work views yet.'); cell.colSpan = 4; row.append(cell); $('#works').append(row); }
    $('#email-status').textContent = summary.emailConfigured ? 'Inquiries are saved here first. Email notifications are enabled; each inquiry shows its notification status.' : 'Inquiries are saved here. Email notifications still need a sender address, recipient address, and email provider key.';
    $('#inbox').replaceChildren(...inquiries.map(item => {
      const article = el('article','inquiry'),head = el('div','inquiry-head');
      head.append(el('h3','',item.name),el('p','',new Date(item.created_at).toLocaleString()));
      const email = el('a','',item.email); email.href = 'mailto:' + item.email;
      const meta = el('div','meta'); meta.append(el('span','',item.interest),el('span','',notifications[item.notification] || item.notification),el('span','',item.source || 'Direct / unknown'));
      article.append(head,email,el('p','topic',item.topic));
      if (item.message) article.append(el('p','message',item.message));
      article.append(meta,el('p','meta','Reference: ' + item.id)); return article;
    }));
    if (!inquiries.length) $('#inbox').append(el('p','empty','No inquiries yet. New submissions will appear here.'));
    $('#status').textContent = 'Updated ' + new Date().toLocaleTimeString();
  } catch(error) {
    if (!request.signal.aborted) { $('#status').textContent = error.message; $('#status').setAttribute('role','alert'); }
  } finally { if (activeRequest === request) $('#refresh').disabled = false; }
}
const period = $('#period'), custom = $('#custom-range');
const today = new Date(), lastWeek = new Date(today);
lastWeek.setDate(lastWeek.getDate() - 6);
$('#date-start').value = asLocalDate(lastWeek);
$('#date-end').value = asLocalDate(today);
$('#date-start').max = asLocalDate(today);
$('#date-end').max = asLocalDate(today);
$('#date-zone').textContent = 'Dates in ' + zone;
custom.addEventListener('submit', e => {
  e.preventDefault();
  const start = asMidnight($('#date-start').value), end = asMidnight($('#date-end').value);
  if (!start || !end || end < start) {
    $('#status').textContent = 'Choose a valid start and end date.'; $('#status').setAttribute('role','alert'); return;
  }
  end.setDate(end.getDate()+1);
  end.setHours(0,0,0,0);
  range = new URLSearchParams({start:start.toISOString(),end:end.toISOString()});
  load();
});
period.addEventListener('change',() => {
  custom.hidden = period.value !== 'custom';
  if (period.value === 'custom') { $('#date-start').focus(); return; }
  range = new URLSearchParams(period.value.endsWith('h') ? {hours:period.value.slice(0,-1)} : {days:period.value});
  load();
});
$('#refresh').addEventListener('click',()=> period.value === 'custom' ? custom.requestSubmit() : load());
$('#clear-scope').addEventListener('click',()=> { scope = null; period.focus(); load(); });
load();
