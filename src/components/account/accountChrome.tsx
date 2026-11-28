// Presentational pieces the account view is built from: a labelled field, the
// card frame, and the device status berry.

import type { ReactNode } from "react";
import type { DeviceStatus } from "../../lib/starlinkCloud";

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className='min-w-0'>
      <div className='text-[11px] font-medium uppercase tracking-[0.03em] text-ink-muted'>
        {label}
      </div>
      <div className='mt-1 text-[14px] leading-snug'>{children}</div>
    </div>
  );
}

export function Card({
  title,
  meta,
  children,
  border = true,
}: {
  title: string;
  meta?: ReactNode;
  children: ReactNode;
  border?: boolean;
}) {
  return (
    <div
      className={`flex min-w-0 flex-col ${border ? "border-hairline" : "border-transparent"} rounded-lg border bg-card px-4 py-3.5`}
    >
      <div className='mb-3 flex items-center justify-between gap-3'>
        <span className='text-[14px] font-semibold text-ink'>{title}</span>
        {meta}
      </div>
      {children}
    </div>
  );
}

const STATUS_COLOR: Record<DeviceStatus, string> = {
  online: "var(--status-good)",
  offline: "var(--status-critical)",
  inactive: "var(--ink-muted)",
};

export function StatusDot({ status }: { status: DeviceStatus }) {
  return (
    <span
      className='inline-block h-2 w-2 shrink-0 rounded-full'
      style={{ background: STATUS_COLOR[status] }}
    />
  );
}
