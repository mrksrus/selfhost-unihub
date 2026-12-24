import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { MessageCircle, MessageCircleOff, Plus, Users } from 'lucide-react';
import { useChatEngine } from '@/hooks/use-chat-engine';
import { useAppLock } from '@/hooks/use-app-lock';
import { useModules } from '@/hooks/use-modules';
import { useCallSetup } from '@/hooks/use-call-setup';
import { usePolicy } from '@/hooks/use-policies';
import { beforeChat, navigationPages } from '@/lib/navigation';
import { cn } from '@/lib/utils';
import { FloatingAction, PageBody, PageHeader, PageShell } from '@/components/layout/PageShell';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-states';
import { ChatPassphraseGate } from '@/components/chat/ChatPassphraseGate';
import { ChatSearch } from '@/components/chat/ChatSearch';
import { ChatThread } from '@/components/chat/ChatThread';
import { ConversationList } from '@/components/chat/ConversationList';
import { NewGroupDialog } from '@/components/chat/NewGroupDialog';
import { useChatSnapshot } from '@/components/chat/chat-state';
import { onSystemBack } from '@/lib/platform';
import { UPDATE_APP_TO_LOCK_CHAT } from '@/components/app-lock/area-names';
import type { ChatEngine } from '@/lib/chat/types';
import { t } from '@/i18n';
import { formatNumber } from '@/i18n/format';

/**
 * Chat: the conversations beside the open one on a wide window, one of the
 * two on a narrow one. Everything shown comes from the engine of the
 * signed-in person; a conversation the engine does not list is not opened.
 */
// A line above the list of chats that says what this device still lacks.
const NOTE = 'mx-4 mb-2 flex shrink-0 items-center justify-between gap-3 rounded-row bg-card px-3.5 py-2 text-xs text-muted-foreground md:mx-6';

export default function ChatPage() {
  const engine = useChatEngine();
  const snapshot = useChatSnapshot(engine);
  const { canAccess, pages, canNavigate } = useModules();
  const [params] = useSearchParams();
  const activeId = params.get('c');
  // Unsent text per conversation, for as long as the page stays open.
  const drafts = useRef(new Map<string, string>());

  const lock = useAppLock();
  // The engine whose passphrase prompt was put off ("Not now"): its chats show, with a line that brings the prompt back.
  const [later, setLater] = useState<ChatEngine | null>(null);

  const readiness = snapshot?.readiness ?? { state: 'starting' as const };
  const deferred = readiness.state === 'enter-passphrase' && !readiness.upgrade && later === engine;
  // The server refuses Chat until a required app lock is set up; once it is, starting is tried again.
  const lockMet = lock.status !== 'setup' && lock.requirement?.meets !== false;
  useEffect(() => { if (lockMet && engine?.snapshot().readiness.state === 'failed') engine.restart(); }, [engine, lockMet]);
  const conversations = snapshot?.conversations ?? [];
  const active = activeId ? conversations.find(conversation => conversation.id === activeId) ?? null : null;
  // A chat starts at a colleague: their entry in the company directory has Message.
  const directory = canAccess('/contacts');
  const newChat = directory && <Button aria-label={t('New chat')} asChild><Link to="/contacts?book=company"><Plus aria-hidden="true" /><span className="max-md:hidden">{t('New chat')}</span></Link></Button>;
  const [newGroup, setNewGroup] = useState(false);
  // Android shows a call only as a banner until UniHub may use full-screen call screens; nothing else on the phone says so.
  const fullScreen = useCallSetup()?.find(check => check.id === 'full_screen' && !check.ok);
  const callsAllowed = !usePolicy('chat.calls').lock;
  // A chat that goes while it is open (the person left it or was removed from it): back to the list. Not while Chat starts again and lists nothing yet.
  const navigate = useNavigate();
  const opened = useRef<string | null>(null);
  const ready = readiness.state === 'ready';
  // "Not now" on a device that is not in Chat leaves Chat closed: back to where the person was, or to their first other page.
  const leave = () => navigate(beforeChat.path ?? navigationPages(pages, canNavigate).find(page => page.id !== 'chat')?.href ?? '/settings');
  useEffect(() => {
    if (active) opened.current = active.id;
    else if (ready && activeId && opened.current === activeId) navigate('/chat', { replace: true });
  }, [active, activeId, ready, navigate]);
  // A chat opened from a notification with nothing before it in the app: system Back shows the chats before it leaves.
  useEffect(() => activeId ? onSystemBack(() => (window.history.state?.idx ?? 0) === 0 && (navigate('/chat', { replace: true }), true)) : undefined, [activeId, navigate]);

  return (
    <PageShell>
      <PageHeader title={t('Chat')} className={activeId && readiness.state !== 'waiting' ? 'hidden lg:block' : undefined} actions={readiness.state === 'ready' || deferred ? <Button variant="outline" size="sm" onClick={() => setNewGroup(true)}><Users aria-hidden="true" />{t('New group')}</Button>
        : readiness.state === 'waiting' && <Button variant="outline" size="sm" onClick={leave}>{t('Not now')}</Button>} />
      {newGroup && engine && <NewGroupDialog engine={engine} onClose={() => setNewGroup(false)} />}
      {!engine || !snapshot || readiness.state === 'starting' ? <PageBody width="reading"><LoadingState label={t('Opening Chat…')} /></PageBody>
        : readiness.state === 'unsupported' ? <PageBody width="reading"><EmptyState icon={MessageCircleOff} title={t('Chat cannot run in this browser')} description={readiness.reason} /></PageBody>
        : readiness.state === 'failed' ? <PageBody width="reading"><ErrorState title={t('Chat could not start')} error={lock.method.appUpdateForChat ? `${readiness.reason} ${UPDATE_APP_TO_LOCK_CHAT}` : readiness.reason} onRetry={() => engine.restart()} /></PageBody>
        : readiness.state !== 'ready' && !deferred ? <PageBody width="reading"><ChatPassphraseGate engine={engine} readiness={readiness} newKeyRefused={snapshot.new_key_refused} onLater={readiness.state === 'enter-passphrase' && !readiness.upgrade ? () => setLater(engine) : undefined} /></PageBody>
        : conversations.length === 0 && !activeId && !deferred ? (
          <PageBody width="reading">
            <EmptyState icon={MessageCircle} title={t('No chats yet')} action={directory ? <Button asChild><Link to="/contacts?book=company"><Plus aria-hidden="true" />{t('New chat')}</Link></Button> : undefined}
              description={directory ? t('Open a colleague in the company directory and choose Message. Only the two of you can read what you write.') : t('A chat starts when a colleague writes to you. Only the two of you can read what you write.')} />
          </PageBody>
        ) : (
          <div className="flex min-h-0 flex-1">
            <div className={cn('relative min-h-0 min-w-0 flex-col lg:flex lg:w-[22rem] lg:shrink-0', activeId ? 'hidden' : 'flex flex-1')}>
              {deferred && (
                <div className={NOTE}>
                  <p>{t('Your earlier messages are not on this device yet.')}</p>
                  <Button variant="outline" size="sm" className="shrink-0" onClick={() => setLater(null)}>{t('Enter passphrase')}</Button>
                </div>
              )}
              {fullScreen && callsAllowed && (
                <div className={NOTE}>
                  <p>{t('Calls show only as a banner on the lock screen.')}</p>
                  <Button variant="outline" size="sm" className="shrink-0" onClick={fullScreen.fix}>{t('Allow…')}</Button>
                </div>
              )}
              {snapshot.restore && (
                <p role="status" className={NOTE}>
                  {snapshot.restore.total === null ? t('Getting your earlier messages… {done}', { done: formatNumber(snapshot.restore.done) })
                    : t('Getting your earlier messages… {done} of {total}', { done: formatNumber(snapshot.restore.done), total: formatNumber(snapshot.restore.total) })}
                </p>
              )}
              {snapshot.resealing && <p role="status" className={NOTE}>{t('Securing your earlier messages…')}</p>}
              <ChatSearch engine={engine} conversations={conversations}>
                <ConversationList conversations={conversations} activeId={activeId} />
                {newChat && <div aria-hidden="true" className="h-24" />}
              </ChatSearch>
              {newChat && <FloatingAction>{newChat}</FloatingAction>}
            </div>
            {active ? (
              <ChatThread key={active.id} engine={engine} conversation={active} draft={drafts.current.get(active.id) ?? ''} onDraft={text => { drafts.current.set(active.id, text); }} />
            ) : (
              <div className={cn('min-w-0 flex-1 items-center justify-center px-6', activeId ? 'flex' : 'hidden lg:flex')}>
                {activeId
                  ? <EmptyState title={t('This chat is not available')} action={<Button asChild variant="outline"><Link to="/chat">{t('Back to chats')}</Link></Button>} />
                  : <EmptyState icon={MessageCircle} title={t('Choose a chat')} description={directory ? t('Or start one from a colleague\'s entry in the company directory.') : undefined} />}
              </div>
            )}
          </div>
        )}
    </PageShell>
  );
}
