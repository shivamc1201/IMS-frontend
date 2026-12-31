import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, computed, signal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { Auth } from './auth';
import { TokenStore } from './token-store';

export type ChatKind = 'DIRECT' | 'GROUP' | 'CHANNEL';
export interface ChatPerson { userId: string; name: string; label: string }
export interface ChatMessage {
  id: number; conversationId: number; senderId: string; senderName: string;
  body: string; createdAt: string; editedAt: string | null;
  file: { name: string; size: number } | null;
  /** Earlier texts of an edited message; sent to the admin view only. */
  versions: { body: string; replacedAt: string }[] | null;
}
export interface Conversation {
  id: number; kind: ChatKind; name: string; members: { userId: string; name: string }[];
  lastMessage: ChatMessage | null; unread: number; canManage: boolean;
}
export interface ChatMe { userId: string; canCreateChannels: boolean; canReadAll: boolean }
export interface AccessEntry { admin: string; conversationId: number | null; conversation: string | null; at: string }

export const CHAT_FILE_TYPES = '.jpg,.jpeg,.png,.gif,.webp,.pdf,.doc,.docx,.xls,.xlsx';
/** Just under the server's 10 MB request limit. */
export const CHAT_FILE_LIMIT = 10 * 1024 * 1024 - 64 * 1024;

/** The chat API, and the live state the chat screens and the sidebar badge read. */
@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly base = `${environment.apiUrl}/chat`;

  readonly me = signal<ChatMe | null>(null);
  readonly conversations = signal<Conversation[]>([]);
  readonly messages = signal<Record<number, ChatMessage[]>>({});
  /** The conversation on screen: what arrives there is read at once. */
  readonly openId = signal<number | null>(null);
  readonly error = signal('');
  readonly loaded = signal(false);
  readonly unread = computed(() => this.conversations().reduce((sum, c) => sum + c.unread, 0));

  private socket: WebSocket | null = null;
  private timer?: ReturnType<typeof setTimeout>;
  private wait = 1000;
  private signedInAs: string | null = null;

  constructor(private http: HttpClient, private auth: Auth, private tokens: TokenStore) {}

  /** Keeps one live connection while someone is signed in. Safe to call on every page change. */
  start(): void {
    if (!this.auth.isLoggedIn()) {
      this.stop();
      return;
    }
    const who = `${this.auth.getRoleType()}:${this.auth.getUsername()}`;
    if (who === this.signedInAs) return;
    this.stop();
    this.signedInAs = who;
    void this.reload();
    void this.connect();
  }

  stop(): void {
    this.signedInAs = null;
    clearTimeout(this.timer);
    this.socket?.close();
    this.socket = null;
    this.wait = 1000;
    this.me.set(null);
    this.conversations.set([]);
    this.messages.set({});
    this.openId.set(null);
    this.error.set('');
    this.loaded.set(false);
  }

  async reload(): Promise<void> {
    const who = this.signedInAs;
    try {
      const [me, conversations] = await Promise.all([
        this.call(this.get<ChatMe>('/me')),
        this.call(this.get<Conversation[]>('/conversations')),
      ]);
      if (who !== this.signedInAs) return;
      this.me.set(me);
      this.conversations.set(conversations);
      this.error.set('');
    } catch (e) {
      if (who === this.signedInAs) this.error.set(this.errorText(e));
    }
    this.loaded.set(true);
  }

  async open(id: number | null): Promise<void> {
    this.openId.set(id);
    if (id === null) return;
    const history = await this.call(this.get<ChatMessage[]>(`/conversations/${id}/messages`));
    this.messages.update((all) => ({ ...all, [id]: history }));
    this.conversations.update((list) => list.map((c) => (c.id === id ? { ...c, unread: 0 } : c)));
    await this.markRead(id);
  }

  async loadEarlier(id: number): Promise<number> {
    const first = this.messages()[id]?.[0];
    if (!first) return 0;
    const earlier = await this.call(this.get<ChatMessage[]>(`/conversations/${id}/messages?before=${first.id}`));
    this.messages.update((all) => ({ ...all, [id]: [...earlier, ...(all[id] ?? [])] }));
    return earlier.length;
  }

  people(): Promise<ChatPerson[]> {
    return this.call(this.get<ChatPerson[]>('/people'));
  }

  async send(id: number, body: string): Promise<void> {
    this.put(await this.call(this.post<ChatMessage>(`/conversations/${id}/messages`, { body })));
  }

  async sendFile(id: number, file: File, body: string): Promise<void> {
    const form = new FormData();
    form.append('file', file);
    if (body) form.append('body', body);
    this.put(await this.call(this.post<ChatMessage>(`/conversations/${id}/files`, form)));
  }

  async edit(messageId: number, body: string): Promise<void> {
    this.put(await this.call(this.http.put<ChatMessage>(`${this.base}/messages/${messageId}`, { body }, this.options())));
  }

  /** A short-lived download address for a file, given to members (and admins). */
  async fileLink(messageId: number): Promise<string> {
    return (await this.call(this.get<{ url: string }>(`/messages/${messageId}/file`))).url;
  }

  direct(userId: string): Promise<Conversation> {
    return this.call(this.post<Conversation>('/conversations/direct', { userId }));
  }

  create(kind: ChatKind, name: string, memberIds: string[]): Promise<Conversation> {
    return this.call(this.post<Conversation>('/conversations', { kind, name, memberIds }));
  }

  addMembers(id: number, memberIds: string[]): Promise<Conversation> {
    return this.call(this.post<Conversation>(`/conversations/${id}/members`, { memberIds }));
  }

  removeMember(id: number, userId: string): Promise<void> {
    return this.call(this.http.delete<void>(`${this.base}/conversations/${id}/members/${userId}`, this.options()));
  }

  adminConversations(): Promise<Conversation[]> {
    return this.call(this.get<Conversation[]>('/admin/conversations'));
  }

  adminHistory(id: number, before?: number): Promise<ChatMessage[]> {
    const older = before ? `?before=${before}` : '';
    return this.call(this.get<ChatMessage[]>(`/admin/conversations/${id}/messages${older}`));
  }

  accessLog(): Promise<AccessEntry[]> {
    return this.call(this.get<AccessEntry[]>('/admin/access-log'));
  }

  errorText(error: unknown): string {
    return (error as { error?: { message?: string } })?.error?.message || 'Chat is unavailable. Please try again.';
  }

  /** A new or edited message, from our own request or pushed by the server (often both). */
  private put(message: ChatMessage): void {
    const id = message.conversationId;
    if (!this.conversations().some((c) => c.id === id)) {
      void this.reload();
      return;
    }
    this.messages.update((all) => {
      const list = all[id];
      if (!list) return all;
      const known = list.some((m) => m.id === message.id);
      return { ...all, [id]: known ? list.map((m) => (m.id === message.id ? message : m)) : [...list, message] };
    });
    const mine = message.senderId === this.me()?.userId;
    this.conversations.update((list) =>
      list
        .map((c) => {
          if (c.id !== id) return c;
          const fresh = !c.lastMessage || message.id > c.lastMessage.id;
          const unread = fresh && !mine && id !== this.openId() ? c.unread + 1 : c.unread;
          return { ...c, unread, lastMessage: fresh || c.lastMessage?.id === message.id ? message : c.lastMessage };
        })
        .sort((a, b) => (b.lastMessage?.id ?? 0) - (a.lastMessage?.id ?? 0))
    );
    if (id === this.openId() && !mine) void this.markRead(id).catch(() => {});
  }

  private markRead(id: number): Promise<void> {
    return this.call(this.post<void>(`/conversations/${id}/read`, {}));
  }

  private async connect(): Promise<void> {
    const who = this.signedInAs;
    if (!who) return;
    try {
      // An ordinary request first: if the access token has run out, this renews it.
      await this.call(this.get<ChatMe>('/me'));
    } catch {
      this.retry(who);
      return;
    }
    if (who !== this.signedInAs) return;
    const socket = new WebSocket(`${this.base.replace(/^http/, 'ws')}/live`);
    this.socket = socket;
    socket.onopen = () => {
      const chatToken = localStorage.getItem('auth_chat_token');
      socket.send(JSON.stringify(this.auth.hasTokenSession() ? { token: this.tokens.token } : { chatToken }));
    };
    socket.onclose = () => this.retry(who);
    socket.onmessage = (e) => {
      const event = JSON.parse(e.data as string) as { type: string; message?: ChatMessage };
      if (event.type === 'ready') {
        this.wait = 1000;
        // Anything that arrived while we were not connected.
        void this.reload().then(() => this.open(this.openId())).catch(() => {});
      } else if (event.type === 'conversation') {
        void this.reload();
      } else if (event.message) {
        this.put(event.message);
      }
    };
  }

  private retry(who: string): void {
    if (who !== this.signedInAs) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.connect(), this.wait);
    this.wait = Math.min(this.wait * 2, 30_000);
  }

  private options(): { headers?: HttpHeaders } {
    // Staff and salespeople are signed by the interceptor; distributors have only their chat token.
    const token = this.auth.hasTokenSession() ? null : localStorage.getItem('auth_chat_token');
    return token ? { headers: new HttpHeaders({ 'X-Chat-Token': token }) } : {};
  }

  private get<T>(path: string): Observable<T> {
    return this.http.get<T>(this.base + path, this.options());
  }

  private post<T>(path: string, body: unknown): Observable<T> {
    return this.http.post<T>(this.base + path, body, this.options());
  }

  private call<T>(request: Observable<T>): Promise<T> {
    return firstValueFrom(request);
  }
}
