import { Badge } from '@/components/ui/badge';

export function StatusBadge({ status, lastProof }) {
  if (status === 'verified') return <Badge variant="verified">Paid</Badge>;
  if (status === 'submitted') return <Badge variant="submitted">Video in review</Badge>;
  if (lastProof === 'rejected') return <Badge variant="rejected">Redo needed</Badge>;
  return <Badge variant="owed">Owed</Badge>;
}
