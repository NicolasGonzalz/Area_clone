import { describe, expect, it } from "vitest";
import { runLoop } from "../src/worker/loop.js";

describe("runLoop", () => {
  it("l'arrêt interrompt la pause entre deux tours", async () => {
    const stop = new AbortController();
    let ticks = 0;
    const loop = runLoop(async () => {
      ticks++;
    }, 60_000, stop.signal);
    setTimeout(() => stop.abort(), 50); // arrêt demandé pendant la pause de 60 s
    await loop; // le test dépasserait son délai de 5 s si la pause n'était pas interrompue
    expect(ticks).toBe(1);
  });

  it("laisse remonter l'erreur d'un tour (pas d'erreur avalée)", async () => {
    const stop = new AbortController();
    const loop = runLoop(async () => {
      throw new Error("base coupée");
    }, 10, stop.signal);
    await expect(loop).rejects.toThrow("base coupée");
  });
});
