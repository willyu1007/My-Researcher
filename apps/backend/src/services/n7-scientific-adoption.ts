import type { ClaimBoundaryAssessment } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import { AppError } from '../errors/app-error.js';

/** PI closure/report hashes do not establish managed confirmation access or actual-ledger adoption. */
export function assertN7ExploratoryClaimUse(boundary: Pick<ClaimBoundaryAssessment, 'evidence_use'>): void {
  if (boundary.evidence_use === 'independent_confirmation') {
    throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Independent confirmation adoption is not qualified for the PI result chain.', {
      reason_code: 'N7_CONFIRMATION_ADOPTION_UNVERIFIED',
      qualification: 'blocked', next_action: 'use_exploratory_scope_or_managed_confirmation_adoption',
    });
  }
}
