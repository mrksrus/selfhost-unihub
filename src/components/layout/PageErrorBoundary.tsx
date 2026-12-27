import { Component, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/page-states';
import { t } from '@/i18n';

/**
 * Around the open page only, so the navigation keeps working when a page
 * cannot be drawn (or its code cannot be loaded, which Reload fetches anew).
 * `at` is the navigation the page belongs to: the next one is drawn again.
 */
export class PageErrorBoundary extends Component<{ at: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidUpdate(before: { at: string }, was: { failed: boolean }) {
    if (was.failed && before.at !== this.props.at) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="flex h-full items-center justify-center p-6">
        <EmptyState icon={TriangleAlert} title={t('Something went wrong on this page')} description={t('Reload it, or open another page.')}
          action={<Button variant="outline" onClick={() => window.location.reload()}>{t('Reload')}</Button>} />
      </div>
    );
  }
}
