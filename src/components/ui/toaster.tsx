import { useEffect, useRef } from "react";
import { useToast } from "@/hooks/use-toast";
import { Toast, ToastClose, ToastDescription, ToastProvider, ToastTitle, ToastViewport } from "@/components/ui/toast";
import { t } from "@/i18n";

export function Toaster() {
  const { toasts } = useToast();
  const viewport = useRef<HTMLOListElement>(null);
  // On a phone the page's main button rises over an open notice (FloatingAction): the notice's height and the gap above it.
  useEffect(() => {
    const list = viewport.current;
    if (!list || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement.style;
    const observer = new ResizeObserver(() => root.setProperty("--notice-height", list.childElementCount ? `${list.offsetHeight - 16}px` : "0px"));
    observer.observe(list);
    return () => { observer.disconnect(); root.removeProperty("--notice-height"); };
  }, []);

  return (
    <ToastProvider label={t('Notification')}>
      {toasts.map(function ({ id, title, description, action, stays: _stays, ...props }) {
        return (
          <Toast key={id} {...props}>
            <div className="grid gap-1">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && <ToastDescription>{description}</ToastDescription>}
            </div>
            {action}
            <ToastClose />
          </Toast>
        );
      })}
      <ToastViewport ref={viewport} label={t('Notifications ({hotkey})', { hotkey: 'F8' })} />
    </ToastProvider>
  );
}
