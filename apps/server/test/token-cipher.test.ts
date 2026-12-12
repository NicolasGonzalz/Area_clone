// Chiffrement des jetons OAuth au repos (#95, SEC-CRYPTO). Pas de base : fonctions pures.
import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTokenCipher, parseTokenKey, tokenCipherFromEnv, type TokenKey } from "../src/shared/token-cipher.js";

const key = (id: string): TokenKey => ({ id, key: randomBytes(32) });
const SECRET = "ya29.jeton-d-acces-tres-secret";

/** Remplace une partie (1 = iv, 2 = tag, 3 = texte) par la même avec un bit inversé. */
function flipBit(stored: string, partIndex: number): string {
  const parts = stored.split(".");
  const bytes = Buffer.from(parts[partIndex]!, "base64url");
  bytes[0]! ^= 0x01;
  parts[partIndex] = bytes.toString("base64url");
  return parts.join(".");
}

afterEach(() => vi.unstubAllEnvs());

describe("chiffrement des jetons", () => {
  it("relit ce qu'il a chiffré, et la valeur stockée ne contient pas le jeton", () => {
    const cipher = createTokenCipher(key("k1"));
    const stored = cipher.encrypt(SECRET);
    expect(stored).not.toContain(SECRET);
    expect(stored).toMatch(/^k1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(cipher.decrypt(stored)).toBe(SECRET);
  });

  it("relit aussi un texte vide et des caractères non ASCII", () => {
    const cipher = createTokenCipher(key("k1"));
    for (const text of ["", "jéton-ünicode-🔑"]) expect(cipher.decrypt(cipher.encrypt(text))).toBe(text);
  });

  it("chiffre deux fois le même jeton différemment (IV neuf à chaque fois)", () => {
    const cipher = createTokenCipher(key("k1"));
    const first = cipher.encrypt(SECRET);
    const second = cipher.encrypt(SECRET);
    expect(first).not.toBe(second);
    expect(first.split(".")[1]).not.toBe(second.split(".")[1]);
  });

  it.each([[1, "iv"], [2, "tag"], [3, "texte chiffré"]])("refuse un bit modifié dans la partie %i (%s)", (index) => {
    const cipher = createTokenCipher(key("k1"));
    const stored = cipher.encrypt(SECRET);
    expect(() => cipher.decrypt(flipBit(stored, index))).toThrow();
  });

  it("refuse une valeur chiffrée avec une autre clé portant le même id", () => {
    const stored = createTokenCipher(key("k1")).encrypt(SECRET);
    expect(() => createTokenCipher(key("k1")).decrypt(stored)).toThrow();
  });

  it("refuse une valeur dont on a changé l'id de clé pour une autre clé connue", () => {
    const cipher = createTokenCipher(key("k2"), [key("k1")]);
    const stored = cipher.encrypt(SECRET);
    expect(() => cipher.decrypt(stored.replace(/^k2\./, "k1."))).toThrow();
  });

  it.each([
    ["sans les 4 parties", "k1.abc"],
    ["iv de mauvaise taille", `k1.${Buffer.alloc(8).toString("base64url")}.${Buffer.alloc(16).toString("base64url")}.AA`],
    ["caractère hors base64url", `k1.${Buffer.alloc(12).toString("base64url")}.${Buffer.alloc(16).toString("base64url")}.A$A`],
  ])("refuse une valeur mal formée (%s)", (_label, stored) => {
    expect(() => createTokenCipher(key("k1")).decrypt(stored)).toThrow("mal formé");
  });

  it("refuse un encodage non canonique, même s'il donnerait les mêmes octets", () => {
    const cipher = createTokenCipher(key("k1"));
    // 1 octet chiffré = 2 caractères base64url, dont 4 bits inutilisés dans le 2e : Node les ignore.
    const stored = cipher.encrypt("x");
    const parts = stored.split(".");
    const text = parts[3]!;
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const sameBytes = text[0]! + alphabet[alphabet.indexOf(text[1]!) ^ 0x01];
    expect(Buffer.from(sameBytes, "base64url")).toEqual(Buffer.from(text, "base64url"));
    parts[3] = sameBytes;
    expect(() => cipher.decrypt(parts.join("."))).toThrow("mal formé");
  });
});

describe("rotation de clé", () => {
  it("relit avec une ancienne clé, et signale la valeur à rechiffrer", () => {
    const k1 = key("k1");
    const old = createTokenCipher(k1).encrypt(SECRET);
    const rotated = createTokenCipher(key("k2"), [k1]);

    expect(rotated.decrypt(old)).toBe(SECRET);
    expect(rotated.isStale(old)).toBe(true);

    const fresh = rotated.encrypt(rotated.decrypt(old));
    expect(fresh.startsWith("k2.")).toBe(true);
    expect(rotated.isStale(fresh)).toBe(false);
  });

  it("refuse une valeur dont la clé a été retirée", () => {
    const old = createTokenCipher(key("k1")).encrypt(SECRET);
    expect(() => createTokenCipher(key("k2")).decrypt(old)).toThrow("clé inconnue : k1");
  });

  it("refuse deux clés avec le même id", () => {
    expect(() => createTokenCipher(key("k1"), [key("k1")])).toThrow("en double");
  });
});

describe("lecture des clés", () => {
  const base64Key = randomBytes(32).toString("base64");

  it("lit une clé <id>:<base64>", () => {
    const parsed = parseTokenKey(`k1:${base64Key}`);
    expect(parsed.id).toBe("k1");
    expect(parsed.key).toEqual(Buffer.from(base64Key, "base64"));
  });

  it.each([
    ["sans id", base64Key],
    ["id vide", `:${base64Key}`],
    ["id avec un point (séparateur de la valeur stockée)", `k.1:${base64Key}`],
  ])("refuse une clé %s", (_label, value) => {
    expect(() => parseTokenKey(value)).toThrow("format attendu");
  });

  it("refuse une clé qui ne fait pas 32 octets, sans citer la clé dans l'erreur", () => {
    const short = randomBytes(16).toString("base64");
    const error = (() => { try { parseTokenKey(`k1:${short}`); } catch (e) { return e as Error; } })();
    expect(error?.message).toContain("32 octets");
    expect(error?.message).not.toContain(short);
  });

  it("lit la clé courante et les anciennes depuis l'environnement", () => {
    const k1 = randomBytes(32).toString("base64");
    vi.stubEnv("TOKEN_ENCRYPTION_KEY", `k1:${k1}`);
    vi.stubEnv("TOKEN_ENCRYPTION_OLD_KEYS", "");
    const old = tokenCipherFromEnv().encrypt(SECRET);

    vi.stubEnv("TOKEN_ENCRYPTION_KEY", `k2:${randomBytes(32).toString("base64")}`);
    vi.stubEnv("TOKEN_ENCRYPTION_OLD_KEYS", `k1:${k1}`);
    const rotated = tokenCipherFromEnv();
    expect(rotated.decrypt(old)).toBe(SECRET);
    expect(rotated.isStale(old)).toBe(true);
  });

  it("arrête le démarrage sans TOKEN_ENCRYPTION_KEY", () => {
    vi.stubEnv("TOKEN_ENCRYPTION_KEY", "");
    expect(() => tokenCipherFromEnv()).toThrow("TOKEN_ENCRYPTION_KEY");
  });
});
