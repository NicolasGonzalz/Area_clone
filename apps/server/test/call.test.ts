// callService : un service lent ou bloqué ne retient jamais l'appelant au-delà du délai.
import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callService, SERVICE_CALL_TIMEOUT_MS } from "../src/services/call.js";
import type { Reaction } from "../src/services/types.js";
import { JobError } from "../src/worker/errors.js";
import { createTestService, testContext } from "./helpers/test-service.js";

afterEach(() => { vi.useRealTimers(); });

describe("callService", () => {
  it("borne chaque appel à 10 s par défaut", () => {
    expect(SERVICE_CALL_TIMEOUT_MS).toBe(10_000);
  });

  it("renvoie le résultat d'un appel rapide", async () => {
    expect(await callService(async () => "ok", { timeoutMs: 1000 })).toBe("ok");
  });

  it("un dépassement de délai lève service_timeout et interrompt un service qui respecte le signal", async () => {
    const { service } = createTestService();
    const slow = service.reactions.find((reaction) => reaction.type === "slow") as Reaction;
    const start = performance.now();
    let seenSignal: AbortSignal | undefined;

    const error = await callService((signal) => {
      seenSignal = signal;
      return slow.execute({ ms: 5000 }, testContext(signal));
    }, { timeoutMs: 50 }).catch((e: unknown) => e);

    expect(error).toEqual(new JobError("service_timeout"));
    expect(seenSignal?.aborted).toBe(true); // la requête du service est bien annulée
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("rend la main à l'échéance même si le service ignore le signal", async () => {
    const start = performance.now();
    const stubborn = () => new Promise<string>((resolve) => setTimeout(() => resolve("trop tard"), 2000));

    await expect(callService(stubborn, { timeoutMs: 50 })).rejects.toEqual(new JobError("service_timeout"));
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("une annulation de l'appelant garde sa raison, et annule aussi la requête du service", async () => {
    const caller = new AbortController();
    let seenSignal: AbortSignal | undefined;
    const pending = callService((signal) => {
      seenSignal = signal;
      return sleep(5000, undefined, { signal });
    }, { timeoutMs: 1000, signal: caller.signal });
    caller.abort(new Error("worker_stopping"));

    await expect(pending).rejects.toThrow("worker_stopping");
    expect(seenSignal?.aborted).toBe(true);
  });

  it("ne laisse ni minuteur ni écouteur derrière un appel terminé", async () => {
    vi.useFakeTimers();
    const caller = new AbortController();
    const removed = vi.spyOn(caller.signal, "removeEventListener");

    expect(await callService(async () => "ok", { signal: caller.signal })).toBe("ok");
    expect(vi.getTimerCount()).toBe(0); // le délai de 10 s est annulé dès la fin de l'appel
    expect(removed).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  it("transforme une exception synchrone du service en rejet", async () => {
    const failure = new JobError("bad_config");
    await expect(callService(() => { throw failure; })).rejects.toBe(failure);
  });

  it("n'appelle pas le service si l'appelant a déjà annulé", async () => {
    const caller = new AbortController();
    caller.abort(new Error("worker_stopping"));
    let called = false;

    await expect(callService(async () => { called = true; }, { signal: caller.signal })).rejects.toThrow("worker_stopping");
    expect(called).toBe(false);
  });

  it("laisse passer telle quelle l'erreur d'un service qui échoue avant le délai", async () => {
    const failure = new JobError("weather_city_not_found");
    await expect(callService(async () => { throw failure; }, { timeoutMs: 1000 })).rejects.toBe(failure);
  });
});
