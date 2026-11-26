import { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import "./App.css";

function App() {
  const [summary, setSummary] = useState({ total: 0, success: 0, failed: 0, pending: 0 });
  const [jobs, setJobs] = useState([]);
  const [selected, setSelected] = useState(null);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ pages: 1 });
  const api = useMemo(() => axios.create({ baseURL: import.meta.env.VITE_API_URL || "" }), []);

  const load = useCallback(async (nextPage = page) => {
    try {
      const [summaryResult, jobsResult] = await Promise.all([
        api.get("/api/webhooks/summary"),
        api.get(`/api/webhooks/jobs?page=${nextPage}&limit=10`)
      ]);
      setSummary(summaryResult.data);
      setJobs(jobsResult.data.items);
      setPagination(jobsResult.data.pagination);
    } catch (err) {
      setError(err.response?.data?.error || "Could not load dashboard data");
    } finally {
      setLoading(false);
    }
  }, [api, page]);

  async function openJob(job) {
    setSelected(job);
    setLogs([]);
    try {
      const [detail, history] = await Promise.all([
        api.get(`/api/webhooks/jobs/${job._id}`),
        api.get(`/api/webhooks/jobs/${job._id}/logs`)
      ]);
      setSelected(detail.data);
      setLogs(history.data.items);
    } catch (err) {
      setError(err.response?.data?.error || "Could not load job details");
    }
  }

  useEffect(() => { load(page); }, [load, page]);

  function refresh() {
    setLoading(true);
    setError("");
    load(page);
  }

  function changePage(nextPage) {
    setLoading(true);
    setError("");
    setPage(nextPage);
  }

  function badge(status) {
    return <span className={`badge badge-${status}`}>{status}</span>;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">W</span><span>Webhook Dispatch</span></div>
        <nav><button className="nav-active">Overview</button></nav>
      </aside>
      <main>
        <header className="topbar">
          <div><p className="eyebrow">Operations</p><h1>Webhook overview</h1></div>
          <button className="refresh" onClick={refresh} disabled={loading}>Refresh</button>
        </header>
        {error && <div className="alert" role="alert">{error}</div>}
        <section className="stats" aria-label="Job summary">
          <article><span>Total jobs</span><strong>{summary.total}</strong></article>
          <article><span>Successful</span><strong className="green">{summary.success}</strong></article>
          <article><span>Failed</span><strong className="red">{summary.failed}</strong></article>
          <article><span>Pending / retrying</span><strong className="amber">{summary.pending}</strong></article>
        </section>
        <section className="content-grid">
          <article className="panel jobs-panel">
            <div className="panel-header"><div><p className="eyebrow">Recent activity</p><h2>Webhook jobs</h2></div></div>
            {loading ? <div className="state">Loading jobs...</div> : jobs.length === 0 ?
              <div className="state">No webhook jobs yet.</div> :
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Event</th><th>Destination</th><th>Status</th><th>Attempts</th><th>Created</th></tr></thead>
                  <tbody>{jobs.map(job =>
                    <tr key={job._id} onClick={() => openJob(job)} tabIndex="0" onKeyDown={(e) => e.key === "Enter" && openJob(job)}>
                      <td><strong>{job.eventId}</strong><small>{job._id}</small></td>
                      <td className="url">{job.destinationUrl}</td>
                      <td>{badge(job.status)}</td>
                      <td>{job.attemptCount} / {job.maxRetries + 1}</td>
                      <td>{new Date(job.createdAt).toLocaleString()}</td>
                    </tr>)}</tbody>
                </table>
              </div>}
            <div className="pagination">
              <button disabled={page <= 1} onClick={() => changePage(page - 1)}>Previous</button>
              <span>Page {page} of {pagination.pages || 1}</span>
              <button disabled={page >= pagination.pages} onClick={() => changePage(page + 1)}>Next</button>
            </div>
          </article>
          {selected && <aside className="panel detail-panel">
            <div className="panel-header"><div><p className="eyebrow">Job detail</p><h2>{selected.eventId}</h2></div><button className="close" aria-label="Close details" onClick={() => setSelected(null)}>×</button></div>
            <dl>
              <dt>Status</dt><dd>{badge(selected.status)}</dd>
              <dt>Job ID</dt><dd className="break">{selected._id}</dd>
              <dt>Destination</dt><dd className="break">{selected.destinationUrl}</dd>
              <dt>Retry count</dt><dd>{selected.attemptCount || 0}</dd>
              <dt>HTTP status</dt><dd>{selected.lastResponseStatus ?? "—"}</dd>
              <dt>Next retry</dt><dd>{selected.nextRetryAt ? new Date(selected.nextRetryAt).toLocaleString() : "—"}</dd>
            </dl>
            {selected.lastError && <div className="error-box"><strong>Last error</strong><p>{selected.lastError}</p></div>}
            <div className="payload"><strong>Payload</strong><pre>{JSON.stringify(selected.payload, null, 2)}</pre></div>
            <div className="history">
              <h3>Delivery history</h3>
              {logs.length === 0 ? <p className="muted">No attempts recorded.</p> : logs.map(log =>
                <article key={log._id}><div>{badge(log.status)} <span>Attempt {log.attemptNumber}</span></div><p>HTTP {log.responseStatusCode ?? "—"} · {log.duration} ms</p>{log.errorMessage && <p className="log-error">{log.errorMessage}</p>}</article>)}
            </div>
          </aside>}
        </section>
      </main>
    </div>
  );
}

export default App;
