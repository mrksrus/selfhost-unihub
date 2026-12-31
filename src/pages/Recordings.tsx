import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { FileAudio, Loader2, Mic, Pause, Play, Search, Square, Tag, Trash2, Upload, Layers } from 'lucide-react';
import { api } from '@/lib/api';
import { saveFile } from '@/lib/platform';
import { runRecordingUpload, type RecordingUploadJob } from '@/lib/recording-upload';
import {
  canDiscardQueuedRecordings, deleteStoredRecording, discardStoredRecording, readStoredRecordingBlob, saveStoredRecording, updateStoredRecording,
  type StoredRecording,
} from '@/lib/recording-queue';
import {
  chordsLengthError, emptyRecordingDetails, filenameWithoutExtension, formatDuration, recordingDetailsFrom, recordingDetailsPayload, toDatetimeLocalValue,
  type RecordingDetailsForm,
} from '@/lib/recording-format';
import { recordingCategories, recordingCategoryLabels, recordingsApi, recordingsQueryKeys, type Recording, type RecordingCategory } from '@/lib/recordings-api';
import { closeUploadNotices, kickRecordingUploads, pageUploadRequest, stopRecordingUploads, useStoredRecordings } from '@/hooks/use-recording-uploads';
import { useAudioCapture } from '@/hooks/use-audio-capture';
import { useAuth } from '@/contexts/useAuth';
import { useBinActions } from '@/hooks/use-bin-actions';
import { BinView } from '@/components/bin/BinView';
import { useToast } from '@/hooks/use-toast';
import { useSessionMutation } from '@/hooks/use-session-mutation';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { EmptyState, ErrorState, LoadingState, RefreshFailed } from '@/components/ui/page-states';
import { SectionCard } from '@/components/ui/section-card';
import { NarrowOnly, PageBody, PageHeader, PageShell, PanelGroup, PanelHeader, PanelItem } from '@/components/layout/PageShell';
import { RecordingFields } from '@/components/recordings/RecordingFields';
import { DeviceRecordingRow, RecordingRow } from '@/components/recordings/RecordingRows';
import { t, tc } from '@/i18n';

type PendingAudio = {
  blob: Blob;
  filename: string;
  contentType: string;
  source: 'recorded' | 'imported';
  durationSeconds: number | null;
  // The copy kept on this device, when the browser allows it.
  jobId: string | null;
};

const EMPTY_RECORDINGS: Recording[] = [];
const AUDIO_FILE = /\.(mp3|m4a|mp4|wav|ogg|webm|flac|aac|aiff|aif)$/i;

const Recordings = () => {
  const { toast } = useToast();
  const bin = useBinActions('recordings');
  const { user } = useAuth();
  const userId = user?.id;
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingPlayerRef = useRef<HTMLAudioElement>(null);
  const [pendingAudio, setPendingAudio] = useState<PendingAudio | null>(null);
  const [pendingAudioUrl, setPendingAudioUrl] = useState<string | null>(null);
  const [details, setDetails] = useState<RecordingDetailsForm>(emptyRecordingDetails);
  const [search, setSearch] = useState(() => params.get('search') || '');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Recording | null>(null);
  const [editForm, setEditForm] = useState<RecordingDetailsForm>(emptyRecordingDetails);
  const [deleteTarget, setDeleteTarget] = useState<Recording | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [discardTarget, setDiscardTarget] = useState<StoredRecording | null>(null);
  // Set when the server did not confirm cancelling the upload; asks again.
  const [discardUnconfirmed, setDiscardUnconfirmed] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const { recordings: storedRecordings, progress: storedProgress, available: deviceStorageAvailable } = useStoredRecordings();
  const otherStoredRecordings = storedRecordings.filter(item => item.id !== pendingAudio?.jobId);

  const categoryParam = params.get('category');
  const categoryFilter: 'all' | RecordingCategory = recordingCategories.includes(categoryParam as RecordingCategory) ? categoryParam as RecordingCategory : 'all';
  const tagFilter = params.get('tag') || '';
  const binView = params.get('view') === 'bin';
  // One navigation per choice. Each call starts from this render's params, so
  // two calls in one handler would let the second bring the first's change back
  // (leaving the bin and choosing a category are one change).
  const show = (changes: Partial<Record<'view' | 'category' | 'tag', string | null>>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) { if (value) next.set(key, value); else next.delete(key); }
    setParams(next, { replace: true });
  };
  const setFilter = (key: 'category' | 'tag', value: string | null) => show({ view: null, [key]: value });

  const capture = useAudioCapture({
    userId,
    draftTitle: details.title,
    onStart: () => setPendingAudio(null),
    onCaptured: audio => {
      setPendingAudio({ blob: audio.blob, filename: audio.filename, contentType: 'audio/wav', source: 'recorded', durationSeconds: audio.durationSeconds, jobId: audio.jobId });
      setDetails(prev => ({ ...prev, title: audio.title, recordedAt: toDatetimeLocalValue(audio.stoppedAt) }));
    },
  });

  const recordingFilters = useMemo(() => ({
    search,
    tag: tagFilter,
    category: categoryFilter === 'all' ? undefined : categoryFilter,
  }), [categoryFilter, search, tagFilter]);

  const recordingsQuery = useQuery({
    queryKey: recordingsQueryKeys.list(recordingFilters),
    queryFn: () => recordingsApi.list(recordingFilters),
  });
  const recordings = recordingsQuery.data ?? EMPTY_RECORDINGS;
  const allTags = useMemo(() => {
    const tags = new Set<string>(tagFilter ? [tagFilter] : []);
    for (const recording of recordings) for (const tagName of recording.tags || []) tags.add(tagName);
    return Array.from(tags).sort((a, b) => a.localeCompare(b));
  }, [recordings, tagFilter]);

  useEffect(() => {
    if (!pendingAudio) {
      setPendingAudioUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(pendingAudio.blob);
    setPendingAudioUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [pendingAudio]);

  const resetForm = () => {
    setPendingAudio(null);
    setDetails(emptyRecordingDetails());
    setUploadProgress(null);
  };

  const saveAudio = useMutation({
    mutationFn: async (audio: PendingAudio): Promise<'queued' | 'uploaded'> => {
      // Refused before the recording is queued: a queued upload cannot be edited.
      const chordsError = chordsLengthError(details);
      if (chordsError) throw new Error(chordsError);
      const fields = recordingDetailsPayload(details);
      // An imported file's length is the one its player read; a file that does not say has none.
      const length = audio.durationSeconds ?? pendingPlayerRef.current?.duration;
      const jobDetails: RecordingUploadJob['details'] = {
        ...fields,
        title: fields.title || filenameWithoutExtension(audio.filename),
        original_filename: audio.filename,
        content_type: audio.contentType || audio.blob.type || 'audio/webm',
        duration_seconds: Number.isFinite(length) ? length! : null,
        source: audio.source,
      };
      const id = audio.jobId ?? crypto.randomUUID();

      // Kept on the device first, so the upload can finish in the background
      // and survives a closed app.
      if (userId) {
        try {
          const queued = audio.jobId
            ? await updateStoredRecording(audio.jobId, { state: 'queued', details: jobDetails, error: null })
            : null;
          if (!queued) {
            const now = Date.now();
            await saveStoredRecording({
              id, userId, state: 'queued', details: jobDetails, size: audio.blob.size, bytesUploaded: 0,
              error: null, recovered: false, createdAt: now, updatedAt: now,
            }, audio.blob);
          }
          // Asks the browser not to clear the stored audio when space runs low.
          void navigator.storage?.persist?.().catch(() => false);
          kickRecordingUploads();
          return 'queued';
        } catch {
          // No device storage (for example some private windows). Upload
          // directly; the page has to stay open until it finishes.
        }
      }

      setUploadProgress(0);
      const outcome = await runRecordingUpload({ id, blob: audio.blob, details: jobDetails }, {
        request: pageUploadRequest,
        onProgress: bytes => setUploadProgress(Math.round((bytes / audio.blob.size) * 100)),
      });
      if (outcome.kind === 'done') return 'uploaded';
      if (outcome.kind === 'signed-out') throw new Error(t('Sign in again, then save the recording.'));
      throw new Error(outcome.kind === 'paused' ? t('The upload was paused.') : outcome.error);
    },
    onSuccess: (result) => {
      resetForm();
      if (result === 'uploaded') {
        queryClient.invalidateQueries({ queryKey: recordingsQueryKeys.all });
        toast({ title: t('Recording saved') });
      } else {
        toast({ title: t('Uploading recording'), description: t('It is kept on this device until the upload finishes. You can leave this page.') });
      }
    },
    onError: (error: Error) => {
      setUploadProgress(null);
      toast({ title: t('Recording upload failed'), description: error.message, variant: 'destructive' });
    },
  });

  const discardPendingAudio = () => {
    const jobId = pendingAudio?.jobId;
    resetForm();
    if (jobId) void deleteStoredRecording(jobId).catch(() => {});
  };

  const continueStoredRecording = async (item: StoredRecording) => {
    const blob = await readStoredRecordingBlob(item.id).catch(() => null);
    if (!blob) {
      toast({ title: t('The audio of this recording is missing on this device'), variant: 'destructive' });
      return;
    }
    setPendingAudio({
      blob,
      filename: item.details.original_filename,
      contentType: item.details.content_type,
      source: item.details.source,
      durationSeconds: item.details.duration_seconds,
      jobId: item.id,
    });
    setDetails({
      title: item.details.title,
      description: item.details.description || '',
      tags: (item.details.tags || []).join(', '),
      category: item.details.category || 'none',
      recordedAt: toDatetimeLocalValue(item.details.recorded_at || new Date(item.createdAt)),
      chords: item.details.metadata?.chords || '',
    });
  };

  const retryStoredRecording = async (item: StoredRecording) => {
    if (item.state === 'failed') await updateStoredRecording(item.id, { state: 'queued', error: null }).catch(() => null);
    kickRecordingUploads();
  };

  // A queued recording may be uploading from this page, another tab or the
  // service worker; discarding stops this page's uploads, waits for the upload
  // lock and cancels the server's partial copy before deleting it here.
  const discardRecording = async (item: StoredRecording, force: boolean) => {
    setDiscarding(true);
    try {
      if (item.state === 'draft') {
        await deleteStoredRecording(item.id);
        setDiscardTarget(null);
        return;
      }
      if (item.state === 'queued') stopRecordingUploads();
      const result = await discardStoredRecording(item.id, pageUploadRequest, { force });
      if (result.kind === 'not-cancelled') {
        setDiscardUnconfirmed(true);
        return;
      }
      setDiscardTarget(null);
      if (result.kind === 'busy' || result.kind === 'unsupported') {
        toast({ title: t('Recording is still uploading'), description: t('Try discarding it again in a moment.'), variant: 'destructive' });
        return;
      }
      void closeUploadNotices([`recording-upload:${item.id}`]);
      if (result.kind === 'uploaded') {
        queryClient.invalidateQueries({ queryKey: recordingsQueryKeys.all });
        toast({ title: t('Recording was already uploaded'), description: item.details.title ? t('{title} finished uploading before it could be discarded. Delete it from your recordings if you do not want it.', { title: item.details.title })
          : t('The recording finished uploading before it could be discarded. Delete it from your recordings if you do not want it.') });
      }
    } catch {
      setDiscardTarget(null);
      toast({ title: t('Recording was not discarded'), variant: 'destructive' });
    } finally {
      setDiscarding(false);
      if (item.state === 'queued') kickRecordingUploads();
    }
  };

  const downloadStoredRecording = async (item: StoredRecording) => {
    const blob = await readStoredRecordingBlob(item.id).catch(() => null);
    if (blob) await saveFile(blob, item.details.original_filename).catch(() => toast({ title: t('Could not save the recording'), variant: 'destructive' }));
    else toast({ title: t('The audio of this recording is missing on this device'), variant: 'destructive' });
  };

  const updateRecording = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Parameters<typeof recordingsApi.update>[1] }) => recordingsApi.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: recordingsQueryKeys.all });
      setEditing(null);
      toast({ title: t('Recording updated') });
    },
    onError: (error: Error) => {
      toast({ title: t('Could not update recording'), description: error.message, variant: 'destructive' });
    },
  });

  const deleteRecording = useSessionMutation({
    mutationFn: ({ id }: { id: string; title: string }) => recordingsApi.delete(id),
    // The recording waits in the bin with its file; the notice offers Undo.
    // Session-bound: an answer after an account switch names no title.
    onSuccess: (binItemIds, { title }) => {
      queryClient.invalidateQueries({ queryKey: recordingsQueryKeys.all });
      setDeleteTarget(null);
      bin.movedToBin(title || t('The recording'), binItemIds);
    },
    onError: (error: Error) => {
      toast({ title: t('Could not delete recording'), description: error.message, variant: 'destructive' });
    },
  });

  const handleImportFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('audio/') && !AUDIO_FILE.test(file.name)) {
      toast({ title: t('Please choose an audio file'), variant: 'destructive' });
      return;
    }
    setPendingAudio({ blob: file, filename: file.name, contentType: file.type || 'audio/mpeg', source: 'imported', durationSeconds: null, jobId: null });
    setDetails({ ...emptyRecordingDetails(), title: filenameWithoutExtension(file.name) });
  };

  const downloadRecording = async (recording: Recording, exportMp3: boolean) => {
    try {
      setExportingId(recording.id);
      const query = exportMp3 ? 'download=1&format=mp3' : 'download=1';
      const { blob, filename } = await api.getBlob(`/recordings/${recording.id}/file?${query}`);
      await saveFile(blob, filename || recording.original_filename || `${recording.title}.${exportMp3 ? 'mp3' : 'audio'}`);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : t('Download failed');
      toast({ title: exportMp3 ? t('MP3 export failed') : t('Download failed'), description: message, variant: 'destructive' });
    } finally {
      setExportingId(null);
    }
  };

  const busy = capture.state !== 'idle';
  // Record while the browser or Android still asks for the microphone: the
  // same start, shown as starting (a spinner for the microphone, disabled)
  // until it answers. The label stays "Record" so the panel title keeps its room.
  const starting = capture.starting;
  const recordAction = (narrow: boolean) => (
    <Button size="sm" onClick={() => void capture.start()} disabled={starting || busy || !!pendingAudio}
      aria-label={starting ? t('Starting recording') : narrow ? t('Record') : undefined}>
      {starting ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Mic aria-hidden="true" />}
      <span className={narrow ? 'hidden sm:inline' : undefined}>{t('Record')}</span>
    </Button>
  );
  const filtered = !!(search || tagFilter || categoryFilter !== 'all');
  const scope = binView ? t('Bin') : [categoryFilter === 'all' ? t('All recordings') : recordingCategoryLabels[categoryFilter], tagFilter].filter(Boolean).join(' · ');

  const panel = (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <PanelHeader title={t('Recordings')} action={recordAction(false)} />
      <PanelGroup>
        <PanelItem icon={Layers} active={!binView && categoryFilter === 'all'} onSelect={() => setFilter('category', null)}>{t('All recordings')}</PanelItem>
        {recordingCategories.filter(item => item !== 'none').map(item => (
          <PanelItem key={item} icon={FileAudio} active={!binView && categoryFilter === item} onSelect={() => setFilter('category', item)}>{recordingCategoryLabels[item]}</PanelItem>
        ))}
      </PanelGroup>
      {allTags.length > 0 && (
        <PanelGroup label={t('Tags')}>
          {allTags.map(tag => (
            <PanelItem key={tag} icon={Tag} active={tagFilter === tag} onSelect={() => setFilter('tag', tagFilter === tag ? null : tag)}>{tag}</PanelItem>
          ))}
        </PanelGroup>
      )}
      <PanelGroup>
        <PanelItem icon={Upload} onSelect={() => fileInputRef.current?.click()}>{t('Import audio file')}</PanelItem>
        <PanelItem icon={Trash2} active={binView} onSelect={() => show({ view: 'bin' })}>{t('Bin')}</PanelItem>
      </PanelGroup>
    </div>
  );

  return (
    <PageShell panel={panel} panelLabel={t('Recording lists')}>
      <PageHeader title={t('Recordings')} scope={scope}
        actions={!busy && !pendingAudio && <NarrowOnly>{recordAction(true)}</NarrowOnly>}>
        <div className="flex h-12 items-center gap-2 px-4 md:px-6">
          <div className="relative w-full max-w-md">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={t('Search recordings')} aria-label={t('Search recordings')} className="h-9 pl-9" disabled={binView} />
          </div>
        </div>
      </PageHeader>

      <PageBody width="reading">
        {busy && (
          <section aria-label={t('Recorder')} className="mb-4 flex flex-wrap items-center gap-3 rounded-card bg-card px-4 py-3">
            <span aria-hidden="true" className={capture.state === 'recording' ? 'h-2.5 w-2.5 rounded-full bg-destructive motion-safe:animate-pulse' : 'h-2.5 w-2.5 rounded-full bg-muted-foreground'} />
            <span className="text-sm font-medium">{capture.state === 'recording' ? tc('state', 'Recording') : t('Paused')}</span>
            <span className="font-mono text-sm tabular-nums text-muted-foreground" aria-live="off">{capture.elapsedSeconds > 0 ? formatDuration(capture.elapsedSeconds) : '0:00'}</span>
            <div className="ml-auto flex gap-2">
              {capture.state === 'recording'
                ? <Button variant="outline" size="sm" onClick={capture.pause}><Pause aria-hidden="true" />{t('Pause')}</Button>
                : <Button variant="outline" size="sm" onClick={capture.resume}><Play aria-hidden="true" />{t('Resume')}</Button>}
              <Button size="sm" onClick={() => void capture.stop()}><Square aria-hidden="true" />{t('Stop')}</Button>
            </div>
          </section>
        )}

        {pendingAudio && (
          <section aria-labelledby="new-recording-heading" className="mb-4 space-y-4 rounded-card bg-card p-4">
            <h2 id="new-recording-heading" className="text-base font-semibold">{pendingAudio.source === 'recorded' ? t('Save the recording') : t('Save the imported audio')}</h2>
            {pendingAudioUrl && <audio ref={pendingPlayerRef} controls preload="metadata" className="w-full" src={pendingAudioUrl} />}
            <RecordingFields id="recording" value={details} onChange={setDetails} />
            {uploadProgress !== null && <Progress value={uploadProgress} />}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={discardPendingAudio} disabled={saveAudio.isPending}>{t('Discard')}</Button>
              <Button onClick={() => saveAudio.mutate(pendingAudio)} disabled={saveAudio.isPending || !details.title.trim()}>
                {saveAudio.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Save recording')}
              </Button>
            </div>
          </section>
        )}

        {otherStoredRecordings.length > 0 && (
          <SectionCard label={t('On this device')} title={t('On this device')} className="mb-4">
            <p className="mb-1 px-3 text-xs text-muted-foreground">{t('Not on the server yet. Uploads continue in the background.')}</p>
            <ul>
              {otherStoredRecordings.map(item => (
                <DeviceRecordingRow key={item.id} item={item} bytesUploaded={storedProgress[item.id] ?? item.bytesUploaded}
                  canContinue={!pendingAudio && !busy && !starting} canDiscard={item.state !== 'queued' || canDiscardQueuedRecordings()}
                  onContinue={() => void continueStoredRecording(item)} onRetry={() => void retryStoredRecording(item)}
                  onDownload={() => void downloadStoredRecording(item)} onDiscard={() => { setDiscardUnconfirmed(false); setDiscardTarget(item); }} />
              ))}
            </ul>
          </SectionCard>
        )}

        {!deviceStorageAvailable && (
          <p className="mb-6 text-sm text-muted-foreground">{t('This browser does not allow storing recordings on the device. Keep the app open until an upload finishes.')}</p>
        )}

        {!binView && <RefreshFailed query={recordingsQuery} />}
        {binView ? <BinView module="recordings" />
          : recordingsQuery.isLoading ? <LoadingState label={t('Loading recordings…')} />
          : recordingsQuery.isLoadingError ? <ErrorState title={t('Could not load recordings')} error={recordingsQuery.error} onRetry={() => void recordingsQuery.refetch()} retrying={recordingsQuery.isFetching} />
          : recordings.length === 0 ? (
            <EmptyState icon={FileAudio} title={filtered ? t('No recordings match') : t('No recordings yet')}
              description={filtered ? t('Try another search, category or tag.') : t('Record with the microphone, or import an audio file.')}
              action={!filtered && !busy && !pendingAudio ? <Button variant="outline" onClick={() => fileInputRef.current?.click()}><Upload aria-hidden="true" />{t('Import audio file')}</Button> : undefined} />
          ) : (
            <SectionCard label={t('Library')} title={(otherStoredRecordings.length > 0 || pendingAudio) && t('Library')}>
              <ul>
                {recordings.map(recording => (
                  <RecordingRow key={recording.id} recording={recording} playing={playingId === recording.id} exporting={exportingId === recording.id} activeTag={tagFilter}
                    onPlay={() => setPlayingId(playingId === recording.id ? null : recording.id)}
                    onEdit={() => { setEditing(recording); setEditForm(recordingDetailsFrom(recording)); }}
                    onDownload={mp3 => void downloadRecording(recording, mp3)} onDelete={() => setDeleteTarget(recording)}
                    onTag={tag => setFilter('tag', tagFilter === tag ? null : tag)} />
                ))}
              </ul>
            </SectionCard>
          )}
      </PageBody>

      <input ref={fileInputRef} type="file" accept="audio/*,.mp3,.m4a,.mp4,.wav,.ogg,.webm,.flac,.aac,.aiff,.aif" className="hidden"
        onChange={event => { handleImportFile(event.target.files?.[0]); event.target.value = ''; }} />

      <Dialog open={!!editing} onOpenChange={open => { if (!open) setEditing(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>{t('Edit recording')}</DialogTitle></DialogHeader>
          <form className="space-y-4" onSubmit={event => {
            event.preventDefault();
            if (editing) updateRecording.mutate({ id: editing.id, payload: recordingDetailsPayload(editForm) });
          }}>
            <RecordingFields id="edit-recording" value={editForm} onChange={setEditForm} />
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>{t('Cancel')}</Button>
              <Button type="submit" disabled={updateRecording.isPending || !editForm.title.trim()}>
                {updateRecording.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}{t('Save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!discardTarget} onOpenChange={open => { if (!open && !discarding) setDiscardTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{discardUnconfirmed ? t('Discard anyway?') : t('Discard recording?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {discardUnconfirmed
                ? t('The server did not confirm cancelling the upload. Discarding now deletes the audio on this device; the part already uploaded is removed when the upload expires, and you may still get a notice that it stalled.')
                : discardTarget?.state === 'queued'
                  ? (discardTarget.details.title ? t('{title} has not finished uploading. Discarding cancels the upload and deletes its audio for good.', { title: discardTarget.details.title })
                    : t('This recording has not finished uploading. Discarding cancels the upload and deletes its audio for good.'))
                  : discardTarget?.details.title ? t('{title} is only on this device. Discarding deletes its audio for good.', { title: discardTarget.details.title })
                  : t('This recording is only on this device. Discarding deletes its audio for good.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={discarding}>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} disabled={discarding}
              onClick={event => { event.preventDefault(); if (discardTarget) void discardRecording(discardTarget, discardUnconfirmed); }}>
              {discarding && <Loader2 aria-hidden="true" className="animate-spin" />}{discardUnconfirmed ? t('Discard anyway') : t('Discard')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={open => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Delete recording?')}</AlertDialogTitle>
            <AlertDialogDescription>{deleteTarget?.title ? t('{title} goes to the bin with its audio file, and can be restored from there.', { title: deleteTarget.title }) : t('This recording goes to the bin with its audio file, and can be restored from there.')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} onClick={() => { if (deleteTarget) deleteRecording.mutate({ id: deleteTarget.id, title: deleteTarget.title }); }}>{t('Delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
};

export default Recordings;
