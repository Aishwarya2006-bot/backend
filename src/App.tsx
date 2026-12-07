import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { api, Appointment, AppointmentStatus, Availability, User } from './api';

type Session = { token: string; user: User };
type AuthMode = 'login' | 'signup';
type AppointmentFilter = 'All' | 'Upcoming' | 'Completed' | 'Cancelled';

const SESSION_KEY = 'meetly-session';
const filters: AppointmentFilter[] = ['All', 'Upcoming', 'Completed', 'Cancelled'];

function readSession(): Session | null {
  try {
    const saved = localStorage.getItem(SESSION_KEY);
    return saved ? JSON.parse(saved) as Session : null;
  } catch {
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
}

function dateLabel(date: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) {
  return new Intl.DateTimeFormat('en', options).format(new Date(`${date}T12:00:00`));
}

function fullDateLabel(date: string) {
  return new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' })
    .format(new Date(`${date}T12:00:00`));
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

function Icon({ name, size = 18 }: { name: 'calendar' | 'clock' | 'plus' | 'arrow' | 'check' | 'close' | 'spark'; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  if (name === 'calendar') return <svg {...common}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>;
  if (name === 'clock') return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
  if (name === 'plus') return <svg {...common}><path d="M12 5v14M5 12h14" /></svg>;
  if (name === 'arrow') return <svg {...common}><path d="M5 12h14m-6-6 6 6-6 6" /></svg>;
  if (name === 'check') return <svg {...common}><path d="m5 12 4 4L19 6" /></svg>;
  if (name === 'close') return <svg {...common}><path d="m18 6-12 12M6 6l12 12" /></svg>;
  return <svg {...common}><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" /><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" /></svg>;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(readSession);
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [pageError, setPageError] = useState('');
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<AppointmentFilter>('All');
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedTime, setSelectedTime] = useState('');
  const [reason, setReason] = useState('');
  const [bookingBusy, setBookingBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<Appointment | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editSlots, setEditSlots] = useState<string[]>([]);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState('');

  const refresh = useCallback(async (token: string) => {
    setPageError('');
    const [appointmentResult, availabilityResult] = await Promise.all([
      api.appointments(token),
      api.availability(token),
    ]);
    setAppointments(appointmentResult.data);
    setAvailability(availabilityResult.data);
    setSelectedDate((current) => current || availabilityResult.data.availability[0]?.date || '');
  }, []);

  useEffect(() => {
    if (!session) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    Promise.all([api.profile(session.token), api.appointments(session.token), api.availability(session.token)])
      .then(([profile, appointmentResult, availabilityResult]) => {
        if (!active) return;
        const nextSession = { ...session, user: profile.data };
        localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
        setSession(nextSession);
        setAppointments(appointmentResult.data);
        setAvailability(availabilityResult.data);
        setSelectedDate(availabilityResult.data.availability[0]?.date || '');
      })
      .catch((error: Error) => {
        if (!active) return;
        if (error.message.includes('401') || error.message.toLowerCase().includes('token')) {
          localStorage.removeItem(SESSION_KEY);
          setSession(null);
        } else {
          setPageError(error.message);
        }
      })
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [session?.token]);

  const upcoming = useMemo(
    () => appointments.filter((item) => item.status === 'Pending' || item.status === 'Confirmed'),
    [appointments],
  );
  const visibleAppointments = useMemo(() => appointments.filter((item) => {
    if (filter === 'Upcoming') return item.status === 'Pending' || item.status === 'Confirmed';
    if (filter === 'Completed') return item.status === 'Completed';
    if (filter === 'Cancelled') return item.status === 'Cancelled';
    return true;
  }), [appointments, filter]);
  const selectedDay = availability?.availability.find((day) => day.date === selectedDate);

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthBusy(true);
    setAuthError('');
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email') || '').trim();
    const password = String(form.get('password') || '');
    try {
      const response = authMode === 'login'
        ? await api.login(email, password)
        : await api.signup({
          name: String(form.get('name') || '').trim(),
          email,
          password,
          phone: String(form.get('phone') || '').trim() || undefined,
        });
      const next = { token: response.data.token, user: response.data.user };
      localStorage.setItem(SESSION_KEY, JSON.stringify(next));
      setAppointments([]);
      setAvailability(null);
      setSelectedDate('');
      setSession(next);
      setLoading(true);
    } catch (error) {
      setAuthError((error as Error).message);
    } finally {
      setAuthBusy(false);
    }
  }

  function signOut() {
    localStorage.removeItem(SESSION_KEY);
    setSession(null);
    setAppointments([]);
    setAvailability(null);
    setPageError('');
    setNotice('');
  }

  async function bookAppointment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !selectedDate || !selectedTime) return;
    setBookingBusy(true);
    setPageError('');
    try {
      const response = await api.book(session.token, {
        date: selectedDate,
        time: selectedTime,
        reason: reason.trim() || undefined,
      });
      setAppointments((current) => [...current, response.data].sort((a, b) =>
        `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)));
      setSelectedTime('');
      setReason('');
      setNotice('Your appointment is booked. We’ll see you then.');
      await refresh(session.token);
    } catch (error) {
      setPageError((error as Error).message);
    } finally {
      setBookingBusy(false);
    }
  }

  async function cancelAppointment(appointment: Appointment) {
    if (!session || !window.confirm(`Cancel your appointment on ${fullDateLabel(appointment.date)} at ${appointment.time}?`)) return;
    setPageError('');
    try {
      await api.cancel(session.token, appointment._id);
      setNotice('Appointment cancelled. Its time is now available again.');
      await refresh(session.token);
    } catch (error) {
      setPageError((error as Error).message);
    }
  }

  async function startEditing(appointment: Appointment) {
    if (!session) return;
    setEditing(appointment);
    setEditDate(appointment.date);
    setEditTime('');
    setEditReason(appointment.reason || '');
    setEditError('');
    try {
      const result = await api.availabilityForDate(session.token, appointment.date);
      setEditSlots(result.data.availability[0]?.slots || []);
    } catch (error) {
      setEditError((error as Error).message);
    }
  }

  async function changeEditDate(date: string) {
    if (!session) return;
    setEditDate(date);
    setEditTime('');
    setEditError('');
    try {
      const result = await api.availabilityForDate(session.token, date);
      setEditSlots(result.data.availability[0]?.slots || []);
    } catch (error) {
      setEditSlots([]);
      setEditError((error as Error).message);
    }
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || !editing) return;
    setEditBusy(true);
    setEditError('');
    try {
      await api.update(session.token, editing._id, {
        date: editDate,
        time: editTime || editing.time,
        reason: editReason.trim(),
      });
      setEditing(null);
      setNotice('Your appointment has been updated.');
      await refresh(session.token);
    } catch (error) {
      setEditError((error as Error).message);
    } finally {
      setEditBusy(false);
    }
  }

  if (!session) {
    return <AuthScreen mode={authMode} setMode={setAuthMode} onSubmit={handleAuth} busy={authBusy} error={authError} />;
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Meetly home">
          <span className="brand-mark"><Icon name="spark" size={19} /></span>
          <span>meetly<span className="brand-period">.</span></span>
        </a>
        <div className="topbar-right">
          <span className="topbar-label">Your personal booking space</span>
          <span className="avatar" title={session.user.name}>{initials(session.user.name)}</span>
          <button className="text-button signout" onClick={signOut}>Sign out</button>
        </div>
      </header>

      <main className="main-content">
        <section className="welcome-row">
          <div>
            <p className="eyebrow"><span className="eyebrow-dot" /> YOUR SCHEDULE, SIMPLIFIED</p>
            <h1>Good to see you, {session.user.name.split(' ')[0]}<span className="heading-period">.</span></h1>
            <p className="welcome-copy">Make time for what matters. Book a new visit or take a look at what’s coming up.</p>
          </div>
          <div className="today-pill"><Icon name="calendar" size={16} /> {dateLabel(new Date().toISOString().slice(0, 10), { month: 'long', day: 'numeric', year: 'numeric' })}</div>
        </section>

        {pageError && <div className="alert alert-error" role="alert">{pageError}<button onClick={() => setPageError('')} aria-label="Dismiss error"><Icon name="close" size={16} /></button></div>}
        {notice && <div className="alert alert-success" role="status"><Icon name="check" size={16} />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss message"><Icon name="close" size={16} /></button></div>}

        <section className="stats-grid" aria-label="Appointment summary">
          <StatCard label="UPCOMING VISITS" value={upcoming.length.toString().padStart(2, '0')} caption="On your calendar" icon={<Icon name="calendar" size={19} />} tone="teal" />
          <StatCard label="COMPLETED" value={appointments.filter((item) => item.status === 'Completed').length.toString().padStart(2, '0')} caption="And counting" icon={<Icon name="check" size={19} />} tone="lavender" />
          <StatCard label="NEXT APPOINTMENT" value={upcoming[0]?.time || '—'} caption={upcoming[0] ? dateLabel(upcoming[0].date, { month: 'short', day: 'numeric' }) : 'Nothing scheduled yet'} icon={<Icon name="clock" size={19} />} tone="peach" />
        </section>

        <div className="content-grid">
          <section className="panel booking-panel">
            <div className="section-heading">
              <div>
                <p className="eyebrow">FIND A TIME THAT WORKS</p>
                <h2>Book an appointment</h2>
              </div>
              <span className="heading-icon"><Icon name="plus" size={19} /></span>
            </div>
            <p className="section-description">Choose a day and an available time slot to get started.</p>

            {loading ? <div className="loading-state"><span className="spinner" />Finding available times…</div> : (
              <form onSubmit={bookAppointment}>
                <label className="field-label">SELECT A DAY</label>
                <div className="date-options" role="radiogroup" aria-label="Available dates">
                  {availability?.availability.map((day) => (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selectedDate === day.date}
                      className={`date-option ${selectedDate === day.date ? 'selected' : ''}`}
                      key={day.date}
                      onClick={() => { setSelectedDate(day.date); setSelectedTime(''); }}
                    >
                      <span className="date-day">{dateLabel(day.date, { weekday: 'short' })}</span>
                      <span className="date-number">{dateLabel(day.date, { day: 'numeric' })}</span>
                      <span className="date-month">{dateLabel(day.date, { month: 'short' })}</span>
                    </button>
                  ))}
                </div>
                {availability?.availability.length === 0 && <p className="empty-note">No appointment days are available right now. Please check back soon.</p>}

                <div className="slot-heading">
                  <label className="field-label">AVAILABLE TIMES</label>
                  <span>{selectedDay ? fullDateLabel(selectedDay.date) : ''}</span>
                </div>
                <div className="time-options">
                  {selectedDay?.slots.map((time) => (
                    <button
                      type="button"
                      key={time}
                      aria-pressed={selectedTime === time}
                      className={`time-option ${selectedTime === time ? 'selected' : ''}`}
                      onClick={() => setSelectedTime(time)}
                    >{time}</button>
                  ))}
                </div>
                {selectedDay && selectedDay.slots.length === 0 && <p className="empty-note">All slots for this day are taken. Try another date.</p>}

                <label className="field-label reason-label" htmlFor="reason">A NOTE FOR YOUR VISIT <span>OPTIONAL</span></label>
                <textarea id="reason" className="reason-input" placeholder="What would you like to discuss?" maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
                <button type="submit" className="primary-button book-button" disabled={!selectedDate || !selectedTime || bookingBusy}>
                  {bookingBusy ? <><span className="button-spinner" /> Booking…</> : <>Confirm appointment <Icon name="arrow" size={17} /></>}
                </button>
              </form>
            )}
          </section>

          <section className="panel appointments-panel">
            <div className="section-heading appointments-heading">
              <div>
                <p className="eyebrow">YOUR TIME, WELL SPENT</p>
                <h2>Your appointments <span className="count-badge">{appointments.length}</span></h2>
              </div>
            </div>
            <div className="filter-tabs" role="tablist" aria-label="Filter appointments">
              {filters.map((item) => (
                <button key={item} role="tab" aria-selected={filter === item} className={`filter-tab ${filter === item ? 'active' : ''}`} onClick={() => setFilter(item)}>{item}</button>
              ))}
            </div>
            {loading ? <div className="loading-state"><span className="spinner" />Loading your appointments…</div> :
              visibleAppointments.length === 0 ? <EmptyAppointments filter={filter} onBook={() => window.scrollTo({ top: 0, behavior: 'smooth' })} /> :
                <div className="appointment-list">
                  {visibleAppointments.map((appointment) => (
                    <article className="appointment-card" key={appointment._id}>
                      <div className="appointment-date-block">
                        <span>{dateLabel(appointment.date, { month: 'short' }).toUpperCase()}</span>
                        <strong>{dateLabel(appointment.date, { day: 'numeric' })}</strong>
                      </div>
                      <div className="appointment-info">
                        <div className="appointment-title-row">
                          <h3>{fullDateLabel(appointment.date)}</h3>
                          <StatusBadge status={appointment.status} />
                        </div>
                        <p className="appointment-meta"><Icon name="clock" size={14} /> {appointment.time} <span className="meta-divider">·</span> {availability?.slotDurationMinutes || 30} min</p>
                        {appointment.reason && <p className="appointment-reason">{appointment.reason}</p>}
                        {(appointment.status === 'Pending' || appointment.status === 'Confirmed') && (
                          <div className="appointment-actions">
                            <button onClick={() => startEditing(appointment)}>Reschedule</button>
                            <button className="cancel-action" onClick={() => cancelAppointment(appointment)}>Cancel</button>
                          </div>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
            }
          </section>
        </div>
        <footer className="footer"><span>© {new Date().getFullYear()} Meetly</span><span>Made for a little more breathing room <span className="footer-heart">♥</span></span></footer>
      </main>

      {editing && (
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setEditing(null)}>
          <section className="edit-modal" role="dialog" aria-modal="true" aria-labelledby="edit-title">
            <div className="modal-heading">
              <div><p className="eyebrow">MAKE IT WORK FOR YOU</p><h2 id="edit-title">Reschedule visit</h2></div>
              <button className="icon-button" onClick={() => setEditing(null)} aria-label="Close dialog"><Icon name="close" /></button>
            </div>
            <form onSubmit={saveEdit}>
              <label className="field-label" htmlFor="edit-date">NEW DATE</label>
              <input id="edit-date" className="text-input" type="date" min={availability?.availability[0]?.date} value={editDate} onChange={(event) => changeEditDate(event.target.value)} required />
              <label className="field-label edit-time-label">NEW TIME <span className="subtle-label">Leave unselected to keep {editing.time}</span></label>
              <div className="time-options modal-slots">
                {editSlots.map((time) => <button type="button" key={time} aria-pressed={editTime === time} className={`time-option ${editTime === time ? 'selected' : ''}`} onClick={() => setEditTime(time)}>{time}</button>)}
              </div>
              {editSlots.length === 0 && <p className="empty-note">No alternative times available for this date.</p>}
              <label className="field-label reason-label" htmlFor="edit-reason">VISIT NOTE <span>OPTIONAL</span></label>
              <textarea id="edit-reason" className="reason-input" maxLength={500} value={editReason} onChange={(event) => setEditReason(event.target.value)} />
              {editError && <p className="form-error" role="alert">{editError}</p>}
              <div className="modal-actions">
                <button type="button" className="secondary-button" onClick={() => setEditing(null)}>Keep original</button>
                <button type="submit" className="primary-button" disabled={editBusy || !editDate}>{editBusy ? 'Saving…' : 'Save changes'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

function AuthScreen({ mode, setMode, onSubmit, busy, error }: {
  mode: AuthMode;
  setMode: (mode: AuthMode) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  busy: boolean;
  error: string;
}) {
  const signup = mode === 'signup';
  return (
    <main className="auth-page">
      <div className="auth-decoration decor-one" />
      <div className="auth-decoration decor-two" />
      <header className="auth-brand"><a className="brand" href="#"><span className="brand-mark"><Icon name="spark" size={19} /></span><span>meetly<span className="brand-period">.</span></span></a></header>
      <div className="auth-layout">
        <section className="auth-story">
          <p className="eyebrow"><span className="eyebrow-dot" /> A CALMER WAY TO MAKE TIME</p>
          <h1>Your schedule,<br />with room to <span>breathe.</span></h1>
          <p>Book the time you need, keep everything in one place, and make your days feel a little more yours.</p>
          <div className="story-card">
            <div className="story-card-icon"><Icon name="calendar" size={20} /></div>
            <div><strong>Time well spent</strong><span>Simple scheduling that works around you.</span></div>
            <Icon name="arrow" size={18} />
          </div>
          <div className="auth-orbit orbit-a" /><div className="auth-orbit orbit-b" />
        </section>
        <section className="auth-card">
          <div className="auth-card-heading">
            <span className="auth-welcome-icon"><Icon name="spark" size={21} /></span>
            <p className="eyebrow">{signup ? 'LET’S GET YOU STARTED' : 'WELCOME BACK'}</p>
            <h2>{signup ? 'Create your account' : 'Sign in to Meetly'}</h2>
            <p>{signup ? 'A better-planned day starts here.' : 'Your next appointment is just around the corner.'}</p>
          </div>
          {error && <div className="form-error auth-error" role="alert">{error}</div>}
          <form onSubmit={onSubmit} className="auth-form">
            {signup && <label className="form-field"><span>FULL NAME</span><input name="name" type="text" placeholder="e.g. Alex Morgan" autoComplete="name" minLength={2} maxLength={50} required /></label>}
            <label className="form-field"><span>EMAIL ADDRESS</span><input name="email" type="email" placeholder="you@example.com" autoComplete="email" required /></label>
            {signup && <label className="form-field"><span>PHONE <em>OPTIONAL</em></span><input name="phone" type="tel" placeholder="+1 555 000 0000" autoComplete="tel" pattern="\+?[0-9]{7,15}" /></label>}
            <label className="form-field"><span>PASSWORD</span><input name="password" type="password" placeholder={signup ? 'At least 8 characters' : 'Enter your password'} autoComplete={signup ? 'new-password' : 'current-password'} minLength={signup ? 8 : 1} required /></label>
            {signup && <p className="password-hint">Use at least 8 characters, including a letter and a number.</p>}
            <button type="submit" className="primary-button auth-submit" disabled={busy}>{busy ? <><span className="button-spinner" /> Please wait…</> : <>{signup ? 'Create account' : 'Sign in'} <Icon name="arrow" size={17} /></>}</button>
          </form>
          <p className="auth-switch">{signup ? 'Already have an account?' : 'New to Meetly?'} <button onClick={() => setMode(signup ? 'login' : 'signup')}>{signup ? 'Sign in' : 'Create an account'}</button></p>
        </section>
      </div>
      <footer className="auth-footer">Your time is yours. Make the most of it.</footer>
    </main>
  );
}

function StatCard({ label, value, caption, icon, tone }: { label: string; value: string; caption: string; icon: React.ReactNode; tone: string }) {
  return <article className="stat-card"><span className={`stat-icon ${tone}`}>{icon}</span><div className="stat-copy"><span>{label}</span><strong>{value}</strong><small>{caption}</small></div></article>;
}

function StatusBadge({ status }: { status: AppointmentStatus }) {
  return <span className={`status-badge status-${status.toLowerCase()}`}><span />{status}</span>;
}

function EmptyAppointments({ filter, onBook }: { filter: AppointmentFilter; onBook: () => void }) {
  return <div className="empty-appointments">
    <span className="empty-calendar"><Icon name="calendar" size={25} /></span>
    <h3>{filter === 'All' ? 'A little room in your calendar' : `No ${filter.toLowerCase()} visits`}</h3>
    <p>{filter === 'All' ? 'Your appointments will show up here once you book your first one.' : 'There’s nothing to show in this category just yet.'}</p>
    {filter === 'All' && <button className="subtle-link" onClick={onBook}>Book your first visit <Icon name="arrow" size={15} /></button>}
  </div>;
}
