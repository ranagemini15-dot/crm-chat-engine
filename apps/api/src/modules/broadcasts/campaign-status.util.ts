import { CampaignStatus } from '@crm/shared';

export interface CampaignCounts {
  totalTargets: number;
  sentCount: number;
  failedCount: number;
}

/**
 * Computes granular campaign final status.
 * Never marks a campaign `completed` if `sentCount === 0` or if any item failed.
 */
export function computeCampaignFinalStatus(counts: CampaignCounts): CampaignStatus {
  if (counts.sentCount <= 0) {
    return CampaignStatus.FAILED;
  }

  if (counts.failedCount > 0) {
    return CampaignStatus.COMPLETED_WITH_ERRORS;
  }

  return CampaignStatus.COMPLETED;
}
