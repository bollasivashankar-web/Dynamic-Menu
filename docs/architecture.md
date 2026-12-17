# Architecture
```mermaid
flowchart LR
React -->|REST + SSE| FastAPI
FastAPI --> Auth --> Menus[(DynamoDB)]
FastAPI --> Service --> Repository --> Menus
Service --> Redis
```
Each deployment serves one tenant. Group reads capture an immutable snapshot ID from a strongly consistent head. Concurrent writers stage complete separate snapshots before committing a compare-and-swap on the head together with history and audit. Saves never advance public state. Rollback publishes a prior snapshot as a new release and resets the draft.
