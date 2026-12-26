/**
 * running.js
 * Logic for running.html: one card per month of the current calendar year, up
 * to this month, with daily miles as bars and daily pace as a line.
 */
const RUN_BAR_COLOR = '#7C3AED';
const RUN_PACE_COLOR = '#F07C1E';
let runChartInstances = [];

document.addEventListener('trackro:signed-in', () => {
  initNav('running');
  loadRunningProgress();
});

// Seconds per mile, from the saved pace or else duration / distance.
function runPaceSec(r) {
  if (r.pace_sec_per_mi) return Number(r.pace_sec_per_mi);
  if (r.duration_min && r.distance_mi) return (Number(r.duration_min) * 60) / Number(r.distance_mi);
  return null;
}

function formatPace(sec) {
  if (sec == null || !isFinite(sec)) return '—';
  const total = Math.round(sec);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

async function loadRunningProgress() {
  const year = new Date().getFullYear();
  document.getElementById('runYear').textContent = year;
  const { data, error } = await supabaseClient
    .from('exercise_entries')
    .select('logged_at, distance_mi, duration_min, pace_sec_per_mi')
    .eq('category', 'cardio')
    .gte('logged_at', `${year}-01-01`)
    .lte('logged_at', `${year}-12-31`)
    .order('logged_at', { ascending: true });

  const el = document.getElementById('runMonths');
  if (error) {
    el.innerHTML = `<div class="card"><div class="empty-note">${escapeHtml(error.message)}</div></div>`;
    return;
  }
  const runs = (data || []).filter(r => Number(r.distance_mi) > 0);
  if (!runs.length) {
    el.innerHTML = '<div class="card"><div class="empty-note">No runs yet this year. Log cardio with a distance on the Exercise page.</div></div>';
    return;
  }

  const byMonth = {};
  runs.forEach(r => (byMonth[r.logged_at.slice(0, 7)] = byMonth[r.logged_at.slice(0, 7)] || []).push(r));

  // January through this month, newest first, including months with no runs.
  const months = Array.from({ length: new Date().getMonth() + 1 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).reverse();

  el.innerHTML = months.map(m => runMonthCardHtml(m, byMonth[m] || [])).join('');
  runChartInstances.forEach(c => c.destroy());
  runChartInstances = months.filter(m => byMonth[m]).map(m => renderRunMonthChart(m, byMonth[m]));
}

function runMonthCardHtml(month, runs) {
  const [y, m] = month.split('-').map(Number);
  const title = new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  if (!runs.length) {
    return `<div class="card run-month"><h2>${title}</h2><div class="empty-note">No runs this month.</div></div>`;
  }

  const miles = runs.reduce((sum, r) => sum + Number(r.distance_mi), 0);
  // Weighted by distance: total time over total miles, for runs with a pace.
  const timed = runs.filter(r => runPaceSec(r) != null);
  const timedMiles = timed.reduce((sum, r) => sum + Number(r.distance_mi), 0);
  const avgPace = timedMiles ? timed.reduce((sum, r) => sum + runPaceSec(r) * Number(r.distance_mi), 0) / timedMiles : null;

  return `
    <div class="card run-month">
      <h2>${title}</h2>
      <div class="stat-bar">
        <div class="stat-chip"><span>${round1(miles)} mi</span>Total miles</div>
        <div class="stat-chip"><span>${formatPace(avgPace)}${avgPace ? '/mi' : ''}</span>Average pace</div>
      </div>
      <div class="chart-wrap"><canvas id="runChart-${month}"></canvas></div>
    </div>`;
}

function renderRunMonthChart(month, runs) {
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const labels = Array.from({ length: daysInMonth }, (_, i) => formatDateShort(`${month}-${String(i + 1).padStart(2, '0')}`));

  // Several runs on one day: add the miles, and weight the pace by distance.
  const miles = Array(daysInMonth).fill(null);
  const paceTime = Array(daysInMonth).fill(0);
  const paceMiles = Array(daysInMonth).fill(0);
  runs.forEach(r => {
    const i = Number(r.logged_at.slice(8, 10)) - 1;
    const dist = Number(r.distance_mi);
    miles[i] = (miles[i] || 0) + dist;
    const pace = runPaceSec(r);
    if (pace != null) {
      paceTime[i] += pace * dist;
      paceMiles[i] += dist;
    }
  });
  const pace = paceMiles.map((d, i) => (d ? paceTime[i] / d : null));

  const ctx = document.getElementById(`runChart-${month}`).getContext('2d');
  return new Chart(ctx, {
    data: {
      labels,
      datasets: [
        { type: 'bar', label: 'Miles', data: miles, backgroundColor: RUN_BAR_COLOR, borderRadius: 3, yAxisID: 'y', order: 1 },
        // spanGaps joins run days across the days without a run.
        { type: 'line', label: 'Pace', data: pace, yAxisID: 'pace', spanGaps: true, borderColor: RUN_PACE_COLOR, backgroundColor: RUN_PACE_COLOR, borderWidth: 2, pointRadius: 2, tension: 0.2, order: 0 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { labels: { boxWidth: 12, font: { size: 11 } } },
        tooltip: {
          filter: item => item.raw != null,
          callbacks: {
            label: item => item.dataset.yAxisID === 'pace'
              ? `Pace: ${formatPace(item.raw)}/mi`
              : `Miles: ${round1(item.raw)}`,
          },
        },
      },
      scales: {
        x: { ticks: { font: { size: 10 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 } },
        y: { beginAtZero: true, title: { display: true, text: 'Miles', font: { size: 11 } }, ticks: { font: { size: 11 } } },
        pace: {
          position: 'right',
          reverse: true, // faster (fewer seconds per mile) plots higher
          grace: '10%',
          grid: { drawOnChartArea: false },
          title: { display: true, text: 'Pace (min/mi)', font: { size: 11 } },
          ticks: { font: { size: 11 }, callback: v => formatPace(v), maxTicksLimit: 5 },
        },
      },
    },
  });
}
