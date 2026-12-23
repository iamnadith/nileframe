import { ReactNode } from 'react';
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
      alignIconToTitle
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
          <div className="min-w-0 flex-1 py-1 font-bold leading-5 text-main">
            {title}
            {experimental &&
              <ExperimentalBadge className="ml-2 translate-y-[0.5px]" />}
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
