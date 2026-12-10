import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { formatBangkokDate } from '../lib/formatDate';

interface HistoryItem {
  registrationId: string;
  registrationStatus: string;
  attendanceOutcome: 'ATTENDED' | 'ABSENT' | 'CANCELLED' | 'CANCELLED_BY_EVENT';
  registeredAt: string;
  checkedInAt: string | null;
  cancelledAt: string | null;
  event: {
    id: string;
    title: string;
    category: string;
    location: string;
    startAt: string;
    endAt: string;
    effectiveStatus: string;
    cancelReason: string | null;
  };
}

interface StudentHistoryData {
  summary: {
    attended: number;
    absent: number;
    cancelled: number;
    total: number;
  };
  history: HistoryItem[];
}

function outcomeBadge(outcome: HistoryItem['attendanceOutcome']): {
  label: string;
  style: React.CSSProperties;
} {
  if (outcome === 'ATTENDED') {
    return {
      label: 'Attended',
      style: { backgroundColor: '#dcfce7', color: '#166534', border: '1px solid #bbf7d0' }
    };
  }
  if (outcome === 'ABSENT') {
    return {
      label: 'Absent',
      style: { backgroundColor: '#fef3c7', color: '#92400e', border: '1px solid #fde68a' }
    };
  }
  if (outcome === 'CANCELLED_BY_EVENT') {
    return {
      label: 'Cancelled by organizer',
      style: { backgroundColor: '#fee2e2', color: '#991b1b', border: '1px solid #fecaca' }
    };
  }
  return {
    label: 'Cancelled',
    style: { backgroundColor: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db' }
  };
}

export function StudentHistoryPage() {
  const [data, setData] = useState<StudentHistoryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/me/history', {
        credentials: 'include'
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        if (res.status === 403) {
          setError('Only student accounts can view personal attendance history.');
        } else {
          setError(body?.error?.message || `Failed to load attendance history (${res.status})`);
        }
        return;
      }
      const json: StudentHistoryData = await res.json();
      setData(json);
    } catch {
      setError('Something went wrong while loading your attendance history. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  return (
    <div style={{ padding: '1.5rem 1rem', maxWidth: '1000px', margin: '0 auto', fontFamily: 'sans-serif', boxSizing: 'border-box' }}>
      <div style={{ marginBottom: '1.5rem' }}>
        <h2 style={{ margin: '0 0 0.25rem 0', color: '#111827' }}>Attendance History</h2>
        <p style={{ margin: 0, color: '#4b5563', fontSize: '0.95rem' }}>
          Your past campus events and cancelled registrations with final attendance outcomes.
        </p>
      </div>

      {loading && (
        <div
          data-testid="history-loading"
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
            Loading your attendance history...
          </p>
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </div>
      )}

      {error && !loading && (
        <div
          role="alert"
          data-testid="history-error"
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
            onClick={fetchHistory}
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

      {!loading && !error && data && data.history.length === 0 && (
        <div
          data-testid="history-empty"
          style={{
            padding: '3rem 1.5rem',
            textAlign: 'center',
            backgroundColor: '#ffffff',
            borderRadius: '8px',
            border: '1px solid #e5e7eb'
          }}
        >
          <h3 style={{ margin: '0 0 0.5rem 0', color: '#111827' }}>No past event history yet</h3>
          <p style={{ margin: '0 0 1.25rem 0', color: '#6b7280', fontSize: '0.95rem' }}>
            Completed events and cancelled registrations will appear here automatically.
          </p>
          <Link
            to="/events"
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
            Browse Upcoming Events →
          </Link>
        </div>
      )}

      {!loading && !error && data && data.history.length > 0 && (
        <>
          {/* Summary Strip */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
              gap: '0.75rem',
              marginBottom: '1.5rem'
            }}
          >
            <div style={{ backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '8px', padding: '1rem' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#166534', textTransform: 'uppercase' }}>Attended</div>
              <div data-testid="summary-attended" style={{ fontSize: '1.75rem', fontWeight: 700, color: '#15803d' }}>
                {data.summary.attended}
              </div>
            </div>
            <div style={{ backgroundColor: '#fffbeb', border: '1px solid #fde68a', borderRadius: '8px', padding: '1rem' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#92400e', textTransform: 'uppercase' }}>Absent</div>
              <div data-testid="summary-absent" style={{ fontSize: '1.75rem', fontWeight: 700, color: '#b45309' }}>
                {data.summary.absent}
              </div>
            </div>
            <div style={{ backgroundColor: '#f9fafb', border: '1px solid #e5e7eb', borderRadius: '8px', padding: '1rem' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#374151', textTransform: 'uppercase' }}>Cancelled</div>
              <div data-testid="summary-cancelled" style={{ fontSize: '1.75rem', fontWeight: 700, color: '#4b5563' }}>
                {data.summary.cancelled}
              </div>
            </div>
          </div>

          {/* Chronological History Cards */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {data.history.map((item) => {
              const badge = outcomeBadge(item.attendanceOutcome);
              return (
                <div
                  key={item.registrationId}
                  data-testid="history-item"
                  style={{
                    backgroundColor: '#ffffff',
                    borderRadius: '8px',
                    border: '1px solid #e5e7eb',
                    padding: '1.25rem',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.04)'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.5rem' }}>
                    <div>
                      <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#4b5563', backgroundColor: '#f3f4f6', padding: '0.15rem 0.45rem', borderRadius: '4px', marginRight: '0.5rem' }}>
                        {item.event.category}
                      </span>
                      <span
                        style={{
                          ...badge.style,
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          padding: '0.18rem 0.55rem',
                          borderRadius: '4px',
                          display: 'inline-block'
                        }}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <Link
                      to={`/me/registrations/${item.registrationId}`}
                      style={{ fontSize: '0.85rem', color: '#2563eb', textDecoration: 'none', fontWeight: 500 }}
                    >
                      Details →
                    </Link>
                  </div>

                  <h3 style={{ margin: '0.25rem 0 0.4rem 0', fontSize: '1.05rem', color: '#111827' }}>
                    {item.event.title}
                  </h3>

                  <div style={{ fontSize: '0.88rem', color: '#4b5563', display: 'flex', flexWrap: 'wrap', gap: '0.4rem 1.25rem' }}>
                    <span><strong>Date (Bangkok):</strong> {formatBangkokDate(item.event.startAt)}</span>
                    <span><strong>Location:</strong> {item.event.location}</span>
                  </div>

                  {item.attendanceOutcome === 'ATTENDED' && item.checkedInAt && (
                    <div style={{ marginTop: '0.5rem', fontSize: '0.85rem', color: '#15803d', fontWeight: 500 }}>
                      Checked in at: {formatBangkokDate(item.checkedInAt)}
                    </div>
                  )}

                  {item.attendanceOutcome === 'CANCELLED_BY_EVENT' && item.event.cancelReason && (
                    <div
                      style={{
                        marginTop: '0.6rem',
                        padding: '0.55rem 0.75rem',
                        backgroundColor: '#fef2f2',
                        border: '1px solid #fecaca',
                        borderRadius: '6px',
                        fontSize: '0.85rem',
                        color: '#991b1b'
                      }}
                    >
                      <strong>Cancellation reason:</strong> {item.event.cancelReason}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
