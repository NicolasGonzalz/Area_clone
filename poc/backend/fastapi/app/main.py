import asyncio
import json
import os
import time
from contextlib import asynccontextmanager
from typing import Annotated
from uuid import UUID

import asyncpg
import httpx
from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel, Field

# KeyError au démarrage si la variable manque : fail fast.
DATABASE_URL = os.environ["DATABASE_URL"]
MOCK_URL = os.environ["MOCK_URL"]


class Node(BaseModel):
    service: Annotated[str, Field(min_length=1, max_length=50)]
    action: Annotated[str, Field(min_length=1, max_length=50)]


class WorkflowCreate(BaseModel):
    name: Annotated[str, Field(min_length=1, max_length=100)]
    trigger: Node
    steps: Annotated[list[Node], Field(min_length=1, max_length=50)]


class Workflow(WorkflowCreate):
    id: UUID


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.pool = await asyncpg.create_pool(DATABASE_URL)
    app.state.http = httpx.AsyncClient()
    yield
    await app.state.http.aclose()
    await app.state.pool.close()


app = FastAPI(lifespan=lifespan)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/workflows", status_code=201)
async def create_workflow(body: WorkflowCreate) -> Workflow:
    definition = body.model_dump(include={"trigger", "steps"})
    workflow_id = await app.state.pool.fetchval(
        "INSERT INTO workflows (name, definition) VALUES ($1, $2) RETURNING id",
        body.name,
        json.dumps(definition),
    )
    return Workflow(id=workflow_id, **body.model_dump())


@app.get("/workflows/{workflow_id}")
async def get_workflow(workflow_id: UUID) -> Workflow:
    row = await app.state.pool.fetchrow(
        "SELECT id, name, definition FROM workflows WHERE id = $1", workflow_id
    )
    if row is None:
        raise HTTPException(status_code=404, detail="not_found")
    return Workflow(id=row["id"], name=row["name"], **json.loads(row["definition"]))


async def call_mock(client: httpx.AsyncClient) -> None:
    response = await client.get(MOCK_URL)
    response.raise_for_status()


@app.get("/fanout")
async def fanout(n: Annotated[int, Query(ge=1, le=1000)]) -> dict[str, int]:
    start = time.perf_counter()
    await asyncio.gather(*(call_mock(app.state.http) for _ in range(n)))
    return {"n": n, "ms": round((time.perf_counter() - start) * 1000)}
