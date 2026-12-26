import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/useAuth';
import { useAppLock } from '@/hooks/use-app-lock';
import { isReached } from '@/components/calendar/calendar-access';
import type { CalendarCalendar } from '@/lib/calendar-api';
import { layoutTexts, parseLayout, resolveLayout, type CalendarLayout } from '@/lib/calendar-strips';
import { fetchCalendarLayouts, saveDeviceSettings, type DeviceCalendarLayout } from '@/lib/devices-api';
import { hasCode } from '@/lib/api-error';
import { toast } from '@/hooks/use-toast';
import { t } from '@/i18n';

// The browser's copy of the person's layout: Calendar draws from it at once, also offline.
const LAYOUT_KEY = 'calendar_layout:';
// The strips another device offers, or when this device last asked and whether the person said "Not now".
const OFFER_KEY = 'calendar_layout_offer:';
// Which calendars this browser ticked before there were layouts; it counts until a layout is kept.
const OLD_TICKED_KEY = 'calendar_selected_ids';
const DAY_MS = 86_400_000;

interface Offer { at: number; dismissed?: boolean; device?: DeviceCalendarLayout }

function read(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
}
function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage may be disabled. */ }
}

// What the server holds for this device as far as this page knows, so that a layout is sent once.
let sent: { key: string; text: string } | null = null;
// One write after the other, each with the whole layout: the last one sent is the one the server keeps.
let writing: Promise<unknown> = Promise.resolve();
let toldRefused = false;

/**
 * Calendar's layout on this device: the strips of the week and which calendars
 * are ticked. The browser keeps it and every change is also written to the
 * device's settings on the server, where another device can copy it.
 */
export function useCalendarLayout(calendars: readonly CalendarCalendar[], known: boolean) {
  const { user, isOffline } = useAuth();
  const lock = useAppLock();
  const person = user?.id ?? '';
  const [stored, setStored] = useState(() => parseLayout(read(LAYOUT_KEY + person)));
  const [offer, setOffer] = useState(() => read(OFFER_KEY + person) as Offer | null);
  const oldTicked = useMemo(() => {
    const ids = read(OLD_TICKED_KEY);
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : null;
  }, []);

  const layout = useMemo(() => resolveLayout(stored, calendars.map(calendar => ({ id: calendar.id, reached: isReached(calendar), visible: calendar.is_visible })), oldTicked),
    [stored, calendars, oldTicked]);
  // Until the calendars are known, the browser's last choice stands.
  const shownIds = useMemo(() => {
    if (known) return calendars.filter(calendar => !layout.off.includes(calendar.id)).map(calendar => calendar.id);
    return stored ? stored.strips.flat().filter(id => !stored.off.includes(id)) : oldTicked ?? [];
  }, [known, calendars, layout, stored, oldTicked]);

  const update = useCallback((change: (layout: CalendarLayout) => CalendarLayout) => {
    // Before the calendars are known only what is kept can change: the layout over no calendars is empty.
    const base = known ? layout : stored;
    if (!base) return;
    const next = change(base);
    if (next === base) return;
    setStored(next);
    write(LAYOUT_KEY + person, layoutTexts(next));
    try { localStorage.removeItem(OLD_TICKED_KEY); } catch { /* Storage may be disabled. */ }
  }, [known, layout, stored, person]);

  // The server's copy only lets another device copy the layout: a write that fails waits for the next change or start.
  const texts = useMemo(() => stored && layoutTexts(stored), [stored]);
  const onServer = lock.settingsLoaded ? JSON.stringify(lock.settings.calendar_layout.value) : null;
  useEffect(() => {
    if (!texts || onServer === null) return;
    const key = LAYOUT_KEY + person, text = JSON.stringify(texts);
    if (text === (sent?.key === key ? sent.text : onServer)) return;
    // Several changes in a row, as a drag after a tick, are one write.
    const timer = setTimeout(() => {
      sent = { key, text };
      writing = writing.then(() => sent?.key !== key || sent.text !== text ? undefined : saveDeviceSettings({ calendar_layout: texts }).catch(error => {
        if (sent?.text === text) sent = null;
        if (hasCode(error, 'SETTING_INVALID') && !toldRefused) {
          toldRefused = true;
          toast({ title: t('This layout cannot be copied to another device'), description: t('Another device can copy at most 64 strips of at most 256 calendars each. This device keeps its layout.'), variant: 'destructive' });
        }
      }));
    }, 400);
    return () => clearTimeout(timer);
  }, [texts, onServer, person]);

  // A device without a layout asks once a day whether another device of the person has strips, and offers them until the person answers.
  const saveOffer = useCallback((next: Offer) => { setOffer(next); write(OFFER_KEY + person, next); }, [person]);
  const asks = known && !stored && !isOffline && !offer?.dismissed && !offer?.device && (!offer || Date.now() - offer.at > DAY_MS);
  useEffect(() => {
    if (!asks) return;
    let left = false;
    fetchCalendarLayouts().then(devices => {
      if (!left) saveOffer({ at: Date.now(), device: devices.find(device => (parseLayout(device.layout)?.strips.length ?? 0) > 1) });
    }, () => { /* Asked again the next time Calendar opens. */ });
    return () => { left = true; };
  }, [asks, saveOffer]);

  return {
    layout, shownIds, update,
    /** Which calendars are ticked is known: the calendars arrived, or this browser kept a choice. */
    selectionKnown: known || !!stored || !!oldTicked,
    /** Takes the layout another device keeps, as it is now. */
    copy: (device: DeviceCalendarLayout) => update(() => parseLayout(device.layout) ?? { strips: [], off: [] }),
    /** The device whose strips are offered to this one, which has none of its own yet. */
    offered: !stored && !offer?.dismissed ? offer?.device ?? null : null,
    dismissOffer: () => saveOffer({ at: Date.now(), dismissed: true }),
  };
}

export type CalendarLayoutState = ReturnType<typeof useCalendarLayout>;
