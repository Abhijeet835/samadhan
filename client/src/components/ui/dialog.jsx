import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function Dialog({ open, onClose, title, children, maxWidth = 'max-w-md' }) {
  const { t } = useTranslation();
  const dialog = useRef(null);
  const heading = useId();
  useEffect(() => {
    if (!open) return;
    const node = dialog.current;
    const previous = document.body.style.overflow;
    node.showModal();
    document.body.style.overflow = 'hidden';
    return () => {
      node.close();
      document.body.style.overflow = previous;
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <dialog ref={dialog} aria-labelledby={heading}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className={`m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] ${maxWidth} overflow-auto rounded-[22px] bg-white text-foreground shadow-2xl backdrop:bg-[#092b24]/55 backdrop:backdrop-blur-sm`}>
      <div className="p-5 sm:p-6">
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 id={heading} className="font-display text-2xl font-semibold leading-tight tracking-tight">{title}</h2>
          <button type="button" onClick={onClose} className="-mr-1 -mt-1 rounded-full p-2 text-muted-foreground hover:bg-muted" aria-label={t('common.close')}>
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </dialog>,
    document.body,
  );
}
