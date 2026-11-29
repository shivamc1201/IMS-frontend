import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonicModule } from '@ionic/angular';
import { NgApexchartsModule } from 'ng-apexcharts';
import { DashboardService, VolumePeriod, VolumeSummary } from '../../services/dashboard.service';
import { HapticService } from '../../services/haptic.service';

type View = 'daily' | 'monthly' | 'yearly';

interface Row {
  label: string;
  period: VolumePeriod;
}

/** Admin dashboard: dispatched volume in metric tons, daily / monthly / yearly. */
@Component({
  selector: 'app-volume-summary',
  standalone: true,
  imports: [CommonModule, IonicModule, NgApexchartsModule],
  templateUrl: './volume-summary.component.html',
})
export class VolumeSummaryComponent implements OnInit {
  private dashboardService = inject(DashboardService);
  private haptic = inject(HapticService);

  readonly views: { key: View; label: string }[] = [
    { key: 'daily', label: 'Daily' },
    { key: 'monthly', label: 'Monthly' },
    { key: 'yearly', label: 'Yearly' },
  ];
  view: View = 'daily';

  isLoading = true;
  failed = false;
  summary: VolumeSummary | null = null;

  // Rebuilt only when the data or the view changes, so the chart is not redrawn on every check
  headlines: { label: string; period: VolumePeriod }[] = [];
  tableRows: Row[] = [];
  total: VolumePeriod | null = null;
  chart: any = null;

  ngOnInit() {
    this.load();
  }

  load() {
    this.isLoading = true;
    this.failed = false;
    this.dashboardService.getVolumeSummary().subscribe({
      next: summary => {
        this.summary = summary;
        this.headlines = this.buildHeadlines(summary);
        this.buildView();
        this.isLoading = false;
      },
      error: err => {
        console.error('Failed to load the volume summary', err);
        this.failed = true;
        this.isLoading = false;
      },
    });
  }

  selectView(view: View) {
    this.haptic.selectionChanged();
    this.view = view;
    this.buildView();
  }

  get caption(): string {
    if (!this.summary) return '';
    if (this.view === 'daily') return `Each day of ${this.format(this.summary.daily[0], { month: 'long', year: 'numeric' })}`;
    if (this.view === 'monthly') return `Each month of ${this.financialYear(this.summary.monthly[0])}`;
    return 'Each financial year (April to March)';
  }

  tons(value: number): string {
    return value.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  }

  private buildHeadlines(summary: VolumeSummary) {
    const today = summary.daily[summary.daily.length - 1];
    const month = summary.monthly.find(p => p.startDate.slice(0, 7) === today.startDate.slice(0, 7))!;
    const year = summary.yearly[summary.yearly.length - 1];
    return [
      { label: 'Today', period: today },
      { label: 'This Month', period: month },
      { label: this.financialYear(year), period: year },
    ];
  }

  private buildView() {
    if (!this.summary) return;
    const periods = this.summary[this.view];
    const rows = periods.map(period => ({ label: this.label(period), period }));
    const today = this.summary.daily[this.summary.daily.length - 1].startDate;

    // The table lists the newest first. Days without a dispatch and months still to come are left out.
    this.tableRows = rows
      .filter(r => r.period.startDate <= today && (this.view !== 'daily' || r.period.dispatches > 0))
      .reverse();

    this.total = {
      startDate: periods[0].startDate,
      volumeTons: periods.reduce((sum, p) => sum + p.volumeTons, 0),
      dispatches: periods.reduce((sum, p) => sum + p.dispatches, 0),
      bagsWithoutWeight: periods.reduce((sum, p) => sum + p.bagsWithoutWeight, 0),
    };

    // A phone has no room for 31 day numbers: it labels day 1 and every 5th day
    const fewDayLabels = window.innerWidth < 640;
    const shortLabel = (r: Row) => {
      if (this.view !== 'daily') return r.label;
      const day = Number(r.period.startDate.slice(8));
      return !fewDayLabels || day === 1 || day % 5 === 0 ? String(day) : ' ';
    };
    this.chart = {
      series: [{ name: 'Volume', data: periods.map(p => p.volumeTons) }],
      chart: { type: 'bar', height: 240, toolbar: { show: false }, zoom: { enabled: false }, fontFamily: 'inherit' },
      colors: ['#059669'],
      plotOptions: { bar: { borderRadius: 4, borderRadiusApplication: 'end', columnWidth: periods.length > 3 ? '60%' : '24%' } },
      dataLabels: { enabled: false },
      grid: { borderColor: '#f1f5f9' },
      xaxis: {
        categories: rows.map(shortLabel),
        axisBorder: { show: false },
        axisTicks: { show: false },
        labels: { rotate: 0, hideOverlappingLabels: true, style: { colors: '#64748b', fontSize: '11px' } },
        tooltip: { enabled: false },
      },
      yaxis: {
        min: 0,
        // With nothing dispatched, keep a 0–1 MT scale instead of an empty axis
        max: this.total.volumeTons > 0 ? undefined : 1,
        forceNiceScale: true,
        title: { text: 'Metric tons (MT)', style: { color: '#64748b', fontSize: '10px', fontWeight: 500 } },
        labels: { style: { colors: '#64748b', fontSize: '11px' }, formatter: (v: number) => String(Number(v.toFixed(3))) },
      },
      tooltip: {
        x: { formatter: (_: number, opts: { dataPointIndex: number }) => rows[opts.dataPointIndex]?.label ?? '' },
        y: {
          formatter: (v: number, opts: { dataPointIndex: number }) => {
            const count = periods[opts.dataPointIndex]?.dispatches ?? 0;
            return `${this.tons(v)} MT · ${count} ${count === 1 ? 'dispatch' : 'dispatches'}`;
          },
        },
      },
    };
  }

  private label(period: VolumePeriod): string {
    if (this.view === 'daily') return this.format(period, { day: '2-digit', month: 'short', year: 'numeric' });
    // en-US writes "Sep" like the revenue chart (en-GB writes "Sept")
    if (this.view === 'monthly') return this.format(period, { month: 'short' }, 'en-US');
    return this.financialYear(period);
  }

  /** 2026-04-01 is the start of "FY 2026-27". */
  private financialYear(period: VolumePeriod): string {
    const [year, month] = period.startDate.split('-').map(Number);
    const start = month >= 4 ? year : year - 1;
    return `FY ${start}-${String((start + 1) % 100).padStart(2, '0')}`;
  }

  private format(period: VolumePeriod, options: Intl.DateTimeFormatOptions, locale = 'en-GB'): string {
    // Built from the parts, so the timezone can't move it to another day
    const [year, month, day] = period.startDate.split('-').map(Number);
    return new Date(year, month - 1, day).toLocaleDateString(locale, options);
  }
}
