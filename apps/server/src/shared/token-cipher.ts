// Chiffrement des jetons OAuth stockés en base (#95, SEC-CRYPTO) : AES-256-GCM, un chiffrement authentifié.
// Valeur stockée : `<id de clé>.<iv>.<tag>.<texte chiffré>`, chaque partie en base64url.
// L'id de clé permet la rotation : on chiffre avec la clé courante, et les anciennes clés servent
// seulement à relire, le temps de tout rechiffrer (doc/adr/0012-chiffrement-des-jetons.md).
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { requireEnv } from "./env.js";

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12;   // taille recommandée pour GCM
const TAG_BYTES = 16;
const KEY_ID = /^[a-z0-9]{1,16}$/;

export type TokenKey = { id: string; key: Buffer };

export type TokenCipher = {
  encrypt(plaintext: string): string;
  /** Lève une erreur si la valeur a été modifiée, même d'un seul octet, ou si sa clé est inconnue. */
  decrypt(stored: string): string;
  /** Vrai si la valeur a été chiffrée avec une ancienne clé : elle est à rechiffrer. */
  isStale(stored: string): boolean;
};

/** Lit une clé au format `<id>:<32 octets en base64>`. Générer la clé : `openssl rand -base64 32`. */
export function parseTokenKey(value: string): TokenKey {
  const separator = value.indexOf(":");
  const id = value.slice(0, separator);
  if (separator < 0 || !KEY_ID.test(id)) throw new Error("Clé de chiffrement : format attendu <id>:<clé en base64>");
  const key = Buffer.from(value.slice(separator + 1), "base64");
  // Le message ne cite jamais la clé elle-même, seulement son id.
  if (key.length !== KEY_BYTES) throw new Error(`Clé de chiffrement ${id} : ${KEY_BYTES} octets attendus`);
  return { id, key };
}

export function createTokenCipher(current: TokenKey, previous: TokenKey[] = []): TokenCipher {
  const keys = new Map<string, Buffer>();
  for (const { id, key } of [current, ...previous]) {
    if (keys.has(id)) throw new Error(`Clé de chiffrement ${id} en double`);
    keys.set(id, key);
  }

  return {
    encrypt(plaintext) {
      // Un IV neuf à chaque appel : réutiliser un IV avec la même clé casse GCM.
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(ALGORITHM, current.key, iv, { authTagLength: TAG_BYTES });
      const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      return [current.id, ...[iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString("base64url"))].join(".");
    },

    decrypt(stored) {
      const { id, iv, tag, ciphertext } = split(stored);
      const key = keys.get(id);
      if (!key) throw new Error(`Jeton chiffré avec une clé inconnue : ${id}`);
      const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
      decipher.setAuthTag(tag);
      // final() lève une erreur si l'iv, le tag ou le texte a changé : rien n'est rattrapé.
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    },

    isStale(stored) {
      return split(stored).id !== current.id;
    },
  };
}

/** Clé courante dans TOKEN_ENCRYPTION_KEY ; anciennes clés, encore lues, dans TOKEN_ENCRYPTION_OLD_KEYS (séparées par des virgules). */
export function tokenCipherFromEnv(): TokenCipher {
  const previous = (process.env.TOKEN_ENCRYPTION_OLD_KEYS ?? "").split(",").filter(Boolean).map(parseTokenKey);
  return createTokenCipher(parseTokenKey(requireEnv("TOKEN_ENCRYPTION_KEY")), previous);
}

function split(stored: string): { id: string; iv: Buffer; tag: Buffer; ciphertext: Buffer } {
  const parts = stored.split(".");
  if (parts.length !== 4) throw new Error("Jeton chiffré mal formé");
  const [id, iv, tag, ciphertext] = parts.map((part, index) => index === 0 ? part : strictBase64url(part)) as
    [string, Buffer, Buffer, Buffer];
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new Error("Jeton chiffré mal formé");
  return { id, iv, tag, ciphertext };
}

/** Node ignore les caractères invalides en base64 : on exige l'encodage exact, pour qu'un caractère modifié ne passe jamais. */
function strictBase64url(part: string): Buffer {
  const bytes = Buffer.from(part, "base64url");
  if (bytes.toString("base64url") !== part) throw new Error("Jeton chiffré mal formé");
  return bytes;
}
