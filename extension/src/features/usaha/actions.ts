// Eksekutor API same-origin untuk fitur Usaha (dependensi fetch disuntikkan, tanpa DOM/chrome.*).
import { extractBusinessStatusDetail, type SingleBusinessDetail } from "./engine.ts";

export interface ApiResult {
  ok: boolean;
  status: number;
  data: unknown;
}

export interface UsahaApiDeps {
  get(path: string): Promise<ApiResult>;
  post(path: string, body: Record<string, unknown>): Promise<ApiResult>;
  makeRequestId(): string;
  sleep(ms: number): Promise<void>;
  isDisposed?: () => boolean;
}

export function extractErrorMessage(data: unknown, fallback: string): string {
  if (typeof data === "object" && data !== null) {
    const rec = data as Record<string, unknown>;
    if (typeof rec.message === "string" && rec.message.trim()) return rec.message.trim();
    if (typeof rec.error === "string" && rec.error.trim()) return rec.error.trim();
    if (typeof rec.error === "object" && rec.error !== null) {
      const nested = (rec.error as Record<string, unknown>).message;
      if (typeof nested === "string" && nested.trim()) return nested.trim();
    }
  }
  return fallback;
}

export async function loadUsahaOverview(deps: UsahaApiDeps): Promise<{
  ok: boolean;
  status: number;
  signedOut: boolean;
  semua: unknown;
  me: unknown;
  error: string | null;
}> {
  const [meRes, semuaRes] = await Promise.all([deps.get("/api/game/me"), deps.get("/api/businesses/semua")]);
  if (meRes.status === 401 || meRes.status === 403 || semuaRes.status === 401 || semuaRes.status === 403) {
    return {
      ok: false,
      status: meRes.status === 401 || meRes.status === 403 ? meRes.status : semuaRes.status,
      signedOut: true,
      semua: null,
      me: null,
      error: null
    };
  }
  if (!meRes.ok && !semuaRes.ok) {
    return {
      ok: false,
      status: meRes.status || semuaRes.status,
      signedOut: false,
      semua: null,
      me: null,
      error: extractErrorMessage(meRes.data ?? semuaRes.data, "Couldn't load businesses. Try again.")
    };
  }
  return {
    ok: true,
    status: 200,
    signedOut: false,
    semua: semuaRes.ok ? semuaRes.data : null,
    me: meRes.ok ? meRes.data : null,
    error: null
  };
}

export async function scanBahanInBatches(
  businessIds: readonly string[],
  deps: UsahaApiDeps,
  options: {
    concurrency?: number;
    pauseMs?: number;
    onProgress?: (done: number, total: number) => void;
  } = {}
): Promise<Map<string, ApiResult>> {
  const concurrency = Math.max(1, Math.min(3, options.concurrency ?? 3));
  const pauseMs = Math.max(0, options.pauseMs ?? 120);
  const results = new Map<string, ApiResult>();
  const total = businessIds.length;
  let done = 0;

  for (let i = 0; i < total; i += concurrency) {
    if (deps.isDisposed?.()) break;
    const chunk = businessIds.slice(i, i + concurrency);
    const settled = await Promise.all(
      chunk.map(async (id) => [id, await deps.get(`/api/businesses/${encodeURIComponent(id)}/bahan`)] as const)
    );
    for (const [id, res] of settled) {
      results.set(id, res);
      done++;
    }
    options.onProgress?.(done, total);
    if (i + concurrency < total && pauseMs > 0 && !deps.isDisposed?.()) {
      await deps.sleep(pauseMs);
    }
  }
  return results;
}

export async function fetchSingleBusinessDetail(
  businessId: string,
  deps: UsahaApiDeps
): Promise<{ ok: boolean; signedOut: boolean; detail: SingleBusinessDetail | null; error: string | null }> {
  const res = await deps.get(`/api/game/me?biz=${encodeURIComponent(businessId)}`);
  if (res.status === 401 || res.status === 403) {
    return { ok: false, signedOut: true, detail: null, error: null };
  }
  if (!res.ok) {
    return { ok: false, signedOut: false, detail: null, error: extractErrorMessage(res.data, "Couldn't read business status.") };
  }
  return { ok: true, signedOut: false, detail: extractBusinessStatusDetail(res.data), error: null };
}

export async function fetchSingleBusinessWithdraw(
  businessId: string,
  deps: UsahaApiDeps
): Promise<{ ok: boolean; signedOut: boolean; withdrawableMilli: number; error: string | null }> {
  const res = await fetchSingleBusinessDetail(businessId, deps);
  if (!res.ok) return { ok: false, signedOut: res.signedOut, withdrawableMilli: 0, error: res.error };
  return { ok: true, signedOut: false, withdrawableMilli: res.detail?.withdrawableMilli ?? 0, error: null };
}

export async function upgradeBusiness(
  businessId: string,
  catalogId: string,
  deps: UsahaApiDeps
): Promise<{ ok: boolean; signedOut: boolean; error: string | null }> {
  const res = await deps.post(`/api/businesses/${encodeURIComponent(businessId)}/upgrade`, {
    catalogId,
    requestId: deps.makeRequestId()
  });
  if (res.status === 401 || res.status === 403) return { ok: false, signedOut: true, error: null };
  if (!res.ok) return { ok: false, signedOut: false, error: extractErrorMessage(res.data, "Upgrade failed.") };
  return { ok: true, signedOut: false, error: null };
}

export async function speedupBuilding(
  buildingId: string,
  deps: UsahaApiDeps
): Promise<{ ok: boolean; signedOut: boolean; error: string | null }> {
  const res = await deps.post("/api/speedup", {
    kind: "building",
    id: buildingId,
    requestId: deps.makeRequestId()
  });
  if (res.status === 401 || res.status === 403) return { ok: false, signedOut: true, error: null };
  if (!res.ok) return { ok: false, signedOut: false, error: extractErrorMessage(res.data, "Speed up failed.") };
  return { ok: true, signedOut: false, error: null };
}

export async function withdrawBusiness(
  businessId: string,
  amountMilli: number,
  deps: UsahaApiDeps
): Promise<{ ok: boolean; signedOut: boolean; error: string | null }> {
  if (!(amountMilli > 0)) {
    return { ok: false, signedOut: false, error: "Nothing withdrawable yet." };
  }
  const res = await deps.post(`/api/businesses/${encodeURIComponent(businessId)}/withdraw`, {
    amountMilli,
    requestId: deps.makeRequestId()
  });
  if (res.status === 401 || res.status === 403) return { ok: false, signedOut: true, error: null };
  if (!res.ok) return { ok: false, signedOut: false, error: extractErrorMessage(res.data, "Couldn't collect cash.") };
  return { ok: true, signedOut: false, error: null };
}

export async function collectAllBusinesses(deps: UsahaApiDeps): Promise<{
  ok: boolean;
  signedOut: boolean;
  data: unknown;
  error: string | null;
}> {
  const res = await deps.post("/api/businesses/semua/pungut", { requestId: deps.makeRequestId() });
  if (res.status === 401 || res.status === 403) return { ok: false, signedOut: true, data: null, error: null };
  if (!res.ok) return { ok: false, signedOut: false, data: null, error: extractErrorMessage(res.data, "Collect all failed.") };
  return { ok: true, signedOut: false, data: res.data, error: null };
}

export async function restockAllBusinesses(deps: UsahaApiDeps): Promise<{
  ok: boolean;
  signedOut: boolean;
  data: unknown;
  error: string | null;
}> {
  const res = await deps.post("/api/businesses/semua/restok", { requestId: deps.makeRequestId() });
  if (res.status === 401 || res.status === 403) return { ok: false, signedOut: true, data: null, error: null };
  if (!res.ok) return { ok: false, signedOut: false, data: null, error: extractErrorMessage(res.data, "Restock all failed.") };
  return { ok: true, signedOut: false, data: res.data, error: null };
}

export async function setProducerPrice(
  businessId: string,
  bahan: string,
  hargaBps: number,
  deps: UsahaApiDeps
): Promise<{ ok: boolean; signedOut: boolean; error: string | null }> {
  const res = await deps.post(`/api/businesses/${encodeURIComponent(businessId)}/bahan`, { bahan, hargaBps });
  if (res.status === 401 || res.status === 403) return { ok: false, signedOut: true, error: null };
  if (!res.ok) return { ok: false, signedOut: false, error: extractErrorMessage(res.data, "Couldn't save price.") };
  return { ok: true, signedOut: false, error: null };
}

export async function selectSupplier(
  businessId: string,
  bahan: string,
  pemasokId: string | null,
  deps: UsahaApiDeps
): Promise<{ ok: boolean; signedOut: boolean; error: string | null }> {
  const res = await deps.post(`/api/businesses/${encodeURIComponent(businessId)}/bahan`, { bahan, pemasokId });
  if (res.status === 401 || res.status === 403) return { ok: false, signedOut: true, error: null };
  if (!res.ok) return { ok: false, signedOut: false, error: extractErrorMessage(res.data, "Couldn't change supplier.") };
  return { ok: true, signedOut: false, error: null };
}

export async function restockBusiness(
  businessId: string,
  hari: number,
  deps: UsahaApiDeps
): Promise<{ ok: boolean; signedOut: boolean; error: string | null }> {
  const res = await deps.post(`/api/businesses/${encodeURIComponent(businessId)}/bahan`, {
    hari,
    requestId: deps.makeRequestId()
  });
  if (res.status === 401 || res.status === 403) return { ok: false, signedOut: true, error: null };
  if (!res.ok) return { ok: false, signedOut: false, error: extractErrorMessage(res.data, "Restock failed.") };
  return { ok: true, signedOut: false, error: null };
}
