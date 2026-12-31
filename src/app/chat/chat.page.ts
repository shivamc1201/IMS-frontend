import { CommonModule } from '@angular/common';
import { Component, ElementRef, ViewChild, effect } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { CHAT_FILE_LIMIT, CHAT_FILE_TYPES, ChatKind, ChatMessage, ChatPerson, ChatService, Conversation } from '../services/chat.service';
import { Toast } from '../services/toast';
import { chatTime, initials } from './chat-time';

type Tab = 'all' | 'DIRECT' | 'GROUP' | 'CHANNEL' | 'unread';
type Dialog = 'DIRECT' | 'GROUP' | 'CHANNEL' | 'add' | 'members';

@Component({
  selector: 'app-chat',
  templateUrl: './chat.page.html',
  styleUrls: ['./chat.page.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, IonicModule, RouterModule],
})
export class ChatPage {
  readonly tabs: { id: Tab; label: string }[] = [
    { id: 'all', label: 'All' }, { id: 'DIRECT', label: 'Direct' }, { id: 'GROUP', label: 'Groups' },
    { id: 'CHANNEL', label: 'Channels' }, { id: 'unread', label: 'Unread' },
  ];
  readonly fileTypes = CHAT_FILE_TYPES;
  readonly time = chatTime;
  readonly initials = initials;

  tab: Tab = 'all';
  search = '';
  draft = '';
  editing: ChatMessage | null = null;
  attachment: File | null = null;
  sending = false;
  private noEarlier = new Set<number>();

  dialog: Dialog | null = null;
  people: ChatPerson[] | null = null;
  personSearch = '';
  groupName = '';
  picked = new Set<string>();
  dialogError = '';
  saving = false;

  @ViewChild('end') private end?: ElementRef<HTMLElement>;
  private lastShown = '';

  constructor(readonly chat: ChatService, private toast: Toast) {
    // Follow the newest message when it changes or another conversation is opened.
    effect(() => {
      const id = this.chat.openId();
      const last = id === null ? undefined : this.chat.messages()[id]?.slice(-1)[0];
      const key = `${id}:${last?.id}`;
      if (key !== this.lastShown) {
        this.lastShown = key;
        setTimeout(() => this.end?.nativeElement.scrollIntoView({ block: 'end' }));
      }
    });
  }

  ionViewWillEnter(): void {
    this.chat.start();
    void this.chat.reload();
  }

  ionViewDidLeave(): void {
    void this.chat.open(null);
  }

  get list(): Conversation[] {
    const q = this.search.trim().toLowerCase();
    return this.chat.conversations().filter((c) =>
      (this.tab === 'all' || (this.tab === 'unread' ? c.unread > 0 : c.kind === this.tab)) && c.name.toLowerCase().includes(q));
  }

  get active(): Conversation | null {
    return this.chat.conversations().find((c) => c.id === this.chat.openId()) ?? null;
  }

  get thread(): ChatMessage[] {
    const id = this.chat.openId();
    return id === null ? [] : this.chat.messages()[id] ?? [];
  }

  get canAdd(): boolean {
    const c = this.active;
    return !!c && (c.kind === 'GROUP' || (c.kind === 'CHANNEL' && !!this.chat.me()?.canCreateChannels));
  }

  get hasEarlier(): boolean {
    const id = this.chat.openId();
    return id !== null && this.thread.length >= 50 && !this.noEarlier.has(id);
  }

  preview(c: Conversation): string {
    const m = c.lastMessage;
    if (!m) return 'No messages yet';
    const text = m.body || (m.file ? `📎 ${m.file.name}` : '');
    return c.kind === 'DIRECT' ? text : `${m.senderName}: ${text}`;
  }

  async show(id: number | null): Promise<void> {
    this.cancelEdit();
    this.attachment = null;
    try {
      await this.chat.open(id);
    } catch (e) {
      this.fail(e);
    }
  }

  async earlier(): Promise<void> {
    const id = this.chat.openId();
    if (id === null) return;
    try {
      if ((await this.chat.loadEarlier(id)) < 50) this.noEarlier.add(id);
    } catch (e) {
      this.fail(e);
    }
  }

  startEdit(message: ChatMessage): void {
    this.editing = message;
    this.draft = message.body;
    this.attachment = null;
  }

  cancelEdit(): void {
    this.editing = null;
    this.draft = '';
  }

  choose(input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > CHAT_FILE_LIMIT) {
      void this.toast.present('Files can be up to 10 MB.', 'warning');
      return;
    }
    this.attachment = file;
  }

  async submit(): Promise<void> {
    const text = this.draft.trim();
    const active = this.active;
    if (!active || this.sending || (!text && !this.attachment) || (this.editing && !text)) return;
    this.sending = true;
    try {
      if (this.editing) await this.chat.edit(this.editing.id, text);
      else if (this.attachment) await this.chat.sendFile(active.id, this.attachment, text);
      else await this.chat.send(active.id, text);
      this.editing = null;
      this.attachment = null;
      this.draft = '';
    } catch (e) {
      this.fail(e);
    }
    this.sending = false;
  }

  async download(message: ChatMessage): Promise<void> {
    try {
      const link = document.createElement('a');
      link.href = await this.chat.fileLink(message.id);
      link.target = '_blank';
      link.rel = 'noopener';
      link.click();
    } catch (e) {
      this.fail(e);
    }
  }

  // ---- dialogs: new chat, group or channel, add members, member list ----

  openDialog(dialog: Dialog): void {
    this.dialog = dialog;
    this.people = null;
    this.personSearch = '';
    this.groupName = '';
    this.picked.clear();
    this.dialogError = '';
    this.saving = false;
    if (dialog !== 'members') {
      this.chat.people().then((p) => (this.people = p), (e) => (this.dialogError = this.chat.errorText(e)));
    }
  }

  get dialogTitle(): string {
    switch (this.dialog) {
      case 'DIRECT': return 'New chat';
      case 'GROUP': return 'New group';
      case 'CHANNEL': return 'New channel';
      case 'add': return 'Add members';
      default: return `Members of ${this.active?.name ?? ''}`;
    }
  }

  get shownPeople(): ChatPerson[] {
    const q = this.personSearch.trim().toLowerCase();
    const members = new Set(this.dialog === 'add' ? this.active?.members.map((m) => m.userId) : []);
    return (this.people ?? []).filter((p) => !members.has(p.userId) && `${p.name} ${p.label}`.toLowerCase().includes(q));
  }

  toggle(userId: string): void {
    if (!this.picked.delete(userId)) this.picked.add(userId);
  }

  async confirm(person?: string): Promise<void> {
    const dialog = this.dialog;
    const ids = person ? [person] : [...this.picked];
    const named = dialog === 'GROUP' || dialog === 'CHANNEL';
    if (named && !this.groupName.trim()) { this.dialogError = 'A name is required.'; return; }
    if (!named && !ids.length) { this.dialogError = 'Pick at least one person.'; return; }
    this.saving = true;
    try {
      let created: Conversation | null = null;
      if (dialog === 'DIRECT') created = await this.chat.direct(ids[0]!);
      else if (dialog === 'GROUP' || dialog === 'CHANNEL') created = await this.chat.create(dialog, this.groupName.trim(), ids);
      else if (dialog === 'add' && this.active) await this.chat.addMembers(this.active.id, ids);
      this.dialog = null;
      await this.chat.reload();
      if (created) await this.show(created.id);
    } catch (e) {
      this.dialogError = this.chat.errorText(e);
      this.saving = false;
    }
  }

  async remove(userId: string): Promise<void> {
    const active = this.active;
    if (!active) return;
    try {
      await this.chat.removeMember(active.id, userId);
      if (userId === this.chat.me()?.userId) {
        this.dialog = null;
        await this.chat.open(null);
      }
      await this.chat.reload();
    } catch (e) {
      this.fail(e);
    }
  }

  private fail(error: unknown): void {
    void this.toast.present(this.chat.errorText(error), 'danger');
  }
}
