import { ReactNode } from 'react';
import { clsx } from 'clsx/lite';
import StatusIcon from './StatusIcon';
import ExperimentalBadge from './ExperimentalBadge';
import ScoreCardRow from './ScoreCardRow';

export default function ChecklistRow({
  title,
  status,
  isPending,
  optional,
  showWarning,
  experimental,
  action,
  children,
}: {
  title: string
  status: boolean
  isPending?: boolean
  optional?: boolean
  showWarning?: boolean
  experimental?: boolean
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <ScoreCardRow
      icon={<StatusIcon
        type={status
          ? 'checked'
          : showWarning
            ? 'warning'
            : optional ? 'optional' : 'missing'}
        loading={isPending}
      />}
      content={<>
        <div data-setting-title-row className="flex min-w-0 items-start justify-between gap-2 pb-0.5">
          <div className={clsx(
            'flex min-h-7 min-w-0 flex-1 flex-wrap items-center gap-2',
            'font-bold text-main',
          )}>
            {title}
            {experimental &&
              <ExperimentalBadge className="translate-y-[0.5px]" />}
          </div>
          {action && <div className="flex min-h-7 shrink-0 items-center justify-end gap-2">{action}</div>}
        </div>
        <div className="leading-relaxed text-medium space-y-1.5">
          {children}
        </div>
      </>}
    />
  );
}
