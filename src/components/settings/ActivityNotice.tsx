import { useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { ActivityNotice as NoticeFacts } from '../../../api/src/contracts/activity';
import { t } from '@/i18n';
import { formatDate } from '@/i18n/format';

const day = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * What everyone is told while the Activity log is on, with the details behind
 * an info button: it opens under the mouse and for the keyboard's focus, on a
 * tap on a touch screen, and closes with Escape.
 */
export function ActivityNotice({ notice }: { notice?: NoticeFacts }) {
  const [open, setOpen] = useState(false);
  // Opened by pressing: the popover takes the focus, and gives it back when it closes.
  const pressed = useRef(false);
  // The focus handed back to the button must not open it again.
  const returning = useRef(false);
  // A press focuses the button too: only focus that comes without one is the keyboard's.
  const pressing = useRef(false);
  const leave = useRef<ReturnType<typeof setTimeout>>();
  const close = () => { returning.current = pressed.current; pressed.current = false; setOpen(false); };
  const hover = (inside: boolean) => (event: React.PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    clearTimeout(leave.current);
    if (inside) { if (!open) { pressed.current = false; setOpen(true); } } else if (!pressed.current) leave.current = setTimeout(close, 150);
  };
  return (
    <span className="inline-flex items-center gap-1 align-middle">
      {t('Your administrator keeps a record of your actions.')}
      <Popover open={open} onOpenChange={next => { if (next) setOpen(true); else close(); }}>
        <PopoverTrigger asChild>
          <button type="button" aria-label={t('What is recorded')}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:h-10 touch:w-10"
            onPointerEnter={hover(true)} onPointerLeave={hover(false)}
            onPointerDown={() => { pressing.current = true; }}
            onFocus={() => {
              if (returning.current) { returning.current = false; return; }
              if (!pressing.current) { pressed.current = false; setOpen(true); }
            }}
            onBlur={() => { returning.current = false; pressing.current = false; }}
            // Radix toggles on a press; one that finds it open under the mouse or the focus keeps it open instead.
            onClick={event => { pressing.current = false; if (open && !pressed.current) event.preventDefault(); pressed.current = true; }}>
            <Info aria-hidden="true" className="h-4 w-4" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" collisionPadding={8} className="max-h-[var(--radix-popover-content-available-height)] w-[min(26rem,calc(100vw-2rem))] space-y-3 overflow-y-auto text-sm" onPointerEnter={hover(true)} onPointerLeave={hover(false)}
          onOpenAutoFocus={event => { if (!pressed.current) event.preventDefault(); }}
          // Only a popover that took the focus hands it back; one that closes as the mouse leaves moves no focus.
          onCloseAutoFocus={event => { if (!returning.current) event.preventDefault(); }}>
          <div>
            <p className="font-medium">{t('What is noted')}</p>
            <p className="text-muted-foreground">{t('Each change you make: what kind (created, changed, moved, binned, deleted, restored, sent, wrote in a chat, started a call, sharing, a setting), the item\'s internal number, the time, and the device and network address (IP) it came from. Changes your mail server or UniHub itself made to your data are noted too. Example:')}</p>
            <p className="mt-1 break-words font-mono text-xs">{t('6 Dec 2026 14:02 · moved 1 email · from Inbox to Archive · browser · 203.0.113.7')}</p>
          </div>
          <div>
            <p className="font-medium">{t('What is never noted')}</p>
            <p className="text-muted-foreground">{t('Subjects, text, email addresses, attachments, chat messages, file contents, and anything you only read.')}</p>
          </div>
          {notice && (
            <div>
              <p className="font-medium">{t('Who and how long')}</p>
              <p className="text-muted-foreground">
                {notice.turned_on_by && notice.turned_on_at ? <>{t('Turned on by {name} on {day}.', { name: notice.turned_on_by, day: day(notice.turned_on_at) })} </> : ''}
                {t('Entries are deleted after {days} days, addresses and device details after {addressDays} days.', { days: notice.retention_days, addressDays: notice.ip_retention_days })}
              </p>
            </div>
          )}
          <div>
            <p className="font-medium">{t('See your own')}</p>
            <p className="text-muted-foreground">{t('Settings › Security and devices › Your activity.')}</p>
          </div>
        </PopoverContent>
      </Popover>
    </span>
  );
}
