import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Search, SearchX } from 'lucide-react';
import { useAuth } from '@/contexts/useAuth';
import { PHONE_QUERY, useMediaQuery } from '@/hooks/use-mobile';
import { PageBody, PageHeader, PageShell } from '@/components/layout/PageShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SectionCard } from '@/components/ui/section-card';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/page-states';
import { cn } from '@/lib/utils';
import { t, tc, tn, type Language } from '@/i18n';
import { SECTIONS, TOUR_ID, other, textFor, titleFor, writtenFor, type Article, type Reader } from '@/help/content';
import { plainLine, searchHelp } from '@/help/search';
import { HelpText } from '@/help/HelpText';
import { helpHref, storeHelpLanguage, storeReader, storedHelpLanguage, storedReader, useHelpArticles } from '@/help/use-help';

// Help: /help lists the articles by section, /help/<id> shows one. Readable
// without signing in; signed in it is a page of the app like any other
// (docs/HELP.md). Nothing typed or opened here leaves the device.

const SECTION_NAMES: Record<(typeof SECTIONS)[number], string> = {
  start: tc('help section', 'Start'), mail: t('Mail'), contacts: t('Contacts'), calendar: t('Calendar'), todo: t('ToDo'), groups: t('Groups'),
  chat: t('Chat and calls'), media: t('Recordings and Music'), account: t('Your account'), apps: t('Phone apps'), admin: t('Administration'),
};
const READERS: { id: Reader; label: string }[] = [{ id: 'user', label: tc('help reader', 'User') }, { id: 'admin', label: tc('help reader', 'Admin') }];
// i18n-skip: a language is named in itself
const LANGUAGES: { id: Language; label: string; short: string }[] = [{ id: 'en', label: 'English', short: 'EN' }, { id: 'de', label: 'Deutsch', short: 'DE' }];

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const ROW = cn('flex min-h-10 items-center gap-2 rounded-row px-3 py-2 text-[15px] leading-snug hover:bg-muted/50 touch:min-h-12', FOCUS);

/** Two or three choices side by side, as Calendar's view switch. */
function Switch<T extends string>({ label, value, choices, onChange }: { label: string; value: T; choices: { id: T; label: string; name?: string }[]; onChange: (value: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex shrink-0 rounded-full bg-muted p-0.5">
      {choices.map(choice => (
        <button key={choice.id} type="button" role="radio" aria-checked={value === choice.id} aria-label={choice.name} title={choice.name} onClick={() => onChange(choice.id)}
          className={cn('h-8 rounded-full px-3 text-sm transition-colors touch:h-10', FOCUS, value === choice.id ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground')}>
          {choice.label}
        </button>
      ))}
    </div>
  );
}

function ArticleRows({ articles, reader, language, href }: { articles: Article[]; reader: Reader; language: Language; href: (id: string) => string }) {
  return (
    <ul lang={language}>
      {articles.map(article => <li key={article.id}><Link to={href(article.id)} className={ROW}>{titleFor(article, reader)}</Link></li>)}
    </ul>
  );
}

const HelpPage = () => {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const phone = useMediaQuery(PHONE_QUERY);
  const [remembered, setRemembered] = useState(storedReader);
  const [language, setLanguage] = useState(storedHelpLanguage);
  const [query, setQuery] = useState('');
  // The address decides (a link keeps its reader), else what this device remembers.
  const asked = params.get('for');
  const inAddress = asked === 'user' || asked === 'admin' ? asked : null;
  const reader = inAddress ?? remembered;
  const href = (target?: string) => helpHref(target, inAddress);

  const loaded = useHelpArticles(language);
  const articles = useMemo(() => loaded.data ?? [], [loaded.data]);
  const article = id ? articles.find(entry => entry.id === id) : undefined;
  const found = useMemo(() => searchHelp(articles, reader, query), [articles, reader, query]);
  const searching = query.trim().length > 0;

  // A newly opened article is read from its heading on, by a screen reader too.
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = article?.id;
  useEffect(() => { if (shown) heading.current?.focus(); }, [shown]);

  const chooseReader = (next: Reader) => {
    storeReader(next);
    setRemembered(next);
    setParams(current => { current.set('for', next); return current; }, { replace: true });
  };
  const chooseLanguage = (next: Language) => { storeHelpLanguage(next); setLanguage(next); };

  const readerSwitch = <Switch label={t('Help is written for')} value={reader} choices={READERS} onChange={chooseReader} />;
  const languageSwitch = <Switch label={t('Language of the articles')} value={language} onChange={chooseLanguage}
    choices={LANGUAGES.map(entry => phone ? { id: entry.id, label: entry.short, name: entry.label } : entry)} />;

  const listed = articles.filter(entry => writtenFor(entry, reader));
  const tour = articles.find(entry => entry.id === TOUR_ID);
  const sectionName = (section: string) => SECTION_NAMES[section as keyof typeof SECTION_NAMES] ?? section;

  let body;
  if (loaded.isPending) body = <LoadingState label={t('Loading Help…')} />;
  else if (loaded.isError) body = <ErrorState title={t('Help could not be loaded')} error={t('Check your connection and try again.')} onRetry={() => { void loaded.refetch(); }} retrying={loaded.isFetching} />;
  else if (searching) {
    body = (
      <div className="max-w-3xl">
        <p role="status" className="sr-only">{found.hits.length ? tn('{count} result', '{count} results', found.hits.length) : t('Nothing found.')}</p>
        {found.hits.length === 0 ? <EmptyState icon={SearchX} title={t('Nothing found.')} description={t('Try another word, or fewer words.')} /> : (
          <SectionCard label={found.close ? t('Close matches') : t('Results')} title={found.close ? t('Close matches') : t('Results')}>
            {found.close && <p className="px-3 pb-2 text-sm text-muted-foreground">{t('No article has all of these words. These come closest.')}</p>}
            <ul lang={language}>
              {found.hits.map(hit => (
                <li key={hit.article.id}>
                  <Link to={href(hit.article.id)} onClick={() => setQuery('')} className={cn(ROW, 'flex-col items-start gap-0.5 py-2.5')}>
                    <span className="font-medium">{hit.title}</span>
                    {hit.line && <span className="line-clamp-2 text-sm text-muted-foreground">{hit.line}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </SectionCard>
        )}
      </div>
    );
  } else if (id && !article) {
    body = <EmptyState icon={SearchX} title={t('There is no such Help article')} description={t('Search above, or look through all topics.')}
      action={<Button asChild variant="outline"><Link to={href()}>{t('All topics')}</Link></Button>} />;
  } else if (article) {
    const own = article.versions[reader];
    // An administrator's task has only a line for everyone else; an article written for one reader shows as it is to the other.
    const note = reader === 'user' && own && !article.titles.user ? t('This is a task for administrators.')
      : own ? null : reader === 'admin' ? t('This article has no Admin version. This is the User version.') : t('This article has no User version. This is the Admin version.');
    const more = listed.filter(entry => entry.section === article.section && entry.id !== article.id);
    body = (
      <div className="max-w-3xl">
        <Link to={href()} className={cn('-ml-1.5 mb-3 inline-flex h-8 items-center gap-0.5 rounded-full pl-1 pr-2.5 text-sm text-muted-foreground hover:text-foreground touch:h-10', FOCUS)}>
          <ChevronLeft aria-hidden="true" className="h-4 w-4" />{t('All topics')}
        </Link>
        <article lang={language} className="rounded-card bg-card px-5 py-6 md:px-9 md:py-8">
          <h2 ref={heading} tabIndex={-1} className="text-balance text-[26px] font-bold leading-8 tracking-tight outline-none">{titleFor(article, reader)}</h2>
          {note && (
            <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              {note}
              {own && <button type="button" onClick={() => chooseReader(other(reader))} className={cn('rounded-sm text-accent underline underline-offset-2', FOCUS)}>{t('Show the Admin version')}</button>}
            </p>
          )}
          <div className="mt-5"><HelpText text={textFor(article, reader)} language={language} helpHref={target => articles.some(entry => entry.id === target) ? href(target) : null} /></div>
        </article>
        {more.length > 0 && (
          <SectionCard className="mt-4" label={t('More in {section}', { section: sectionName(article.section) })} title={t('More in {section}', { section: sectionName(article.section) })}>
            <ArticleRows articles={more} reader={reader} language={language} href={href} />
          </SectionCard>
        )}
      </div>
    );
  } else {
    body = <>
      {tour && (
        <Link to={href(tour.id)} className={cn('mb-4 flex max-w-3xl items-center gap-4 rounded-card bg-card px-5 py-4 hover:bg-muted/50', FOCUS)}>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-semibold tracking-tight">{titleFor(tour, reader)}</span>
            <span className="mt-0.5 line-clamp-2 block text-sm text-muted-foreground">{plainLine(textFor(tour, reader).split('\n').find(line => line.trim() && !line.startsWith('#')) ?? '')}</span>
          </span>
          <ChevronRight aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground" />
        </Link>
      )}
      <div className="gap-4 lg:columns-2 2xl:columns-3 [&>*]:mb-4 [&>*]:break-inside-avoid">
        {SECTIONS.map(section => {
          const rows = listed.filter(entry => entry.section === section && entry.id !== TOUR_ID);
          return rows.length > 0 && <SectionCard key={section} label={SECTION_NAMES[section]} title={SECTION_NAMES[section]}><ArticleRows articles={rows} reader={reader} language={language} href={href} /></SectionCard>;
        })}
      </div>
    </>;
  }

  return (
    <PageShell>
      {/* Signed out the page stands alone: the mark, and the way back to the sign-in page. */}
      {!user && (
        <div className="flex h-12 shrink-0 items-center gap-2.5 px-4 md:px-6">
          <span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-xs font-bold text-accent-foreground">{t('U')}</span>
          <span className="flex-1 font-semibold tracking-tight">{t('UniHub')}</span>
          <Button asChild variant="ghost" size="sm"><Link to="/auth">{t('Sign in')}</Link></Button>
        </div>
      )}
      <PageHeader title={t('Help')} hideSearch actions={<>{readerSwitch}{!phone && languageSwitch}</>}>
        <div className="flex items-center gap-2 px-4 pb-3 pt-2 md:px-6">
          <div className="relative min-w-0 max-w-3xl flex-1">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label={t('Search Help')} placeholder={t('Search Help')} className="rounded-full pl-10" />
          </div>
          {phone && languageSwitch}
        </div>
      </PageHeader>
      {/* Keyed by what is shown: another article starts at its top. */}
      <PageBody key={searching ? 'search' : id ?? 'topics'}>{body}</PageBody>
    </PageShell>
  );
};

export default HelpPage;
