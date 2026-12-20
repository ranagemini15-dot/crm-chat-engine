import { fetchLoyaltySummaryAction } from './actions';
import { LoyaltyWorkspace } from './components/LoyaltyWorkspace';

export const dynamic = 'force-dynamic';

export default async function LoyaltyPage() {
  const res = await fetchLoyaltySummaryAction();

  return (
    <LoyaltyWorkspace
      initialSummary={res.ok ? res.data : null}
      initialError={res.ok ? null : res.unauthorized ? null : res.error}
    />
  );
}
