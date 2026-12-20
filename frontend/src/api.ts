import axios from "axios";
import { useQuery, QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
export type Item = {
  menu_id: string;
  title: string;
  path: string;
  slug: string;
  icon: string;
  menu_type: "internal" | "external";
  target: "_self" | "_blank";
  parent_id: string | null;
  display_order: number;
  is_active: boolean;
  is_visible: boolean;
  required_permissions: string[];
  children: Item[];
  description: string;
};
export type Tree = { revision: number; published: number; items: Item[] };
export type Role = { version: number; role: string; permissions: string[] };
export type User = Role & { username: string };
export const api = axios.create({ baseURL: "/api/v1", timeout: 15000 });
export const client = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});
let refresh: Promise<unknown> | undefined;
api.interceptors.response.use(
  (r) => r,
  async (e) => {
    const c = e.config;
    if (
      e.response?.status === 401 &&
      !c.retried &&
      !["/auth/login", "/auth/refresh", "/auth/logout"].includes(c.url)
    ) {
      c.retried = true;
      await (refresh ??= api
        .post("/auth/refresh")
        .finally(() => (refresh = undefined)));
      return api(c);
    }
    throw e;
  },
);
export function message(e: unknown) {
  return axios.isAxiosError(e)
    ? String(e.response?.data.detail ?? e.message)
    : "Request failed";
}
export function useData<T>(path: string, group: string, enabled = true) {
  return useQuery<T>({
    queryKey: [path, group],
    queryFn: async () => (await api.get(path, { params: { group } })).data,
    enabled,
    refetchInterval: 30000,
  });
}
export function useTree(group: string, draft: boolean) {
  const path = draft ? "/menus/tree" : "/public/tree";
  const result = useData<Tree>(path, group);
  useEffect(() => {
    const src = new EventSource(
      "/api/v1/events?group=" + encodeURIComponent(group) + "&draft=" + draft,
    );
    src.onmessage = (e) => {
      if (
        JSON.parse(e.data).version !==
        client.getQueryData<Tree>([path, group])?.revision
      )
        client.invalidateQueries({ queryKey: [path, group] });
    };
    return () => src.close();
  }, [group, draft]);
  return result;
}
export function flat(items: Item[]): Item[] {
  const result: Item[] = [];
  function visit(item: Item) {
    result.push(item);
    item.children.forEach(visit);
  }
  items.forEach(visit);
  return result;
}

export function matchingBranches(items: Item[], query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return null;
  const visible = new Set<string>();
  function visit(item: Item) {
    item.children.forEach(visit);
    if (
      (item.title + " " + item.path).toLowerCase().includes(needle) ||
      item.children.some((child) => visible.has(child.menu_id))
    ) {
      visible.add(item.menu_id);
    }
  }
  items.forEach(visit);
  return visible;
}
