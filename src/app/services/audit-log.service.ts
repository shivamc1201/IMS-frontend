import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface AuditFieldChange {
  field: string;
  old: string | null;
  new: string | null;
  masked?: boolean;
}

export interface AuditEntityChange {
  entityType: string;
  entityId: string;
  changeType: string;
  fields: AuditFieldChange[];
}

export interface AuditEventRow {
  id: number;
  occurredAt: string;
  requestId: string | null;
  actorType: string | null;
  actorId: number | null;
  actorUsername: string | null;
  actorName: string | null;
  actorRole: string | null;
  sessionId: number | null;
  ip: string | null;
  userAgent: string | null;
  httpMethod: string | null;
  route: string | null;
  module: string;
  action: string;
  eventType: string;
  status: 'SUCCESS' | 'FAILED' | 'DENIED' | string;
  severity: 'INFO' | 'SENSITIVE' | 'CRITICAL' | string;
  privileged: boolean;
  entityType: string | null;
  entityId: string | null;
  entityLabel: string | null;
  distributorId: number | null;
  description: string | null;
  comments: string | null;
  failureReason: string | null;
  changes?: AuditEntityChange[];
}

export interface AuditPage<T> {
  content: T[];
  total: number;
  page: number;
  size: number;
}

export interface AuditSummary {
  total: number;
  successfulLogins: number;
  failedLogins: number;
  dataChanges: number;
  approvalsAndRejections: number;
  adminActions: number;
  critical: number;
  failures: number;
  recentCritical: AuditEventRow[];
}

export interface AuditSessionRow {
  id: number;
  accountType: string;
  userId: number;
  username: string | null;
  name: string | null;
  ip: string | null;
  device: string | null;
  appVersion: string | null;
  loginTime: string | null;
  lastActivity: string | null;
  expiresAt: string | null;
  endedAt: string | null;
  endReason: string | null;
  active: boolean;
}

export interface AuditFacets {
  modules: string[];
  actions: string[];
  statuses: string[];
  severities: string[];
}

/** Filters the server understands. Empty values are not sent. */
export interface AuditQuery {
  from?: string;
  to?: string;
  user?: string;
  actorType?: string;
  module?: string;
  action?: string;
  status?: string;
  severity?: string;
  ip?: string;
  entityType?: string;
  entityId?: string;
  critical?: boolean;
  changes?: boolean;
  privileged?: boolean;
  requestId?: string;
  q?: string;
}

@Injectable({ providedIn: 'root' })
export class AuditLogService {
  private readonly base = `${environment.apiUrl}/audit`;

  constructor(private http: HttpClient) {}

  events(query: AuditQuery, page: number, size: number, sort: string, dir: 'asc' | 'desc'): Observable<AuditPage<AuditEventRow>> {
    const params = this.params(query).set('page', page).set('size', size).set('sort', sort).set('dir', dir);
    return this.http.get<AuditPage<AuditEventRow>>(`${this.base}/events`, { params });
  }

  event(id: number): Observable<AuditEventRow> {
    return this.http.get<AuditEventRow>(`${this.base}/events/${id}`);
  }

  summary(query: AuditQuery): Observable<AuditSummary> {
    return this.http.get<AuditSummary>(`${this.base}/summary`, { params: this.params(query) });
  }

  facets(): Observable<AuditFacets> {
    return this.http.get<AuditFacets>(`${this.base}/facets`);
  }

  recordHistory(entityType: string, entityId: string): Observable<AuditEventRow[]> {
    return this.http.get<AuditEventRow[]>(
      `${this.base}/records/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}`);
  }

  sessions(state: 'all' | 'active' | 'ended', page: number, size: number): Observable<AuditPage<AuditSessionRow>> {
    const params = new HttpParams().set('state', state).set('page', page).set('size', size);
    return this.http.get<AuditPage<AuditSessionRow>>(`${this.base}/sessions`, { params });
  }

  /** Downloads the filtered events as a file. The server writes an AUDIT.EXPORT entry for every call. */
  export(query: AuditQuery, format: 'csv' | 'xlsx'): Observable<{ blob: Blob; filename: string }> {
    const params = this.params(query).set('format', format);
    return new Observable(subscriber => {
      const sub = this.http.get(`${this.base}/export`, { params, observe: 'response', responseType: 'blob' })
        .subscribe({
          next: res => {
            const disposition = res.headers.get('Content-Disposition') || '';
            const match = /filename="?([^";]+)"?/.exec(disposition);
            subscriber.next({ blob: res.body as Blob, filename: match?.[1] || `audit-log.${format}` });
            subscriber.complete();
          },
          error: err => subscriber.error(err),
        });
      return () => sub.unsubscribe();
    });
  }

  /** Reports are built in the browser, so the page tells the server that an export happened. */
  reportExported(report: string, format: string, rowCount?: number): Observable<unknown> {
    return this.http.post(`${this.base}/client-export`, { report, format, rowCount });
  }

  private params(query: AuditQuery): HttpParams {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '' && value !== false) {
        params = params.set(key, String(value));
      }
    }
    return params;
  }
}
