/** Read-only selection; scientific values and eligibility remain EF-owned. */
export interface ExperimentScientificFinalizationReader {
  listCompletedPreparationIds(after: string | null, limit: number): Promise<string[]>;
  readPreparationRun(preparationId: string): Promise<{ implementation_project_id: string; validation_cycle_id: string; run_id: string; run_manifest_hash: string }>;
  listSourceOutputs(runId: string): Promise<{ run_cell_id: string; source_output_id: string }[]>;
}
