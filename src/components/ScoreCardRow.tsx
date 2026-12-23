import { clsx } from 'clsx/lite';
import { ReactNode, useState } from 'react';
import {
  LuChevronRight,
  LuChevronsDownUp,
  LuChevronsUpDown,
} from 'react-icons/lu';
import LinkWithStatus from './LinkWithStatus';
import Spinner from './Spinner';

const expandAccessoryClasses = clsx(
  'flex items-center justify-center',
  'w-9 h-8',
  '*:shrink-0',
);

export default function ScoreCardRow({
  icon,
  content,
  expandContent,
  expandPath,
  className,
  compact = false,
  alignIconToTitle = false,
}: {
  icon: ReactNode
  content: ReactNode | ((isExpanded?: boolean) => ReactNode)
  expandContent?: ReactNode
  expandPath?: string
  className?: string
  compact?: boolean
  alignIconToTitle?: boolean
}) {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div data-score-card-row className={clsx(
      'flex',
      compact ? 'gap-2 py-1.5' : 'py-2 pr-2',
      className,
    )}>
      <div className={clsx(
        compact ? 'flex w-4 justify-center pt-0.5' : 'flex justify-center w-11 sm:w-14',
        !compact && (alignIconToTitle ? 'pt-3' : 'pt-[8px]'),
        'shrink-0 text-icon',
      )}>
        {icon}
      </div>
      <div className={clsx(
        compact ? 'min-w-0 grow py-0.5 text-sm' : 'min-w-0 grow space-y-2 py-1.5 w-full [overflow-wrap:anywhere]',
        // Allowing expanded content to flow under expand button
        !compact && expandContent && isExpanded && '-mr-6',
      )}>
        <div className={clsx(
          'text-main pr-2',
          // Correct for expanded content in section title
          !compact && expandContent && isExpanded && 'mr-6',
          !compact && expandContent && !isExpanded && 'max-w-full truncate',
        )}>
          {typeof content === 'function'
            ? content(isExpanded)
            : content}
        </div>
        {isExpanded &&
          <div className={clsx(
            'text-medium leading-relaxed', compact && 'pt-2 text-xs',
          )}>
            {expandContent}
          </div>}
      </div>
      {expandContent && <button
        type="button"
        onClick={() => setIsExpanded(!isExpanded)}
        className={compact ? 'flex size-6 shrink-0 items-center justify-center rounded-sm border-0 bg-transparent p-0 text-medium shadow-none hover:text-main' : expandAccessoryClasses}
        aria-expanded={isExpanded}
        aria-label={isExpanded ? 'Hide details' : 'Show details'}
      >
        {isExpanded
          ? <LuChevronsDownUp size={16} />
          : <LuChevronsUpDown size={16} />}
      </button>}
      {expandPath && <LinkWithStatus
        className={compact ? 'button flex size-6 shrink-0 items-center justify-center rounded-sm border-0 bg-transparent p-0 shadow-none' : clsx('button', expandAccessoryClasses)}
        href={expandPath}
      >
        {({ isLoading }) => <> {isLoading
          ? <Spinner />
          : <LuChevronRight size={16} />}
        </>}
      </LinkWithStatus>}
    </div>
  );
}
