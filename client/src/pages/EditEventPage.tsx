import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';

const CATEGORIES = ['WORKSHOP', 'SEMINAR', 'CAMP', 'SPORTS', 'VOLUNTEER', 'OTHER'];

function isoToBangkokLocal(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  // Convert UTC timestamp to Asia/Bangkok (UTC+7) YYYY-MM-DDTHH:mm for datetime-local input
  const bkk = new Date(dt.getTime() + 7 * 60 * 60 * 1000);
  return bkk.toISOString().slice(0, 16);
}

export function EditEventPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeCount, setActiveCount] = useState(0);
  const [effectiveStatus, setEffectiveStatus] = useState('PUBLISHED');

  const [form, setForm] = useState({
    title: '',
    description: '',
    category: 'WORKSHOP',
    location: '',
    startAt: '',
    endAt: '',
    registrationDeadline: '',
    capacity: 30
  });

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [generalError, setGeneralError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadEvent = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/events/${id}`, { credentials: 'include' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.event) {
        setLoadError(data?.error?.message || 'Event not found.');
        return;
      }
      const evt = data.event;
      setActiveCount(evt.activeCount ?? 0);
      setEffectiveStatus(evt.effectiveStatus ?? evt.status);
      setForm({
        title: evt.title || '',
        description: evt.description || '',
        category: evt.category || 'WORKSHOP',
        location: evt.location || '',
        startAt: isoToBangkokLocal(evt.startAt),
        endAt: isoToBangkokLocal(evt.endAt),
        registrationDeadline: isoToBangkokLocal(evt.registrationDeadline),
        capacity: evt.capacity ?? 1
      });
    } catch {
      setLoadError('Failed to load event details.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadEvent();
  }, [loadEvent]);

  const scheduleLocked = activeCount >= 1;
  const readOnlyState = effectiveStatus === 'CANCELLED' || effectiveStatus === 'COMPLETED';

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const { name, value } = e.target;
    setForm((prev) => ({
      ...prev,
      [name]: name === 'capacity' ? parseInt(value, 10) || 0 : value
    }));
  };

  const toBangkokIso = (datetimeLocal: string): string =>
    datetimeLocal ? `${datetimeLocal}:00+07:00` : '';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || isSubmitting || readOnlyState) return;
    setGeneralError('');
    setFieldErrors({});
    setIsSubmitting(true);

    try {
      const payload: Record<string, unknown> = {
        title: form.title,
        description: form.description,
        category: form.category,
        location: form.location,
        registrationDeadline: toBangkokIso(form.registrationDeadline),
        capacity: Number(form.capacity)
      };

      if (!scheduleLocked) {
        payload.startAt = toBangkokIso(form.startAt);
        payload.endAt = toBangkokIso(form.endAt);
      }

      const res = await fetch(`/api/events/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload)
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        if (data?.error?.details && Array.isArray(data.error.details) && data.error.details.length > 0) {
          const map: Record<string, string> = {};
          data.error.details.forEach((d: any) => {
            map[d.field] = d.issue;
          });
          setFieldErrors(map);
        }
        setGeneralError(data?.error?.message || 'Failed to update event.');
        return;
      }

      navigate(`/organizer/events/${id}`);
    } catch {
      setGeneralError('Something went wrong, try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div style={{ maxWidth: '650px', margin: '2rem auto', padding: '2rem', textAlign: 'center', fontFamily: 'sans-serif' }}>
        Loading event…
      </div>
    );
  }

  if (loadError) {
    return (
      <div style={{ maxWidth: '650px', width: 'calc(100% - 2rem)', margin: '1.5rem auto', padding: '1.5rem', backgroundColor: '#ffffff', borderRadius: '8px', fontFamily: 'sans-serif', boxSizing: 'border-box' }}>
        <p style={{ color: '#b91c1c', fontWeight: 600, marginBottom: '0.75rem' }}>{loadError}</p>
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={loadEvent}
            style={{ padding: '0.5rem 1rem', backgroundColor: '#dc2626', color: '#ffffff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 500 }}
          >
            Retry
          </button>
          <Link to="/organizer/events" style={{ color: '#2563eb' }}>← Back to My Events</Link>
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '650px', width: 'calc(100% - 2rem)', margin: '1.5rem auto', padding: '1.25rem', backgroundColor: '#ffffff', borderRadius: '8px', boxShadow: '0 1px 3px rgba(0,0,0,0.1)', fontFamily: 'sans-serif', boxSizing: 'border-box' }}>
      <div style={{ marginBottom: '1rem' }}>
        <Link to={`/organizer/events/${id}`} style={{ color: '#2563eb', textDecoration: 'none', fontSize: '0.9rem' }}>
          ← Back to Event Roster
        </Link>
      </div>

      <h2 style={{ fontSize: '1.5rem', fontWeight: 'bold', marginBottom: '1rem', color: '#111827' }}>
        Edit Event
      </h2>

      {readOnlyState && (
        <div style={{ padding: '0.75rem', backgroundColor: '#fef3c7', color: '#92400e', borderRadius: '6px', marginBottom: '1rem', fontSize: '0.9rem' }}>
          This event is {effectiveStatus} and can no longer be edited.
        </div>
      )}

      {generalError && (
        <div style={{ padding: '0.75rem', backgroundColor: '#fee2e2', color: '#b91c1c', borderRadius: '6px', marginBottom: '1rem', fontSize: '0.9rem' }}>
          {generalError}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate>
        <div style={{ marginBottom: '1rem' }}>
          <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, color: '#374151', marginBottom: '0.25rem' }}>
            Event Title *
          </label>
          <input
            type="text"
            name="title"
            disabled={readOnlyState}
            value={form.title}
            onChange={handleChange}
            style={{ width: '100%', padding: '0.5rem', border: fieldErrors.title ? '1px solid #ef4444' : '1px solid #d1d5db', borderRadius: '4px', boxSizing: 'border-box' }}
          />
          {fieldErrors.title && <p style={{ color: '#ef4444', fontSize: '0.8rem', marginTop: '0.25rem' }}>{fieldErrors.title}</p>}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, color: '#374151', marginBottom: '0.25rem' }}>
              Category *
            </label>
            <select
              name="category"
              disabled={readOnlyState}
              value={form.category}
              onChange={handleChange}
              style={{ width: '100%', padding: '0.5rem', border: '1px solid #d1d5db', borderRadius: '4px', boxSizing: 'border-box', backgroundColor: '#ffffff' }}
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, color: '#374151', marginBottom: '0.25rem' }}>
              Capacity (1–1000) *
            </label>
            <input
              type="number"
              name="capacity"
              disabled={readOnlyState}
              min={Math.max(1, activeCount)}
              max={1000}
              value={form.capacity}
              onChange={handleChange}
              style={{ width: '100%', padding: '0.5rem', border: fieldErrors.capacity ? '1px solid #ef4444' : '1px solid #d1d5db', borderRadius: '4px', boxSizing: 'border-box' }}
            />
            {activeCount > 0 && (
              <p style={{ color: '#6b7280', fontSize: '0.75rem', marginTop: '0.25rem' }}>
                Minimum allowed: {activeCount} (active registrations)
              </p>
            )}
            {fieldErrors.capacity && <p style={{ color: '#ef4444', fontSize: '0.8rem', marginTop: '0.25rem' }}>{fieldErrors.capacity}</p>}
          </div>
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, color: '#374151', marginBottom: '0.25rem' }}>
            Location *
          </label>
          <input
            type="text"
            name="location"
            disabled={readOnlyState}
            value={form.location}
            onChange={handleChange}
            style={{ width: '100%', padding: '0.5rem', border: fieldErrors.location ? '1px solid #ef4444' : '1px solid #d1d5db', borderRadius: '4px', boxSizing: 'border-box' }}
          />
          {fieldErrors.location && <p style={{ color: '#ef4444', fontSize: '0.8rem', marginTop: '0.25rem' }}>{fieldErrors.location}</p>}
        </div>

        {scheduleLocked && (
          <div style={{ padding: '0.6rem 0.75rem', backgroundColor: '#eff6ff', color: '#1e40af', borderRadius: '6px', marginBottom: '0.75rem', fontSize: '0.85rem' }}>
            Start and end times are locked because {activeCount} student(s) are already registered (BR-12).
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, color: '#374151', marginBottom: '0.25rem' }}>
              Start Time (Bangkok Time) *
            </label>
            <input
              type="datetime-local"
              name="startAt"
              disabled={readOnlyState || scheduleLocked}
              value={form.startAt}
              onChange={handleChange}
              style={{ width: '100%', padding: '0.5rem', border: fieldErrors.startAt ? '1px solid #ef4444' : '1px solid #d1d5db', borderRadius: '4px', boxSizing: 'border-box', backgroundColor: scheduleLocked ? '#f3f4f6' : '#ffffff' }}
            />
            {fieldErrors.startAt && <p style={{ color: '#ef4444', fontSize: '0.8rem', marginTop: '0.25rem' }}>{fieldErrors.startAt}</p>}
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, color: '#374151', marginBottom: '0.25rem' }}>
              End Time (Bangkok Time) *
            </label>
            <input
              type="datetime-local"
              name="endAt"
              disabled={readOnlyState || scheduleLocked}
              value={form.endAt}
              onChange={handleChange}
              style={{ width: '100%', padding: '0.5rem', border: fieldErrors.endAt ? '1px solid #ef4444' : '1px solid #d1d5db', borderRadius: '4px', boxSizing: 'border-box', backgroundColor: scheduleLocked ? '#f3f4f6' : '#ffffff' }}
            />
            {fieldErrors.endAt && <p style={{ color: '#ef4444', fontSize: '0.8rem', marginTop: '0.25rem' }}>{fieldErrors.endAt}</p>}
          </div>
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, color: '#374151', marginBottom: '0.25rem' }}>
            Registration Deadline (Bangkok Time) *
          </label>
          <input
            type="datetime-local"
            name="registrationDeadline"
            disabled={readOnlyState}
            value={form.registrationDeadline}
            onChange={handleChange}
            style={{ width: '100%', padding: '0.5rem', border: fieldErrors.registrationDeadline ? '1px solid #ef4444' : '1px solid #d1d5db', borderRadius: '4px', boxSizing: 'border-box' }}
          />
          <p style={{ color: '#6b7280', fontSize: '0.78rem', marginTop: '0.25rem', marginBottom: 0 }}>
            Must be at least 15 minutes before the event start time.
          </p>
          {fieldErrors.registrationDeadline && <p style={{ color: '#ef4444', fontSize: '0.8rem', marginTop: '0.25rem' }}>{fieldErrors.registrationDeadline}</p>}
        </div>

        <div style={{ marginBottom: '1.5rem' }}>
          <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: 500, color: '#374151', marginBottom: '0.25rem' }}>
            Description (0–2000 chars)
          </label>
          <textarea
            name="description"
            rows={4}
            disabled={readOnlyState}
            value={form.description}
            onChange={handleChange}
            style={{ width: '100%', padding: '0.5rem', border: fieldErrors.description ? '1px solid #ef4444' : '1px solid #d1d5db', borderRadius: '4px', boxSizing: 'border-box' }}
          />
          {fieldErrors.description && <p style={{ color: '#ef4444', fontSize: '0.8rem', marginTop: '0.25rem' }}>{fieldErrors.description}</p>}
        </div>

        <button
          type="submit"
          disabled={isSubmitting || readOnlyState}
          style={{
            width: '100%',
            padding: '0.75rem',
            backgroundColor: isSubmitting || readOnlyState ? '#93c5fd' : '#2563eb',
            color: '#ffffff',
            border: 'none',
            borderRadius: '4px',
            fontSize: '1rem',
            fontWeight: 600,
            cursor: isSubmitting || readOnlyState ? 'not-allowed' : 'pointer'
          }}
        >
          {isSubmitting ? 'Saving changes…' : 'Save Changes'}
        </button>
      </form>
    </div>
  );
}
