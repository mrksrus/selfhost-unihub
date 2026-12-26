import { useEffect, useRef, useState } from 'react';
import { Download, FileText, Loader2, Pause, Play, Share2, SquareArrowOutUpRight } from 'lucide-react';
import type { ChatEngine, ChatThreadFile } from '@/lib/chat/types';
import { formatBytes } from '@/lib/recording-format';
import { appHandsOverFiles, type AppHandOver } from '@/lib/platform';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { AUDIO, isPdf, pictureType, useChatFile, useObjectUrl, useSaveFile } from '@/components/chat/chat-files';
import { clock } from '@/components/chat/chat-state';
import { t } from '@/i18n';

interface FileProps { engine: ChatEngine; messageId: string; file: ChatThreadFile }

/** How far an own file is on its way; nothing once it is sent (a failed one is named by its message). */
function Upload({ file }: { file: ChatThreadFile }) {
  if (file.state !== 'uploading' && file.state !== 'waiting') return null;
  const percent = Math.round((file.progress ?? 0) * 100);
  return (
    <span role="progressbar" aria-label={t('Sending {name}', { name: file.name })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="absolute inset-x-0 bottom-0 h-1 bg-foreground/15">
      <span className="block h-full bg-accent transition-[width] motion-reduce:transition-none" style={{ width: `${percent}%` }} />
    </span>
  );
}

const sizeLine = (file: ChatThreadFile, progress: number | null) => (progress !== null ? t('Getting it… {round}%', { round: Math.round(progress * 100) })
  : `${formatBytes(file.size)}${file.state === 'uploading' ? t(', {percent}% sent', { percent: Math.round((file.progress ?? 0) * 100) }) : file.state === 'waiting' ? t(', waiting to be sent') : ''}`);

/** Open with and Share beside Save, where the Android app offers them; nothing elsewhere. */
export function HandOverButtons({ name, disabled, onPick }: { name: string; disabled?: boolean; onPick: (target: AppHandOver) => void }) {
  const [offered] = useState(appHandsOverFiles);
  if (!offered) return null;
  return <>
    <Button type="button" variant="ghost" size="icon" className="shrink-0" disabled={disabled} aria-label={t('Open {name} with…', { name })} title={t('Open with…')} onClick={() => onPick('open')}><SquareArrowOutUpRight aria-hidden="true" /></Button>
    <Button type="button" variant="ghost" size="icon" className="shrink-0" disabled={disabled} aria-label={t('Share {name}', { name })} title={t('Share')} onClick={() => onPick('share')}><Share2 aria-hidden="true" /></Button>
  </>;
}

/** A picture at its proportions, so the thread does not jump when its preview arrives; a tap opens it. */
function Picture({ engine, messageId, file, onOpen }: FileProps & { onOpen: () => void }) {
  const [preview, setPreview] = useState<Blob | null>(null);
  useEffect(() => {
    let current = true;
    engine.picturePreview(messageId, file.id).then(blob => { if (current) setPreview(blob); }, () => undefined);
    return () => { current = false; setPreview(null); };
  }, [engine, messageId, file.id]);
  const src = useObjectUrl(preview, 'image/jpeg');
  const { width, height } = file.picture!;
  // At most 256 by 320 px, never larger than the picture, and a very long or wide one keeps a side one can tap.
  const scale = Math.min(256 / Math.max(width, 1), 320 / Math.max(height, 1), 1);
  const box = { width: Math.max(48, Math.round(width * scale)), height: Math.max(48, Math.round(height * scale)) };
  return (
    <button type="button" onClick={onOpen} aria-label={t('Open the picture {name}', { name: file.name })} style={{ width: box.width, aspectRatio: `${box.width} / ${box.height}` }}
      className="relative block max-w-full overflow-hidden rounded-lg bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {src && <img src={src} alt="" className="h-full w-full object-cover" />}
      <Upload file={file} />
    </button>
  );
}

/**
 * A voice message: its length, and a tap fetches and plays it. A recording
 * this browser cannot play (another browser's format) is offered to save.
 */
function Voice({ engine, messageId, file }: FileProps) {
  const { blob, progress, failed, fetch } = useChatFile(engine, messageId, file.id);
  const save = useSaveFile();
  const type = AUDIO.exec(file.type)?.[0] ?? null;
  const [unplayable, setUnplayable] = useState(() => !type || !document.createElement('audio').canPlayType(file.type));
  const src = useObjectUrl(unplayable ? null : blob, type ?? '');
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const length = file.voice_seconds ?? 0;
  const toggle = () => {
    if (!blob) void fetch();
    else if (audio.current?.paused) void audio.current.play().catch(() => setUnplayable(true));
    else audio.current?.pause();
  };
  return (
    <div className="relative flex w-64 max-w-full items-center gap-2.5 overflow-hidden rounded-row bg-background/80 py-1.5 pl-1.5 pr-3 text-foreground">
      {unplayable ? (
        <Button type="button" variant="outline" size="icon" className="shrink-0 rounded-full" disabled={progress !== null} aria-label={t('Save the voice message, {clock}', { clock: clock(length) })}
          onClick={() => { if (blob) save(blob, file.name); else void fetch(false).then(got => { if (got) save(got, file.name); }); }}>
          {progress !== null ? <Loader2 aria-hidden="true" className="motion-safe:animate-spin" /> : <Download aria-hidden="true" />}
        </Button>
      ) : (
        <Button type="button" size="icon" className="shrink-0 rounded-full" disabled={progress !== null} aria-label={playing ? t('Pause the voice message') : t('Play the voice message, {clock}', { clock: clock(length) })} onClick={toggle}>
          {progress !== null ? <Loader2 aria-hidden="true" className="motion-safe:animate-spin" /> : playing ? <Pause aria-hidden="true" fill="currentColor" /> : <Play aria-hidden="true" fill="currentColor" />}
        </Button>
      )}
      <div className="min-w-0 flex-1">
        {unplayable ? <p className="text-xs">{t('This browser cannot play this recording. Save it to listen in another app.')}</p>
          : <input type="range" aria-label={t('Position in the voice message')} min={0} max={length || 1} step={0.1} value={Math.min(at, length || 1)} disabled={!src}
            onChange={event => { const next = Number(event.target.value); setAt(next); if (audio.current) audio.current.currentTime = next; }}
            className="block h-4 w-full accent-accent disabled:opacity-60 touch:h-6" />}
        <p className={cn('text-[11px] tabular-nums', failed ? 'text-destructive' : 'text-muted-foreground')}>
          {failed ?? (file.state !== 'sent' ? sizeLine(file, null) : playing || at > 0 ? t('{clock} of {clock2}', { clock: clock(at), clock2: clock(length) }) : t('Voice message, {clock}', { clock: clock(length) }))}
        </p>
      </div>
      {unplayable && <HandOverButtons name={file.name} disabled={progress !== null} onPick={target => { if (blob) save(blob, file.name, target); else void fetch(false).then(got => { if (got) save(got, file.name, target); }); }} />}
      {src && <audio ref={audio} src={src} autoPlay className="hidden" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setAt(0); }}
        onTimeUpdate={event => setAt(event.currentTarget.currentTime)} onError={() => setUnplayable(true)} />}
      <Upload file={file} />
    </div>
  );
}

/** Any other file: its name and size, and Save (in the app also Open with and Share). A PDF also opens in the reader. */
function FileRow({ engine, messageId, file, onOpen }: FileProps & { onOpen?: () => void }) {
  const { progress, failed, fetch } = useChatFile(engine, messageId, file.id);
  const save = useSaveFile();
  const words = (
    <span className="min-w-0 flex-1 text-left">
      <span className="block truncate font-medium">{file.name}</span>
      <span className={cn('block truncate text-xs', failed ? 'text-destructive' : 'text-muted-foreground')}>{failed ?? sizeLine(file, progress)}</span>
    </span>
  );
  const icon = <FileText aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground" />;
  return (
    <div className="relative flex w-72 max-w-full items-center gap-1 overflow-hidden rounded-row bg-background/80 py-1 pl-2.5 pr-1 text-foreground">
      {onOpen ? <button type="button" onClick={onOpen} aria-label={t('Open {name}', { name: file.name })} className="flex min-h-10 min-w-0 flex-1 items-center gap-2.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{icon}{words}</button>
        : <span className="flex min-h-10 min-w-0 flex-1 items-center gap-2.5">{icon}{words}</span>}
      <HandOverButtons name={file.name} disabled={progress !== null} onPick={target => void fetch(false).then(got => { if (got) save(got, file.name, target); })} />
      <Button type="button" variant="ghost" size="icon" className="shrink-0" disabled={progress !== null} aria-label={t('Save {name}', { name: file.name })} onClick={() => void fetch(false).then(got => { if (got) save(got, file.name); })}>
        {progress !== null ? <Loader2 aria-hidden="true" className="motion-safe:animate-spin" /> : <Download aria-hidden="true" />}
      </Button>
      <Upload file={file} />
    </div>
  );
}

/** The files of a message, in its bubble: pictures by their preview, voice messages with a player, the rest as rows. Nothing but a preview is fetched before a tap. */
export function MessageFiles({ engine, messageId, files, onOpen }: { engine: ChatEngine; messageId: string; files: ChatThreadFile[]; onOpen: (file: ChatThreadFile) => void }) {
  return (
    <ul aria-label={t('Files')} className="mb-1 space-y-1.5">
      {files.map(file => (
        <li key={file.id}>
          {file.voice_seconds !== null ? <Voice engine={engine} messageId={messageId} file={file} />
            : file.picture && pictureType(file) ? <Picture engine={engine} messageId={messageId} file={file} onOpen={() => onOpen(file)} />
            : <FileRow engine={engine} messageId={messageId} file={file} onOpen={isPdf(file) ? () => onOpen(file) : undefined} />}
        </li>
      ))}
    </ul>
  );
}
