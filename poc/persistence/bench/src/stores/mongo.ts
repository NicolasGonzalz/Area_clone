import { MongoClient, MongoServerError, type Filter, type Document } from "mongodb";
import { requireEnv, TEST_USER, type Mode, type Store } from "../store.ts";

const DUPLICATE_KEY = 11000;

export async function mongoStore(workers: number): Promise<Store> {
  const client = new MongoClient(requireEnv("MONGO_URL"), { maxPoolSize: workers });
  await client.connect();
  const db = client.db("poc");
  const jobs = db.collection("jobs");
  const events = db.collection("trigger_events");
  const runs = db.collection("runs");
  const eventsNaive = db.collection("trigger_events_naive");
  const runsNaive = db.collection("runs_naive");
  const users = db.collection("users");
  await jobs.createIndex({ status: 1, _id: 1 });
  await events.createIndex({ workflow_id: 1, external_id: 1 }, { unique: true });

  // Prise et traitement en une seule opération atomique sur un document.
  async function processSafe(): Promise<boolean> {
    const job = await jobs.findOneAndUpdate(
      { status: "queued" },
      { $set: { status: "done" }, $inc: { processed_count: 1 } },
      { sort: { _id: 1 } },
    );
    return job !== null;
  }

  async function processNaive(): Promise<boolean> {
    const job = await jobs.findOne({ status: "queued" }, { sort: { _id: 1 } });
    if (job === null) return false;
    await jobs.updateOne({ _id: job._id }, { $set: { status: "done" }, $inc: { processed_count: 1 } });
    return true;
  }

  // Index unique : le second insert d'une même occurrence lève E11000.
  // Les deux écritures ne sont pas dans une transaction (voir transactionError).
  async function recordSafe(workflowId: number, externalId: string): Promise<void> {
    try {
      await events.insertOne({ workflow_id: workflowId, external_id: externalId });
    } catch (error) {
      if (error instanceof MongoServerError && error.code === DUPLICATE_KEY) return;
      throw error;
    }
    await runs.insertOne({ workflow_id: workflowId, external_id: externalId });
  }

  async function recordNaive(workflowId: number, externalId: string): Promise<void> {
    if (await eventsNaive.findOne({ workflow_id: workflowId, external_id: externalId })) return;
    await eventsNaive.insertOne({ workflow_id: workflowId, external_id: externalId });
    await runsNaive.insertOne({ workflow_id: workflowId, external_id: externalId });
  }

  return {
    name: "MongoDB 8.0",
    isConflict: (error) => error instanceof MongoServerError && error.hasErrorLabel("TransientTransactionError"),

    async resetJobs(count) {
      await jobs.deleteMany({});
      await jobs.insertMany(Array.from({ length: count }, () => ({ status: "queued", processed_count: 0 })));
    },
    processNextJob: (mode: Mode) => (mode === "safe" ? processSafe() : processNaive()),
    async jobCounts() {
      return {
        once: await jobs.countDocuments({ processed_count: 1 }),
        several: await jobs.countDocuments({ processed_count: { $gt: 1 } }),
        never: await jobs.countDocuments({ processed_count: 0 }),
      };
    },

    async resetOccurrences() {
      for (const collection of [events, runs, eventsNaive, runsNaive]) await collection.deleteMany({});
    },
    recordOccurrence: (mode, workflowId, externalId) =>
      mode === "safe" ? recordSafe(workflowId, externalId) : recordNaive(workflowId, externalId),
    async runCounts(mode) {
      const collection = mode === "safe" ? runs : runsNaive;
      const distinct = await collection
        .aggregate([{ $group: { _id: { w: "$workflow_id", e: "$external_id" } } }, { $count: "n" }])
        .toArray();
      return { occurrences: distinct[0]?.n ?? 0, runs: await collection.countDocuments() };
    },

    async transactionError() {
      const session = client.startSession();
      try {
        await session.withTransaction(async () => {
          await events.insertOne({ workflow_id: -1, external_id: "tx-test" }, { session });
          await runs.insertOne({ workflow_id: -1, external_id: "tx-test" }, { session });
        });
        return null;
      } catch (error) {
        return (error as Error).message;
      } finally {
        await session.endSession();
      }
    },

    async resetUsers() {
      await users.deleteMany({});
      await users.insertOne({ ...TEST_USER });
    },
    // Pas de langage de requête texte : le seul usage idiomatique est le filtre objet.
    async loginParameterized(username, password) {
      const user = await users.findOne({ username, password } as Filter<Document>);
      return user?.username ?? null;
    },

    close: () => client.close(),
  };
}
