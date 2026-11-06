import { bindServiceWorker, type CachesLike, type SwRuntime } from "./swPolicy.ts";

interface WorkerGlobal {
  skipWaiting(): void | Promise<void>;
  clients: { claim(): void | Promise<void> };
  location: { origin: string };
  addEventListener(
    type: string,
    listener: (event: {
      request?: Request;
      data?: unknown;
      waitUntil?(promise: Promise<unknown>): void;
      respondWith?(response: Promise<Response>): void;
    }) => void,
  ): void;
}

const worker = self as unknown as WorkerGlobal;

bindServiceWorker(worker, {
  origin: worker.location.origin,
  fetch: ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init)) as SwRuntime["fetch"],
  caches: globalThis.caches as unknown as CachesLike,
});
