import { act, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useSystemBack } from '@/hooks/use-system-back';

// The Android app's Back asks the page first: one layer per press, the dialog
// on top before the screen's open detail, and false when nothing is open.
function Screen({ closeDetail }: { closeDetail: () => void }) {
  const [dialog, setDialog] = useState(true);
  const [detail, setDetail] = useState(true);
  useSystemBack(detail && (() => { closeDetail(); setDetail(false); }));
  return (
    <>
      {detail && <p>Detail</p>}
      <Dialog open={dialog} onOpenChange={setDialog}>
        <DialogContent><DialogTitle>Sheet</DialogTitle><DialogDescription>Over the detail</DialogDescription></DialogContent>
      </Dialog>
    </>
  );
}

describe('system Back in the Android app', () => {
  it('closes the dialog, then the detail, then answers that nothing is left', async () => {
    const closeDetail = vi.fn();
    render(<Screen closeDetail={closeDetail} />);
    const back = () => { let handled = false; act(() => { handled = window.UniHubBack!(); }); return handled; };
    expect(back()).toBe(true);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(closeDetail).not.toHaveBeenCalled();
    expect(screen.getByText('Detail')).toBeTruthy();
    expect(back()).toBe(true);
    await waitFor(() => expect(screen.queryByText('Detail')).toBeNull());
    expect(closeDetail).toHaveBeenCalledOnce();
    expect(back()).toBe(false);
  });
});
