import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { Subject, Subscription } from 'rxjs';
import { debounceTime } from 'rxjs/operators';
import {
  AuditEventRow, AuditFacets, AuditLogService, AuditQuery, AuditSessionRow, AuditSummary,
} from '../services/audit-log.service';
import { Toast } from '../services/toast';
import { DateRangeFilterComponent } from '../shared/date-range-filter/date-range-filter.component';
import { DateFilterState, EMPTY_DATE_FILTER, getDateRange } from '../shared/date-range-filter/date-range-filter';

type Tab = 'activity' | 'sessions';

@Component({
  selector: 'app-audit-logs',
  templateUrl: './audit-logs.page.html',
  styleUrls: ['./audit-logs.page.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, IonicModule, DateRangeFilterComponent],
})
export class AuditLogsPage implements OnInit, OnDestroy {
  tab: Tab = 'activity';

  // ── filters ──
  dateFilter: DateFilterState = { ...EMPTY_DATE_FILTER, preset: '7d' };
  search = '';
  user = '';
  module = '';
  action = '';
  status = '';
  severity = '';
  ip = '';
  criticalOnly = false;
  changesOnly = false;
  privilegedOnly = false;
  facets: AuditFacets = { modules: [], actions: [], statuses: ['SUCCESS', 'FAILED', 'DENIED'], severities: ['INFO', 'SENSITIVE', 'CRITICAL'] };

  // ── table ──
  rows: AuditEventRow[] = [];
  total = 0;
  page = 0;
  size = 25;
  sort = 'occurredAt';
  dir: 'asc' | 'desc' = 'desc';
  loading = false;
  error = '';

  summary: AuditSummary | null = null;

  // ── detail panel ──
  selected: AuditEventRow | null = null;
  detailLoading = false;
  history: AuditEventRow[] | null = null;
  historyTitle = '';
  historyLoading = false;

  // ── sessions tab ──
  sessions: AuditSessionRow[] = [];
  sessionTotal = 0;
  sessionPage = 0;
  sessionState: 'all' | 'active' | 'ended' = 'all';
  sessionsLoading = false;

  exporting = false;

  private readonly typing = new Subject<void>();
  private subs = new Subscription();

  constructor(private api: AuditLogService, private toast: Toast) {}

  ngOnInit(): void {
    this.subs.add(this.typing.pipe(debounceTime(350)).subscribe(() => this.apply()));
    this.api.facets().subscribe({ next: f => (this.facets = f), error: () => {} });
    this.apply();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  // ── loading ──
  apply(): void {
    this.page = 0;
    this.load();
    this.loadSummary();
  }

  onTyping(): void {
    this.typing.next();
  }

  onDateFilterChange(value: DateFilterState): void {
    this.dateFilter = value;
    this.apply();
  }

  clearFilters(): void {
    this.dateFilter = { ...EMPTY_DATE_FILTER, preset: '7d' };
    this.search = this.user = this.module = this.action = this.status = this.severity = this.ip = '';
    this.criticalOnly = false;
    this.changesOnly = false;
    this.privilegedOnly = false;
    this.apply();
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.api.events(this.query(), this.page, this.size, this.sort, this.dir).subscribe({
      next: res => {
        this.rows = res.content;
        this.total = res.total;
        this.loading = false;
      },
      error: err => {
        this.loading = false;
        this.error = this.messageOf(err);
      },
    });
  }

  loadSummary(): void {
    this.api.summary(this.query()).subscribe({ next: s => (this.summary = s), error: () => (this.summary = null) });
  }

  sortBy(column: string): void {
    if (this.sort === column) {
      this.dir = this.dir === 'asc' ? 'desc' : 'asc';
    } else {
      this.sort = column;
      this.dir = column === 'occurredAt' ? 'desc' : 'asc';
    }
    this.page = 0;
    this.load();
  }

  sortMark(column: string): string {
    return this.sort === column ? (this.dir === 'asc' ? '▲' : '▼') : '';
  }

  get pageCount(): number {
    return Math.max(1, Math.ceil(this.total / this.size));
  }

  goTo(page: number): void {
    this.page = Math.min(Math.max(0, page), this.pageCount - 1);
    this.load();
  }

  changeSize(): void {
    this.page = 0;
    this.load();
  }

  /** A card click narrows the table to what the card counts. */
  filterFromCard(kind: 'logins' | 'failedLogins' | 'changes' | 'approvals' | 'admin' | 'critical' | 'failures'): void {
    this.module = this.action = this.status = this.severity = '';
    this.criticalOnly = false;
    this.changesOnly = false;
    this.privilegedOnly = false;
    switch (kind) {
      case 'logins': this.module = 'AUTH'; this.action = 'LOGIN'; this.status = 'SUCCESS'; break;
      case 'failedLogins': this.module = 'AUTH'; this.action = 'LOGIN'; this.status = 'FAILED'; break;
      case 'critical': this.criticalOnly = true; break;
      case 'failures': this.status = 'FAILED'; break;
      case 'approvals': this.action = 'APPROVE'; break;
      case 'changes': this.changesOnly = true; break;
      case 'admin': this.privilegedOnly = true; break;
    }
    this.apply();
  }

  // ── detail ──
  open(row: AuditEventRow): void {
    this.selected = row;
    this.history = null;
    this.detailLoading = true;
    this.api.event(row.id).subscribe({
      next: full => {
        this.selected = full;
        this.detailLoading = false;
      },
      error: err => {
        this.detailLoading = false;
        this.toast.present(this.messageOf(err), 'danger');
      },
    });
  }

  closeDetail(): void {
    this.selected = null;
    this.history = null;
  }

  showHistory(type: string | null, id: string | null): void {
    if (!type || !id) {
      return;
    }
    this.historyTitle = `${type} #${id}`;
    this.historyLoading = true;
    this.history = [];
    this.api.recordHistory(type, id).subscribe({
      next: events => {
        this.history = events;
        this.historyLoading = false;
      },
      error: err => {
        this.historyLoading = false;
        this.toast.present(this.messageOf(err), 'danger');
      },
    });
  }

  // ── sessions ──
  switchTab(tab: Tab): void {
    this.tab = tab;
    if (tab === 'sessions' && !this.sessions.length) {
      this.loadSessions();
    }
  }

  loadSessions(page = 0): void {
    this.sessionPage = page;
    this.sessionsLoading = true;
    this.api.sessions(this.sessionState, page, this.size).subscribe({
      next: res => {
        this.sessions = res.content;
        this.sessionTotal = res.total;
        this.sessionsLoading = false;
      },
      error: err => {
        this.sessionsLoading = false;
        this.toast.present(this.messageOf(err), 'danger');
      },
    });
  }

  get sessionPageCount(): number {
    return Math.max(1, Math.ceil(this.sessionTotal / this.size));
  }

  // ── export ──
  export(format: 'csv' | 'xlsx'): void {
    if (this.exporting) {
      return;
    }
    this.exporting = true;
    this.api.export(this.query(), format).subscribe({
      next: ({ blob, filename }) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        this.exporting = false;
      },
      error: err => {
        this.exporting = false;
        this.toast.present(this.messageOf(err), 'danger');
      },
    });
  }

  // ── display helpers ──
  statusClass(status: string): string {
    return status === 'SUCCESS' ? 'bg-emerald-100 text-emerald-700'
      : status === 'DENIED' ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-700';
  }

  severityClass(severity: string): string {
    return severity === 'CRITICAL' ? 'bg-red-100 text-red-700'
      : severity === 'SENSITIVE' ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600';
  }

  who(row: AuditEventRow): string {
    if (row.actorType === 'ANONYMOUS' && !row.actorUsername) return 'Not signed in';
    return row.actorName?.trim() || row.actorUsername || (row.actorType === 'SYSTEM' ? 'System' : 'Unknown');
  }

  entityText(row: AuditEventRow): string {
    if (!row.entityType) {
      return '';
    }
    return row.entityLabel ? `${row.entityType}: ${row.entityLabel}` : `${row.entityType} #${row.entityId ?? ''}`;
  }

  changed(old: string | null, now: string | null): boolean {
    return (old ?? '') !== (now ?? '');
  }

  show(value: string | null | undefined): string {
    return value === null || value === undefined || value === '' ? '—' : value;
  }

  trackById(_: number, row: { id: number }): number {
    return row.id;
  }

  // ── internals ──
  private query(): AuditQuery {
    const range = getDateRange(this.dateFilter);
    return {
      // Send exact moments: the day boundaries are the user's local midnight, the server compares in UTC.
      from: range?.from ? new Date(`${range.from}T00:00:00`).toISOString() : undefined,
      to: range?.to ? this.nextDayStart(range.to) : undefined,
      q: this.search.trim() || undefined,
      user: this.user.trim() || undefined,
      module: this.module || undefined,
      action: this.action || undefined,
      status: this.status || undefined,
      severity: this.severity || undefined,
      ip: this.ip.trim() || undefined,
      critical: this.criticalOnly || undefined,
      changes: this.changesOnly || undefined,
      privileged: this.privilegedOnly || undefined,
    };
  }

  private nextDayStart(day: string): string {
    const next = new Date(`${day}T00:00:00`);
    next.setDate(next.getDate() + 1);
    return next.toISOString();
  }

  private messageOf(err: any): string {
    return err?.error?.error || err?.error?.message || (err?.status === 403
      ? 'You do not have access to the audit logs.' : 'Could not load the audit logs.');
  }
}
