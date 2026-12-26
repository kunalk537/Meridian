"use client";

/**
 * React Query hooks over the Supabase data layer (lib/data/*). Feature units
 * consume these so screens never talk to Supabase directly.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ProviderInfo } from "@/lib/api-client";
import type { CatalogStatus } from "@/lib/catalog/sync";
import { listSavedParts, removeSavedPart, savePart } from "@/lib/data/saved";
import { listSearchHistory, recordSearch } from "@/lib/data/history";
import {
  createProject,
  deleteProject,
  listProjects,
  updateProject,
} from "@/lib/data/projects";
import { addBomLines, listBomLines, removeBomLine, updateBomLine } from "@/lib/data/bom";
import type { NewBomLine } from "@/lib/data/bom";
import { listProviderPrefs, setProviderPref } from "@/lib/data/providerPrefs";

export function useSavedParts() {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["saved-parts"], queryFn: () => listSavedParts() });
  const invalidate = () => qc.invalidateQueries({ queryKey: ["saved-parts"] });
  const save = useMutation({ mutationFn: savePart, onSuccess: invalidate });
  const remove = useMutation({
    mutationFn: ({ provider, partId }: { provider: string; partId: string }) =>
      removeSavedPart(provider, partId),
    onSuccess: invalidate,
  });
  return { ...query, save, remove };
}

export function useSearchHistory(limit = 20) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["search-history", limit],
    queryFn: () => listSearchHistory(limit),
  });
  const record = useMutation({
    mutationFn: recordSearch,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["search-history"] }),
  });
  return { ...query, record };
}

export function useProjects() {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["projects"], queryFn: () => listProjects(), refetchOnWindowFocus: true });
  const invalidate = () => qc.invalidateQueries({ queryKey: ["projects"] });
  const create = useMutation({ mutationFn: createProject, onSuccess: invalidate });
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Parameters<typeof updateProject>[1] }) =>
      updateProject(id, patch),
    onSuccess: invalidate,
  });
  const remove = useMutation({ mutationFn: deleteProject, onSuccess: invalidate });
  return { ...query, create, update, remove };
}

export function useBom(projectId: string) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["bom", projectId],
    queryFn: () => listBomLines(projectId),
    enabled: Boolean(projectId),
    refetchOnWindowFocus: true, // an MCP client may have edited it
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: ["bom", projectId] });
  const add = useMutation({
    mutationFn: (input: NewBomLine[]) => addBomLines(projectId, input),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Parameters<typeof updateBomLine>[1] }) =>
      updateBomLine(id, patch),
    onSuccess: invalidate,
  });
  const remove = useMutation({ mutationFn: removeBomLine, onSuccess: invalidate });
  return { ...query, add, update, remove };
}

/** Sources the user has switched off, in the form the search API takes. */
export function useEnabledProviders(): { ready: boolean; providers: ProviderInfo[]; enabled: string[]; catalog?: CatalogStatus } {
  const list = useQuery({ queryKey: ["providers"], queryFn: () => api.providers(), staleTime: 60_000, refetchInterval: (query) => (query.state.data?.catalog.state === "building" && !query.state.data.catalog.error ? 3000 : false) });
  const prefs = useQuery({ queryKey: ["provider-prefs"], queryFn: () => listProviderPrefs() });
  const providers = list.data?.providers ?? [];
  const off = new Set((prefs.data ?? []).filter((p) => !p.enabled).map((p) => p.provider));
  const enabled = providers.filter((p) => p.configured && p.capabilities.includes("search") && !off.has(p.name)).map((p) => p.name);
  return { ready: !list.isLoading && !prefs.isLoading, providers, enabled, catalog: list.data?.catalog };
}

export function useProviderPrefs() {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["provider-prefs"], queryFn: () => listProviderPrefs() });
  const set = useMutation({
    mutationFn: ({ provider, enabled }: { provider: string; enabled: boolean }) =>
      setProviderPref(provider, enabled),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["provider-prefs"] }),
  });
  return { ...query, set };
}
