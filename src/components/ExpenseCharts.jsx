import { useEffect, useMemo, useRef, useState } from 'react';
import { Chart, BarController, BarElement, CategoryScale, LinearScale, Tooltip, Legend } from 'chart.js';
import { useApp } from '../AppContext.jsx';
import { ANALYSIS_DIMENSIONS, expenseAnalysisRows, filterExpenseAnalysis, groupExpenseAnalysis, expenseAnalysisTotals } from '../lib/expenses.js';
import { fmtMoney, fmtMoney0 } from '../lib/format.js';

Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip, Legend);

const dimensionLabel = (key) => ANALYSIS_DIMENSIONS.find(([id]) => id === key)?.[1] || key;
const themeColor = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
const monthLabel = (value) => {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return value;
  return new Date(Number(match[1]), Number(match[2]) - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
};
const shortLabel = (value, max = 23) => value.length > max ? value.slice(0, max - 1) + '…' : value;
const norm = (v) => String(v ?? '').trim().toLowerCase();
const series = [
  { key: 'spent', label: 'Actual spending', color: '#365d9d' },
  { key: 'totalClaim', label: 'Total claim', color: '#087e78' },
];

function ComparisonChart({ title, groups, dimension, horizontal = true, onSelect, filters, metric = 'both', limit = 8 }) {
  const ref = useRef(null);
  const { look } = useApp();
  const [all, setAll] = useState(false);
  const [showData, setShowData] = useState(false);
  const visible = useMemo(() => all ? groups : groups.slice(0, limit), [all, groups, limit]);
  const displayedSeries = useMemo(() => metric === 'both' ? series : series.filter((s) => s.key === metric), [metric]);
  const labelFor = (g) => dimension === 'month' ? monthLabel(g.label) : g.label || 'Not specified';
  const fullLabels = visible.map(labelFor);
  const height = horizontal ? Math.max(155, visible.length * (displayedSeries.length > 1 ? 47 : 36) + 52) : 260;
  useEffect(() => {
    if (!ref.current || !visible.length) return;
    const ink = themeColor('--muted', '#4d5c96');
    const grid = themeColor('--line', '#e9d898');
    const chart = new Chart(ref.current, {
      type: 'bar',
      data: {
        labels: visible.map((g) => shortLabel(labelFor(g), horizontal ? 23 : 13)),
        datasets: displayedSeries.map((s) => ({
          label: s.label, data: visible.map((g) => g[s.key]),
          backgroundColor: s.color, borderRadius: 4, maxBarThickness: 22,
          categoryPercentage: 0.78, barPercentage: 0.82,
        })),
      },
      options: {
        responsive: true, maintainAspectRatio: false, indexAxis: horizontal ? 'y' : 'x',
        animation: { duration: 180 }, color: ink,
        interaction: { mode: 'index', intersect: false },
        onClick: (_ev, elements) => { const idx = elements[0]?.index; if (idx != null && visible[idx]?.value) onSelect(dimension, visible[idx].value); },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: {
            title: (items) => items.length ? labelFor(visible[items[0].dataIndex]) : '',
            label: (c) => c.dataset.label + ': ' + fmtMoney(c.parsed[horizontal ? 'x' : 'y']),
            afterBody: () => 'Select to see the records',
          } },
        },
        scales: {
          [horizontal ? 'x' : 'y']: { beginAtZero: true, grid: { color: grid }, ticks: { color: ink, callback: (v) => fmtMoney0(v), maxTicksLimit: 5, maxRotation: 0 } },
          [horizontal ? 'y' : 'x']: { grid: { display: false }, ticks: { color: ink, autoSkip: !horizontal, maxRotation: 0, font: { size: 11 } } },
        },
      },
    });
    return () => chart.destroy();
  }, [visible, displayedSeries, horizontal, dimension, onSelect, look]);

  if (!groups.length) return <div className="expense-chart-empty">No matching data.</div>;
  return (
    <>
      <div className="expense-chart-legend">{displayedSeries.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}</div>
      <div className={horizontal ? 'expense-chart-scroll' : 'expense-chart-trend-scroll'}>
        <div className="expense-chart-canvas" style={{ height, minWidth: horizontal ? 0 : Math.max(280, visible.length * 58) }}>
          <canvas ref={ref} role="img" aria-label={title + ' in US dollars. Use View chart data for exact values and keyboard access to records.'} />
        </div>
      </div>
      <div className="row expense-chart-controls">
        {groups.length > limit && <button type="button" className="btn ghost" onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : 'Show all (' + groups.length + ')'}</button>}
        <button type="button" className="btn ghost" aria-expanded={showData} onClick={() => setShowData((v) => !v)}>{showData ? 'Hide chart data' : 'View chart data'}</button>
      </div>
      {showData && <div className="expense-chart-table">
        <table className="data"><thead><tr><th>{dimensionLabel(dimension)}</th>{displayedSeries.map((s) => <th key={s.key} className="num">{s.label}</th>)}</tr></thead>
          <tbody>{visible.map((g, i) => <tr key={g.value}><td><button type="button" className="expense-chart-link" disabled={!g.value} onClick={() => onSelect(dimension, g.value)}>{fullLabels[i]}</button></td>{displayedSeries.map((s) => <td key={s.key} className="num">{fmtMoney(g[s.key])}</td>)}</tr>)}</tbody>
        </table>
      </div>}
    </>
  );
}

function ChartCard({ title, description, children }) {
  return <article className="card expense-chart-card"><h3>{title}</h3><p className="small muted">{description}</p>{children}</article>;
}

export default function ExpenseCharts({ trips, expenses, filters, setFilters, onDrilldown }) {
  const [driver, setDriver] = useState('category');
  const [metric, setMetric] = useState('spent');
  const [compareBy, setCompareBy] = useState('tripId');
  const allRows = useMemo(() => expenseAnalysisRows(trips, expenses), [trips, expenses]);
  const rows = useMemo(() => filterExpenseAnalysis(allRows, filters), [allRows, filters]);
  const totals = useMemo(() => expenseAnalysisTotals(rows), [rows]);
  const categories = useMemo(() => groupExpenseAnalysis(rows, 'category'), [rows]);
  const locations = useMemo(() => groupExpenseAnalysis(rows, 'location'), [rows]);
  const months = useMemo(() => groupExpenseAnalysis(rows, 'month').filter((g) => /^\d{4}-\d{2}$/.test(g.value)).sort((a, b) => a.value.localeCompare(b.value)), [rows]);
  const undated = useMemo(() => expenseAnalysisTotals(rows.filter((r) => !r.date)), [rows]);
  const drivers = useMemo(() => groupExpenseAnalysis(rows, driver).filter((g) => g[metric] !== 0).sort((a, b) => b[metric] - a[metric] || a.label.localeCompare(b.label)), [rows, driver, metric]);
  const comparisons = useMemo(() => groupExpenseAnalysis(rows, compareBy), [rows, compareBy]);
  const receiptRows = useMemo(() => rows.filter((r) => r.kind === 'expense'), [rows]);
  const missing = receiptRows.filter((r) => r.receipt === 'Not attached');
  const attached = receiptRows.length - missing.length;
  const coverage = receiptRows.length ? Math.round(attached / receiptRows.length * 100) : null;
  const missingSpend = expenseAnalysisTotals(missing).spent;
  const topCategory = categories.find((g) => g.spent > 0);
  const topLocation = locations.find((g) => g.spent > 0);
  const activeFilters = Object.entries(filters).filter(([, v]) => !!v);
  const onSelect = useMemo(() => (key, value) => {
    const g = groupExpenseAnalysis(rows, key).find((item) => norm(item.value) === norm(value));
    if (g) onDrilldown(key, value, g.label, rows);
  }, [rows, onDrilldown]);
  const chartProps = { onSelect, filters };
  const selected = (key, value) => allRows.find((r) => norm(r[key]) === norm(value))?.tripName;
  return (
    <section className="expense-charts" aria-label="Expense intelligence">
      <div className="section-h"><div><h2>Expense intelligence</h2><p className="small muted">Visualize costs across your active and past trips.</p></div></div>
      <div className="card expense-chart-scope">
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <strong>{activeFilters.length ? 'Filtered view' : 'All expense records'}</strong>
          <button type="button" className="btn ghost" onClick={() => document.getElementById('expense-analysis')?.scrollIntoView({ block: 'start' })}>View analysis</button>
        </div>
        {activeFilters.length > 0 && <div className="analysis-chips">{activeFilters.map(([k, v]) => <button key={k} className="chip" type="button" onClick={() => onSelect(k, v)} aria-label={'Remove ' + k + ' filter'}>{k === 'from' ? 'From' : k === 'to' ? 'To' : dimensionLabel(k)}: {k === 'tripId' ? selected(k, v) || v : v} ×</button>)}<button className="chip" type="button" onClick={() => setFilters({})}>Clear all</button></div>}
        <p className="tiny muted">{totals.count} expense records across {totals.tripCount} trips. Tap a chart bar to see the records behind it.</p>
      </div>
      {!rows.length ? <div className="card empty"><p>No expense records match this selection.</p></div> : <>
        <div className="expense-chart-highlights">
          <div className="card"><span className="small muted">Actual spending</span><strong>{fmtMoney(totals.spent)}</strong><small>All matching transactions</small></div>
          <div className="card"><span className="small muted">Total claim</span><strong>{fmtMoney(totals.totalClaim)}</strong><small>{fmtMoney(totals.perDiem)} per diem included</small></div>
          <div className="card"><span className="small muted">Largest cost category</span>{topCategory ? <button type="button" className="expense-chart-link" onClick={() => onSelect('category', topCategory.value)}>{topCategory.label}</button> : <strong className="expense-chart-name">None</strong>}<small>{fmtMoney(topCategory?.spent || 0)}</small></div>
          <div className="card"><span className="small muted">Highest-spend location</span>{topLocation ? <button type="button" className="expense-chart-link" onClick={() => onSelect('location', topLocation.value)}>{topLocation.label}</button> : <strong className="expense-chart-name">None</strong>}<small>{fmtMoney(topLocation?.spent || 0)}</small></div>
        </div>
        <ChartCard title="Monthly spending and claims" description="See how recorded spending and reimbursement claims change across months with activity.">
          <ComparisonChart key="months" title="Monthly spending and claims" groups={months} dimension="month" horizontal={false} limit={120} {...chartProps} />
          {undated.count > 0 && <p className="tiny muted">{undated.count} undated expenses ({fmtMoney(undated.spent)}) are excluded from this time chart only.</p>}
        </ChartCard>
        <div className="expense-chart-grid">
          <ChartCard title="Cost drivers" description="Identify the biggest contributors to spending or reimbursement claims.">
            <div className="grid2"><label className="field"><span>Break down by</span><select className="input" value={driver} onChange={(e) => setDriver(e.target.value)}>{ANALYSIS_DIMENSIONS.filter(([k]) => k !== 'month').map(([k, l]) => <option value={k} key={k}>{l}</option>)}</select></label>
              <label className="field"><span>Measure</span><select className="input" value={metric} onChange={(e) => setMetric(e.target.value)}><option value="spent">Actual spending</option><option value="totalClaim">Total claim</option></select></label></div>
            <ComparisonChart key={driver + metric} title="Ranked cost drivers" groups={drivers} dimension={driver} metric={metric} {...chartProps} />
          </ChartCard>
          <ChartCard title="Compare trips and destinations" description="Compare what you spent with what you can claim, including per diem.">
            <label className="field"><span>Compare by</span><select className="input" value={compareBy} onChange={(e) => setCompareBy(e.target.value)}><option value="tripId">Trip</option><option value="location">Location</option><option value="status">Active or past trip</option></select></label>
            <ComparisonChart key={compareBy} title="Spending and claims comparison" groups={comparisons} dimension={compareBy} {...chartProps} />
          </ChartCard>
          <ChartCard title="Receipt coverage" description="Identify expenses without a receipt on file. Per diem allowances are excluded.">
            {coverage == null ? <p className="small muted">No actual expenses in this selection.</p> : <>
              <div className="expense-coverage-value"><strong>{coverage}%</strong><span className="small muted">of expenses have receipts</span></div>
              <div className="expense-coverage-track" role="img" aria-label={attached + ' expenses with receipts; ' + missing.length + ' without receipts'}>
                <div style={{ width: attached / receiptRows.length * 100 + '%', background: '#087e78' }} /><div style={{ width: missing.length / receiptRows.length * 100 + '%', background: '#b66a29' }} />
              </div>
              <div className="expense-coverage-actions">
                <button type="button" className="btn" onClick={() => onSelect('receipt', 'On file')}>On file: {attached}</button>
                <button type="button" className="btn" onClick={() => onSelect('receipt', 'Not attached')}>Not attached: {missing.length}</button>
              </div>
              <p className="small muted">{fmtMoney(missingSpend)} of actual spending has no attached receipt. Some receipts may not be required.</p>
            </>}
          </ChartCard>
        </div>
        <p className="tiny muted">USD. Claims are not confirmed outstanding reimbursements. Per diem is included in claims, never actual spending. Ranked charts show the largest groups first; select Show all for the complete view.</p>
      </>}
    </section>
  );
}
