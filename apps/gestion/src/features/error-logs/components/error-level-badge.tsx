import type { ErrorLogLevel } from '@norde/core/reporting/contracts';
import { Badge } from '@norde/ui/components/badge';

import { ERROR_LOG_LEVEL_LABELS } from '../labels';

export function ErrorLevelBadge({ level }: { readonly level: ErrorLogLevel }) {
  return (
    <Badge variant={level === 'fatal' ? 'destructive' : 'warning'}>
      {ERROR_LOG_LEVEL_LABELS[level]}
    </Badge>
  );
}
