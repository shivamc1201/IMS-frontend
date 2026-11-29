import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonIcon } from '@ionic/angular/standalone';
import { Capacitor } from '@capacitor/core';
import { addIcons } from 'ionicons';
import { businessOutline, chevronDownOutline, chevronUpOutline, copyOutline } from 'ionicons/icons';
import { Toast } from '../../services/toast';
import { HapticService } from '../../services/haptic.service';

/**
 * The company's own bank account, which distributors pay into.
 * It must match "Company's Bank Details" printed on the PI and Invoice
 * (backend templates proforma-invoice.html and invoice.html). Change all of them together.
 */
const COMPANY_BANK_ACCOUNT = [
  { label: 'A/c Holder Name', value: 'NECTAR ORIGIN PRIVATE LIMITED', copy: true },
  { label: 'Bank Name', value: 'State Bank of India', copy: false },
  { label: 'Account No.', value: '00000042894533595', copy: true },
  { label: 'Branch', value: 'COLGONG (02929)', copy: false },
  { label: 'IFSC Code', value: 'SBIN0002929', copy: true },
];

/** "Company Payment Details" block of the distributor and salesperson dashboards. Shown in the app only. */
@Component({
  selector: 'app-company-payment-details',
  standalone: true,
  imports: [CommonModule, IonIcon],
  template: `
    <div *ngIf="isAppView" class="cpd">
      <button type="button" class="cpd-header" [attr.aria-expanded]="isOpen" (click)="toggle()">
        <span class="cpd-icon"><ion-icon name="business-outline"></ion-icon></span>
        <span class="cpd-title">
          <span class="cpd-name">Company Payment Details</span>
          <span class="cpd-hint">Company bank account for payments</span>
        </span>
        <ion-icon [name]="isOpen ? 'chevron-up-outline' : 'chevron-down-outline'" class="cpd-chevron"></ion-icon>
      </button>

      <div *ngIf="isOpen" class="cpd-body">
        <p class="cpd-note">Make your bank payment to this account.</p>
        <div *ngFor="let row of account" class="cpd-row">
          <div class="cpd-field">
            <span class="cpd-label">{{ row.label }}</span>
            <span class="cpd-value">{{ row.value }}</span>
          </div>
          <button *ngIf="row.copy" type="button" class="cpd-copy"
                  [attr.aria-label]="'Copy ' + row.label" (click)="copy(row.label, row.value)">
            <ion-icon name="copy-outline"></ion-icon> Copy
          </button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; }
    :host:empty { display: none; } // takes no space on the web

    .cpd { border-radius: 16px; background: rgba(212,162,78,0.08); border: 1.5px solid rgba(212,162,78,0.3); overflow: hidden; }

    .cpd-header {
      width: 100%; display: flex; align-items: center; gap: 16px; padding: 16px;
      background: transparent; border: 0; text-align: left; cursor: pointer;
    }
    .cpd-icon {
      width: 44px; height: 44px; flex-shrink: 0; border-radius: 12px; display: flex; align-items: center; justify-content: center;
      background: rgba(212,162,78,0.15); border: 1px solid rgba(212,162,78,0.3);
      ion-icon { font-size: 20px; color: #d4a24e; }
    }
    .cpd-title { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .cpd-name { color: #fff; font-size: 14px; font-weight: 700; }
    .cpd-hint { color: #64748b; font-size: 12px; }
    .cpd-chevron { color: #64748b; font-size: 18px; }

    .cpd-body { padding: 0 16px 16px; display: flex; flex-direction: column; gap: 8px; }
    .cpd-note { margin: 0; color: #d4a24e; font-size: 12px; }
    .cpd-row {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 10px 12px; border-radius: 12px; background: rgba(255,255,255,0.04);
    }
    .cpd-field { min-width: 0; display: flex; flex-direction: column; }
    .cpd-label { color: #64748b; font-size: 12px; }
    .cpd-value { color: #fff; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; user-select: text; -webkit-user-select: text; }
    .cpd-copy {
      flex-shrink: 0; display: inline-flex; align-items: center; gap: 4px; padding: 6px 10px; border-radius: 8px;
      background: rgba(212,162,78,0.15); border: 1px solid rgba(212,162,78,0.3); color: #d4a24e;
      font-size: 12px; font-weight: 600; cursor: pointer;
    }
  `],
})
export class CompanyPaymentDetailsComponent {
  private toast = inject(Toast);
  private haptic = inject(HapticService);

  readonly account = COMPANY_BANK_ACCOUNT;
  isOpen = false;

  constructor() {
    addIcons({
      'business-outline': businessOutline,
      'chevron-down-outline': chevronDownOutline,
      'chevron-up-outline': chevronUpOutline,
      'copy-outline': copyOutline,
    });
  }

  /** The same meaning of "app" as at login: the installed app, or a phone-width screen. */
  get isAppView(): boolean {
    return Capacitor.isNativePlatform() || window.innerWidth < 768;
  }

  toggle() {
    this.haptic.light();
    this.isOpen = !this.isOpen;
  }

  async copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      this.toast.present(`${label} copied`, 'success');
    } catch {
      this.toast.present(`Could not copy. Press and hold the ${label} to select it.`, 'warning');
    }
  }
}
