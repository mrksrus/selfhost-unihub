import { useEffect, useRef } from 'react';
import { useUserSettings } from '@/hooks/use-settings';
import { onAppEvent } from '@/lib/app-events';
import { appNotify, iosApp } from '@/lib/platform';
import { chatHref } from '@/components/chat/chat-state';
import { t } from '@/i18n';

// A message the engine only now opens, sent while the app was suspended long ago, is no news any more.
const NEWS_MS = 5 * 60_000;

/**
 * In the iPhone app, which gets no push: a new chat message from someone else,
 * outside the chat on screen, as a local notification while UniHub is open.
 * The words are the server's chat notification's (services/notifications.ts),
 * by the person's detail setting and the chat's own setting. Mounted once.
 */
export function useAppChatNotices() {
  const detail = useRef('full');
  detail.current = useUserSettings().values.chat_notification_detail;

  useEffect(() => {
    if (!iosApp()) return;
    return onAppEvent('unihub:chat-message', message => {
      if (message.notify === 'none' || (message.notify === 'mentions' && !message.mentioned)) return;
      const shown = document.visibilityState === 'visible' && window.location.pathname === '/chat'
        && new URLSearchParams(window.location.search).get('c') === message.conversation_id;
      if (shown || !(Date.now() - Date.parse(message.created_at) < NEWS_MS)) return;
      const title = message.chat === null ? message.sender
        : message.mentioned ? t('{sender} mentioned you in {chat}', { sender: message.sender, chat: message.chat }) : t('{sender} in {chat}', { sender: message.sender, chat: message.chat });
      const words = detail.current === 'none' ? { title: t('New message'), body: '' } : { title, body: t('New message') };
      appNotify({ ...words, url: chatHref(message.conversation_id), thread: `chat:${message.conversation_id}` });
    });
  }, []);
}
