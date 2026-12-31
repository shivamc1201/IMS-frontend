import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { RouterModule } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { AccessEntry, ChatMessage, ChatService, Conversation } from '../services/chat.service';
import { chatTime, initials } from './chat-time';

/** Read-only view of every conversation, for admins. The server checks the right and logs each opening. */
@Component({
  selector: 'app-chat-admin',
  templateUrl: './chat-admin.page.html',
  styleUrls: ['./chat.page.scss'],
  standalone: true,
  imports: [CommonModule, IonicModule, RouterModule],
})
export class ChatAdminPage {
  readonly time = chatTime;
  readonly initials = initials;
  tab: 'chats' | 'log' = 'chats';
  conversations: Conversation[] = [];
  active: Conversation | null = null;
  messages: ChatMessage[] = [];
  log: AccessEntry[] = [];
  hasEarlier = false;
  error = '';

  constructor(private chat: ChatService) {}

  async ionViewWillEnter(): Promise<void> {
    this.tab = 'chats';
    this.active = null;
    this.messages = [];
    this.error = '';
    try {
      this.conversations = await this.chat.adminConversations();
    } catch (e) {
      this.conversations = [];
      this.error = this.chat.errorText(e);
    }
  }

  async showLog(): Promise<void> {
    this.tab = 'log';
    try {
      this.log = await this.chat.accessLog();
    } catch (e) {
      this.error = this.chat.errorText(e);
    }
  }

  async open(conversation: Conversation | null): Promise<void> {
    this.active = conversation;
    this.messages = [];
    this.hasEarlier = false;
    if (!conversation) return;
    try {
      const messages = await this.chat.adminHistory(conversation.id);
      if (this.active !== conversation) return;
      this.messages = messages;
      this.hasEarlier = messages.length >= 50;
    } catch (e) {
      this.error = this.chat.errorText(e);
    }
  }

  async earlier(): Promise<void> {
    const active = this.active;
    if (!active || !this.messages[0]) return;
    try {
      const older = await this.chat.adminHistory(active.id, this.messages[0].id);
      if (this.active !== active) return;
      this.messages = [...older, ...this.messages];
      this.hasEarlier = older.length >= 50;
    } catch (e) {
      this.error = this.chat.errorText(e);
    }
  }

  async download(message: ChatMessage): Promise<void> {
    try {
      const link = document.createElement('a');
      link.href = await this.chat.fileLink(message.id);
      link.target = '_blank';
      link.rel = 'noopener';
      link.click();
    } catch (e) {
      this.error = this.chat.errorText(e);
    }
  }
}
