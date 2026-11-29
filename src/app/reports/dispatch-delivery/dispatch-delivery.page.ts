import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { forkJoin, Subscription, firstValueFrom } from 'rxjs';
import { DistributorDto, DistributorService } from '../../services/distributor.service';
import { GdnService } from '../../services/gdn.service';
import { InvoiceService } from '../../services/invoice.service';
import { SearchableSelectComponent } from '../../shared/searchable-select/searchable-select.component';
import { DownloadService } from '../../services/download.service';
import { Toast } from '../../services/toast';
import { HapticService } from '../../services/haptic.service';
import { ReportsService, DistributorDocument, DistributorDocumentType } from '../../services/reports.service';
import { ReportHeroComponent } from '../report-hero/report-hero.component';
import { DateGroupedTableComponent, DateSummaryColumn } from '../date-grouped-table/date-grouped-table.component';
import {
  toDateInputValue, formatDisplayDate, formatCurrencyFull,
  DateGroup, listDistinct, sumBy,
  exportRowsToExcel, exportRowsToPdf, filterByDateRange, filterByField,
} from '../report-shared';

type ReportType = 'register' | 'pending' | 'confirmation';
type TabType = ReportType | 'download';
type DispatchStatus = 'Pending' | 'In-Transit' | 'Delivered';
type StatusFilter = 'all' | DispatchStatus;

interface Filters {
  dateFrom: string;
  dateTo: string;
  status: StatusFilter;
}

// Mirrors the raw GET /reports/dispatch/register response fields (minus id and orderId — internal
// foreign keys, not display values). deliveryStatus is normalized to the same DispatchStatus union
// used everywhere else on this page, so statusBadgeClass() works unchanged.
interface DispatchRegisterRow {
  gdnNumber: string;
  gdnDate: string;
  customerName: string;
  vehicleNo: string;
  driverName: string;
  driverMobile: string;
  transportName: string;
  itemCount: number;
  totalPackages: number;
  totalWeight: number;
  shippingAddress: string;
  status: DispatchStatus;
}

function normalizeDeliveryStatus(raw: string): DispatchStatus {
  const s = (raw ?? '').toUpperCase();
  if (s === 'DELIVERED') return 'Delivered';
  if (s === 'IN_TRANSIT' || s === 'IN-TRANSIT' || s === 'INTRANSIT') return 'In-Transit';
  return 'Pending';
}

function mapDispatchRegisterRow(raw: any): DispatchRegisterRow {
  return {
    gdnNumber: raw.gdnNumber ?? '—',
    gdnDate: raw.gdnDate ?? '',
    customerName: (raw.customerName ?? '—').trim(),
    vehicleNo: raw.vehicleNo ?? '—',
    driverName: raw.driverName ?? '—',
    driverMobile: raw.driverMobile ?? '',
    transportName: raw.transportName ?? '—',
    itemCount: Number(raw.itemCount ?? 0),
    totalPackages: Number(raw.totalPackages ?? 0),
    totalWeight: Number(raw.totalWeight ?? 0),
    shippingAddress: (raw.shippingAddress ?? '—').replace(/\n/g, ', '),
    status: normalizeDeliveryStatus(raw.deliveryStatus),
  };
}

// Mirrors the raw GET /reports/dispatch/pending response fields (minus id — an internal key, not a display value).
interface PendingDispatchRow {
  challanNo: string;
  customer: string;
  items: number;
  amount: number;
  readySinceDays: number;
  gdnDate: string;
}

function mapPendingDispatchRow(raw: any): PendingDispatchRow {
  return {
    challanNo: raw.challanNo ?? '—',
    customer: (raw.customer ?? '—').trim(),
    items: Number(raw.items ?? 0),
    amount: Number(raw.amount ?? 0),
    readySinceDays: Number(raw.readySinceDays ?? 0),
    gdnDate: raw.gdnDate ?? '',
  };
}

// Mirrors the raw GET /reports/dispatch/delivery-confirmation response fields (minus id).
interface DeliveryConfirmationRow {
  challanNo: string;
  customer: string;
  deliveredDate: string;
  receivedBy: string | null;
  podStatus: string;
}

function mapDeliveryConfirmationRow(raw: any): DeliveryConfirmationRow {
  return {
    challanNo: raw.challanNo || '—',
    customer: (raw.customer ?? '—').trim(),
    deliveredDate: raw.deliveredDate ?? '',
    receivedBy: raw.receivedBy ?? null,
    podStatus: raw.podStatus ?? '—',
  };
}

@Component({
  selector: 'app-dispatch-delivery',
  templateUrl: './dispatch-delivery.page.html',
  styleUrls: ['./dispatch-delivery.page.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, IonicModule, ReportHeroComponent, DateGroupedTableComponent, SearchableSelectComponent],
})
export class DispatchDeliveryReportPage implements OnInit {

  private downloadService = inject(DownloadService);
  private toast = inject(Toast);
  private haptic = inject(HapticService);
  private reportsService = inject(ReportsService);
  private distributorService = inject(DistributorService);
  private invoiceService = inject(InvoiceService);
  private gdnService = inject(GdnService);

  filters: Filters = this.buildDefaultFilters();
  isLoading = false;
  lastUpdated: Date | null = null;
  activeType: TabType = 'register';

  // ── Download Reports tab: document type, then distributor, then that distributor's documents ──
  readonly documentTypeOptions: { value: DistributorDocumentType; label: string }[] = [
    { value: 'PI', label: 'PI (Proforma Invoice)' },
    { value: 'GDN', label: 'GDN' },
    { value: 'INVOICE', label: 'Invoice' },
  ];
  documentType: DistributorDocumentType | '' = '';
  documentDistributorId: number | '' = '';
  distributorOptions: { id: number; label: string }[] = [];
  isLoadingDistributors = false;
  documents: DistributorDocument[] = [];
  isLoadingDocuments = false;
  documentsFailed = false;
  downloadingDocument: DistributorDocument | null = null;
  private documentsRequest?: Subscription;
  // The filters last applied (the inputs can change before Apply is pressed)
  appliedFilters: Filters = this.filters;

  dispatchRegisterRows: DispatchRegisterRow[] = [];
  pendingDispatchRows: PendingDispatchRow[] = [];
  deliveryConfirmationRows: DeliveryConfirmationRow[] = [];

  readonly registerSummaryColumns: DateSummaryColumn<DispatchRegisterRow>[] = [
    { header: 'Customers', value: rows => listDistinct(rows, r => r.customerName) },
    { header: 'Packages', value: rows => sumBy(rows, r => r.totalPackages).toLocaleString('en-IN') },
    { header: 'Weight (Kg)', value: rows => sumBy(rows, r => r.totalWeight).toLocaleString('en-IN') },
  ];

  readonly pendingSummaryColumns: DateSummaryColumn<PendingDispatchRow>[] = [
    { header: 'Customers', value: rows => listDistinct(rows, r => r.customer) },
    { header: 'Total Items', value: rows => sumBy(rows, r => r.items).toLocaleString('en-IN') },
    { header: 'Total Amount', value: rows => formatCurrencyFull(sumBy(rows, r => r.amount)) },
  ];

  readonly confirmationSummaryColumns: DateSummaryColumn<DeliveryConfirmationRow>[] = [
    { header: 'Customers', value: rows => listDistinct(rows, r => r.customer) },
    { header: 'POD Confirmed', value: rows => rows.filter(r => r.podStatus === 'Confirmed').length },
  ];

  ngOnInit() {
    this.viewReport();
  }

  private buildDefaultFilters(): Filters {
    const now = new Date();
    const from = new Date(now);
    from.setDate(from.getDate() - 14);
    return { dateFrom: toDateInputValue(from), dateTo: toDateInputValue(now), status: 'all' };
  }

  resetFilters() {
    this.filters = this.buildDefaultFilters();
    this.viewReport();
  }

  viewReport() {
    this.haptic.selectionChanged();
    this.isLoading = true;

    const requested = { ...this.filters };
    const dateParams = { dateFrom: requested.dateFrom, dateTo: requested.dateTo };
    forkJoin({
      register: this.reportsService.getDispatchRegister(dateParams),
      pending: this.reportsService.getDispatchPending(dateParams),
      confirmation: this.reportsService.getDeliveryConfirmation(dateParams),
    }).subscribe(({ register, pending, confirmation }) => {
      const { dateFrom, dateTo, status } = requested;
      this.appliedFilters = requested;
      this.loadDocuments();
      this.dispatchRegisterRows = filterByField(filterByDateRange(register.map(mapDispatchRegisterRow), dateFrom, dateTo, r => r.gdnDate), status, r => r.status)
        .sort((a, b) => b.gdnDate.localeCompare(a.gdnDate));
      this.pendingDispatchRows = filterByDateRange(pending.map(mapPendingDispatchRow), dateFrom, dateTo, r => r.gdnDate);
      this.deliveryConfirmationRows = filterByDateRange(confirmation.map(mapDeliveryConfirmationRow), dateFrom, dateTo, r => r.deliveredDate);
      this.isLoading = false;
      this.lastUpdated = new Date();
    });
  }

  switchType(type: TabType) {
    this.activeType = type;
    this.haptic.selectionChanged();
    if (type === 'download') this.loadDistributors();
  }

  loadDistributors() {
    if (this.distributorOptions.length || this.isLoadingDistributors) return;
    this.isLoadingDistributors = true;
    this.distributorService.getAllDistributors().subscribe({
      next: (response: any) => {
        const list: DistributorDto[] = Array.isArray(response) ? response : (response?.data ?? []);
        this.distributorOptions = list
          .map(d => {
            const name = (d.firmName || d.companyName || d.name || 'Unnamed distributor').trim();
            return { id: Number(d.id), label: d.distributorCode ? `${name} (${d.distributorCode})` : name };
          })
          .sort((a, b) => a.label.localeCompare(b.label));
        this.isLoadingDistributors = false;
      },
      error: (err) => {
        console.error('Failed to load distributors', err);
        this.isLoadingDistributors = false;
        this.toast.present('Failed to load distributors', 'danger');
      },
    });
  }

  /** Reloads the list whenever the type, distributor or applied dates change. */
  loadDocuments() {
    this.documentsRequest?.unsubscribe(); // a slower, older answer must not replace a newer one
    this.documents = [];
    this.documentsFailed = false;
    this.isLoadingDocuments = false;
    if (!this.documentType || this.documentDistributorId === '') return;

    this.isLoadingDocuments = true;
    this.documentsRequest = this.reportsService.getDistributorDocuments({
      type: this.documentType,
      distributorId: Number(this.documentDistributorId),
      dateFrom: this.appliedFilters.dateFrom,
      dateTo: this.appliedFilters.dateTo,
    }).subscribe({
      next: documents => {
        this.documents = documents;
        this.isLoadingDocuments = false;
      },
      error: err => {
        console.error('Failed to load distributor documents', err);
        this.documentsFailed = true;
        this.isLoadingDocuments = false;
      },
    });
  }

  get documentTypeLabel(): string {
    return this.documentTypeOptions.find(o => o.value === this.documentType)?.label ?? '';
  }

  get documentDateRange(): string {
    const { dateFrom, dateTo } = this.appliedFilters;
    return dateFrom && dateTo ? `from ${formatDisplayDate(dateFrom)} to ${formatDisplayDate(dateTo)}` : '';
  }

  async downloadDocument(doc: DistributorDocument) {
    if (!this.documentType || this.downloadingDocument) return;
    this.haptic.selectionChanged();
    this.downloadingDocument = doc;
    const request$ = this.documentType === 'PI' ? this.invoiceService.downloadProformaInvoice(doc.orderId)
      : this.documentType === 'GDN' ? this.gdnService.downloadGdnPdf(doc.orderId)
        : this.invoiceService.downloadInvoicePdf(doc.orderId);
    try {
      const blob = await firstValueFrom(request$);
      // Document numbers contain "/", which a file name can't
      await this.downloadService.downloadBlob(blob, `${doc.documentNumber.replace(/[\\/]+/g, '-')}.pdf`);
    } catch (err) {
      console.error('Failed to download document', err);
      this.toast.present(`Failed to download ${doc.documentNumber}`, 'danger');
    } finally {
      this.downloadingDocument = null;
    }
  }

  statusBadgeClass(status: DispatchStatus): string {
    if (status === 'Delivered') return 'report-badge-green';
    if (status === 'In-Transit') return 'report-badge-blue';
    return 'report-badge-amber';
  }

  formatDisplayDate = formatDisplayDate;
  formatCurrencyFull = formatCurrencyFull;

  // `source` narrows the export to one date's rows (the date modal); omitted, it exports the whole active tab.
  private getExportData(source?: any[]): { headers: string[]; rows: (string | number)[][]; jsonRows: Record<string, unknown>[]; title: string } {
    if (this.activeType === 'pending') {
      const data: PendingDispatchRow[] = source ?? this.pendingDispatchRows;
      const headers = ['Challan No', 'Customer', 'Items', 'Amount', 'GDN Date', 'Ready Since (days)'];
      // The PDF font has no rupee sign, so amounts are written with "Rs."
      const rows = data.map(r => [r.challanNo, r.customer, r.items, formatCurrencyFull(r.amount).replace('₹', 'Rs.'), formatDisplayDate(r.gdnDate), r.readySinceDays]);
      const jsonRows = data.map(r => ({ 'Challan No': r.challanNo, Customer: r.customer, Items: r.items, Amount: r.amount, 'GDN Date': r.gdnDate, 'Ready Since (days)': r.readySinceDays }));
      return { headers, rows, jsonRows, title: 'Pending Dispatch' };
    }
    if (this.activeType === 'confirmation') {
      const data: DeliveryConfirmationRow[] = source ?? this.deliveryConfirmationRows;
      const headers = ['Challan No', 'Customer', 'Delivered Date', 'Received By', 'POD Status'];
      const rows = data.map(r => [r.challanNo, r.customer, formatDisplayDate(r.deliveredDate), r.receivedBy ?? '—', r.podStatus]);
      const jsonRows = data.map(r => ({ 'Challan No': r.challanNo, Customer: r.customer, 'Delivered Date': r.deliveredDate, 'Received By': r.receivedBy, 'POD Status': r.podStatus }));
      return { headers, rows, jsonRows, title: 'Delivery Confirmation' };
    }
    const data: DispatchRegisterRow[] = source ?? this.dispatchRegisterRows;
    const headers = ['GDN No', 'GDN Date', 'Customer', 'Vehicle No', 'Driver', 'Driver Mobile', 'Transport', 'Items', 'Packages', 'Weight (Kg)', 'Shipping Address', 'Status'];
    const rows = data.map(r => [
      r.gdnNumber, formatDisplayDate(r.gdnDate), r.customerName, r.vehicleNo, r.driverName, r.driverMobile,
      r.transportName, r.itemCount, r.totalPackages, r.totalWeight, r.shippingAddress, r.status,
    ]);
    const jsonRows = data.map(r => ({
      'GDN No': r.gdnNumber, 'GDN Date': r.gdnDate, Customer: r.customerName, 'Vehicle No': r.vehicleNo,
      Driver: r.driverName, 'Driver Mobile': r.driverMobile, Transport: r.transportName, Items: r.itemCount,
      Packages: r.totalPackages, 'Weight (Kg)': r.totalWeight, 'Shipping Address': r.shippingAddress, Status: r.status,
    }));
    return { headers, rows, jsonRows, title: 'Dispatch Register' };
  }

  async exportExcel() {
    const { jsonRows, title } = this.getExportData();
    await exportRowsToExcel(jsonRows, title, this.downloadService, this.toast);
  }

  async exportPdf() {
    const { headers, rows, title } = this.getExportData();
    await exportRowsToPdf(headers, rows, title, this.downloadService, this.toast);
  }

  async exportGroupExcel(group: DateGroup<unknown>) {
    const { jsonRows, title } = this.getExportData(group.rows);
    await exportRowsToExcel(jsonRows, title, this.downloadService, this.toast, group.label);
  }

  async exportGroupPdf(group: DateGroup<unknown>) {
    const { headers, rows, title } = this.getExportData(group.rows);
    await exportRowsToPdf(headers, rows, title, this.downloadService, this.toast, group.label);
  }
}
