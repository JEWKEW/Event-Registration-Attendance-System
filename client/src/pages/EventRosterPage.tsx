import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { formatBangkokDate } from '../lib/formatDate';

interface RosterStudent {
  id: string;
  displayName: string;
  studentNo: string | null;
  email: string;
}

interface RosterRegistration {
  id: string;
  status: string;
  registeredAt: string;
  checkedInAt?: string | null;
  student: RosterStudent;
}

interface RosterEventHeader {
  id: string;
  title: string;
  capacity: number;
  activeCount: number;
  status?: string;
  effectiveStatus?: string;
  startAt?: string;
  endAt?: string;
  cancelReason?: string | null;
}

export function EventRosterPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [event, setEvent] = useState<RosterEventHeader | null>(null);
  const [registrations, setRegistrations] = useState<RosterRegistration[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorCode, setErrorCode] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<'publish' | 'delete' | 'cancel' | null>(null);
  const [checkInBusyId, setCheckInBusyId] = useState<string | null>(null);
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelReasonInput, setCancelReasonInput] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const fetchRoster = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setErrorCode(null);
    setErrorMessage(null);

    try {
      const res = await fetch(`/api/events/${id}/registrations`, {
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
          setErrorMessage(data?.error?.message || 'Failed to load roster. Please try again.');
        }
        return;
      }

      const data = await res.json();
      setEvent(data.event);
      setRegistrations(data.registrations || []);
    } catch {
      setErrorMessage('Something went wrong, try again.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchRoster();
  }, [fetchRoster]);

  const handlePublishDraft = async () => {
    if (!id) return;
    setActionBusy('publish');
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await fetch(`/api/events/${id}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
        credentials: 'include'
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const detailMsg = data?.error?.details?.map((d: any) => `${d.field}: ${d.issue}`).join('; ');
        setActionError(detailMsg || data?.error?.message || 'Failed to publish draft.');
        return;
      }
      setActionNotice('Event published successfully.');
      await fetchRoster();
    } catch {
      setActionError('Network error while publishing event.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleDeleteDraft = async () => {
    if (!id) return;
    if (!window.confirm('Delete this draft event permanently?')) return;
    setActionBusy('delete');
    setActionError(null);
    try {
      const res = await fetch(`/api/events/${id}`, {
        method: 'DELETE',
        credentials: 'include'
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setActionError(data?.error?.message || 'Failed to delete draft.');
        return;
      }
      navigate('/organizer/events');
    } catch {
      setActionError('Network error while deleting draft.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleCancelEvent = async () => {
    if (!id) return;
    const trimmed = cancelReasonInput.trim();
    if (!trimmed || trimmed.length > 500) {
      setActionError('Cancellation reason must be between 1 and 500 characters.');
      return;
    }
    if (!window.confirm('Cancel this event and mark all active registrations as cancelled by organizer?')) return;
    setActionBusy('cancel');
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await fetch(`/api/events/${id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: trimmed }),
        credentials: 'include'
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setActionError(data?.error?.message || 'Failed to cancel event.');
        return;
      }
      setShowCancelForm(false);
      setCancelReasonInput('');
      setActionNotice(
        `Event cancelled. ${data?.affectedRegistrations ?? 0} active registration(s) updated to CANCELLED_BY_EVENT.`
      );
      await fetchRoster();
    } catch {
      setActionError('Network error while cancelling event.');
    } finally {
      setActionBusy(null);
    }
  };

  const isInCheckInWindow = (() => {
    if (!event || event.effectiveStatus !== 'PUBLISHED' || !event.startAt || !event.endAt) return false;
    const nowMs = Date.now();
    const startMs = new Date(event.startAt).getTime() - 60 * 60 * 1000;
    const endMs = new Date(event.endAt).getTime();
    return nowMs >= startMs && nowMs <= endMs;
  })();

  const handleToggleCheckIn = async (reg: RosterRegistration) => {
    setCheckInBusyId(reg.id);
    setActionError(null);
    setActionNotice(null);
    const isCheckedIn = Boolean(reg.checkedInAt);
    try {
      const res = await fetch(`/api/registrations/${reg.id}/check-in`, {
        method: isCheckedIn ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        ...(isCheckedIn ? {} : { body: JSON.stringify({}) }),
        credentials: 'include'
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setActionError(data?.error?.message || 'Check-in action failed.');
        return;
      }
      setRegistrations((prev) =>
        prev.map((item) =>
          item.id === reg.id ? { ...item, checkedInAt: data?.registration?.checkedInAt ?? null } : item
        )
      );
      setActionNotice(isCheckedIn ? `Check-in undone for ${reg.student.displayName}.` : `${reg.student.displayName} checked in.`);
    } catch {
      setActionError('Network error while updating check-in.');
    } finally {
      setCheckInBusyId(null);
    }
  };

  return (
    <div style={{ padding: '2rem', maxWidth: '1000px', margin: '0 auto', fontFamily: 'sans-serif' }}>
      <div style={{ marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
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
              Roster & Check-In
            </span>
            <Link
              to={`/organizer/events/${id}/summary`}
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
              Attendance Summary
            </Link>
          </div>
        )}
      </div>

      {loading && (
        <div style={{ padding: '3rem', textAlign: 'center', backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb' }}>
          <div style={{ display: 'inline-block', width: '2rem', height: '2rem', border: '3px solid #e5e7eb', borderTopColor: '#2563eb', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
          <p style={{ marginTop: '1rem', color: '#6b7280', fontSize: '0.95rem' }}>Loading roster...</p>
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
              onClick={fetchRoster}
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

      {!loading && !errorMessage && event && (
        <>
          <div style={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb', padding: '1.5rem', marginBottom: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 600, textTransform: 'uppercase', color: '#6b7280', letterSpacing: '0.05em' }}>
                    Event Roster
                  </span>
                  {event.effectiveStatus && (
                    <span
                      style={{
                        display: 'inline-block',
                        padding: '0.2rem 0.55rem',
                        borderRadius: '9999px',
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        backgroundColor:
                          event.effectiveStatus === 'DRAFT'
                            ? '#fef3c7'
                            : event.effectiveStatus === 'CANCELLED'
                              ? '#fee2e2'
                              : event.effectiveStatus === 'COMPLETED'
                                ? '#f3f4f6'
                                : '#dcfce7',
                        color:
                          event.effectiveStatus === 'DRAFT'
                            ? '#92400e'
                            : event.effectiveStatus === 'CANCELLED'
                              ? '#991b1b'
                              : event.effectiveStatus === 'COMPLETED'
                                ? '#4b5563'
                                : '#166534'
                      }}
                    >
                      {event.effectiveStatus}
                    </span>
                  )}
                </div>
                <h2 style={{ margin: '0.25rem 0 0 0', color: '#111827' }}>{event.title}</h2>
              </div>
              <div
                style={{
                  padding: '0.5rem 1rem',
                  backgroundColor: '#eff6ff',
                  borderRadius: '6px',
                  border: '1px solid #bfdbfe',
                  textAlign: 'right'
                }}
              >
                <div style={{ fontSize: '0.75rem', color: '#1e40af', fontWeight: 600, textTransform: 'uppercase' }}>
                  Total Registrations
                </div>
                <div style={{ fontSize: '1.25rem', fontWeight: 700, color: '#1d4ed8' }}>
                  {event.activeCount} <span style={{ fontSize: '0.9rem', fontWeight: 500, color: '#6b7280' }}>/ {event.capacity}</span>
                </div>
              </div>
            </div>

            {actionError && (
              <div style={{ marginTop: '1rem', padding: '0.75rem', backgroundColor: '#fee2e2', color: '#b91c1c', borderRadius: '6px', fontSize: '0.9rem' }}>
                {actionError}
              </div>
            )}
            {actionNotice && (
              <div style={{ marginTop: '1rem', padding: '0.75rem', backgroundColor: '#dcfce7', color: '#166534', borderRadius: '6px', fontSize: '0.9rem' }}>
                {actionNotice}
              </div>
            )}

            {event.effectiveStatus === 'CANCELLED' && event.cancelReason && (
              <div style={{ marginTop: '1rem', padding: '0.75rem 1rem', backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', borderRadius: '6px', fontSize: '0.9rem' }}>
                <strong>Cancelled reason:</strong> {event.cancelReason}
              </div>
            )}

            {(event.effectiveStatus === 'DRAFT' || event.effectiveStatus === 'PUBLISHED') && (
              <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid #f3f4f6', display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                <Link
                  to={`/organizer/events/${event.id}/edit`}
                  style={{
                    padding: '0.5rem 1rem',
                    backgroundColor: '#eff6ff',
                    color: '#1d4ed8',
                    border: '1px solid #bfdbfe',
                    borderRadius: '6px',
                    textDecoration: 'none',
                    fontWeight: 600,
                    fontSize: '0.9rem'
                  }}
                >
                  Edit Event
                </Link>
                {event.effectiveStatus === 'PUBLISHED' && (
                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() => setShowCancelForm((v) => !v)}
                    style={{
                      padding: '0.5rem 1rem',
                      backgroundColor: '#ffffff',
                      color: '#dc2626',
                      border: '1px solid #fecaca',
                      borderRadius: '6px',
                      cursor: actionBusy ? 'not-allowed' : 'pointer',
                      fontWeight: 600,
                      fontSize: '0.9rem'
                    }}
                  >
                    {showCancelForm ? 'Close Cancel Form' : 'Cancel Event'}
                  </button>
                )}
                {event.effectiveStatus === 'DRAFT' && (
                  <>
                    <button
                      type="button"
                      disabled={actionBusy !== null}
                      onClick={handlePublishDraft}
                      style={{
                        padding: '0.5rem 1rem',
                        backgroundColor: actionBusy ? '#93c5fd' : '#16a34a',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '6px',
                        cursor: actionBusy ? 'not-allowed' : 'pointer',
                        fontWeight: 600,
                        fontSize: '0.9rem'
                      }}
                    >
                      {actionBusy === 'publish' ? 'Publishing…' : 'Publish Event'}
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy !== null}
                      onClick={handleDeleteDraft}
                      style={{
                        padding: '0.5rem 1rem',
                        backgroundColor: '#ffffff',
                        color: '#dc2626',
                        border: '1px solid #fecaca',
                        borderRadius: '6px',
                        cursor: actionBusy ? 'not-allowed' : 'pointer',
                        fontWeight: 600,
                        fontSize: '0.9rem'
                      }}
                    >
                      {actionBusy === 'delete' ? 'Deleting…' : 'Delete Draft'}
                    </button>
                  </>
                )}
              </div>
            )}

            {showCancelForm && event.effectiveStatus === 'PUBLISHED' && (
              <div style={{ marginTop: '1rem', padding: '1rem', backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: '6px' }}>
                <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: '#991b1b', marginBottom: '0.4rem' }}>
                  Cancellation Reason (required, 1–500 characters)
                </label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={cancelReasonInput}
                  onChange={(e) => setCancelReasonInput(e.target.value)}
                  placeholder="Explain why this event is being cancelled..."
                  style={{ width: '100%', padding: '0.5rem', border: '1px solid #fca5a5', borderRadius: '4px', boxSizing: 'border-box', marginBottom: '0.5rem' }}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.78rem', color: '#7f1d1d' }}>{cancelReasonInput.trim().length} / 500</span>
                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={handleCancelEvent}
                    style={{
                      padding: '0.45rem 1rem',
                      backgroundColor: actionBusy ? '#fca5a5' : '#dc2626',
                      color: '#ffffff',
                      border: 'none',
                      borderRadius: '6px',
                      fontWeight: 600,
                      fontSize: '0.875rem',
                      cursor: actionBusy ? 'not-allowed' : 'pointer'
                    }}
                  >
                    {actionBusy === 'cancel' ? 'Cancelling…' : 'Confirm Event Cancellation'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {registrations.length === 0 ? (
            <div style={{ padding: '3rem', textAlign: 'center', backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb' }}>
              <h3 style={{ margin: '0 0 0.5rem 0', color: '#374151' }}>No registrations yet</h3>
              <p style={{ margin: 0, color: '#6b7280', fontSize: '0.95rem' }}>
                Students who register for this event will appear in this roster.
              </p>
            </div>
          ) : (
            <div style={{ backgroundColor: '#ffffff', borderRadius: '8px', border: '1px solid #e5e7eb', overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '600px' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f9fafb', borderBottom: '1px solid #e5e7eb', color: '#4b5563', fontSize: '0.85rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    <th style={{ padding: '0.75rem 1rem', width: '50px' }}>#</th>
                    <th style={{ padding: '0.75rem 1rem' }}>Name</th>
                    <th style={{ padding: '0.75rem 1rem' }}>Student No.</th>
                    <th style={{ padding: '0.75rem 1rem' }}>Email</th>
                    <th style={{ padding: '0.75rem 1rem' }}>Registered At</th>
                    <th style={{ padding: '0.75rem 1rem' }}>Attendance</th>
                    <th style={{ padding: '0.75rem 1rem', textAlign: 'right' }}>Check-In</th>
                  </tr>
                </thead>
                <tbody>
                  {registrations.map((reg, index) => (
                    <tr key={reg.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                      <td style={{ padding: '1rem', color: '#6b7280', fontWeight: 500 }}>
                        {index + 1}
                      </td>
                      <td style={{ padding: '1rem', fontWeight: 600, color: '#111827' }}>
                        {reg.student.displayName}
                      </td>
                      <td style={{ padding: '1rem', color: '#374151', fontFamily: 'monospace' }}>
                        {reg.student.studentNo || '—'}
                      </td>
                      <td style={{ padding: '1rem', color: '#4b5563' }}>
                        {reg.student.email}
                      </td>
                      <td style={{ padding: '1rem', color: '#4b5563', fontSize: '0.9rem', whiteSpace: 'nowrap' }}>
                        {formatBangkokDate(reg.registeredAt)}
                      </td>
                      <td style={{ padding: '1rem', fontSize: '0.85rem', whiteSpace: 'nowrap' }}>
                        {reg.checkedInAt ? (
                          <span style={{ color: '#15803d', fontWeight: 600 }}>
                            ✓ {formatBangkokDate(reg.checkedInAt)}
                          </span>
                        ) : (
                          <span style={{ color: '#6b7280' }}>Not checked in</span>
                        )}
                      </td>
                      <td style={{ padding: '1rem', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          disabled={!isInCheckInWindow || checkInBusyId === reg.id}
                          title={
                            isInCheckInWindow
                              ? reg.checkedInAt
                                ? 'Undo check-in'
                                : 'Check student in'
                              : 'Check-in opens 60 min before start until event ends'
                          }
                          onClick={() => handleToggleCheckIn(reg)}
                          style={{
                            padding: '0.35rem 0.75rem',
                            backgroundColor: !isInCheckInWindow
                              ? '#f3f4f6'
                              : reg.checkedInAt
                                ? '#ffffff'
                                : '#16a34a',
                            color: !isInCheckInWindow
                              ? '#9ca3af'
                              : reg.checkedInAt
                                ? '#b45309'
                                : '#ffffff',
                            border: reg.checkedInAt && isInCheckInWindow ? '1px solid #fcd34d' : '1px solid #d1d5db',
                            borderRadius: '6px',
                            fontSize: '0.8rem',
                            fontWeight: 600,
                            cursor: !isInCheckInWindow || checkInBusyId === reg.id ? 'not-allowed' : 'pointer'
                          }}
                        >
                          {checkInBusyId === reg.id
                            ? 'Saving…'
                            : reg.checkedInAt
                              ? 'Undo'
                              : 'Check in'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
