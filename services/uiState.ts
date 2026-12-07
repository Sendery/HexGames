import { WorkspaceUIState, WorkspaceUIStatePatch } from '../types';

/** Merge a partial UI patch (nested objects included) into the full UI state. */
export function mergeUiState(
  current: WorkspaceUIState,
  patch: WorkspaceUIStatePatch | undefined
): WorkspaceUIState {
  if (!patch) return current;
  const next: WorkspaceUIState = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || key === 'layers' || key === 'filters' || key === 'timelineFilters' || key === 'compendiumFilters') continue;
    (next as unknown as Record<string, unknown>)[key] = value;
  }
  if (patch.layers) next.layers = { ...current.layers, ...patch.layers };
  if (patch.timelineFilters) next.timelineFilters = { ...current.timelineFilters, ...patch.timelineFilters };
  if (patch.compendiumFilters) next.compendiumFilters = { ...current.compendiumFilters, ...patch.compendiumFilters };
  if (patch.filters) {
    next.filters = {
      search: patch.filters.search ?? current.filters.search,
      categories: { ...current.filters.categories, ...(patch.filters.categories ?? {}) },
      statuses: { ...current.filters.statuses, ...(patch.filters.statuses ?? {}) },
    };
  }
  return next;
}
