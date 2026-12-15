"use client";

import { useI18n } from "@/i18n/i18n-provider";
import { Button } from "./button";
import { Dialog } from "./dialog";

/** A yes-or-cancel question for a step that cannot be undone. The confirm button waits while `pending`. */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  pendingLabel,
  pending = false,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  pendingLabel?: string;
  pending?: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { dict } = useI18n();

  return (
    <Dialog open={open} onClose={onClose}>
      <div className="flex flex-col gap-4 p-5">
        <h2 className="text-[17px] font-semibold">{title}</h2>
        <p className="text-sm leading-relaxed">{body}</p>
        {error ? (
          <p role="status" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button className="min-h-11" data-autofocus onClick={onClose} disabled={pending}>
            {dict.common.cancel}
          </Button>
          <Button variant="danger" className="min-h-11" onClick={onConfirm} pending={pending}>
            {pending && pendingLabel ? pendingLabel : confirmLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
