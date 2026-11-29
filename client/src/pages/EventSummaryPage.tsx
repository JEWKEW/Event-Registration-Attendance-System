import { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { formatBangkokDate } from '../lib/formatDate';

interface SummaryEventHeader {
  id: string;
  title: string;
  effectiveStatus: string;
  startAt: string;
  endAt: string;
  capacity: number;
}

interface EventAttendanceSummary {
  capacity: number;
  activeRegistrations: number;
  cancellations: {
    self: number;
    byEvent: number;
    total: number;
  };
  checkedIn: number;
  attended: number;
  absent: number;
  isFinalized: boolean;
  attendanceRate: number | null;
  attendanceRateDisplay: string;
}

export function EventSummaryPage() {
  const { id } = useParams<{ id: string }>();
  const [event, setEvent] = useState<SummaryEventHeader | null>(null);
  const [summary, setSummary] = useState<EventAttendanceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorCode, setErrorCode] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fetchSummary = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setErrorCode(null);
    setErrorMessage(null);

    try {
      const res = await fetch(`/api/events/${id}/summary`, {
        credentials: 'include'
      });

      if (!res.ok) {
        setErrorCode(res.status);
        if (res.status === 403) {
          setErrorMessage("You don't have access to this event");
        } else if (res.status === 404) {
          setErrorMessage('Event not found');
        } else {
          const data = await res.json().catch(() => null);
          setErrorMessage(data?.error?.message || 'Failed to load attendance summary. Please try again.');
        }
        return;
      }

      const data = await res.json();
      setEvent(data.event);
      setSummary(data.summary);
    } catch {
      setErrorMessage('Something went wrong, try again.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  return (
    <div style={{ padding: '2rem', maxWidth: '1000px', margin: '0 auto', fontFamily: 'sans-serif' }}>
      <div style={{ marginBottom: '1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <Link
          to="/organizer/events"
          style={{
            color: '#2563eb',
            textDecoration: 'none',
            fontSize: '0.9rem',
            fontWeight: 500,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.25rem'
          }}
        >
          ← Back to My Events
        </Link>
        {id && (
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <Link
              to={`/organizer/events/${id}`}
              style={{
                padding: '0.45rem 0.9rem',
                backgroundColor: '#ffffff',
                color: '#374151',
                border: '1px solid #d1d5db',
                borderRadius: '6px',
                textDecoration: 'none',
                fontSize: '0.85rem',
                fontWeight: 600
              }}
            >
              Roster & Check-In
            </Link>
            <span
              style={{
                padding: '0.45rem 0.9rem',
                backgroundColor: '#2563eb',
                color: '#ffffff',
                border: '1px solid #2563eb',
                borderRadius: '6px',
                fontSize: '0.85rem',
                fontWeight: 600
              }}
            >
              Attendance Summary
            </span>
          </div>
        )}
      </div>

      {loading && (
        <div style={{ padding: '3rem', textAlign: 'center', backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb' }}>
          <div style={{ display: 'inline-block', width: '2rem', height: '2rem', border: '3px solid #e5e7eb', borderTopColor: '#2563eb', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
          <p style={{ marginTop: '1rem', color: '#6b7280', fontSize: '0.95rem' }}>Loading attendance summary...</p>
          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </div>
      )}

      {errorMessage && !loading && (
        <div style={{ padding: '2rem', textAlign: 'center', backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb' }}>
          <div style={{ color: errorCode === 403 || errorCode === 404 ? '#4b5563' : '#dc2626', fontSize: '1.1rem', fontWeight: 600, marginBottom: '0.5rem' }}>
            {errorMessage}
          </div>
          {errorCode !== 403 && errorCode !== 404 && (
            <button
              onClick={fetchSummary}
              style={{
                marginTop: '1rem',
                padding: '0.5rem 1rem',
                backgroundColor: '#2563eb',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                cursor: 'pointer',
                fontWeight: 500
              }}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {!loading && !errorMessage && event && summary && (
        <>
          <div style={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb', padding: '1.5rem', marginBottom: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 600, textTransform: 'uppercase', color: '#6b7280', letterSpacing: '0.05em' }}>
                    Attendance Summary
                  </span>
                  <span
                    style={{
                      display: 'inline-block',
                      padding: '0.2rem 0.6rem',
                      borderRadius: '9999px',
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      backgroundColor:
                        event.effectiveStatus === 'COMPLETED'
                          ? '#f3f4f6'
                          : event.effectiveStatus === 'CANCELLED'
                            ? '#fee2e2'
                            : event.effectiveStatus === 'DRAFT'
                              ? '#fef3c7'
                              : '#dcfce7',
                      color:
                        event.effectiveStatus === 'COMPLETED'
                          ? '#374151'
                          : event.effectiveStatus === 'CANCELLED'
                            ? '#991b1b'
                            : event.effectiveStatus === 'DRAFT'
                              ? '#92400e'
                              : '#166534'
                    }}
                  >
                    {event.effectiveStatus}
                  </span>
                  <span
                    data-testid="summary-finalized-badge"
                    style={{
                      display: 'inline-block',
                      padding: '0.2rem 0.6rem',
                      borderRadius: '9999px',
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      backgroundColor: summary.isFinalized ? '#dbeafe' : '#fef9c3',
                      color: summary.isFinalized ? '#1e40af' : '#854d0e'
                    }}
                  >
                    {summary.isFinalized ? 'Finalized' : 'In Progress / Not Ended'}
                  </span>
                </div>
                <h2 style={{ margin: '0.35rem 0 0.25rem 0', color: '#111827' }}>{event.title}</h2>
                <p style={{ margin: 0, color: '#4b5563', fontSize: '0.9rem' }}>
                  {formatBangkokDate(event.startAt)} — {formatBangkokDate(event.endAt)}
                </p>
              </div>
              <div
                style={{
                  padding: '0.75rem 1.25rem',
                  backgroundColor: '#eff6ff',
                  borderRadius: '8px',
                  border: '1px solid #bfdbfe',
                  textAlign: 'right',
                  minWidth: '160px'
                }}
              >
                <div style={{ fontSize: '0.75rem', color: '#1e40af', fontWeight: 600, textTransform: 'uppercase' }}>
                  Attendance Rate
                </div>
                <div data-testid="attendance-rate-value" style={{ fontSize: '1.75rem', fontWeight: 700, color: '#1d4ed8' }}>
                  {summary.attendanceRateDisplay}
                </div>
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '1rem',
              marginBottom: '1.5rem'
            }}
          >
            <div style={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb', padding: '1.25rem' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#6b7280', textTransform: 'uppercase' }}>Capacity</div>
              <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#111827', marginTop: '0.25rem' }}>{summary.capacity}</div>
            </div>

            <div style={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb', padding: '1.25rem' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#6b7280', textTransform: 'uppercase' }}>Active Registrations</div>
              <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#2563eb', marginTop: '0.25rem' }}>{summary.activeRegistrations}</div>
            </div>

            <div style={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #bbf7d0', padding: '1.25rem' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#166534', textTransform: 'uppercase' }}>
                {summary.isFinalized ? 'Attended' : 'Checked In'}
              </div>
              <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#15803d', marginTop: '0.25rem' }}>
                {summary.isFinalized ? summary.attended : summary.checkedIn}
              </div>
            </div>

            <div style={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #fecaca', padding: '1.25rem' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#991b1b', textTransform: 'uppercase' }}>Absent</div>
              <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#dc2626', marginTop: '0.25rem' }}>{summary.absent}</div>
              {!summary.isFinalized && (
                <div style={{ fontSize: '0.75rem', color: '#6b7280', marginTop: '0.25rem' }}>Finalized after event ends</div>
              )}
            </div>

            <div style={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb', padding: '1.25rem' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#6b7280', textTransform: 'uppercase' }}>Cancellations</div>
              <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#4b5563', marginTop: '0.25rem' }}>{summary.cancellations.total}</div>
              <div style={{ fontSize: '0.75rem', color: '#6b7280', marginTop: '0.25rem' }}>
                Self: {summary.cancellations.self} · By event: {summary.cancellations.byEvent}
              </div>
            </div>
          </div>

          <div style={{ backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', padding: '1rem 1.25rem', color: '#475569', fontSize: '0.88rem' }}>
            <strong>Calculation rule (BR-18):</strong> Attendance rate is calculated as{' '}
            <code>Attended / (Attended + Absent)</code> once the event has ended. Cancelled registrations (self-cancelled or cancelled by event) are excluded from the denominator. When no active registrations remain or the event has not ended yet, the rate displays <strong>N/A</strong>.
          </div>
        </>
      )}
    </div>
  );
}
