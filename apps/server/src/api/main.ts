import { requireIntEnv } from "../shared/env.js";

const port = requireIntEnv("API_PORT");
console.log(`api : port ${port}`);