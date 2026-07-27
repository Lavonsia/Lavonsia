# Lavonsia ✨ - Virtual Patient Simulator Backend

Welcome to the backend API for the Lavonsia ✨ virtual patient simulator. I built this backend to provide a lightweight, flexible, and robust foundation for medical training applications. 

This API supports:
- Case discovery
- Session creation
- Real-time patient conversation
- Comprehensive diagnosis evaluation
- Gemini-powered AI patient replies (with fallback)
- Persistent storage via Supabase (optional)
- Faculty analytics endpoints
- Structured clinical analysis output

The architecture is intentionally dependency-light and runs purely on Node.js, making it extremely easy to spin up, extend, and deploy.

---

## Architecture Overview

The system is designed to be modular, separating the API layer, AI integration, and storage mechanisms.

```mermaid
graph TD
    Client[Frontend Application] -->|HTTP REST| API[Node.js Express API]
    
    subgraph Backend Core
        API --> SimLogic[Simulator Service]
        SimLogic --> Gemini[Gemini API Service]
        API --> StorageLayer[Storage Interface]
    end
    
    StorageLayer --> InMemory[(In-Memory Store)]
    StorageLayer --> Supabase[(Supabase PostgreSQL)]
    
    Gemini -.->|External API| LLM[Google Gemini Model]
```

**Key Components:**
1. **API Layer (`server.js`)**: Handles HTTP routing, rate-limiting, and validation.
2. **Simulation Logic (`src/services/simulator.js`)**: Orchestrates the fallback logic between scripted responses and AI-powered dynamic interactions.
3. **Storage Abstraction (`src/storage/`)**: Automatically detects your environment and uses Supabase if configured, otherwise falling back to transient in-memory storage for easy local testing.

---

## Getting Started

You can manage your configuration using environment variables. A sample is provided in `.env.example`. The backend automatically loads `.env` and `.env.local` files from the project root.

### 1. Configure the AI Model
Set your Gemini API key to enable dynamic patient responses:

```powershell
$env:GEMINI_API_KEY="your_key_here"
```

The default model is `gemini-3-pro-preview`. If you need to override it, set:
```powershell
$env:GEMINI_MODEL="gemini-3-pro-preview"
```

### 2. Configure Storage (Optional)
By default, the backend runs entirely in memory. For persistent storage using Supabase, set the following:

```powershell
$env:SUPABASE_URL="https://your-project.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY="your_service_role_key"
```

### 3. Run the API
Start the server:

```powershell
node server.js
```
The API will be available at `http://localhost:3000`. You can change the port by setting `$env:PORT=4000`.

---

## Supabase Setup (For Production/Persistence)

If you decide to use Supabase, follow these steps to configure your database:

1. Create a new Supabase project.
2. Open the SQL editor in your Supabase dashboard.
3. Run the schema script provided in `supabase/schema.sql`.
4. Copy your project URL and service role key.
5. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in your environment.
6. Restart the backend.

> [!WARNING]  
> **Security Note:** Only use the `SUPABASE_SERVICE_ROLE_KEY` on the backend. Never expose this key in your frontend application. If you expose admin endpoints publicly, it is highly recommended to also set an `ADMIN_API_KEY`.

---

## API Endpoints Reference

### Health & Admin

*   **`GET /health`**
    Returns the backend status and reports the currently active storage mode (Memory vs Supabase).

*   **`GET /api/admin/analytics`**
    Provides faculty-level insights including total sessions, evaluated sessions, average scores, case breakdowns, and recent activity. *(Requires `x-admin-key` header if `ADMIN_API_KEY` is set).*

*   **`GET /api/admin/sessions?limit=20`**
    Fetches recent sessions for review. *(Requires `x-admin-key` header if `ADMIN_API_KEY` is set).*

### Cases & Sessions

*   **`GET /api/cases`**
    Retrieves a list of all available virtual patient cases.

*   **`GET /api/cases/:caseId`**
    Retrieves details for a specific case by its ID.

*   **`POST /api/sessions`**
    Creates a new training session.
    *Request Body:*
    ```json
    {
      "caseId": "case-1",
      "learnerName": "Sara"
    }
    ```

*   **`GET /api/sessions/:sessionId`**
    Retrieves the full state of a session, including the chat transcript and the latest evaluation.

*   **`POST /api/sessions/:sessionId/messages`**
    Sends a learner's question to the virtual patient and returns the patient's reply.
    *Request Body:*
    ```json
    {
      "message": "How long have you had the fever and cough?"
    }
    ```
    *(Note: If `GEMINI_API_KEY` is set, responses are generated dynamically via AI. Otherwise, it falls back to local scripted logic).*

*   **`POST /api/sessions/:sessionId/evaluate`**
    Evaluates the learner's submitted diagnosis and clinical reasoning.
    *Request Body:*
    ```json
    {
      "diagnosis": "Community acquired pneumonia",
      "reasoning": "Fever, cough, pleuritic pain, and shortness of breath suggest pneumonia."
    }
    ```
    *(Note: Output includes likely diagnosis, differentials, red flags, missed expected questions, recommended tests, and communication guidance).*

---

## Suggested Frontend Integration Flow

When building a client application against this API, I recommend the following flow:

1. Fetch available cases (`GET /api/cases`).
2. Allow the user to select a case.
3. Initialize the session (`POST /api/sessions`).
4. Render the returned initial patient messages.
5. Loop: Send learner questions (`POST /api/sessions/:sessionId/messages`) and append responses to the chat UI.
6. On completion, submit the final diagnosis (`POST /api/sessions/:sessionId/evaluate`).
7. (Optional) Poll or refresh session data (`GET /api/sessions/:sessionId`).

---

## Project Structure

- `server.js` - Main HTTP server, middleware, and routing.
- `src/data/cases.js` - The hardcoded virtual patient case bank.
- `src/services/simulator.js` - Core logic for patient replies and evaluations.
- `src/services/gemini.js` - LLM integration logic.
- `src/storage/` - Persistence adapters (In-Memory and Supabase).
- `.env.example` - Template for environment variables.
- `api-examples.http` - Ready-made HTTP requests for local testing (use with VSCode REST Client).
- `supabase/schema.sql` - Database schema definitions.
- `Dockerfile` / `render.yaml` - Container and deployment configuration.

---

## Roadmap & Future Enhancements

I've built this backend as a robust foundation. Depending on the project's needs, here is how we can scale it:

### Production Hardening (Currently Implemented)
- Request IDs (`x-request-id`) for tracing.
- Strict input validation.
- Basic rate limiting on write/admin endpoints.
- Configurable CORS via `ALLOWED_ORIGIN`.
- Protected admin endpoints via `ADMIN_API_KEY`.
- Safe security headers.

### Phase 1: Core Systems (Completed)
- Supabase persistence layer.
- AI patient simulation with gracefully handled fallbacks.
- Structured clinical analysis (differentials, red flags, communication goals).
- Faculty analytics.

### Phase 2: Data Collection
To move beyond prompt engineering, we need to gather real-world data:
- Expand the case bank across more specialties.
- Accumulate faculty-reviewed chat transcripts.
- Generate expert scoring labels, red-flag labels, and communication quality benchmarks.

### Phase 3 & 4: Custom AI Tuning
Once we have a solid dataset from Phase 2, we can:
- Train/fine-tune specialized evaluator models for scoring and red-flag detection.
- Deploy a specialized patient simulator model.
- Implement human-in-the-loop audit workflows.

### Potential Integrations
- **Authentication:** Add role-based access (student vs. faculty) using Clerk, Auth0, or Firebase.
- **Voice Services:** Integrate WebRTC or REST-based Speech-to-Text / Text-to-Speech for voice consultations.
- **LMS:** Push scores and reports directly into Canvas or Moodle.

---

## Deployment Notes

You can easily deploy this backend to platforms like Render, Railway, or Heroku. 

For a production environment, ensure you set the following minimum environment variables:
- `PORT`
- `NODE_ENV` (set to `production`)
- `ALLOWED_ORIGIN`
- `RATE_LIMIT_WINDOW_MS`
- `RATE_LIMIT_MAX_REQUESTS`
- `GEMINI_API_KEY`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `ADMIN_API_KEY`

---

## AI Model Considerations

While the current setup is optimized for **Google Gemini** (due to its strong multimodal ecosystem and managed API), the architecture allows for swapping models if required by security or enterprise constraints. 

For a hackathon or MVP, Gemini is highly recommended. For strict enterprise deployments (e.g., HIPAA compliance), you may want to swap the API calls in `src/services/gemini.js` to target Azure OpenAI or a self-hosted model.
