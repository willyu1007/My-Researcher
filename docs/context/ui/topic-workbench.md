# Topic Workbench UI Contract *(retired into Paper Workspace)*

> **Status:** The standalone legacy `apps/desktop/src/renderer/modules/topic-workbench/**` module page
> and `ui/styles/desktop-runtime/**` compatibility selectors were retired in T-158 Phase 5. Topic
> selection review and human gates are now owned by the unified Paper Workspace inline decision
> surfaces under `apps/desktop/src/renderer/paper-workspace/` (styled via `ui/styles/ui.css` and
> `ui/styles/paper-workspace.css`).

## Retained authority invariants

- Every topic-selection human decision (evidence landscape, gap selection, N2 constraints, N5 slice
  selection, N7 question contract, N9 refinement, promotion) remains backed by native backend
  contracts and strict human confirmation boundaries.
- Confidence and scores are supporting signals only; they cannot be the sole gate.
- `TitleCard` management status (`draft`, `active`, `promoted`, `parked`) remains separate from the
  current research outcome. Paper Workspace consumes the backend's read-only `research_rejection`
  projection and displays “研究已拒绝” while keeping rejected records audit-read-only (never silently
  erasing rejection history; researchers may branch a new direction instead). A superseding
  checkpoint clears stale rejection without rewriting historical decisions or changing management
  status.
- Historical design rationale for the former standalone workbench remains attributable to T-042 and
  T-087 without being a runtime dependency.
