const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/$/, '');

export type AppointmentStatus = 'Pending' | 'Confirmed' | 'Cancelled' | 'Completed';

export interface User {
  _id: string;
  name: string;
  email: string;
  phone?: string;
}

export interface Appointment {
  _id: string;
  date: string;
  time: string;
  reason?: string;
  status: AppointmentStatus;
}

export interface Availability {
  slotDurationMinutes: number;
  availability: Array<{ date: string; slots: string[] }>;
}

interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
}

async function request<T>(path: string, token?: string, init: RequestInit = {}): Promise<ApiResponse<T>> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { ...init, headers });
  } catch {
    throw new Error(`Could not connect to the API at ${API_URL}. Check that the backend is running.`);
  }

  const body = await response.json().catch(() => null) as ApiResponse<T> | { message?: string } | null;
  if (!response.ok) {
    throw new Error(body?.message || `Request failed (${response.status})`);
  }
  if (!body || !('success' in body) || !body.success) {
    throw new Error('The API returned an unexpected response.');
  }
  return body;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ user: User; token: string }>('/auth/login', undefined, {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  signup: (values: { name: string; email: string; password: string; phone?: string }) =>
    request<{ user: User; token: string }>('/auth/signup', undefined, {
      method: 'POST',
      body: JSON.stringify(values),
    }),
  profile: (token: string) => request<User>('/auth/profile', token),
  appointments: (token: string) =>
    request<Appointment[]>('/appointments?page=1&limit=100', token),
  availability: (token: string, days = 7) =>
    request<Availability>(`/appointments/available-slots?days=${days}`, token),
  availabilityForDate: (token: string, date: string) =>
    request<Availability>(`/appointments/available-slots?date=${encodeURIComponent(date)}`, token),
  book: (token: string, values: { date: string; time: string; reason?: string }) =>
    request<Appointment>('/appointments', token, {
      method: 'POST',
      body: JSON.stringify(values),
    }),
  update: (token: string, id: string, values: { date: string; time: string; reason?: string }) =>
    request<Appointment>(`/appointments/${id}`, token, {
      method: 'PUT',
      body: JSON.stringify(values),
    }),
  cancel: (token: string, id: string) =>
    request<Appointment>(`/appointments/${id}/cancel`, token, { method: 'PATCH' }),
};
