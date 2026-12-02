// Ce qui peut exécuter une requête : la base elle-même, ou une transaction déjà ouverte par l'appelant.
// Une fonction qui accepte un Executor peut donc participer à la transaction de son appelant.
import type { db } from "./client.js";

export type Database = typeof db;
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Executor = Database | Transaction;
