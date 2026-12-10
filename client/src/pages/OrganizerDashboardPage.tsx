import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { formatBangkokDate } from '../lib/formatDate';

interface DashboardData {
  eventsByStatus: {
    draft: number;
    published: number;
    completed: number;
    cancelled: number;
    total: number;
  };
  registrations: {
    active: number;
    cancelled: number;
  };
  attendance: {
    completedEventsCount: number;
    attended: number;
    absent: number;
    overallAttendanceRate: number | null;
    overallAttendanceRateDisplay: string;
  };
  recentEvents: Array<{
    id: string;
    title: string;
    effectiveStatus: string;
    startAt: string;
    activeCount: number;
    attendanceRateDisplay: string;
  }>;
}

function statusBadgeStyle(status: string): React.CSSProperties {
  if (status === 'PUBLISHED') {
    return { backgroundColor: '#dcfce7', color: '#166534', border: '1px solid #bbf7d0' };
  }
  if (status === 'COMPLETED') {
    return { backgroundColor: '#dbeafe', color: '#1e40af', border: '1px solid #bfdbfe' };
  }
  if (status === 'CANCELLED') {
    return { backgroundColor: '#fee2e2', color: '#991b1b', border: '1px solid #fecaca' };
  }
  return { backgroundColor: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db' };
}

export function OrganizerDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/organizer/dashboard', {
        credentials: 'include'
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        if (res.status === 403) {
          setError('Only organizer accounts can access the organizer dashboard.');
        } else {
          setError(body?.error?.message || `Failed to load dashboard (${res.status})`);
        }
        return;
      }
      const json: DashboardData = await res.json();
      setData(json);
    } catch {
      setError('Something went wrong while loading dashboard analytics. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  return (
    <div style={{ padding: '1.5rem 1rem', maxWidth: '1040px', margin: '0 auto', fontFamily: 'sans-serif', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.5rem' }}>
        <div>
          <h2 style={{ margin: '0 0 0.25rem 0', color: '#111827' }}>Organizer Dashboard</h2>
          <p style={{ margin: 0, color: '#4b5563', fontSize: '0.95rem' }}>
            Cross-event status breakdown, registration totals, and pooled attendance rate across your events.
          </p>
        </div>
        <Link
          to="/organizer/events/new"
          style={{
            padding: '0.55rem 1rem',
            backgroundColor: '#2563eb',
            color: '#ffffff',
            textDecoration: 'none',
            borderRadius: '6px',
            fontWeight: 600,
            fontSize: '0.9rem'
          }}
        >
          + Create Event
        </Link>
      </div>

      {loading && (
        <div
          data-testid="dashboard-loading"
          style={{
            padding: '3rem 1.5rem',
            textAlign: 'center',
            backgroundColor: '#ffffff',
            borderRadius: '8px',
            border: '1px solid #e5e7eb'
          }}
        >
          <div
            style={{
              display: 'inline-block',
              width: '2rem',
              height: '2rem',
              border: '3px solid #e5e7eb',
              borderTopColor: '#2563eb',
              borderRadius: '50%',
              animation: 'spin 1s linear infinite'
            }}
          />
          <p style={{ marginTop: '1rem', color: '#6b7280', fontSize: '0.95rem' }}>
            Loading dashboard analytics...
          </p>
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </div>
      )}

      {error && !loading && (
        <div
          role="alert"
          data-testid="dashboard-error"
          style={{
            padding: '1.25rem',
            backgroundColor: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: '8px',
            marginBottom: '1.5rem'
          }}
        >
          <p style={{ margin: '0 0 0.75rem 0', color: '#991b1b', fontWeight: 500 }}>{error}</p>
          <button
            type="button"
            onClick={fetchDashboard}
            style={{
              padding: '0.5rem 1rem',
              backgroundColor: '#dc2626',
              color: '#ffffff',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
              fontWeight: 500
            }}
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && data && data.eventsByStatus.total === 0 && (
        <div
          data-testid="dashboard-empty"
          style={{
            padding: '3rem 1.5rem',
            textAlign: 'center',
            backgroundColor: '#ffffff',
            borderRadius: '8px',
            border: '1px solid #e5e7eb'
          }}
        >
          <h3 style={{ margin: '0 0 0.5rem 0', color: '#111827' }}>
            Create your first event to see analytics
          </h3>
          <p style={{ margin: '0 0 1.25rem 0', color: '#6b7280', fontSize: '0.95rem' }}>
            Once you create and host campus events, status totals and attendance rates will appear here.
          </p>
          <Link
            to="/organizer/events/new"
            style={{
              display: 'inline-block',
              padding: '0.6rem 1.2rem',
              backgroundColor: '#2563eb',
              color: '#ffffff',
              textDecoration: 'none',
              borderRadius: '6px',
              fontWeight: 600
            }}
          >
            Create Your First Event →
          </Link>
        </div>
      )}

      {!loading && !error && data && data.eventsByStatus.total > 0 && (
        <>
          {/* KPI Cards */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '1rem',
              marginBottom: '1.5rem'
            }}
          >
            <div style={{ backgroundColor: '#ffffff', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '1.25rem' }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#6b7280', textTransform: 'uppercase' }}>
                Total Events
              </div>
              <div data-testid="kpi-total-events" style={{ fontSize: '2rem', fontWeight: 700, color: '#111827', margin: '0.25rem 0 0.65rem 0' }}>
                {data.eventsByStatus.total}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', fontSize: '0.78rem' }}>
                <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', backgroundColor: '#f3f4f6', color: '#374151' }}>
                  Draft: {data.eventsByStatus.draft}
                </span>
                <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', backgroundColor: '#dcfce7', color: '#166534' }}>
                  Published: {data.eventsByStatus.published}
                </span>
                <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', backgroundColor: '#dbeafe', color: '#1e40af' }}>
                  Completed: {data.eventsByStatus.completed}
                </span>
                <span style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', backgroundColor: '#fee2e2', color: '#991b1b' }}>
                  Cancelled: {data.eventsByStatus.cancelled}
                </span>
              </div>
            </div>

            <div style={{ backgroundColor: '#ffffff', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '1.25rem' }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#6b7280', textTransform: 'uppercase' }}>
                Active Registrations
              </div>
              <div data-testid="kpi-active-regs" style={{ fontSize: '2rem', fontWeight: 700, color: '#111827', margin: '0.25rem 0 0.4rem 0' }}>
                {data.registrations.active}
              </div>
              <div style={{ fontSize: '0.85rem', color: '#6b7280' }}>
                Cancellations: <strong>{data.registrations.cancelled}</strong>
              </div>
            </div>

            <div style={{ backgroundColor: '#ffffff', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '1.25rem' }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 600, color: '#6b7280', textTransform: 'uppercase' }}>
                Overall Attendance Rate
              </div>
              <div
                data-testid="kpi-attendance-rate"
                style={{
                  fontSize: '2rem',
                  fontWeight: 700,
                  color: data.attendance.overallAttendanceRate === null ? '#6b7280' : '#15803d',
                  margin: '0.25rem 0 0.4rem 0'
                }}
              >
                {data.attendance.overallAttendanceRateDisplay}
              </div>
              <div style={{ fontSize: '0.85rem', color: '#6b7280' }}>
                {data.attendance.completedEventsCount > 0
                  ? `${data.attendance.attended} attended / ${data.attendance.attended + data.attendance.absent} finalized (${data.attendance.completedEventsCount} completed)`
                  : 'No completed events with active registrants yet'}
              </div>
            </div>
          </div>

          {/* Recent / Completed Own Events Table */}
          <div style={{ backgroundColor: '#ffffff', border: '1px solid #e5e7eb', borderRadius: '8px', overflow: 'hidden' }}>
            <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid #e5e7eb', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#111827' }}>Recent &amp; Completed Events</h3>
              <Link to="/organizer/events" style={{ fontSize: '0.85rem', color: '#2563eb', textDecoration: 'none', fontWeight: 500 }}>
                View All My Events →
              </Link>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f9fafb', textAlign: 'left', borderBottom: '1px solid #e5e7eb' }}>
                    <th style={{ padding: '0.75rem 1rem', color: '#374151', fontWeight: 600 }}>Event</th>
                    <th style={{ padding: '0.75rem 1rem', color: '#374151', fontWeight: 600 }}>Status</th>
                    <th style={{ padding: '0.75rem 1rem', color: '#374151', fontWeight: 600 }}>Start (Bangkok)</th>
                    <th style={{ padding: '0.75rem 1rem', color: '#374151', fontWeight: 600 }}>Active</th>
                    <th style={{ padding: '0.75rem 1rem', color: '#374151', fontWeight: 600 }}>Attendance Rate</th>
                    <th style={{ padding: '0.75rem 1rem', color: '#374151', fontWeight: 600 }}>Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentEvents.map((evt) => (
                    <tr key={evt.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                      <td style={{ padding: '0.75rem 1rem', fontWeight: 500, color: '#111827' }}>{evt.title}</td>
                      <td style={{ padding: '0.75rem 1rem' }}>
                        <span
                          style={{
                            ...statusBadgeStyle(evt.effectiveStatus),
                            padding: '0.15rem 0.5rem',
                            borderRadius: '4px',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            whiteSpace: 'nowrap'
                          }}
                        >
                          {evt.effectiveStatus}
                        </span>
                      </td>
                      <td style={{ padding: '0.75rem 1rem', color: '#4b5563', whiteSpace: 'nowrap' }}>
                        {formatBangkokDate(evt.startAt)}
                      </td>
                      <td style={{ padding: '0.75rem 1rem', color: '#111827' }}>{evt.activeCount}</td>
                      <td style={{ padding: '0.75rem 1rem', fontWeight: 600, color: evt.attendanceRateDisplay === 'N/A' ? '#6b7280' : '#15803d' }}>
                        {evt.attendanceRateDisplay}
                      </td>
                      <td style={{ padding: '0.75rem 1rem', whiteSpace: 'nowrap' }}>
                        <Link
                          to={`/organizer/events/${evt.id}/summary`}
                          style={{ color: '#2563eb', textDecoration: 'none', fontWeight: 500 }}
                        >
                          View Summary →
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
