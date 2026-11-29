import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer } from '@angular/platform-browser';
import { LegalDocsModalComponent } from '../components/legal-docs-modal/legal-docs-modal.component';
import { CompanyPaymentDetailsComponent } from '../shared/company-payment-details/company-payment-details.component';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { ToastController } from '@ionic/angular';
import { Router, ActivatedRoute } from '@angular/router';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { addIcons } from 'ionicons';
import {
  addOutline,
  arrowUpOutline, arrowDownOutline, arrowBackOutline, businessOutline, statsChartOutline,
  trendingUpOutline, checkmarkDoneOutline, chevronUpOutline, chevronDownOutline,
  chevronForwardOutline, barChartOutline, checkmarkCircleOutline, receiptOutline, walletOutline,
  analyticsOutline, folderOutline, documentAttachOutline, personCircleOutline,
  listOutline, carOutline, timeOutline, documentOutline, documentTextOutline,
  cubeOutline, appsOutline, gridOutline, cartOutline, personOutline,
  funnelOutline, calendarOutline, cashOutline, cardOutline,
  shieldCheckmarkOutline, settingsOutline, helpCircleOutline,
  searchOutline, downloadOutline, callOutline,
  closeOutline, refreshOutline, createOutline, informationCircleOutline,
  chatbubbleEllipsesOutline, cloudUploadOutline, imageOutline, phonePortraitOutline,
  storefrontOutline, peopleOutline, bagOutline, personAddOutline, pricetagOutline,
  bookOutline, swapVerticalOutline, trendingDownOutline,
  folderOpenOutline, locationOutline,
  mailOutline, chevronBackOutline,
  homeOutline, layersOutline
} from 'ionicons/icons';
import { DistributorService, DistributorOrder, DistributorStock } from '../services/distributor.service';
import { Auth } from '../services/auth';
import { LedgerService, PaymentSubmissionPayload } from '../services/accountsLedger.service';
import { HapticService } from '../services/haptic.service';
import { InvoiceService } from '../services/invoice.service';
import { DownloadService } from '../services/download.service';
import { generateLedgerStatementPdf, LedgerStatementRow } from '../shared/utils/voucher-pdf';
import { environment } from '../../environments/environment';

interface MetricCard {
  title: string;
  value: string;
  unit: string;
  icon: string;
  change: number;
  changeType: 'positive' | 'negative' | 'neutral';
  bgColor: string;
}

interface VolumeAnalyticsPeriod {
  totalTransactions: number;
  totalQuantity: number;
  averageQuantityPerTransaction: number;
  totalVolumeTons?: number;
  averageVolumeTonsPerTransaction?: number;
}

interface VolumeAnalytics {
  monthToDate: VolumeAnalyticsPeriod;
  weekToDate?: VolumeAnalyticsPeriod;
  yearToDate: VolumeAnalyticsPeriod;
  volumeByCategory: { [key: string]: number };
  volumeByRegion: { [key: string]: number };
  totalVolumeTons?: number;
  totalOrders?: number;
  totalAmount?: number;
  totalAmountMonthly?: number;
  totalAmountYearly?: number;
  collectionMonthly?: number;
  collectionYearly?: number;
  totalOutstanding?: number;
  period?: string;
}

interface PeriodMetrics {
  volMTD: string;
  volYTD: string;
  valueMTD: string;
  valueYTD: string;
  totalOrders: string;
  callMTD: string;
  callYTD: string;
}

interface Transaction {
  date: string;
  amount: string;
  txnId: string;
  status: 'Cleared' | 'In Process' | 'Pending' | 'Failed';
  type: string;
}

interface Sale {
  id: number;
  itemName: string;
  quantity: number;
  amount: number;
  date: string;
}

interface Dealer {
  id: number;
  fullName: string;
  phone: string;
  address: string;
  isActive: boolean;
  sales: Sale[];
}

interface DistributorProfile {
  id?: number;
  distributorId?: number;
  distributorCode?: string;
  distributorName?: string;
  name?: string;
  firmName?: string;
  mobileNumber?: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  district?: string;
  state?: string;
  pincode?: string;
  pinCode?: string;
  gstNumber?: string;
  panNumber?: string;
  creditLimit?: number;
  creditBalance?: number;
  accountName?: string;
  accountNumber?: string;
  ifsc?: string;
  IFSC?: string;
  bankName?: string;
  bankBranch?: string;
}

interface PriceMasterProduct {
  id: number;
  productName: string;
  quantity: number;
  price: number;
}

interface DealerLedgerTxn {
  id: string;
  date: string;
  description: string;
  reference: string;
  type: 'credit' | 'debit' | 'jv';
  debit: number;
  credit: number;
  balance: number;
  category: string;
}

@Component({
  selector: 'app-distributor-dashboard',
  templateUrl: './distributor-dashboard.page.html',
  styleUrls: ['./distributor-dashboard.page.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, IonicModule, LegalDocsModalComponent, CompanyPaymentDetailsComponent]
})
export class DistributorDashboardPage implements OnInit {
  activeTab: 'dashboard' | 'operations' = 'dashboard';
  expandedMenu: string | null = null;
  activeOperationView: string | null = null;
  fiscalYear = 'FY 2025 - 2026';
  Math = Math;

  get currentFYLabel(): string {
    const now = new Date();
    const month = now.getMonth(); // 0-based
    const year = now.getFullYear();
    const startYear = month >= 3 ? year : year - 1;
    return `FY ${startYear} - ${startYear + 1}`;
  }

  dashboardMetrics: MetricCard[] = [];
  operationsMetrics: MetricCard[] = [];

  periodData: PeriodMetrics = {
    volMTD: '0.00 MT',
    volYTD: '0.00 MT',
    valueMTD: 'Rs 0.00 L',
    valueYTD: 'Rs 0.00 L',
    totalOrders: '0',
    callMTD: '0',
    callYTD: '0'
  };

  // Payment Report Data
  totalCollections = '₹0.00';
  collectionGrowth = '—';
  get dateRange(): string {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const fmt = (d: Date) => d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' });
    return `${fmt(start)} – ${fmt(end)}`;
  }
  paymentFilter = 'all';

  transactions: Transaction[] = [];

  // Account Services Data
  distributorName = '';
  distributorUsername: string | null = null;
  distributorRole: string | null = null;
  distributorId: number | null = null;
  distributorProfile: DistributorProfile | null = null;
  isLoadingProfile = false;

  showAddPaymentModal = false;
  showPaymentDatePicker = false;
  isSubmittingPayment = false;
  receiptFile: File | null = null;
  receiptFileName = '';
  paymentForm = {
    date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0],
    balanceType: 'credit' as 'credit' | 'debit',
    reference: '',
    amount: '',
    description: '',
    paymentMethod: '' as '' | 'rtgs' | 'neft' | 'cheque' | 'imps' | 'upi',
    utrNumber: '',
    bankName: '',
    chequeNumber: '',
    transactionNumber: '',
    notes: ''
  };
  paymentMethods = [
    { value: 'rtgs', label: 'RTGS', icon: 'business-outline' },
    { value: 'neft', label: 'NEFT', icon: 'document-outline' },
    { value: 'cheque', label: 'Cheque', icon: 'document-text-outline' },
    { value: 'imps', label: 'IMPS', icon: 'phone-portrait-outline' },
    { value: 'upi', label: 'UPI', icon: 'wallet-outline' },
  ];

  // Orders Data
  orders: DistributorOrder[] = [];
  expandedOrderId: number | null = null;
  isLoadingOrders = false;
  pendingOrdersCount = 0;
  dispatchedCount = 0;
  deliveredCount = 0;
  dispatchReportCounts: { pending: number; dispatched: number; delivered: number } | null = null;

  // Analytics
  selectedPeriod: 'today' | 'month' | 'year' = 'month';
  isLoadingAnalytics = false;
  isLoadingVolumeAnalytics = false;
  distributorAnalytics: { totalOrders: number; totalAmount: number; totalOutstanding?: number } | null = null;
  totalOutstanding = 0;
  volumeAnalytics: VolumeAnalytics | null = null;
  collectionAnalytics: { collectionMonthly: number; collectionYearly: number } | null = null;

  // Payment Collections
  paymentCollections: any[] = [];
  isLoadingPaymentCollections = false;
  totalCollectionAmount = 0;

  // Dealer Management
  dealers: Dealer[] = [];
  showAddDealerModal = false;
  dealerForm = { fullName: '', phone: '', address: '' };
  expandedDealerId: number | null = null;
  inlineSaleForm: { [dealerId: number]: { product: string; amount: string } } = {};
  isLoadingDealers = false;

  // Dealer Orders / Billing
  allDealerOrders: any[] = [];
  isLoadingDealerOrders = false;
  dealerOrdersSearch = '';
  selectedBillingDealer: any | null = null;
  dealerSales: any[] = [];
  isLoadingDealerSales = false;
  dealerPlacedOrders: any[] = [];
  isLoadingDealerPlacedOrders = false;

  // Dealer Orders (read-only order history, separate from Dealer Billing)
  distributorDealerOrders: any[] = [];
  isLoadingDistributorDealerOrders = false;
  selectedOrderHistoryDealer: any | null = null;
  dealerOrderHistorySearch = '';

  // Price Master
  selectedPriceMasterDealer: Dealer | null = null;
  dealerProducts: { [dealerId: number]: PriceMasterProduct[] } = {};
  isLoadingDealerProducts: { [dealerId: number]: boolean } = {};
  priceMasterRows: { productName: string; sku: string; quantity: number | null; price: number | null }[] = [{ productName: '', sku: '', quantity: null, price: null }];
  finishedProductsList: { id: number; name: string; sku: string }[] = [];
  isLoadingFinishedProducts = false;

  // Dealer Ledger
  selectedLedgerDealer: Dealer | null = null;
  isDealerLedgerSelectorOpen = false;
  dealerLedgerSearch = '';
  dealerLedgerTxnSearch = '';
  dealerLedgerStartDate = '';
  dealerLedgerEndDate = '';
  dealerLedgerSortField: 'date' | 'debit' | 'credit' | 'balance' = 'date';
  dealerLedgerSortDir: 'asc' | 'desc' = 'desc';
  dealerLedgerCurrentPage = 1;
  dealerLedgerRowsPerPage = 10;
  dealerLedgerRowsOptions = [5, 10, 25, 50];
  isDealerLedgerDateOpen = false;
  isLoadingLedger = false;
  dealerLedgerTxnsData: DealerLedgerTxn[] = [];
  dealerLedgerTotalRecords = 0;
  dealerLedgerSummaryData = { totalDebits: 0, totalCredits: 0, netBalance: 0, closingBalance: 0, transactionCount: 0 };
  isLedgerEntryOpen = false;
  isSubmittingLedgerEntry = false;
  ledgerEntryForm = { description: '', type: 'CREDIT', amount: null as number | null, category: 'Payment', date: new Date().toISOString().split('T')[0] };
  ledgerEntryCategories = ['Payment', 'Purchase', 'Journal', 'Return', 'Adjustment'];
  ledgerEntryTypes = ['CREDIT', 'DEBIT', 'JV'];

  private haptic = inject(HapticService);

  // Stock
  distributorStock: DistributorStock | null = null;
  isLoadingStock = false;

  // Copy of Invoice
  invoiceList: DistributorOrder[] = [];
  filteredInvoiceList: DistributorOrder[] = [];
  isLoadingInvoices = false;
  invoiceSearchQuery = '';
  downloadingInvoiceId: number | null = null;

  // Account Statement
  accountStatementBalance = 0;
  accountStatementDate = '';
  accountStatementTxns: any[] = [];
  isLoadingAccountStatement = false;

  showPdfModal = false;
  pdfModalTitle = '';
  legalDocType: 'privacy' | 'terms' = 'privacy';

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private distributorService: DistributorService,
    private auth: Auth,
    private ledgerService: LedgerService,
    private toastController: ToastController,
    private http: HttpClient,
    private readonly sanitizer: DomSanitizer,
    private invoiceService: InvoiceService,
    private downloadService: DownloadService
  ) {
    addIcons({
      'add-outline': addOutline,
      'arrow-up-outline': arrowUpOutline,
      'arrow-down-outline': arrowDownOutline,
      'arrow-back-outline': arrowBackOutline,
      'business-outline': businessOutline,
      'stats-chart-outline': statsChartOutline,
      'trending-up-outline': trendingUpOutline,
      'checkmark-done-outline': checkmarkDoneOutline,
      'chevron-up-outline': chevronUpOutline,
      'chevron-down-outline': chevronDownOutline,
      'chevron-forward-outline': chevronForwardOutline,
      'bar-chart-outline': barChartOutline,
      'checkmark-circle-outline': checkmarkCircleOutline,
      'receipt-outline': receiptOutline,
      'wallet-outline': walletOutline,
      'analytics-outline': analyticsOutline,
      'folder-outline': folderOutline,
      'document-attach-outline': documentAttachOutline,
      'person-circle-outline': personCircleOutline,
      'list-outline': listOutline,
      'car-outline': carOutline,
      'time-outline': timeOutline,
      'document-outline': documentOutline,
      'document-text-outline': documentTextOutline,
      'cube-outline': cubeOutline,
      'apps-outline': appsOutline,
      'grid-outline': gridOutline,
      'cart-outline': cartOutline,
      'person-outline': personOutline,
      'funnel-outline': funnelOutline,
      'calendar-outline': calendarOutline,
      'cash-outline': cashOutline,
      'card-outline': cardOutline,
      'shield-checkmark-outline': shieldCheckmarkOutline,
      'settings-outline': settingsOutline,
      'help-circle-outline': helpCircleOutline,
      'search-outline': searchOutline,
      'download-outline': downloadOutline,
      'call-outline': callOutline,
      'close-outline': closeOutline,
      'refresh-outline': refreshOutline,
      'create-outline': createOutline,
      'information-circle-outline': informationCircleOutline,
      'chatbubble-ellipses-outline': chatbubbleEllipsesOutline,
      'cloud-upload-outline': cloudUploadOutline,
      'image-outline': imageOutline,
      'phone-portrait-outline': phonePortraitOutline,
      'storefront-outline': storefrontOutline,
      'people-outline': peopleOutline,
      'bag-outline': bagOutline,
      'person-add-outline': personAddOutline,
      'pricetag-outline': pricetagOutline,
      'book-outline': bookOutline,
      'swap-vertical-outline': swapVerticalOutline,
      'trending-down-outline': trendingDownOutline,
      'folder-open-outline': folderOpenOutline,
      'location-outline': locationOutline,
      'mail-outline': mailOutline,
      'chevron-back-outline': chevronBackOutline,
      'home-outline': homeOutline,
      'layers-outline': layersOutline
    });
  }

  openLegalDoc(type: 'privacy' | 'terms', title: string): void {
    this.legalDocType = type;
    this.pdfModalTitle = title;
    this.showPdfModal = true;
  }

  closePdfModal(): void {
    this.showPdfModal = false;
  }

  ngOnInit() {
    this.initializeMetrics();
    this.getDistributorId();
    this.loadAccountStatement();
    this.loadDistributorProfile();
    this.loadOrders();
    this.loadDealers();
    this.loadDistributorAnalytics();
    this.loadVolumeAnalytics();
    this.loadCollectionAnalytics();
    this.loadDispatchReport();
    const view = this.route.snapshot.queryParams['view'];
    if (view) {
      setTimeout(() => {
        if (view === 'add-dealer') {
          this.openAddDealerModal();
        } else {
          this.openOperationView(view);
        }
      }, 600);
    }
  }

  getDistributorId() {
    this.distributorId = this.auth.getUserId();
    this.distributorUsername = this.auth.getUsername();
    this.distributorRole = this.auth.getRoleType();
    console.log('Dashboard - Distributor ID:', this.distributorId);
  }

  loadDistributorProfile(): void {
    if (!this.distributorId) return;
    this.isLoadingProfile = true;
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    this.http.get<any>(`${environment.apiUrl}/distributors/${this.distributorId}`, { headers }).subscribe({
      next: (res) => {
        this.distributorProfile = res?.data ?? res;
        const resolvedName = this.distributorProfile?.distributorName
          ?? this.distributorProfile?.name
          ?? this.distributorProfile?.firmName;
        if (resolvedName) {
          this.distributorName = resolvedName;
        }
        this.isLoadingProfile = false;
      },
      error: (err) => {
        console.error('Failed to load distributor profile:', err);
        this.isLoadingProfile = false;
      }
    });
  }

  loadOrders() {
    if (!this.distributorId) {
      console.warn('Distributor ID not available for loading orders');
      return;
    }

    this.isLoadingOrders = true;
    this.distributorService.getDistributorOrders(this.distributorId).subscribe({
      next: (response) => {
        const visibleOrders = (response.data || []);

        this.orders = visibleOrders.sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        this.pendingOrdersCount = this.orders.filter(o => o.status?.toUpperCase() === 'PENDING').length;
        this.dispatchedCount = this.orders.filter(o => o.status?.toUpperCase() === 'DISPATCHED').length;
        this.deliveredCount = this.orders.filter(o => ['DELIVERED', 'COMPLETED'].includes(o.status?.toUpperCase() ?? '')).length;
        this.isLoadingOrders = false;
        console.log('📋 Orders loaded (excluding ACTIVE):', this.orders.length, '(filtered from', response.data?.length, 'total)');
        
        // Log order statuses for debugging
        this.orders.forEach(o => {
          console.log('   - Order ID:', o.id, 'Status:', o.status, 'Created:', o.createdAt);
        });
      },
      error: (error) => {
        console.error('Error loading orders:', error);
        this.isLoadingOrders = false;
      }
    });
  }

  initializeMetrics() {
    this.dashboardMetrics = [
      { title: 'Volume MTD', value: '0.00', unit: 'MT', icon: 'trending-up-outline', change: 0, changeType: 'neutral', bgColor: 'bg-emerald-500' },
      { title: 'Volume YTD', value: '0.00', unit: 'MT', icon: 'statistics-outline', change: 0, changeType: 'neutral', bgColor: 'bg-emerald-600' }
    ];
    this.operationsMetrics = [
      { title: 'Total Orders', value: '0', unit: '', icon: 'business-outline', change: 0, changeType: 'neutral', bgColor: 'bg-blue-500' },
      { title: 'Call Rate', value: '0.00', unit: 'L', icon: 'checkmark-done-outline', change: 0, changeType: 'neutral', bgColor: 'bg-blue-600' }
    ];
  }

  switchTab(tab: 'dashboard' | 'operations') {
    this.haptic.selectionChanged();
    this.activeTab = tab;
    this.activeOperationView = null;
    if (tab === 'dashboard') {
      this.loadPaymentCollections();
    }
  }

  goToCatalog() {
    this.haptic.medium();
    this.router.navigate(['/distributor-cart']);
  }

  goToOrderTracking() {
    this.haptic.medium();
    this.router.navigate(['/order-details']);
  }

  goToOffersNews() {
    this.haptic.medium();
    this.router.navigate(['/offers-news']);
  }

  toggleMenu(menu: string) {
    this.haptic.light();
    this.expandedMenu = this.expandedMenu === menu ? null : menu;
  }

  openOperationView(view: string) {
    this.haptic.medium();
    this.activeOperationView = view;
    if (view === 'account-services') {
      this.loadPaymentCollections();
    } else if (view === 'collections') {
      this.loadPaymentCollections();
    } else if (view === 'dealer-orders') {
      this.loadDealerOrders();
    } else if (view === 'dealer-order-history') {
      this.loadDistributorDealerOrders();
    } else if (view === 'my-stock') {
      this.loadDistributorStock();
    } else if (view === 'price-master') {
      this.loadAllDealerProductCounts();
    } else if (view === 'dispatch-report') {
      this.loadDispatchReport();
      this.loadOrders();
    } else if (view === 'copy-invoice') {
      this.loadInvoices();
    } else if (view === 'account-statement') {
      this.loadAccountStatement();
    } else if (view === 'balance-confirmation') {
      this.loadAccountStatement();
    } else if (view === 'summarized-account') {
      this.loadAccountStatement();
    } else if (view === 'pending-report') {
      this.loadOrders();
    } else if (view === 'credit-limit') {
      this.loadPaymentCollections();
    }
  }

  loadInvoices() {
    if (!this.distributorId) return;
    this.isLoadingInvoices = true;
    this.distributorService.getDistributorOrders(this.distributorId).subscribe({
      next: (response) => {
        const all: DistributorOrder[] = response.data || [];
        const excluded = ['ACTIVE', 'DISMISSED'];
        this.invoiceList = all
          .filter(o => !excluded.includes(o.status?.toUpperCase() ?? ''))
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        this.filterInvoiceList();
        this.isLoadingInvoices = false;
      },
      error: () => { this.isLoadingInvoices = false; }
    });
  }

  filterInvoiceList() {
    const q = this.invoiceSearchQuery.trim().toLowerCase();
    this.filteredInvoiceList = q
      ? this.invoiceList.filter(inv =>
          String(inv.id).includes(q) ||
          String(inv.totalCartAmount).includes(q)
        )
      : [...this.invoiceList];
  }

  downloadInvoice(order: DistributorOrder) {
    this.haptic.medium();
    this.downloadingInvoiceId = order.id;
    this.invoiceService.downloadInvoicePdf(order.id).subscribe({
      next: (blob) => {
        this.downloadingInvoiceId = null;
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Invoice-${order.id}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
        this.showToast('Invoice downloaded successfully', 'success');
      },
      error: () => {
        this.downloadingInvoiceId = null;
        this.showToast('Invoice not available for this order', 'danger');
      }
    });
  }

  isCreditType(txType: string): boolean {
    const t = (txType ?? '').toUpperCase();
    return t === 'CREDIT' || t === 'JV_CREDIT' || t === 'JV';
  }

  isDebitType(txType: string): boolean {
    const t = (txType ?? '').toUpperCase();
    return t === 'DEBIT' || t === 'JV_DEBIT';
  }

  get creditUtilized(): number {
    return this.paymentCollections
      .filter((p: any) => this.isCreditType(p.transactionType ?? ''))
      .reduce((sum: number, p: any) => sum + (p.amount ?? 0), 0);
  }

  get creditAvailable(): number {
    // If profile has explicit creditBalance, use it; otherwise creditLimit - utilized
    if (this.distributorProfile?.creditBalance != null) return this.distributorProfile.creditBalance;
    const limit = this.distributorProfile?.creditLimit ?? 0;
    return limit > 0 ? Math.max(0, limit - this.creditUtilized) : 0;
  }

  get displayCreditLimit(): number {
    // Prefer profile's creditLimit; fallback to utilized + available
    if (this.distributorProfile?.creditLimit) return this.distributorProfile.creditLimit;
    return this.creditUtilized + this.creditAvailable;
  }

  get creditUtilizationPct(): number {
    const limit = this.displayCreditLimit;
    if (!limit) return 0;
    return Math.min(100, Math.round((this.creditUtilized / limit) * 100));
  }

  get statementTotalDebits(): number {
    return this.accountStatementTxns
      .filter(t => this.isDebitType(t.transactionType ?? t.type ?? ''))
      .reduce((s: number, t: any) => s + (t.amount ?? 0), 0);
  }

  get statementTotalCredits(): number {
    return this.accountStatementTxns
      .filter(t => this.isCreditType(t.transactionType ?? t.type ?? ''))
      .reduce((s: number, t: any) => s + (t.amount ?? 0), 0);
  }

  get statementOpeningBalance(): number {
    return Math.abs(this.accountStatementBalance + this.statementTotalCredits - this.statementTotalDebits);
  }

  get pendingReportOrders(): any[] {
    const pendingStatuses = ['PENDING', 'APPROVED', 'PAYMENT_APPROVED'];
    return this.orders.filter(o => pendingStatuses.includes(o.status?.toUpperCase() ?? ''));
  }

  loadAccountStatement() {
    if (!this.distributorId) return;
    this.isLoadingAccountStatement = true;
    this.ledgerService.getPaymentHistory(this.distributorId).subscribe({
      next: (res) => {
        const data = (res as any)?.data ?? res;
        this.accountStatementBalance = data?.closingBalance ?? 0;
        const txns: any[] = Array.isArray(data?.paymentHistory) ? data.paymentHistory : [];
        this.accountStatementTxns = txns.sort((a, b) =>
          new Date(b.createdAt ?? b.date ?? 0).getTime() - new Date(a.createdAt ?? a.date ?? 0).getTime()
        );
        this.accountStatementDate = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
        this.isLoadingAccountStatement = false;
      },
      error: () => { this.isLoadingAccountStatement = false; }
    });
  }

  // Format an ISO / 'YYYY-MM-DD' date to 'DD/MM/YYYY' for the statement table.
  private formatStatementDate(raw: string): string {
    if (!raw) return '';
    const [y, m, d] = raw.split('T')[0].split('-');
    if (y && m && d) return `${d}/${m}/${y}`;
    const dt = new Date(raw);
    if (!isNaN(dt.getTime())) {
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}/${dt.getFullYear()}`;
    }
    return raw;
  }

  isDownloadingStatement = false;

  // Build a ledger-style PDF of the account statement transactions and download it.
  downloadAccountStatement(): void {
    if (this.isLoadingAccountStatement || this.isDownloadingStatement) return;
    if (this.accountStatementTxns.length === 0) {
      this.showToast('No transactions to download', 'warning');
      return;
    }
    this.isDownloadingStatement = true;
    try {
      // Oldest-first so the running balance accumulates chronologically (matches the
      // ledger convention used in accounts-master: balance = balance - debit + credit).
      const sorted = [...this.accountStatementTxns].sort((a, b) =>
        new Date(a.createdAt ?? a.date ?? 0).getTime() - new Date(b.createdAt ?? b.date ?? 0).getTime()
      );

      // Choose the opening balance so the final running balance equals the API closing balance.
      let running = this.accountStatementBalance + this.statementTotalDebits - this.statementTotalCredits;

      const rows: LedgerStatementRow[] = sorted.map((t: any) => {
        const isDebit = this.isDebitType(t.transactionType ?? t.type ?? '');
        const amount = t.amount ?? 0;
        const debit = isDebit ? amount : 0;
        const credit = isDebit ? 0 : amount;
        running = running - debit + credit;
        return {
          date: this.formatStatementDate(t.createdAt ?? t.date ?? ''),
          reference: t.reference ?? (t.id != null ? `TXN-${t.id}` : ''),
          description: t.description ?? t.narration ?? '',
          type: isDebit ? 'DEBIT' : 'CREDIT',
          debit,
          credit,
          balance: running,
        };
      });

      const p = this.distributorProfile;
      const partyName = p?.distributorName ?? p?.name ?? p?.firmName ?? this.distributorName ?? '';

      const now = new Date();
      const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
      const periodStart = `${fyStartYear}-04-01`;
      const periodEnd = now.toISOString().split('T')[0];

      const doc = generateLedgerStatementPdf(
        partyName,
        partyName,
        p?.address ?? '',
        p?.mobileNumber ?? p?.phone ?? '',
        p?.email ?? '',
        rows,
        null,
        p?.city ?? p?.district ?? '',
        p?.state ?? '',
        p?.pincode ?? p?.pinCode ?? '',
        periodStart,
        periodEnd,
      );

      const blob = doc.output('blob');
      const safeName = (partyName || 'account').replace(/[^\w]+/g, '_');
      const filename = `account-statement-${safeName}-${periodEnd}.pdf`;
      this.downloadService.downloadBlob(blob, filename)
        .then(() => { this.isDownloadingStatement = false; })
        .catch(() => { this.isDownloadingStatement = false; });
    } catch {
      this.isDownloadingStatement = false;
      this.showToast('Failed to generate statement PDF', 'danger');
    }
  }

  loadDispatchReport() {
    if (!this.distributorId) return;

    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    const url = `${environment.apiUrl}/distributors/${this.distributorId}/dispatch-report`;

    this.http.get<any>(url, { headers }).subscribe({
      next: (res) => {
        const data = res?.data ?? res ?? {};
        this.dispatchReportCounts = {
          pending: Number(data.pending ?? 0),
          dispatched: Number(data.dispatched ?? 0),
          delivered: Number(data.delivered ?? 0)
        };
      },
      error: (err) => {
        console.error('Error loading dispatch report:', err);
      }
    });
  }

  openAddPaymentModal() {
    this.haptic.medium();
    this.paymentForm.date = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0];
    this.generatePaymentReference();
    this.showAddPaymentModal = true;
  }

  closeAddPaymentModal() {
    this.haptic.light();
    this.showAddPaymentModal = false;
    this.showPaymentDatePicker = false;
    this.resetPaymentForm();
  }

  generatePaymentReference() {
    const prefix = this.paymentForm.balanceType === 'credit' ? 'CR' : 'DR';
    const randomNum = Math.floor(1000 + Math.random() * 9000);
    this.paymentForm.reference = `${prefix}-${randomNum}`;
  }

  onPaymentReceiptSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      this.receiptFile = input.files[0];
      this.receiptFileName = input.files[0].name;
    }
  }

  removePaymentReceipt() {
    this.receiptFile = null;
    this.receiptFileName = '';
  }

  submitPayment() {
    this.haptic.heavy();
    if (!this.distributorId) {
      this.showToast('Distributor account not found', 'danger');
      return;
    }

    const { date, balanceType, reference, amount, description, paymentMethod, utrNumber, bankName, chequeNumber, transactionNumber } = this.paymentForm;

    if (!date || !reference || !amount || !description) {
      this.showToast('Please fill all required fields', 'danger');
      return;
    }

    if (!paymentMethod) {
      this.showToast('Please select a transaction type (RTGS, NEFT, Cheque, IMPS or UPI)', 'danger');
      return;
    }

    if ((paymentMethod === 'rtgs' || paymentMethod === 'neft') && !utrNumber) {
      this.showToast('Please enter UTR Number', 'danger');
      return;
    }

    if (paymentMethod === 'cheque' && (!bankName || !chequeNumber)) {
      this.showToast('Please enter Bank Name and Cheque Number', 'danger');
      return;
    }

    if ((paymentMethod === 'imps' || paymentMethod === 'upi') && !transactionNumber) {
      this.showToast('Please enter Transaction Number', 'danger');
      return;
    }

    const parsedAmount = Number(amount);
    if (!parsedAmount || parsedAmount <= 0) {
      this.showToast('Please enter a valid amount', 'danger');
      return;
    }

    this.isSubmittingPayment = true;
    const mode = paymentMethod.toUpperCase() as PaymentSubmissionPayload['paymentMode'];
    const payload: PaymentSubmissionPayload = {
      distributorId: this.distributorId,
      amount: parsedAmount,
      transactionType: balanceType.toUpperCase() as 'CREDIT' | 'DEBIT',
      description: description.trim(),
      date: `${date}T00:00:00`,
      paymentMode: mode,
      // salespersonId intentionally omitted: distributor is adding their own payment
      ...(mode === 'RTGS' || mode === 'NEFT' ? { utrNumber: utrNumber.trim() } : {}),
      ...(mode === 'CHEQUE' ? { chequeNumber: chequeNumber.trim(), bankName: bankName.trim() } : {}),
      ...(mode === 'IMPS' || mode === 'UPI' ? { transactionNumber: transactionNumber.trim() } : {}),
    };

    this.ledgerService.updateBalanceDirect(payload).subscribe({
      next: (response) => {
        this.transactions.unshift({
          date: new Date(date).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric'
          }),
          amount: this.formatAmount(parsedAmount),
          txnId: reference,
          status: 'In Process',
          type: paymentMethod ? paymentMethod.toUpperCase() : balanceType.toUpperCase()
        });

        const msg = response?.message || 'Payment added for approval';
        this.showToast(msg, 'success');
        this.isSubmittingPayment = false;
        this.closeAddPaymentModal();
        this.paymentFilter = 'all';
      },
      error: (error) => {
        console.error('Error adding payment:', error);
        this.isSubmittingPayment = false;
        // Validation errors come back as { field: message, ... }; other errors as { message }.
        const body = error?.error;
        const detail = body && typeof body === 'object'
          ? (body.message || Object.values(body).filter(v => typeof v === 'string').join(', '))
          : (typeof body === 'string' ? body : '');
        this.showToast(detail || 'Failed to add payment', 'danger');
      }
    });
  }

  resetPaymentForm() {
    this.paymentForm = {
      date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0],
      balanceType: 'credit',
      reference: '',
      amount: '',
      description: '',
      paymentMethod: '',
      utrNumber: '',
      bankName: '',
      chequeNumber: '',
      transactionNumber: '',
      notes: ''
    };
    this.removePaymentReceipt();
  }

  goBackToOperations() {
    this.haptic.light();
    this.activeOperationView = null;
  }

  loadDistributorStock() {
    if (!this.distributorId) return;
    this.isLoadingStock = true;
    this.distributorStock = null;
    this.distributorService.getDistributorStock(this.distributorId).subscribe({
      next: (res) => {
        if (res.success && res.data) {
          this.distributorStock = res.data;
        }
        this.isLoadingStock = false;
      },
      error: () => { this.isLoadingStock = false; }
    });
  }

  loadDistributorAnalytics() {
    if (!this.distributorId) return;
    this.isLoadingAnalytics = true;
    const url = `${environment.apiUrl}/dashboard/distributor-orders?period=${this.selectedPeriod}&distributorId=${this.distributorId}`;
    this.http.get<any>(url).subscribe({
      next: (res) => {
        const data = res?.data ?? res ?? null;
        this.distributorAnalytics = data;
        if (data) {
          this.periodData.totalOrders = `${data.totalOrders ?? 0}`;
          if (typeof data.totalOutstanding === 'number') {
            this.totalOutstanding = data.totalOutstanding;
          }
        }
        this.isLoadingAnalytics = false;
      },
      error: () => { this.isLoadingAnalytics = false; }
    });
  }

  onAnalyticsPeriodChange() {
    this.loadDistributorAnalytics();
  }

  loadVolumeAnalytics() {
    if (!this.distributorId) {
      console.warn('ID not available for volume analytics');
      return;
    }
    this.isLoadingVolumeAnalytics = true;
    const role = this.distributorRole?.toUpperCase();
    const param = (role === 'SALES' || role === 'SALESPERSON' || role === 'SALES_PERSON')
      ? `salesPersonId=${this.distributorId}`
      : `distributorId=${this.distributorId}`;
    const url = `${environment.apiUrl}/dashboard/volume-analytics?${param}`;
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    this.http.get<VolumeAnalytics>(url, { headers }).subscribe({
      next: (res) => {
        const data = (res as any)?.data ?? res;
        this.volumeAnalytics = data;
        this.periodData.volMTD = `${data.monthToDate?.totalVolumeTons ?? 0} Tons`;
        this.periodData.volYTD = `${data.yearToDate?.totalVolumeTons ?? 0} Tons`;
        this.periodData.callMTD = `${data.monthToDate?.totalTransactions ?? 0}`;
        this.periodData.callYTD = `${data.yearToDate?.totalTransactions ?? 0}`;
        this.periodData.valueMTD = `Rs ${((data.totalAmountMonthly ?? 0) / 100000).toFixed(2)} L`;
        this.periodData.valueYTD = `Rs ${((data.totalAmountYearly ?? 0) / 100000).toFixed(2)} L`;
        if (typeof data.totalOutstanding === 'number') {
          this.totalOutstanding = data.totalOutstanding;
        }
        this.isLoadingVolumeAnalytics = false;
      },
      error: () => { this.isLoadingVolumeAnalytics = false; }
    });
  }

  loadCollectionAnalytics() {
    if (!this.distributorId) {
      console.warn('Distributor ID not available for collection analytics');
      return;
    }
    const url = `${environment.apiUrl}/accounts/collection-analytics?distributorId=${this.distributorId}`;
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    this.http.get<any>(url, { headers }).subscribe({
      next: (res) => {
        const data = res?.data ?? res;
        this.collectionAnalytics = {
          collectionMonthly: data?.collectionMonthly ?? 0,
          collectionYearly: data?.collectionYearly ?? 0
        };
      },
      error: () => {}
    });
  }

  loadPaymentCollections() {
    if (!this.distributorId) {
      console.warn('Distributor ID not available for loading payment collections');
      return;
    }

    console.log('💳 Fetching payment collections for distributorId:', this.distributorId);
    this.isLoadingPaymentCollections = true;

    this.ledgerService.getLedgerUpdatedPaymentsByDistributor(this.distributorId).subscribe({
      next: (response: any) => {
        console.log('✅ Payment Collections Fetched:', response);
        this.paymentCollections = Array.isArray(response) ? response : response?.data || [];
        this.totalCollectionAmount = this.paymentCollections.reduce((sum, payment) => sum + (payment.amount || 0), 0);
        this.totalCollections = this.formatAmount(this.totalCollectionAmount);
        this.isLoadingPaymentCollections = false;
      },
      error: (error) => {
        console.error('❌ Error Fetching Payment Collections:', error);
        this.isLoadingPaymentCollections = false;
      }
    });
  }

  get dispatchPendingCount(): number {
    if (this.dispatchReportCounts) return this.dispatchReportCounts.pending;
    return this.orders.filter(o => ['PENDING', 'APPROVED', 'PAYMENT_APPROVED'].includes(o.status?.toUpperCase() ?? '')).length;
  }

  getDispatchLabel(status: string): string {
    return status ?? 'PENDING';
  }

  getDispatchBg(status: string): string {
    const s = status?.toUpperCase();
    if (s === 'DELIVERED' || s === 'COMPLETED') return 'rgba(16,185,129,0.12)';
    if (s === 'DISPATCHED') return 'rgba(59,130,246,0.12)';
    if (s === 'APPROVED' || s === 'PAYMENT_APPROVED') return 'rgba(168,85,247,0.12)';
    return 'rgba(245,158,11,0.12)';
  }

  getDispatchColor(status: string): string {
    const s = status?.toUpperCase();
    if (s === 'DELIVERED' || s === 'COMPLETED') return '#10b981';
    if (s === 'DISPATCHED') return '#3b82f6';
    if (s === 'APPROVED' || s === 'PAYMENT_APPROVED') return '#a855f7';
    return '#f59e0b';
  }

  getDispatchIcon(status: string): string {
    const s = status?.toUpperCase();
    if (s === 'DELIVERED' || s === 'COMPLETED') return 'checkmark-circle-outline';
    if (s === 'DISPATCHED') return 'car-outline';
    if (s === 'APPROVED' || s === 'PAYMENT_APPROVED') return 'checkmark-done-outline';
    return 'time-outline';
  }

  getStatusColor(status: string): string {
    switch (status) {
      case 'Cleared': return '#10b981';
      case 'In Process': return '#f59e0b';
      case 'Pending': return '#3b82f6';
      case 'Failed': return '#ef4444';
      default: return '#64748b';
    }
  }

  getStatusBg(status: string): string {
    switch (status) {
      case 'Cleared': return 'rgba(16,185,129,0.12)';
      case 'In Process': return 'rgba(245,158,11,0.12)';
      case 'Pending': return 'rgba(59,130,246,0.12)';
      case 'Failed': return 'rgba(239,68,68,0.12)';
      default: return 'rgba(100,116,139,0.12)';
    }
  }

  toggleOrderDetails(orderId: number) {
    this.haptic.light();
    this.expandedOrderId = this.expandedOrderId === orderId ? null : orderId;
  }

  formatDate(dateString: string): string {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  formatAmount(amount: number): string {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR'
    }).format(amount);
  }

  formatOutstandingAmount(amount: number): string {
    const numericAmount = Number(amount) || 0;
    const absoluteAmount = Math.round(Math.abs(numericAmount));
    return numericAmount < 0 ? `₹-${absoluteAmount}` : `₹${absoluteAmount}`;
  }

  formatTotalOS(amount: number): string {
    const numericAmount = Number(amount) || 0;
    return numericAmount < 0 ? this.formatOutstandingAmount(numericAmount) : '₹0';
  }

  async showToast(message: string, color: 'success' | 'danger' | 'warning' = 'success') {
    const toast = await this.toastController.create({
      message,
      duration: 2500,
      color,
      position: 'top'
    });
    await toast.present();
  }

  getStatusColorClass(status: string): string {
    switch(status) {
      case 'APPROVED':
        return 'text-emerald-400 bg-emerald-400/10 border-emerald-400/30';
      case 'PAYMENT_APPROVED':
        return 'text-teal-400 bg-teal-400/10 border-teal-400/30';
      case 'DISMISSED':
        return 'text-red-400 bg-red-400/10 border-red-400/30';
      default:
        return 'text-slate-400 bg-slate-400/10 border-slate-400/30';
    }
  }

  // ─── Dealer Management ───────────────────────────────────────────

  loadDealers() {
    if (!this.distributorId) return;
    this.isLoadingDealers = true;
    this.http.get<any>(`${environment.dealersUrl}/distributor/${this.distributorId}`).subscribe({
      next: (res) => {
        const list: any[] = Array.isArray(res) ? res : (res?.dealers ?? res?.data ?? []);
        this.dealers = list.map((d: any) => ({
          id: d.id,
          fullName: d.fullName ?? d.full_name ?? d.name ?? '',
          phone: d.phone ?? '',
          address: d.address ?? '',
          isActive: d.isActive ?? d.active ?? true,
          sales: []
        }));
        this.dealers.forEach(d => {
          if (!this.inlineSaleForm[d.id]) {
            this.inlineSaleForm[d.id] = { product: '', amount: '' };
          }
        });
        this.isLoadingDealers = false;
        this.loadAllDealerSales();
      },
      error: (err) => {
        console.error('Error loading dealers:', err);
        this.isLoadingDealers = false;
      }
    });
  }

  loadAllDealerSales() {
    if (!this.distributorId) return;
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    this.http.get<any>(`${environment.dealersUrl}/distributor/${this.distributorId}`, { headers }).subscribe({
      next: (res) => {
        const dealerList: any[] = Array.isArray(res) ? res : (res?.data ?? res?.dealers ?? []);
        const salesMap: { [dealerId: number]: Sale[] } = {};
        const flatList: any[] = [];
        dealerList.forEach((dealer: any) => {
          const sales: any[] = dealer.sales ?? [];
          salesMap[dealer.id] = sales.map((s: any) => ({
            id: s.id ?? s.saleId ?? Date.now(),
            itemName: s.itemName ?? s.item_name ?? s.productName ?? '',
            quantity: s.quantity ?? 1,
            amount: s.amount ?? 0,
            date: s.date ?? ''
          }));
          sales.forEach((s: any) => flatList.push({ ...s, dealerId: dealer.id }));
        });
        this.allDealerOrders = flatList;
        this.dealers.forEach(d => { d.sales = salesMap[d.id] ?? []; });
      },
      error: (err) => console.error('Error loading dealer sales:', err)
    });
  }

  selectBillingDealer(dealer: any): void {
    this.haptic.light();
    this.selectedBillingDealer = dealer;
    this.dealerSales = [];
    this.isLoadingDealerSales = true;
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    this.http.get<any>(`${environment.apiUrl}/dealer-sales/dealer/${dealer.id}`, { headers }).subscribe({
      next: (res) => {
        const raw = Array.isArray(res) ? res : (res?.data ?? res?.sales ?? []);
        this.dealerSales = raw.map((s: any) => ({
          ...s,
          itemId: s.itemId ?? s.item_id ?? s.id ?? 0,
          _qty: 0,
          _unitPrice: s.amount ?? 0,
          amount: 0
        }));
        this.isLoadingDealerSales = false;
      },
      error: () => { this.isLoadingDealerSales = false; }
    });
    this.loadDealerPlacedOrders(dealer.id);
  }

  backToBillingList(): void {
    this.haptic.light();
    this.selectedBillingDealer = null;
    this.dealerSales = [];
    this.orderRows = [];
    this.dealerPlacedOrders = [];
  }

  // GET /dealer-sales/orders/distributor/{distributorId} — flat list of every dealer's orders,
  // grouped client-side per dealer below so the picker shows order count / total without N calls.
  loadDistributorDealerOrders(): void {
    if (!this.distributorId) return;
    this.isLoadingDistributorDealerOrders = true;
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    this.http.get<any>(`${environment.apiUrl}/dealer-sales/orders/distributor/${this.distributorId}`, { headers }).subscribe({
      next: (res) => {
        this.distributorDealerOrders = Array.isArray(res) ? res : (res?.data ?? res?.orders ?? []);
        this.isLoadingDistributorDealerOrders = false;
      },
      error: () => { this.isLoadingDistributorDealerOrders = false; }
    });
  }

  get dealerOrderHistoryGroups(): { dealer: any; orders: any[]; totalAmount: number }[] {
    const groups = new Map<number, any[]>();
    this.distributorDealerOrders.forEach(o => {
      const list = groups.get(o.dealerId) ?? [];
      list.push(o);
      groups.set(o.dealerId, list);
    });
    const rows = Array.from(groups.entries()).map(([dealerId, orders]) => {
      const dealer = this.dealers.find(d => d.id === dealerId) ?? { id: dealerId, fullName: `Dealer #${dealerId}`, phone: '', address: '', isActive: true };
      const totalAmount = orders.reduce((sum, o) => sum + (o.amount ?? 0), 0);
      return { dealer, orders, totalAmount };
    });
    const q = this.dealerOrderHistorySearch.toLowerCase().trim();
    if (!q) return rows;
    return rows.filter(r =>
      (r.dealer.fullName ?? '').toLowerCase().includes(q) ||
      (r.dealer.phone ?? '').includes(q)
    );
  }

  get selectedDealerOrders(): any[] {
    if (!this.selectedOrderHistoryDealer) return [];
    return this.distributorDealerOrders.filter(o => o.dealerId === this.selectedOrderHistoryDealer.id);
  }

  get selectedDealerOrdersTotal(): number {
    return this.selectedDealerOrders.reduce((sum, o) => sum + (o.amount ?? 0), 0);
  }

  selectOrderHistoryDealer(dealer: any): void {
    this.haptic.light();
    this.selectedOrderHistoryDealer = dealer;
  }

  backToOrderHistoryList(): void {
    this.haptic.light();
    this.selectedOrderHistoryDealer = null;
  }

  loadDealerPlacedOrders(dealerId: number): void {
    this.isLoadingDealerPlacedOrders = true;
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    this.http.get<any>(`${environment.apiUrl}/dealer-sales/orders/dealer/${dealerId}`, { headers }).subscribe({
      next: (res) => {
        this.dealerPlacedOrders = Array.isArray(res) ? res : (res?.data ?? res?.orders ?? []);
        this.isLoadingDealerPlacedOrders = false;
      },
      error: () => { this.isLoadingDealerPlacedOrders = false; }
    });
  }

  downloadDealerInvoice(order: any): void {
    if (this.downloadingInvoiceId === order.id) return;
    this.downloadingInvoiceId = order.id;
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    this.http.get(`${environment.apiUrl}/dealer-sales/orders/${order.id}/invoice/download`, {
      headers,
      responseType: 'blob'
    }).subscribe({
      next: (blob) => {
        const filename = `invoice-order-${order.id}.pdf`;
        this.downloadService.downloadBlob(blob, filename).then(() => {
          this.downloadingInvoiceId = null;
        });
      },
      error: () => {
        this.downloadingInvoiceId = null;
        this.showToast('Failed to download invoice', 'danger');
      }
    });
  }

  orderRows: { itemName: string; sku: string; quantity: number | null; amount: number | null }[] = [];
  isPlacingOrder = false;

  addOrderRow(): void {
    this.orderRows.push({ itemName: '', sku: '', quantity: 1, amount: null });
  }

  removeOrderRow(index: number): void {
    this.orderRows.splice(index, 1);
  }

  onOrderProductSelect(row: any, productName: string): void {
    row.itemName = productName;
    const found = this.finishedProductsList.find(p => p.name === productName);
    row.sku = found?.sku ?? '';
  }

  placeOrder(): void {
    if (!this.distributorId || !this.selectedBillingDealer || this.dealerSales.length === 0) return;

    // Only place lines the user actually set a quantity for — skip the 0-qty rows.
    const itemsToOrder = this.dealerSales.filter((s: any) => (s._qty ?? 0) > 0);
    if (itemsToOrder.length === 0) {
      this.showToast('Add a quantity to at least one product before placing the order', 'warning');
      return;
    }

    this.isPlacingOrder = true;
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    const today = new Date().toISOString().split('T')[0];
    const calls = itemsToOrder.map((s: any) =>
      this.http.post(
        `${environment.apiUrl}/dealer-sales/orders?distributorId=${this.distributorId}`,
        {
          dealerId: this.selectedBillingDealer.id,
          itemId: s.itemId ?? s.item_id ?? s.id ?? 0,
          sku: s.sku,
          itemName: s.itemName ?? s.item_name,
          quantity: s._qty ?? 0,
          amount: s.amount,
          date: today
        },
        { headers }
      )
    );
    Promise.all(calls.map(c => c.toPromise())).then(() => {
      this.isPlacingOrder = false;
      this.showToast('Order placed successfully', 'success');
      this.selectBillingDealer(this.selectedBillingDealer);
    }).catch((err: any) => {
      this.isPlacingOrder = false;
      const msg = err?.error?.error || err?.error?.message || 'Failed to place order';
      this.showToast(msg, 'danger');
    });
  }

  get dealerSalesTotal(): number {
    return this.dealerSales.reduce((sum, s) => sum + (s.amount ?? 0), 0);
  }

  loadDealerOrders(): void {
    if (!this.distributorId) return;
    this.isLoadingDealerOrders = true;
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    this.http.get<any>(`${environment.dealersUrl}/distributor/${this.distributorId}`, { headers }).subscribe({
      next: (res) => {
        this.allDealerOrders = Array.isArray(res) ? res : (res?.data ?? res?.dealers ?? []);
        this.isLoadingDealerOrders = false;
      },
      error: () => { this.isLoadingDealerOrders = false; }
    });
  }

  get filteredDealerOrders(): any[] {
    const q = this.dealerOrdersSearch.toLowerCase().trim();
    if (!q) return this.dealers;
    return this.dealers.filter(d =>
      (d.fullName ?? '').toLowerCase().includes(q) ||
      (d.phone ?? '').includes(q) ||
      (d.address ?? '').toLowerCase().includes(q)
    );
  }

  getDealerName(dealerId: number): string {
    return this.dealers.find(d => d.id === dealerId)?.fullName ?? `Dealer #${dealerId}`;
  }

  getTotalDealerOrdersAmount(): number {
    return this.filteredDealerOrders.reduce((sum, o) => sum + (o.amount ?? 0), 0);
  }

  openAddDealerModal() {
    this.haptic.medium();
    this.showAddDealerModal = true;
  }

  closeAddDealerModal() {
    this.haptic.light();
    this.showAddDealerModal = false;
    this.dealerForm = { fullName: '', phone: '', address: '' };
  }

  submitDealer() {
    this.haptic.heavy();
    const { fullName, phone, address } = this.dealerForm;
    if (!fullName.trim()) { this.showToast('Please enter dealer full name', 'danger'); return; }
    if (!phone.trim()) { this.showToast('Please enter phone number', 'danger'); return; }
    
    // Validate phone number: must be exactly 10 digits
    const phoneDigits = phone.trim().replace(/\D/g, '');
    if (phoneDigits.length !== 10) { 
      this.showToast('Phone must be a valid 10-digit Indian mobile number', 'danger'); 
      return; 
    }
    
    if (!address.trim()) { this.showToast('Please enter address', 'danger'); return; }
    
    const token = this.auth.getToken();
    const headers = new HttpHeaders({
      ...(token ? { 'Authorization': `Bearer ${token}` } : {})
    });
    
    this.http.post<{ dealer?: any; data?: any; [key: string]: any }>(
      `${environment.dealersUrl}`,
      {
        fullName: fullName.trim(),
        phone: phoneDigits,
        address: address.trim(),
        openingBalance: 0
      },
      { 
        params: { distributorId: String(this.distributorId) },
        headers: headers 
      }
    ).subscribe({
      next: (res) => {
        const d = res?.['dealer'] ?? res?.['data'] ?? res;
        const newDealer: Dealer = {
          id: d?.id ?? Date.now(),
          fullName: d?.fullName ?? d?.full_name ?? fullName.trim(),
          phone: d?.phone ?? phone.trim(),
          address: d?.address ?? address.trim(),
          isActive: d?.isActive ?? true,
          sales: []
        };
        this.dealers.unshift(newDealer);
        this.inlineSaleForm[newDealer.id] = { product: '', amount: '' };
        this.showToast('Dealer is created', 'success');
        this.closeAddDealerModal();
      },
      error: (err) => {
        const msg = err?.error?.message ?? err?.error?.error ?? 'Failed to add dealer. Please try again.';
        this.showToast(msg, 'danger');
        console.error('Error adding dealer:', err);
      }
    });
  }

  toggleDealerAccordion(dealerId: number) {
    this.haptic.light();
    if (this.expandedDealerId === dealerId) {
      this.expandedDealerId = null;
    } else {
      this.expandedDealerId = dealerId;
      if (!this.inlineSaleForm[dealerId]) {
        this.inlineSaleForm[dealerId] = { product: '', amount: '' };
      }
    }
  }

  addInlineSale(dealer: Dealer) {
    this.haptic.heavy();
    const form = this.inlineSaleForm[dealer.id];
    if (!form) return;
    if (!form.product.trim()) { this.showToast('Please enter product name', 'danger'); return; }
    if (!form.amount || Number(form.amount) <= 0) { this.showToast('Please enter a valid amount', 'danger'); return; }
    const payload = {
      dealerId: dealer.id,
      itemName: form.product.trim(),
      quantity: 1,
      amount: Number(form.amount),
      date: new Date().toISOString().split('T')[0]
    };
    this.http.post<any>(`${environment.apiUrl}/dealer-sales`, payload, { params: { distributorId: String(this.distributorId ?? this.auth.getUserId()) } }).subscribe({
      next: (res) => {
        const saved = res?.data ?? res;
        const newSale: Sale = {
          id: saved?.id ?? Date.now(),
          itemName: payload.itemName,
          quantity: 1,
          amount: payload.amount,
          date: payload.date
        };
        dealer.sales.unshift(newSale);
        this.inlineSaleForm[dealer.id] = { product: '', amount: '' };
        this.showToast('Sale added', 'success');
      },
      error: (err) => {
        const msg = err?.error?.message ?? 'Failed to add sale. Please try again.';
        this.showToast(msg, 'danger');
        console.error('Error adding sale:', err);
      }
    });
  }

  dealerTotalSales(dealer: Dealer): number {
    return dealer.sales.reduce((sum, s) => sum + s.amount, 0);
  }

  selectPriceMasterDealer(dealer: Dealer) {
    this.haptic.light();
    this.selectedPriceMasterDealer = dealer;
    this.dealerProducts[dealer.id] = [];
    this.priceMasterRows = [{ productName: '', sku: '', quantity: null, price: null }];
    this.loadFinishedProducts();
    this.loadDealerProducts(dealer.id);
  }

  loadAllDealerProductCounts() {
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    this.dealers.forEach(dealer => {
      if (this.dealerProducts[dealer.id] !== undefined) return; // already loaded
      this.http.get<any>(`${environment.apiUrl}/dealer-sales/dealer/${dealer.id}`, { headers }).subscribe({
        next: (res) => {
          const raw = Array.isArray(res) ? res : (res?.data ?? res?.sales ?? []);
          this.dealerProducts[dealer.id] = raw.map((s: any) => ({
            id: s.id,
            productName: s.itemName ?? s.item_name ?? s.productName ?? '—',
            quantity: s.quantity ?? 0,
            price: s.amount ?? s.price ?? 0
          }));
        },
        error: () => { this.dealerProducts[dealer.id] = []; }
      });
    });
  }

  loadDealerProducts(dealerId: number) {
    this.isLoadingDealerProducts[dealerId] = true;
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    this.http.get<any>(`${environment.apiUrl}/dealer-sales/dealer/${dealerId}`, { headers }).subscribe({
      next: (res) => {
        const raw = Array.isArray(res) ? res : (res?.data ?? res?.sales ?? []);
        this.dealerProducts[dealerId] = raw.map((s: any) => ({
          id: s.id,
          productName: s.itemName ?? s.item_name ?? s.productName ?? '—',
          quantity: s.quantity ?? 0,
          price: s.amount ?? s.price ?? 0
        }));
        this.isLoadingDealerProducts[dealerId] = false;
      },
      error: () => { this.isLoadingDealerProducts[dealerId] = false; }
    });
  }

  loadFinishedProducts() {
    if (this.finishedProductsList.length > 0) return;
    this.isLoadingFinishedProducts = true;
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    this.http.get<any[]>(`${environment.productsUrl}/finished-products`, { headers }).subscribe({
      next: (products) => {
        this.finishedProductsList = (products || []).map(p => ({
          id: p.id,
          name: p.name ?? p.productName ?? '',
          sku: p.sku ?? p.itemSku ?? p.skuCode ?? ''
        }));
        this.isLoadingFinishedProducts = false;
      },
      error: () => { this.isLoadingFinishedProducts = false; }
    });
  }

  onPriceMasterProductSelect(row: any, productName: string) {
    row.productName = productName;
    const found = this.finishedProductsList.find(p => p.name === productName);
    row.sku = found?.sku ?? '';
  }

  backToPriceMasterList() {
    this.haptic.light();
    this.selectedPriceMasterDealer = null;
    this.priceMasterRows = [{ productName: '', sku: '', quantity: null, price: null }];
  }

  addPriceMasterRow() {
    this.priceMasterRows.push({ productName: '', sku: '', quantity: null, price: null });
  }

  removePriceMasterRow(index: number) {
    if (this.priceMasterRows.length === 1) {
      this.priceMasterRows = [{ productName: '', sku: '', quantity: null, price: null }];
    } else {
      this.priceMasterRows.splice(index, 1);
    }
  }

  saveAllPriceMasterProducts() {
    if (!this.selectedPriceMasterDealer) return;
    const validRows = this.priceMasterRows.filter(r => r.productName?.trim() && r.price);
    if (validRows.length === 0) { this.showToast('Please fill at least one product with a price', 'danger'); return; }
    const dealerId = this.selectedPriceMasterDealer.id;
    const today = new Date().toISOString().split('T')[0];
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    const requests = validRows.map(r =>
      this.http.post<any>(
        `${environment.apiUrl}/dealer-sales`,
        {
          dealerId,
          itemName: r.productName.trim(),
          sku: r.sku ?? '',
          amount: r.price,
          date: today
        },
        { headers, params: { distributorId: String(this.distributorId ?? this.auth.getUserId()) } }
      )
    );
    Promise.all(requests.map(req => req.toPromise().catch(e => e))).then(results => {
      const failed = results.filter(r => r instanceof Error || r?.status >= 400).length;
      const saved = validRows.length - failed;
      if (saved > 0) {
        const successResults = results.filter(r => !(r instanceof Error) && r?.status < 400);
        const newProducts: PriceMasterProduct[] = successResults.map((r: any, i: number) => ({
          id: r?.id ?? r?.data?.id ?? (Date.now() + i),
          productName: r?.itemName ?? r?.data?.itemName ?? validRows[i].productName.trim(),
          quantity: r?.quantity ?? r?.data?.quantity ?? 0,
          price: r?.amount ?? r?.data?.amount ?? r?.price ?? r?.data?.price ?? validRows[i].price!
        }));
        this.dealerProducts[dealerId] = [...newProducts, ...(this.dealerProducts[dealerId] ?? [])];
        this.priceMasterRows = [{ productName: '', sku: '', quantity: null, price: null }];
        this.showToast(`${saved} pricing${saved > 1 ? 's' : ''} added successfully`, 'success');
      }
      if (failed > 0) this.showToast(`${failed} item${failed > 1 ? 's' : ''} failed to save`, 'danger');
    });
  }

  removePriceMasterProduct(dealerId: number, productId: number) {
    const headers = new HttpHeaders({ Authorization: `Bearer ${this.auth.getToken()}` });
    const params = { distributorId: String(this.distributorId ?? this.auth.getUserId()) };
    this.http.delete(`${environment.apiUrl}/dealer-sales/${productId}`, { headers, params }).subscribe({
      next: () => {
        this.dealerProducts[dealerId] = (this.dealerProducts[dealerId] ?? []).filter(p => p.id !== productId);
        this.showToast('Product removed', 'success');
      },
      error: () => this.showToast('Failed to remove product', 'danger')
    });
  }

  // ── Dealer Ledger ───────────────────────────────────────────────
  get filteredLedgerDealers(): Dealer[] {
    const q = this.dealerLedgerSearch.toLowerCase();
    return q ? this.dealers.filter(d => d.fullName.toLowerCase().includes(q)) : this.dealers;
  }

  selectLedgerDealer(dealer: Dealer) {
    this.haptic.light();
    this.selectedLedgerDealer = dealer;
    this.isDealerLedgerSelectorOpen = false;
    this.dealerLedgerCurrentPage = 1;
    this.dealerLedgerTxnSearch = '';
    this.dealerLedgerStartDate = '';
    this.dealerLedgerEndDate = '';
    this.dealerLedgerTxnsData = [];
    this.dealerLedgerSummaryData = { totalDebits: 0, totalCredits: 0, netBalance: 0, closingBalance: 0, transactionCount: 0 };
    this.loadDealerLedger();
    this.loadDealerLedgerSummary();
  }

  loadDealerLedger() {
    if (!this.selectedLedgerDealer) return;
    const page = this.dealerLedgerCurrentPage - 1; // API is 0-indexed
    const size = this.dealerLedgerRowsPerPage;
    console.log('loadDealerLedger — dealerId:', this.selectedLedgerDealer.id, 'type:', typeof this.selectedLedgerDealer.id);
    this.isLoadingLedger = true;
    this.http.get<any>(`${environment.dealerLedgerUrl}/by-distributor`, {
      params: { dealerId: String(this.selectedLedgerDealer.id), page: String(page), size: String(size), distributorId: String(this.distributorId ?? this.auth.getUserId()) }
    }).subscribe({
      next: (res) => {
        const list: any[] = Array.isArray(res) ? res : (res?.content ?? res?.data ?? res?.transactions ?? []);
        this.dealerLedgerTxnsData = list.map((t: any) => {
          const rawType: string = (t.type ?? '').toUpperCase();
          const isCredit = rawType === 'CREDIT';
          const isDebit = rawType === 'DEBIT';
          return {
            id: String(t.id ?? t.transactionId ?? ''),
            date: t.date ?? '',
            description: t.description ?? '',
            reference: t.reference ?? '',
            type: isCredit ? 'credit' : isDebit ? 'debit' : 'jv',
            debit: t.debit ?? (isDebit ? (t.amount ?? 0) : 0),
            credit: t.credit ?? (isCredit ? (t.amount ?? 0) : 0),
            balance: t.balance ?? t.runningBalance ?? 0,
            category: t.category ?? ''
          } as DealerLedgerTxn;
        });
        this.dealerLedgerTotalRecords = res?.totalElements ?? res?.total ?? res?.totalRecords ?? list.length;
        this.isLoadingLedger = false;
      },
      error: (err) => {
        console.error('Error loading dealer ledger:', err);
        const msg = err?.error?.message ?? err?.error?.error ?? `Ledger error (${err?.status})`;
        this.showToast(msg, 'danger');
        this.isLoadingLedger = false;
      }
    });
  }

  loadDealerLedgerSummary() {
    if (!this.selectedLedgerDealer) return;
    console.log('loadDealerLedgerSummary — dealerId:', this.selectedLedgerDealer.id, 'type:', typeof this.selectedLedgerDealer.id);
    this.http.get<any>(`${environment.dealerLedgerUrl}/summary/by-distributor`, {
      params: { dealerId: String(this.selectedLedgerDealer.id), distributorId: String(this.distributorId ?? this.auth.getUserId()) }
    }).subscribe({
      next: (res) => {
        this.dealerLedgerSummaryData = {
          totalDebits: res?.totalDebits ?? res?.totalDebit ?? 0,
          totalCredits: res?.totalCredits ?? res?.totalCredit ?? 0,
          netBalance: res?.netBalance ?? 0,
          closingBalance: res?.closingBalance ?? res?.balance ?? 0,
          transactionCount: res?.transactionCount ?? res?.count ?? 0
        };
      },
      error: (err) => {
        console.error('Error loading ledger summary:', err);
        const msg = err?.error?.message ?? err?.error?.error ?? `Summary error (${err?.status})`;
        this.showToast(msg, 'danger');
      }
    });
  }

  submitLedgerEntry() {
    if (!this.selectedLedgerDealer) return;
    const { description, type, amount, category, date } = this.ledgerEntryForm;
    if (!description.trim()) { this.showToast('Please enter description', 'danger'); return; }
    if (!amount || amount <= 0) { this.showToast('Please enter a valid amount', 'danger'); return; }
    this.isSubmittingLedgerEntry = true;
    const autoRef = `${type.charAt(0)}-${this.selectedLedgerDealer.id}-${Date.now()}`;
    const payload = {
      dealerId: this.selectedLedgerDealer.id,
      distributorId: this.distributorId ?? this.auth.getUserId(),
      date,
      description: description.trim(),
      reference: autoRef,
      type,
      amount,
      category
    };
    this.http.post<any>(`${environment.dealerLedgerUrl}`, payload).subscribe({
      next: () => {
        this.showToast('Ledger entry added', 'success');
        this.isSubmittingLedgerEntry = false;
        this.isLedgerEntryOpen = false;
        this.ledgerEntryForm = { description: '', type: 'CREDIT', amount: null, category: 'Payment', date: new Date().toISOString().split('T')[0] };
        this.loadDealerLedger();
        this.loadDealerLedgerSummary();
      },
      error: (err) => {
        const msg = err?.error?.message ?? 'Failed to add entry. Please try again.';
        this.showToast(msg, 'danger');
        this.isSubmittingLedgerEntry = false;
        console.error('Error submitting ledger entry:', err);
      }
    });
  }

  get dealerLedgerTxns(): DealerLedgerTxn[] {
    let txns = [...this.dealerLedgerTxnsData];
    const q = this.dealerLedgerTxnSearch.toLowerCase();
    if (q) txns = txns.filter(t => t.description.toLowerCase().includes(q) || t.reference.toLowerCase().includes(q));
    if (this.dealerLedgerStartDate) txns = txns.filter(t => t.date >= this.dealerLedgerStartDate);
    if (this.dealerLedgerEndDate) txns = txns.filter(t => t.date <= this.dealerLedgerEndDate);
    txns.sort((a, b) => {
      let va: any = a[this.dealerLedgerSortField], vb: any = b[this.dealerLedgerSortField];
      if (this.dealerLedgerSortField === 'date') { va = va ?? ''; vb = vb ?? ''; }
      return this.dealerLedgerSortDir === 'asc' ? (va > vb ? 1 : -1) : (va < vb ? 1 : -1);
    });
    return txns;
  }

  get dealerLedgerPaginated(): DealerLedgerTxn[] {
    return this.dealerLedgerTxns; // server-side pagination; API returns current page only
  }

  get dealerLedgerTotalPages(): number {
    return Math.max(1, Math.ceil(this.dealerLedgerTotalRecords / this.dealerLedgerRowsPerPage));
  }

  get dealerLedgerSummary() {
    return this.dealerLedgerSummaryData;
  }

  sortDealerLedger(field: 'date' | 'debit' | 'credit' | 'balance') {
    if (this.dealerLedgerSortField === field) {
      this.dealerLedgerSortDir = this.dealerLedgerSortDir === 'asc' ? 'desc' : 'asc';
    } else {
      this.dealerLedgerSortField = field;
      this.dealerLedgerSortDir = 'desc';
    }
    this.dealerLedgerCurrentPage = 1;
    this.loadDealerLedger();
  }

  changeDealerLedgerPage(delta: number) {
    const newPage = Math.max(1, Math.min(this.dealerLedgerTotalPages, this.dealerLedgerCurrentPage + delta));
    if (newPage !== this.dealerLedgerCurrentPage) {
      this.dealerLedgerCurrentPage = newPage;
      this.loadDealerLedger();
    }
  }

  formatLedgerCurrency(val: number): string {
    return '₹' + val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  formatLedgerDate(d: string): string {
    if (!d) return '—';
    return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  getLedgerTxnConfig(type: string): { label: string; icon: string; className: string } {
    switch (type) {
      case 'credit': return { label: 'Credit', icon: 'arrow-up-outline', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
      case 'debit':  return { label: 'Debit',  icon: 'arrow-down-outline', className: 'bg-red-50 text-red-700 border-red-200' };
      default:       return { label: 'JV',     icon: 'swap-vertical-outline', className: 'bg-blue-50 text-blue-700 border-blue-200' };
    }
  }

  exportDealerLedger() {
    if (!this.selectedLedgerDealer) return;
    
    this.ledgerService.downloadDealerLedgerPdf(this.selectedLedgerDealer.id).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ledger_${this.selectedLedgerDealer?.fullName.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
      },
      error: (error) => {
        console.error('Error downloading ledger PDF:', error);
        this.showToast('Failed to download ledger report', 'danger');
      }
    });
  }
}
